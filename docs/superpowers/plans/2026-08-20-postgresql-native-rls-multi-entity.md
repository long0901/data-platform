# PostgreSQL Native RLS & Multi-Entity Entitlement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Triển khai cơ chế phân quyền đa pháp nhân động (Dynamic Multi-Entity Entitlement) và Row-Level Security (RLS) native trên PostgreSQL 18 cho Data Platform, tích hợp qua Declarative Bundle, dbt Compiler và Frontend UI.

**Architecture:** Sử dụng session context `app.current_user` kết hợp hàm `STABLE SECURITY DEFINER` `dwh.get_current_user_entities()` tra cứu ma trận phân quyền động trong `dwh.dim_user_entity_access`. Compiler dbt tự động sinh RLS policy post-hook khi `ModelSpec.rls = True` cho các bảng layer `dwh`/`mart`. Phân quyền nghiêm ngặt: `bi_user` bị ràng buộc RLS, các ETL roles (`dbt_user`, `dlt_user`, `airflow_user`) bypass RLS.

**Tech Stack:** PostgreSQL 18 Native RLS, FastAPI, Pydantic v2, dbt 1.11, Next.js 16 (React 19), Playwright.

## Global Constraints

- Không hardcode danh sách 15 pháp nhân; định danh bằng chuỗi động `VARCHAR(64)` qua trường chuẩn hóa `entity_code`.
- Fail-Secure: Nếu `app.current_user` chưa được set hoặc rỗng, RLS policy phải trả về 0 dòng cho `bi_user`.
- Không can thiệp hoặc cản trở quá trình ETL/ELT của `dbt_user`, `dlt_user`, `airflow_user`.
- Giữ nguyên các version pin: `postgres:18`, `valkey:8.1.9`, `apache/airflow:3.3.0`, `dlt[postgres]==1.30.0`, `dbt-core==1.11.12`, `dbt-postgres==1.11.0`.
- Toàn bộ thay đổi UI phải qua kiểm thử trình duyệt tự động Playwright và chụp ảnh màn hình bằng chứng trực quan.

---

### Task 1: Database RLS Infrastructure & Seed Data (`003_rls_init.sql`)

**Files:**
- Create: `backend/postgres/init/003_rls_init.sql`
- Test: `backend/platform/tests/test_postgres_rls_security.py`

**Interfaces:**
- Consumes: Schemas `dwh`, `mart` từ `002_schemas.sql`, roles `dbt_user`, `bi_user`.
- Produces: `dwh.dim_entity`, `dwh.dim_user_entity_access`, function `dwh.get_current_user_entities()`.

- [ ] **Step 1: Viết script khởi tạo RLS `backend/postgres/init/003_rls_init.sql`**

```sql
-- 003_rls_init.sql: PostgreSQL Native RLS & Multi-Entity Entitlement Core Infrastructure

-- 1. Bảng Danh mục Pháp nhân / Đơn vị
CREATE TABLE IF NOT EXISTS dwh.dim_entity (
    entity_code VARCHAR(64) PRIMARY KEY,
    entity_name VARCHAR(255) NOT NULL,
    source_system VARCHAR(64) DEFAULT 'navision',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. Bảng Ma trận Phân quyền Động (User -> Entity Access)
CREATE TABLE IF NOT EXISTS dwh.dim_user_entity_access (
    user_id VARCHAR(128) NOT NULL,
    entity_code VARCHAR(64) NOT NULL REFERENCES dwh.dim_entity(entity_code) ON DELETE CASCADE,
    access_role VARCHAR(64) DEFAULT 'viewer',
    is_active BOOLEAN DEFAULT TRUE,
    valid_from TIMESTAMP WITH TIME ZONE,
    valid_to TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    PRIMARY KEY (user_id, entity_code)
);

CREATE INDEX IF NOT EXISTS idx_user_entity_access_lookup 
ON dwh.dim_user_entity_access (user_id, entity_code) 
WHERE is_active = TRUE;

-- 3. Hàm Helper Security Definer trích xuất entities hợp lệ theo session context
CREATE OR REPLACE FUNCTION dwh.get_current_user_entities()
RETURNS TABLE (entity_code VARCHAR(64)) 
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = dwh, pg_temp
AS $$
  SELECT entity_code 
  FROM dwh.dim_user_entity_access
  WHERE user_id = NULLIF(current_setting('app.current_user', true), '')
    AND is_active = TRUE
    AND (valid_from IS NULL OR valid_from <= NOW())
    AND (valid_to IS NULL OR valid_to >= NOW());
$$;

-- 4. Phân quyền cho roles
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.dim_entity TO dbt_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON dwh.dim_user_entity_access TO dbt_user;
GRANT EXECUTE ON FUNCTION dwh.get_current_user_entities() TO bi_user, dbt_user, public;
GRANT SELECT ON dwh.dim_entity TO bi_user;
GRANT SELECT ON dwh.dim_user_entity_access TO bi_user;

-- 5. Nạp dữ liệu Seed mẫu
INSERT INTO dwh.dim_entity (entity_code, entity_name, source_system) VALUES
  ('LE_VN01', 'Công ty Cổ phần Archetype Việt Nam', 'navision'),
  ('LE_SG01', 'Archetype Singapore Pte Ltd', 'navision'),
  ('LE_TH01', 'Archetype Thailand Co., Ltd', 'navision')
ON CONFLICT (entity_code) DO NOTHING;

INSERT INTO dwh.dim_user_entity_access (user_id, entity_code, access_role) VALUES
  ('alice_vn@company.com', 'LE_VN01', 'manager'),
  ('bob_regional@company.com', 'LE_VN01', 'viewer'),
  ('bob_regional@company.com', 'LE_SG01', 'manager'),
  ('charlie_all@company.com', 'LE_VN01', 'auditor'),
  ('charlie_all@company.com', 'LE_SG01', 'auditor'),
  ('charlie_all@company.com', 'LE_TH01', 'auditor')
ON CONFLICT (user_id, entity_code) DO NOTHING;
```

- [ ] **Step 2: Thực thi SQL vào container PostgreSQL đang chạy**

Run: `docker compose exec -T postgres psql -U postgres -d dwh < backend/postgres/init/003_rls_init.sql`
Expected: `CREATE TABLE`, `CREATE INDEX`, `CREATE FUNCTION`, `GRANT`, `INSERT 0 3`, `INSERT 0 6`.

- [ ] **Step 3: Commit**

```bash
git add backend/postgres/init/003_rls_init.sql
git commit -m "feat(postgres): add RLS entitlement tables, helper function, and seed data"
```

---

### Task 2: Core Bundle Schema & Pydantic Validation (`ModelSpec.rls`)

**Files:**
- Modify: `backend/platform/app/bundle/schema.py`
- Modify: `backend/platform/app/bundle/validator.py`
- Modify: `backend/platform/app/bundle/model_edit.py`
- Test: `backend/platform/tests/test_bundle_schema_rls.py`

**Interfaces:**
- Consumes: `ModelSpec` base fields.
- Produces: `ModelSpec.rls: bool`, validation ensuring `rls` is only enabled on `dwh`/`mart`.

- [ ] **Step 1: Viết test failing `backend/platform/tests/test_bundle_schema_rls.py`**

```python
import pytest
from pydantic import ValidationError
from app.bundle.schema import ModelSpec
from app.bundle.validator import validate_bundle_docs
from app.bundle.schema import ResourceDoc, ResourceMetadata

def test_model_spec_supports_rls_flag():
    m = ModelSpec(layer="dwh", sql="select 1 as entity_code", rls=True)
    assert m.rls is True

def test_model_spec_default_rls_is_false():
    m = ModelSpec(layer="staging", sql="select 1")
    assert m.rls is False

def test_validator_warns_if_rls_on_staging():
    doc = ResourceDoc(
        kind="dbt_model",
        version=1,
        path="models/staging/stg_test.yaml",
        metadata=ResourceMetadata(name="stg_test"),
        spec={"layer": "staging", "sql": "select 1", "rls": True}
    )
    res = validate_bundle_docs([doc])
    assert any("RLS" in w for w in res.warnings)
```

- [ ] **Step 2: Chạy test để xác nhận fail**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_schema_rls.py -v`

- [ ] **Step 3: Cập nhật `schema.py`, `validator.py`, `model_edit.py`**

Cập nhật `ModelSpec` trong `schema.py`:
```python
class ModelSpec(BaseModel):
    layer: Literal["staging", "dwh", "mart"]
    materialized: Literal["view", "table", "incremental"] | None = None
    sql: str
    tags: list[str] = Field(default_factory=list)
    tests: dict[str, list[Any]] = Field(default_factory=dict)
    indexes: list[IndexSpec] = Field(default_factory=list)
    rls: bool = False
```

Cập nhật `validator.py`: Thêm kiểm tra nếu `spec.get("rls") is True` mà `layer == "staging"` thì sinh warning.

Cập nhật `model_edit.py`: Bổ sung tham số `rls: bool = False` trong `upsert_model_to_bundle`.

- [ ] **Step 4: Chạy test để xác nhận pass**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_schema_rls.py -v`

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/bundle/schema.py backend/platform/app/bundle/validator.py backend/platform/app/bundle/model_edit.py backend/platform/tests/test_bundle_schema_rls.py
git commit -m "feat(bundle): add rls boolean flag and validation to ModelSpec"
```

---

### Task 3: dbt Compiler RLS Post-Hook Generation

**Files:**
- Modify: `backend/platform/app/compiler/dbt_compiler.py`
- Test: `backend/platform/tests/test_dbt_compiler_rls.py`

**Interfaces:**
- Consumes: `ModelSpec(rls=True, layer="dwh"|"mart")`.
- Produces: dbt SQL compiled with `post_hook` config enabling RLS and creating `p_entity_isolation` policy.

- [ ] **Step 1: Viết test failing `backend/platform/tests/test_dbt_compiler_rls.py`**

```python
from app.bundle.schema import ModelSpec
from app.compiler.dbt_compiler import compile_dbt_model

def test_compile_dbt_model_without_rls():
    spec = ModelSpec(layer="dwh", sql="select 1 as entity_code", materialized="table", rls=False)
    sql, _ = compile_dbt_model(spec, "dim_test")
    assert "ROW LEVEL SECURITY" not in sql
    assert "p_entity_isolation" not in sql

def test_compile_dbt_model_with_rls_generates_post_hooks():
    spec = ModelSpec(layer="dwh", sql="select 1 as entity_code", materialized="table", rls=True)
    sql, _ = compile_dbt_model(spec, "fact_test")
    assert "ENABLE ROW LEVEL SECURITY" in sql
    assert "CREATE POLICY p_entity_isolation" in sql
    assert "dwh.get_current_user_entities()" in sql
```

- [ ] **Step 2: Chạy test để xác nhận fail**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_dbt_compiler_rls.py -v`

- [ ] **Step 3: Cập nhật `backend/platform/app/compiler/dbt_compiler.py`**

Trong `compile_dbt_model()`:
```python
post_hooks: list[str] = []

# Index post-hooks
for idx in spec.indexes:
    ...
    post_hooks.append(...)

# RLS post-hooks
if spec.rls and spec.layer in ("dwh", "mart"):
    post_hooks.append("ALTER TABLE {{ this }} ENABLE ROW LEVEL SECURITY")
    post_hooks.append("DROP POLICY IF EXISTS p_entity_isolation ON {{ this }}")
    post_hooks.append(
        "CREATE POLICY p_entity_isolation ON {{ this }} "
        "FOR SELECT TO bi_user "
        "USING (entity_code IN (SELECT entity_code FROM dwh.get_current_user_entities()))"
    )
```

- [ ] **Step 4: Chạy test để xác nhận pass**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_dbt_compiler_rls.py -v`

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/compiler/dbt_compiler.py backend/platform/tests/test_dbt_compiler_rls.py
git commit -m "feat(dbt): generate RLS post-hooks when model has rls enabled"
```

---

### Task 4: Integration Security Test Suite (5 Security Scenarios)

**Files:**
- Create: `backend/platform/tests/test_postgres_rls_security.py`

**Interfaces:**
- Consumes: PostgreSQL 18 container with `003_rls_init.sql`.
- Produces: 5 automated integration test cases verifying zero data leakage.

- [ ] **Step 1: Viết test integration `test_postgres_rls_security.py`**

```python
import psycopg2
import pytest
from app.config import get_settings

def _get_pg_conn(user="bi_user", password="bi_password"):
    settings = get_settings()
    return psycopg2.connect(
        host=settings.pg_host,
        port=settings.pg_port,
        dbname=settings.pg_dwh_db,
        user=user,
        password=password,
    )

def test_rls_scenario_1_fail_secure_no_session_user():
    # Setup test table with RLS
    admin_conn = _get_pg_conn(user="postgres", password="postgres_password")
    with admin_conn.cursor() as cur:
        cur.execute("CREATE TABLE IF NOT EXISTS mart.test_rls_orders (order_id int, entity_code varchar(64));")
        cur.execute("TRUNCATE mart.test_rls_orders;")
        cur.execute("INSERT INTO mart.test_rls_orders VALUES (1, 'LE_VN01'), (2, 'LE_SG01'), (3, 'LE_TH01');")
        cur.execute("ALTER TABLE mart.test_rls_orders ENABLE ROW LEVEL SECURITY;")
        cur.execute("DROP POLICY IF EXISTS p_test ON mart.test_rls_orders;")
        cur.execute("CREATE POLICY p_test ON mart.test_rls_orders FOR SELECT TO bi_user USING (entity_code IN (SELECT entity_code FROM dwh.get_current_user_entities()));")
        cur.execute("GRANT SELECT ON mart.test_rls_orders TO bi_user;")
    admin_conn.commit()
    admin_conn.close()

    # Query as bi_user without setting app.current_user
    bi_conn = _get_pg_conn()
    with bi_conn.cursor() as cur:
        cur.execute("SELECT * FROM mart.test_rls_orders;")
        rows = cur.fetchall()
        assert len(rows) == 0  # Fail-secure

def test_rls_scenario_2_single_entity_access():
    bi_conn = _get_pg_conn()
    with bi_conn.cursor() as cur:
        cur.execute("SET LOCAL app.current_user = 'alice_vn@company.com';")
        cur.execute("SELECT entity_code FROM mart.test_rls_orders;")
        rows = cur.fetchall()
        assert len(rows) == 1
        assert rows[0][0] == 'LE_VN01'

def test_rls_scenario_3_multi_entity_access():
    bi_conn = _get_pg_conn()
    with bi_conn.cursor() as cur:
        cur.execute("SET LOCAL app.current_user = 'bob_regional@company.com';")
        cur.execute("SELECT entity_code FROM mart.test_rls_orders ORDER BY entity_code;")
        rows = cur.fetchall()
        assert len(rows) == 2
        assert [r[0] for r in rows] == ['LE_SG01', 'LE_VN01']

def test_rls_scenario_4_dbt_user_bypasses_rls():
    dbt_conn = _get_pg_conn(user="dbt_user", password="dbt_password")
    with dbt_conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM mart.test_rls_orders;")
        count = cur.fetchone()[0]
        assert count == 3  # dbt_user sees all 3 rows

def test_rls_scenario_5_dynamic_entity_addition():
    admin_conn = _get_pg_conn(user="postgres", password="postgres_password")
    with admin_conn.cursor() as cur:
        cur.execute("INSERT INTO dwh.dim_entity (entity_code, entity_name) VALUES ('LE_MY01', 'Malaysia Entity') ON CONFLICT DO NOTHING;")
        cur.execute("INSERT INTO dwh.dim_user_entity_access (user_id, entity_code) VALUES ('alice_vn@company.com', 'LE_MY01') ON CONFLICT DO NOTHING;")
        cur.execute("INSERT INTO mart.test_rls_orders VALUES (4, 'LE_MY01');")
    admin_conn.commit()
    admin_conn.close()

    bi_conn = _get_pg_conn()
    with bi_conn.cursor() as cur:
        cur.execute("SET LOCAL app.current_user = 'alice_vn@company.com';")
        cur.execute("SELECT entity_code FROM mart.test_rls_orders ORDER BY entity_code;")
        rows = cur.fetchall()
        assert len(rows) == 2
        assert [r[0] for r in rows] == ['LE_MY01', 'LE_VN01']
```

- [ ] **Step 2: Chạy integration test trên PostgreSQL 18**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_postgres_rls_security.py -v`
Expected: 5 PASSED.

- [ ] **Step 3: Commit**

```bash
git add backend/platform/tests/test_postgres_rls_security.py
git commit -m "test(postgres): add automated integration test suite for 5 RLS security scenarios"
```

---

### Task 5: Frontend UI Updates (ModelFormModal RLS Toggle)

**Files:**
- Modify: `frontend/src/components/ui/ModelFormModal.tsx`
- Test: `npm --prefix frontend run build`

**Interfaces:**
- Consumes: `ModelSpec.rls`.
- Produces: Checkbox toggle for RLS in `ModelFormModal`.

- [ ] **Step 1: Cập nhật `ModelFormModal.tsx` thêm checkbox RLS**

Bổ sung state `const [rls, setRls] = useState<boolean>(initialSpec.rls === true);` và UI input checkbox khi `layer !== "staging"`.

- [ ] **Step 2: Build frontend xác minh TypeScript & Next.js**

Run: `npm --prefix frontend run build`
Expected: Compiled successfully with 0 errors.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/components/ui/ModelFormModal.tsx
git commit -m "feat(ui): add RLS toggle option in ModelFormModal"
```

---

### Task 6: E2E Browser Testing & Visual Evidence Gate (MANDATORY GATE)

**Files:**
- Create: `scripts/e2e_verify_rls_ui.mjs`

- [ ] **Step 1: Viết kịch bản Playwright kiểm thử giao diện `scripts/e2e_verify_rls_ui.mjs`**
- [ ] **Step 2: Chạy kiểm thử trình duyệt, chụp ảnh màn hình modal RLS và catalog**
- [ ] **Step 3: Tạo artifact `walkthrough.md` nhúng bằng chứng hình ảnh**
- [ ] **Step 4: Chạy lại toàn bộ 345+ test backend để đảm bảo không lỗi hồi quy**
