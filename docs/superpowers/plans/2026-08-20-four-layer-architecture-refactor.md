# 4-Layer Architecture Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuyển đổi toàn diện hệ thống từ 5 layer cũ sang đúng 4 layer Data Plane (`RAW` $\to$ `STAGING` $\to$ `DWH` $\to$ `MART`), loại bỏ hoàn toàn schema và layer `intermediate`, gom gọn layer dbt thành `staging`, `dwh`, `mart`, và ẩn các schema kỹ thuật `raw_*` nội bộ trên UI.

**Architecture:** Chuẩn hóa Pydantic schema của model dbt về `Literal["staging", "dwh", "mart"]`, cập nhật `dbt_project.yml` và `dbt_compiler.py` tương ứng. Điều chỉnh Catalog schema filtering để lọc bỏ các schema tạm (`raw_staging`, `raw_smoke*`) khỏi cây hiển thị UI, cập nhật toàn bộ components Frontend (dbt page, Model modal, Lineage graph, Schema tree), và migrate các model mẫu trong workspace.

**Tech Stack:** FastAPI, Pydantic v2, dbt Core 1.11, PostgreSQL 18, Next.js 16 / React 19, Tailwind CSS.

## Global Constraints

- Không làm gián đoạn least-privilege role permissions (`dlt_user`, `dbt_user`, `bi_user`).
- Bảo tồn tính backward-compatible khi nạp bundle cũ (tự động normalize `dimensions`/`facts` $\to$ `dwh`, `marts` $\to$ `mart`).
- Mọi thay đổi Frontend bắt buộc phải qua bước E2E Browser Testing chụp ảnh màn hình xác nhận theo quy tắc trong `AGENTS.md`.

---

### Task 1: Database Schemas & Init Script Update

**Files:**
- Modify: `backend/postgres/init/002_schemas.sql:1-28`
- Modify: `backend/platform/app/catalog.py:20-30`
- Test: `backend/platform/tests/test_catalog.py`

**Interfaces:**
- Consumes: PostgreSQL 18 `dwh` database
- Produces: 4 business schemas (`raw`, `staging`, `dwh`, `mart`) + internal dlt schemas (`raw_staging`, `raw_smoke`, `raw_smoke_staging`)

- [ ] **Step 1: Write the failing test for schema list without intermediate**

```python
# In backend/platform/tests/test_catalog_schemas_4layer.py
def test_protected_schemas_excludes_intermediate():
    from app.catalog import PROTECTED_SCHEMAS, HIDDEN_SCHEMAS
    assert "intermediate" not in PROTECTED_SCHEMAS
    assert "raw_staging" in HIDDEN_SCHEMAS
    assert "raw_smoke" in HIDDEN_SCHEMAS
    assert "raw_smoke_staging" in HIDDEN_SCHEMAS
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_catalog_schemas_4layer.py -v`
Expected: FAIL (HIDDEN_SCHEMAS not defined, intermediate in PROTECTED_SCHEMAS)

- [ ] **Step 3: Update 002_schemas.sql and catalog.py**

In `backend/postgres/init/002_schemas.sql`: Remove `CREATE SCHEMA IF NOT EXISTS intermediate AUTHORIZATION dbt_user;`.
In `backend/platform/app/catalog.py`:
```python
PROTECTED_SCHEMAS = {"raw", "raw_staging", "staging", "dwh", "mart"}
HIDDEN_SCHEMAS = {"raw_staging", "raw_smoke", "raw_smoke_staging"}
```
Update `list_schemas()` to filter out `HIDDEN_SCHEMAS` when listing schemas for the catalog tree by default.

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_catalog_schemas_4layer.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/postgres/init/002_schemas.sql backend/platform/app/catalog.py backend/platform/tests/test_catalog_schemas_4layer.py
git commit -m "feat(catalog): remove intermediate schema and add hidden schemas filter"
```

---

### Task 2: Core Bundle Schema & Pydantic Validation Update

**Files:**
- Modify: `backend/platform/app/bundle/schema.py:60-75`
- Modify: `backend/platform/app/bundle/validator.py:10-25,310-330`
- Modify: `backend/platform/app/bundle/model_edit.py:10-30`
- Test: `backend/platform/tests/test_bundle_schema.py`, `backend/platform/tests/test_model_edit.py`

**Interfaces:**
- Consumes: `ModelSpec` input YAML
- Produces: Validated `ModelSpec` with `layer: Literal["staging", "dwh", "mart"]` and auto-coercion for legacy layer names.

- [ ] **Step 1: Write test for layer coercion and validation**

```python
# In backend/platform/tests/test_bundle_schema_4layer.py
from app.bundle.schema import ModelSpec

def test_model_spec_layer_coercion():
    assert ModelSpec(layer="staging").layer == "staging"
    assert ModelSpec(layer="dwh").layer == "dwh"
    assert ModelSpec(layer="mart").layer == "mart"
    # Legacy coercion
    assert ModelSpec(layer="dimensions").layer == "dwh"
    assert ModelSpec(layer="facts").layer == "dwh"
    assert ModelSpec(layer="marts").layer == "mart"
    assert ModelSpec(layer="intermediate").layer == "dwh"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_bundle_schema_4layer.py -v`
Expected: FAIL

- [ ] **Step 3: Implement ModelSpec field validator and update validator constants**

In `backend/platform/app/bundle/schema.py`:
```python
class ModelSpec(BaseModel):
    model_config = ConfigDict(extra="allow")

    layer: Literal["staging", "dwh", "mart"]
    materialized: Literal["view", "table"] = "view"
    sql: str = ""
    sql_file: Optional[str] = None
    tests: dict[str, list] = Field(default_factory=dict)
    tags: list[str] = Field(default_factory=list)
    indexes: list[IndexSpec] = Field(default_factory=list)

    @field_validator("layer", mode="before")
    @classmethod
    def _coerce_legacy_layer(cls, v: Any) -> str:
        if v in ("dimensions", "facts", "intermediate"):
            return "dwh"
        if v == "marts":
            return "mart"
        return str(v)
```
In `backend/platform/app/bundle/validator.py` and `model_edit.py`:
```python
_VALID_LAYERS = {"staging", "dwh", "mart"}
```
Update index validation rule to apply on `dwh` / `mart` (only views or staging cannot have indexes).

- [ ] **Step 4: Run tests to verify they pass**

Run: `pytest backend/platform/tests/test_bundle_schema.py backend/platform/tests/test_bundle_schema_4layer.py backend/platform/tests/test_model_edit.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/bundle/schema.py backend/platform/app/bundle/validator.py backend/platform/app/bundle/model_edit.py backend/platform/tests/test_bundle_schema_4layer.py
git commit -m "feat(bundle): streamline model layers to staging, dwh, mart with legacy coercion"
```

---

### Task 3: dbt Compiler & Manifest Lineage Update

**Files:**
- Modify: `backend/dbt/dbt_project.yml:10-27`
- Modify: `backend/platform/app/compiler/dbt_compiler.py:1-40`
- Modify: `backend/platform/app/compiler/dbt_manifest_lineage.py:1-60`
- Test: `backend/platform/tests/test_compilers.py`, `backend/platform/tests/test_dbt_manifest_lineage.py`

**Interfaces:**
- Consumes: Bundle models with `staging`, `dwh`, `mart`
- Produces: Compiled `models/<layer>/<model>.sql` and `dbt_project.yml` targeting schema `staging`, `dwh`, `mart`.

- [ ] **Step 1: Write test for dbt compile output with 4-layer structure**

```python
# In backend/platform/tests/test_dbt_compiler_4layer.py
from app.bundle.schema import ModelSpec
from app.compiler.dbt_compiler import compile_model_sql, _LAYER_SCHEMA

def test_layer_schema_mapping():
    assert _LAYER_SCHEMA == {
        "staging": "staging",
        "dwh": "dwh",
        "mart": "mart",
    }
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_dbt_compiler_4layer.py -v`
Expected: FAIL

- [ ] **Step 3: Update dbt_project.yml, dbt_compiler.py and dbt_manifest_lineage.py**

In `backend/dbt/dbt_project.yml`:
```yaml
models:
  archetype_dwh:
    staging:
      +schema: staging
      +materialized: view
    dwh:
      +schema: dwh
      +materialized: table
    mart:
      +schema: mart
      +materialized: table
```
In `backend/platform/app/compiler/dbt_compiler.py`:
Update `_LAYER_SCHEMA = {"staging": "staging", "dwh": "dwh", "mart": "mart"}`.
In `backend/platform/app/compiler/dbt_manifest_lineage.py`:
Ensure layers parsed from manifest map model paths `models/staging/...` $\to$ `staging`, `models/dwh/...` $\to$ `dwh`, `models/mart/...` $\to$ `mart`.

- [ ] **Step 4: Run compiler and lineage tests**

Run: `pytest backend/platform/tests/test_compilers.py backend/platform/tests/test_dbt_manifest_lineage.py backend/platform/tests/test_dbt_compiler_4layer.py -v`
Expected: PASS (Update any old test fixture references in `test_compilers.py` and `test_dbt_manifest_lineage.py` that still used `intermediate` or `dimensions`/`facts`).

- [ ] **Step 5: Commit**

```bash
git add backend/dbt/dbt_project.yml backend/platform/app/compiler/dbt_compiler.py backend/platform/app/compiler/dbt_manifest_lineage.py backend/platform/tests/test_dbt_compiler_4layer.py backend/platform/tests/test_compilers.py backend/platform/tests/test_dbt_manifest_lineage.py
git commit -m "feat(dbt): configure dbt project and compilers for staging, dwh, mart layers"
```

---

### Task 4: Frontend UI Updates

**Files:**
- Modify: `frontend/src/components/ui/ModelFormModal.tsx:36`
- Modify: `frontend/src/app/dbt/page.tsx:40-45`
- Modify: `frontend/src/components/LineageGraph.tsx:40-52`
- Modify: `frontend/src/components/postgres/SchemaTree.tsx:28-36`
- Modify: `frontend/src/app/postgres/page.tsx:200-205`
- Test: `npm --prefix frontend run build`

**Interfaces:**
- Consumes: API endpoints for models, lineage, and schemas
- Produces: Clean 4-layer UI with hidden internal schema filtering

- [ ] **Step 1: Update ModelFormModal.tsx**

Change `LAYERS` from `["staging", "intermediate", "dimensions", "facts", "marts"]` to:
```typescript
const LAYERS = ["staging", "dwh", "mart"] as const;
```

- [ ] **Step 2: Update dbt/page.tsx and LineageGraph.tsx**

In `frontend/src/app/dbt/page.tsx`:
```typescript
const ORDERED_LAYERS = ["staging", "dwh", "mart"];
```
In `frontend/src/components/LineageGraph.tsx`:
```typescript
const LAYER_STYLE: Record<string, { border: string; text: string; bg?: string }> = {
  raw: { border: "border-border", text: "text-text-secondary" },
  staging: { border: "border-primary", text: "text-primary" },
  dwh: { border: "border-success", text: "text-success" },
  mart: { border: "border-primary", text: "text-primary" },
  unknown: { border: "border-danger border-dashed", text: "text-danger" },
};
```

- [ ] **Step 3: Update SchemaTree.tsx and postgres/page.tsx**

In `frontend/src/components/postgres/SchemaTree.tsx`:
```typescript
const SCHEMA_LAYER_ORDER: Record<string, number> = {
  raw: 1,
  staging: 2,
  dwh: 3,
  mart: 4,
  public: 99,
};
```
And filter out any schema in `["raw_staging", "raw_smoke", "raw_smoke_staging"]` from rendering in the tree unless explicitly toggled.

- [ ] **Step 4: Build Frontend**

Run: `npm --prefix frontend run build`
Expected: Build success with zero TypeScript errors.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ui/ModelFormModal.tsx frontend/src/app/dbt/page.tsx frontend/src/components/LineageGraph.tsx frontend/src/components/postgres/SchemaTree.tsx frontend/src/app/postgres/page.tsx
git commit -m "feat(ui): update frontend models, lineage, and schema tree for 4-layer architecture"
```

---

### Task 5: Workspace Models, Examples, and AGENTS.md Update

**Files:**
- Modify: `examples/seed_bundle/`
- Modify: `workspace/` current bundle models (e.g. migrate `models/facts/` $\to$ `models/dwh/`, `models/marts/` $\to$ `models/mart/`)
- Modify: `AGENTS.md:25-35`
- Test: Full backend test suite `pytest backend/platform/tests/ -v`

- [ ] **Step 1: Migrate model files in examples and workspace**

Move/rename:
`models/facts/fact_orders_perf.yaml` $\to$ `models/dwh/fact_orders_perf.yaml` (set `layer: dwh`)
`models/marts/mart_customer_orders.yaml` $\to$ `models/mart/mart_customer_orders.yaml` (set `layer: mart`)
Remove any `models/intermediate/` folder.

- [ ] **Step 2: Update AGENTS.md**

Update Architecture section in `AGENTS.md` to reflect:
- 4 layers: `raw` $\to$ `staging` $\to$ `dwh` $\to$ `mart`.
- Schemas: `dwh` database contains `raw`, `staging`, `dwh`, `mart` (plus internal `raw_staging`, `raw_smoke`).

- [ ] **Step 3: Run full backend test suite**

Run: `pytest backend/platform/tests/ -v`
Expected: All 330+ tests pass.

- [ ] **Step 4: Commit**

```bash
git add workspace/ examples/ AGENTS.md backend/platform/tests/
git commit -m "docs & chore: update AGENTS.md and migrate bundle models to 4-layer structure"
```

---

### Task 6: E2E Browser Testing & Visual Verification (MANDATORY GATE)

**Files:**
- Test: Browser Automation / Playwright CDP script

- [ ] **Step 1: Launch browser subagent / run E2E test script to visit `/dbt` and `/postgres`**
- [ ] **Step 2: Capture screenshots of `/dbt` showing 3 layer groups (Staging, DWH, Mart) and `/postgres` showing clean 4 schema tree**
- [ ] **Step 3: Document visual proof in walkthrough artifact**
