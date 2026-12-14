# Declarative Data Platform Implementation Plan (v2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng nền tảng Declarative Data Platform: người dùng khai báo pipeline (sources/models/dag) trong bundle `.zip` (YAML/SQL) hoặc Web UI, chạy `Plan` (validate + diff, sinh `plan_id`) → `Apply` (áp đúng plan đã duyệt: compile thành dlt/dbt/DAG code + ghi version immutable + hot-reload), rollback không cần git — tương thích 100% kiến trúc Phase 1 (CeleryExecutor, roles theo layer, worker image bất biến) và **không phá vỡ pipeline Plan B/C đang chạy** (`daily_elt` giữ nguyên).

**Architecture:** Bundle declarative (kind/metadata/spec) → `Plan` lưu plan artifact (`plan_id` + bundle + diff, kiểu Terraform) → `Apply(plan_id)` compile → ghi `versions/<apply_id>/{bundle/, build/, manifest.json}` (tách source-of-truth khỏi artifact) → **atomic** swap symlink `current` → Airflow pickup qua symlink `backend/airflow/dags/platform → current/build/dags` (KHÔNG đổi `DAGS_FOLDER`, DAG cũ còn nguyên). Secrets KHÔNG bao giờ nằm trong bundle: bundle chỉ reference **connection theo tên**, giá trị thật nằm trong env của worker (Connections Registry). Test Run và DAG chạy thật trên `airflow-worker` qua Airflow REST API v2 — control plane (FastAPI) không bao giờ chạy dlt/dbt (mục 2). Log stream = HTTP polling có offset (không WebSocket — Next.js rewrites không proxy WS, và WS chỉ là lớp bọc quanh polling Airflow REST).

**Tech Stack:** Python 3.11 (FastAPI, pydantic v2, pyyaml, pydantic-settings), **Next.js 16.3.0 + React 19** App Router + TypeScript + `@monaco-editor/react` + `@xyflow/react` + TailwindCSS (proxy `/api` qua **Route Handler catch-all** — không CORS, không `NEXT_PUBLIC_*`), Airflow 3.3.0 REST API v2 + JWT, dlt 1.29.1 (`sql_database` source có sẵn — không codegen reader tay) + dbt 1.11.12 (đã pin), pytest, PostgreSQL 18.

> ⚠️ **Bài học đã kiểm chứng (đừng lặp lại):** `next.config.mjs` → `async rewrites()` **KHÔNG** đọc env lúc runtime. Destination bị serialize cứng vào `.next/routes-manifest.json` lúc `next build` — verify thực tế: build với `PLATFORM_API_URL` không set sinh ra `destination: "http://localhost:8000/api/:path*"`, và đổi env lúc container start không có tác dụng. Đây là **cùng một lỗi** với `NEXT_PUBLIC_*` mà v2 tưởng đã tránh được. Cách đúng: Route Handler `frontend/src/app/api/[...path]/route.ts` đọc `process.env.PLATFORM_API_URL` **mỗi request** rồi forward.

**Nguồn:** Spec `docs/superpowers/specs/2026-08-13-declarative-data-platform-design.md` + kiến trúc `archetype-dw-architecture-phase1.md` (mục 2/6/7/9/10/11) + mô hình bundle `project-as-code` từ `bitex_refactor` (kind/metadata/spec, version immutable, không git) + tham chiếu chuẩn: Terraform (plan artifact → apply-the-plan, state lock), Kubernetes (kind/metadata/spec, declarative sync), Databricks Asset Bundles (secrets by reference), dlt `sql_database` declarative source.

**Thay đổi chính so với v1 (kết quả review):**
- Package `app/` trong `backend/platform/` (không `platform/__init__.py` → không shadow stdlib `platform`; không module top-level tên `apply`/`store`).
- `Plan` sinh `plan_id` + lưu bundle; `Apply` nhận `plan_id` và verify state chưa đổi (hết TOCTOU).
- Version dir tách `bundle/` (source) và `build/` (compiled); export = `bundle/` → roundtrip export→import hoạt động; bỏ `_snapshot_before.zip` (dead code — mọi version đều giữ lại).
- Secrets: Connections Registry theo tên thay cho mask regex heuristic (mask từng làm export mất `host`/`database` → không re-apply được).
- dlt compiler sinh code dùng `dlt.sources.sql_database.sql_table` (ingest thật, `pipeline_name` unique per source) thay stub `_fetch()` trả sample data.
- DAG template đúng Airflow 3: `airflow.sdk.DAG` + `airflow.providers.standard.operators.*` (khớp `backend/airflow/dags/daily_elt.py`; `airflow.operators.bash` đã bị xóa ở Airflow 3).
- KHÔNG đổi `AIRFLOW__CORE__DAGS_FOLDER` (v1 làm `daily_elt` biến mất, tự mâu thuẫn với e2e) — dùng symlink `backend/airflow/dags/platform` + tune `min_file_process_interval`.
- Compiled dbt project kèm macro `generate_schema_name` (khớp repo — nếu thiếu, schema ra `public_staging`... lệch hoàn toàn Plan B) + `sources.yml` cho schema `raw`, profile `archetype` dùng lại profiles trên worker.
- Atomic symlink swap (temp + `os.replace`), file lock cho apply/history, guard DAG run đang chạy trước khi activate, retention GC version.
- Route API không còn prefix đôi (`/api/api/...`); Settings không fail-fast lúc import (validate lúc gọi Airflow); env đúng tên (`PLATFORM_WORKSPACE_DIR`, v1 bị `PLATFORM_PLATFORM_...`).
- Test độc lập per-test bằng fixture `tmp_path` (v1 order-dependent, `test_apply_then_rollback` crash KeyError vì noop).
- Lineage graph dựng từ `ref()`/`source()` thật (v1 nối tuần tự giả).
- Thêm Task 13: seed bundle migration từ repo hiện tại + parity e2e.

---

## Global Constraints

- **Executor bắt buộc `CeleryExecutor`** (mục 2): task nặng (dlt/dbt) chạy ở `airflow-worker`. FastAPI backend CHỈ điều phối qua Airflow REST API v2 — **không subprocess dlt/dbt trong control plane**.
- **Worker image bất biến** (mục 6): compiled code nằm trong workspace volume để hot-reload; runtime deps (dlt 1.29.1 + `dlt[sql_database]`, dbt-core 1.11.12, dbt-postgres 1.11.0, driver `pymssql`/`pymysql`) pin trong worker image — đổi dependency = rebuild worker image qua CI (mục 7), không đụng postgres/redis/control plane.
- **Plan/Apply KHÔNG dùng git** (theo bitex_refactor): mỗi apply 1 version immutable; rollback = activate version cũ. Git chỉ dùng commit code platform (AGENTS.md).
- **Apply chỉ áp plan đã duyệt** (Terraform-style): `/api/apply` nhận `plan_id`, verify bundle hash + base version; workspace đổi giữa chừng → 409 stale plan.
- **Secrets KHÔNG nằm trong bundle**: bundle reference `connection: <tên>`; giá trị thật là env `PLATFORM_CONN_<TÊN>` trên worker (mục 9, 11). Control plane chỉ biết danh sách tên. Export không cần mask vì không có gì để mask (vẫn có 1 lớp mask defense-in-depth cho key `password|secret|token`).
- **Roles theo layer** (mục 9): dlt ghi raw bằng `dlt_user` (env `DESTINATION__POSTGRES__CREDENTIALS__*` đã có sẵn trong compose), dbt bằng `dbt_user` (profiles `/opt/dbt` trên worker), `bi_user` read-only mart.
- **DAG giữ sơ đồ mục 10**: mỗi pipeline compile ra 1 DAG `daily_elt_{pipeline}` với `dlt_*` → `dbt_build` → `dbt_test` → `refresh_notify`. KHÔNG tách model dbt thành task Airflow.
- **Không phá pipeline hiện có**: `DAGS_FOLDER` giữ `/opt/airflow/dags`; `daily_elt` (Plan B/C) và `scripts/e2e_elt.sh` phải green đến hết plan.
- **Schema đích dlt = `raw`** trong DB `dwh`; dbt materialization: staging/intermediate=view, dim/fact/mart=table; schema qua macro `generate_schema_name` (không prefix) — khớp `backend/dbt/dbt_project.yml` hiện có.
- **Bundle format chuẩn** (bitex_refactor/K8s): mỗi YAML có `kind`/`version`/`metadata`/`spec`; `system.yaml` là manifest; chấp nhận zip có 1 folder gốc bao ngoài (tự normalize).
- **Codegen an toàn** (bổ sung sau review Task 4): mọi chuỗi từ spec khi nội suy vào code Python sinh ra phải escape bằng `!r`/`json.dumps`; mọi tên trở thành identifier/module/path (`metadata.name`, `metadata.pipeline`, `dag.dlt_sources[*]`) phải khớp `^[a-z_][a-z0-9_]*$` — chặn cả SyntaxError do tên kebab-case lẫn path traversal (`../`) và RCE qua giá trị spec.
- **Ràng buộc ngữ nghĩa dlt/dbt** (bổ sung sau review Task 4): `write_disposition: merge` bắt buộc có `primary_key` (thiếu thì dlt âm thầm fallback sang append → nhân bản dữ liệu); `materialized` chỉ ghi vào model config khi user khai tường minh (ghi luôn sẽ đè `+materialized: table` của layer → fact/mart thành view); `compile_workspace` phải raise khi 2 resource sinh ra cùng một output path; `dlt_source` có `dest_table` tùy chọn (mặc định `table`) và 2 source không được trỏ cùng destination table — hỗ trợ ca 15 legal entity Navision trùng tên bảng.
- **Web UI test (AGENTS.md)**: mọi kiểm thử UI dùng Chrome DevTools Protocol mô phỏng người dùng thật + screenshot bằng chứng.
- **Ngôn ngữ**: trả lời/code comment tiếng Việt; tên hàm/model/table tiếng Anh `snake_case`.

---

### Task 1: Scaffold `backend/platform/app` + Settings + bundle schema + validator

**Files:**
- Create: `backend/platform/requirements.txt`
- Create: `backend/platform/app/__init__.py`, `backend/platform/app/config.py`
- Create: `backend/platform/app/bundle/__init__.py`, `backend/platform/app/bundle/schema.py`, `backend/platform/app/bundle/validator.py`
- Create: `backend/platform/tests/conftest.py`
- Test: `backend/platform/tests/test_bundle_schema.py`

**Interfaces:**
- Consumes: không (nền tảng độc lập).
- Produces: `app.config.get_settings()` (đọc env mỗi lần gọi — testable, KHÔNG fail-fast lúc import); `app.bundle.schema` — `ResourceDoc`, `WorkspaceDoc.load_from_entries` (normalize root folder), `SourceSpec`/`ModelSpec`/`DagSpec`; `app.bundle.validator.validate_workspace(ws, known_connections)`. Mọi task sau tiêu thụ.

> ⚠️ KHÔNG tạo `platform/__init__.py`: package tên `platform` shadow stdlib module `platform` (requests/urllib3/pytest đều import) — chạy pytest từ repo root sẽ vỡ khó hiểu. `backend/platform/` chỉ là thư mục chứa; package Python là `app`. Mọi lệnh test/chạy đều `cd backend/platform` trước.

- [ ] **Step 1: Scaffold + venv + pin deps**

```bash
mkdir -p backend/platform/app/bundle backend/platform/app/compiler backend/platform/tests
python3 -m venv backend/platform/.venv
source backend/platform/.venv/bin/activate

cat > backend/platform/requirements.txt <<'EOF'
fastapi==0.115.*
uvicorn[standard]==0.30.*
pydantic==2.9.*
pydantic-settings==2.5.*
pyyaml==6.0.2
pytest==8.3.*
httpx==0.27.*
python-multipart==0.0.9
requests==2.32.*
EOF

pip install -r backend/platform/requirements.txt
touch backend/platform/app/__init__.py backend/platform/app/bundle/__init__.py
```

- [ ] **Step 2: Viết `backend/platform/tests/conftest.py`** — workspace tạm sạch cho TỪNG test (loại bỏ order-dependence)

```python
"""Fixtures chung: mỗi test 1 workspace tạm — không test nào phụ thuộc test khác."""
import pytest


@pytest.fixture(autouse=True)
def isolated_workspace(tmp_path, monkeypatch):
    monkeypatch.setenv("PLATFORM_WORKSPACE_DIR", str(tmp_path / "ws"))
    # danh sách connection hợp lệ cho validator/compiler trong test
    monkeypatch.setenv("PLATFORM_CONNECTION_NAMES", "navision_prod,mysql_orders")
    yield
```

> Hoạt động được vì `config`/`store` đọc env **mỗi lần gọi** (không hằng số module-level như v1 — nguyên nhân test v1 cross-contaminate và crash `KeyError: apply_id`).

- [ ] **Step 3: Viết test fail trước** — `backend/platform/tests/test_bundle_schema.py`

```python
import yaml
from app.bundle.schema import parse_doc, ResourceDoc, WorkspaceDoc
from app.bundle.validator import validate_workspace


def _entries(prefix=""):
    return {
        f"{prefix}system.yaml": yaml.safe_dump({
            "kind": "system", "version": 1,
            "metadata": {"name": "ws"}, "spec": {}}).encode(),
        f"{prefix}pipelines/sales/sources/orders.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "orders", "pipeline": "sales"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": "orders", "primary_key": "id",
                     "incremental_key": "updated_at",
                     "write_disposition": "merge"}}).encode(),
    }


def test_parse_source_doc():
    raw = yaml.safe_load(_entries()["pipelines/sales/sources/orders.yaml"])
    doc = parse_doc(raw)
    assert isinstance(doc, ResourceDoc)
    assert doc.kind == "dlt_source"
    assert doc.metadata.name == "orders"


def test_load_normalizes_root_folder():
    # người dùng zip cả folder (my_ws/system.yaml) — phổ biến nhất khi zip bằng tay
    ws = WorkspaceDoc.load_from_entries(_entries(prefix="my_ws/"))
    assert ws.system is not None
    assert len(ws.resources) == 1
    assert ws.resources[0].path == "pipelines/sales/sources/orders.yaml"


def test_validate_rejects_unknown_kind_and_missing_connection():
    ws = WorkspaceDoc.load_from_entries({
        "system.yaml": _entries()["system.yaml"],
        "x.yaml": yaml.safe_dump({"kind": "dlt_source", "version": 1,
            "metadata": {"name": "b", "pipeline": "p"},
            "spec": {"source_type": "mysql", "connection": "unknown_conn",
                     "table": "t"}}).encode(),
    })
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert any("unknown_conn" in e for e in errors)


def test_validate_duplicate_per_kind_only():
    # cùng name khác kind là hợp lệ (diff key = kind:name)
    e = _entries()
    e["pipelines/sales/dag.yaml"] = yaml.safe_dump({
        "kind": "dag", "version": 1,
        "metadata": {"name": "orders", "pipeline": "sales"},
        "spec": {"dlt_sources": ["orders"]}}).encode()
    ws = WorkspaceDoc.load_from_entries(e)
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert errors == []


def test_workspace_missing_system_yaml_is_error():
    ws = WorkspaceDoc.load_from_entries({
        "foo.yaml": _entries()["pipelines/sales/sources/orders.yaml"]})
    errors = validate_workspace(ws, known_connections={"mysql_orders"})
    assert any("system.yaml" in e for e in errors)
```

- [ ] **Step 4: Chạy, verify FAIL**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/test_bundle_schema.py -v
# expected: FAIL (module app.bundle.schema chưa tồn tại)
```

- [ ] **Step 5: Viết `backend/platform/app/config.py`**

```python
"""Cấu hình platform — đọc env MỖI LẦN GỌI, không fail-fast lúc import.

Vì sao không validate credential lúc import (khác v1): /api/plan, /api/apply
không cần Airflow — bắt buộc creds lúc import khiến mọi test/endpoint phải set
env giả và code rải lazy-import workaround. Creds chỉ được require tại
airflow_client (nơi thật sự dùng) qua require_airflow_creds()."""
from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="PLATFORM_")

    # env: PLATFORM_WORKSPACE_DIR (v1 đặt field platform_workspace_dir
    # -> pydantic-settings đọc PLATFORM_PLATFORM_WORKSPACE_DIR — sai tên)
    workspace_dir: str = "/opt/platform/workspace"
    # BASE của api-server Airflow 3 — client tự nối /auth/token và /api/v2
    airflow_api_url: str = "http://airflow-api-server:8080"
    airflow_username: str | None = None
    airflow_password: str | None = None
    # token bảo vệ platform API (header X-API-Token); None = dev mode (log warning)
    api_token: str | None = None
    # danh sách tên connection hợp lệ, phẩy ngăn cách: "navision_prod,mysql_orders"
    connection_names: str = ""

    def known_connections(self) -> set[str]:
        return {c.strip() for c in self.connection_names.split(",") if c.strip()}


def get_settings() -> Settings:
    """Đọc env mỗi lần gọi (rẻ) — test monkeypatch env là ăn ngay, không cache."""
    return Settings()


def require_airflow_creds(settings: Settings) -> tuple[str, str]:
    """Fail rõ ràng TẠI NƠI DÙNG (mục 11: không default admin/admin)."""
    if not settings.airflow_username or not settings.airflow_password:
        raise RuntimeError(
            "PLATFORM_AIRFLOW_USERNAME / PLATFORM_AIRFLOW_PASSWORD bắt buộc khi gọi "
            "Airflow REST — không có default. Set qua env khi chạy.")
    return settings.airflow_username, settings.airflow_password
```

- [ ] **Step 6: Viết `backend/platform/app/bundle/schema.py`**

```python
"""Bundle schema — kind/version/metadata/spec (theo bitex_refactor / K8s-style)."""
from __future__ import annotations

from typing import Any, Literal, Optional

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError


class DocMetadata(BaseModel):
    name: str
    pipeline: Optional[str] = None
    description: Optional[str] = None


class SourceSpec(BaseModel):
    # extra="allow": key thừa không làm fail; secrets KHÔNG được phép trong bundle
    # (connection reference theo tên — Task 3), validator sẽ warning nếu thấy key nhạy cảm
    model_config = ConfigDict(extra="allow")

    source_type: Literal["navision", "mysql", "postgres", "sql"]
    connection: str                      # tên connection trong registry (Task 3)
    table: str
    source_schema: Optional[str] = None  # schema/owner phía nguồn (vd dbo cho Navision)
    primary_key: Optional[str] = None
    incremental_key: Optional[str] = None
    write_disposition: Literal["append", "replace", "merge"] = "merge"
    chunk_size: int = 10000


class ModelSpec(BaseModel):
    model_config = ConfigDict(extra="allow")

    layer: Literal["staging", "intermediate", "dimensions", "facts", "marts"]
    materialized: Literal["view", "table"] = "view"
    sql: str = ""
    sql_file: Optional[str] = None       # thay cho sql inline — path tương đối trong bundle
    tests: dict[str, list] = Field(default_factory=dict)


class DagSpec(BaseModel):
    model_config = ConfigDict(extra="allow")

    dag_id: Optional[str] = None         # mặc định daily_elt_{pipeline}
    schedule: str = "@daily"
    catchup: bool = False
    dlt_sources: list[str] = Field(default_factory=list)  # metadata.name của dlt_source
    notify_command: str = "echo 'refresh ok'"


class SystemSpec(BaseModel):
    model_config = ConfigDict(extra="allow")


class ResourceDoc(BaseModel):
    kind: Literal["dlt_source", "dbt_model", "dag", "system"]
    version: int = 1
    metadata: DocMetadata
    spec: Any = Field(default_factory=dict)   # dict thô để diff hash; compiler parse typed
    path: str = ""


def parse_doc(raw: dict) -> Optional[ResourceDoc]:
    """Parse dict YAML -> ResourceDoc; None nếu không hợp lệ (validator báo lỗi theo path)."""
    try:
        return ResourceDoc(**raw)
    except ValidationError:
        return None


def _strip_root_prefix(entries: dict[str, bytes]) -> dict[str, bytes]:
    """Nếu zip bọc 1 folder gốc (my_ws/system.yaml) — strip prefix chung.

    Điều kiện: system.yaml không ở root nhưng mọi entry cùng chung 1 folder đầu."""
    if any(p in ("system.yaml", "system.yml") for p in entries):
        return entries
    roots = {p.split("/", 1)[0] for p in entries if "/" in p}
    if len(roots) == 1 and all("/" in p for p in entries):
        root = roots.pop() + "/"
        return {p[len(root):]: c for p, c in entries.items()}
    return entries


class WorkspaceDoc(BaseModel):
    system: Optional[SystemSpec] = None
    resources: list[ResourceDoc] = Field(default_factory=list)
    parse_errors: list[str] = Field(default_factory=list)

    @classmethod
    def load_from_entries(cls, entries: dict[str, bytes]) -> "WorkspaceDoc":
        entries = _strip_root_prefix(entries)
        system = None
        resources: list[ResourceDoc] = []
        parse_errors: list[str] = []
        for path, content in entries.items():
            if path.startswith(("__MACOSX/", ".")) or "/." in path:
                continue
            if not path.endswith((".yaml", ".yml")):
                continue
            try:
                raw = yaml.safe_load(content.decode("utf-8"))
            except (yaml.YAMLError, UnicodeDecodeError) as e:
                parse_errors.append(f"{path}: YAML không hợp lệ ({e.__class__.__name__})")
                continue
            if not isinstance(raw, dict):
                continue
            if path in ("system.yaml", "system.yml"):
                try:
                    system = SystemSpec(**raw.get("spec", {}) or {})
                except ValidationError:
                    parse_errors.append("system.yaml: spec không hợp lệ")
                continue
            doc = parse_doc(raw)
            if doc is None:
                parse_errors.append(f"{path}: sai schema kind/version/metadata/spec")
                continue
            doc.path = path
            resources.append(doc)
        return cls(system=system, resources=resources, parse_errors=parse_errors)
```

- [ ] **Step 7: Viết `backend/platform/app/bundle/validator.py`**

```python
"""Validator — chạy ở bước Plan: lỗi semantic, không thực thi gì."""
from __future__ import annotations

import re

from .schema import WorkspaceDoc

# defense-in-depth: bundle KHÔNG được chứa secret thật (Task 3 — connection theo tên)
_SECRET_KEY = re.compile(r"(?i)\b(password|passwd|secret|token|api_key|private_key)\b")

_VALID_LAYERS = {"staging", "intermediate", "dimensions", "facts", "marts"}


def validate_workspace(ws: WorkspaceDoc, known_connections: set[str] | None = None) -> list[str]:
    """Trả danh sách lỗi semantic (không raise). Rỗng = bundle hợp lệ."""
    errors = list(ws.parse_errors)
    if ws.system is None:
        errors.append("system.yaml missing or invalid")

    # duplicate theo (kind, name) — cùng name khác kind là hợp lệ (diff key = kind:name)
    seen: set[tuple[str, str]] = set()
    for r in ws.resources:
        key = (r.kind, r.metadata.name)
        if key in seen:
            errors.append(f"{r.path}: duplicate {r.kind} name '{r.metadata.name}'")
        seen.add(key)

    source_names = {r.metadata.name for r in ws.resources if r.kind == "dlt_source"}
    for r in ws.resources:
        spec = r.spec if isinstance(r.spec, dict) else {}
        if r.kind == "dlt_source":
            if not spec.get("table"):
                errors.append(f"{r.path}: dlt_source missing table")
            conn = spec.get("connection")
            if not conn:
                errors.append(f"{r.path}: dlt_source missing connection (reference theo tên — secrets không vào bundle)")
            elif known_connections is not None and conn not in known_connections:
                errors.append(f"{r.path}: connection 'unknown' — '{conn}' không có trong registry")
            for k in spec:
                if _SECRET_KEY.search(str(k)):
                    errors.append(f"{r.path}: key nhạy cảm '{k}' trong bundle — dùng connection reference (Task 3)")
        elif r.kind == "dbt_model":
            if spec.get("layer") not in _VALID_LAYERS:
                errors.append(f"{r.path}: dbt_model layer không hợp lệ: {spec.get('layer')}")
        elif r.kind == "dag":
            for s in spec.get("dlt_sources", []):
                if s not in source_names:
                    errors.append(f"{r.path}: dag tham chiếu dlt_source '{s}' không tồn tại")
    return errors
```

> Connectivity check (spec §4 Plan stage 2 — ping DB nguồn) giữ là TODO(POC) có chủ đích: control plane không giữ credential nguồn (mục 9), check này sẽ là 1 task Airflow riêng khi cần.

- [ ] **Step 8: Chạy test, verify PASS**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/test_bundle_schema.py -v
# expected: 5 passed
```

- [ ] **Step 9: Commit**

```bash
git add backend/platform/
git commit -m "feat(platform): app package + settings + bundle schema/validator"
```

---

### Task 2: Zip I/O + diff engine + plan store (Plan artifact — kiểu Terraform)

**Files:**
- Create: `backend/platform/app/bundle/zipper.py`
- Create: `backend/platform/app/bundle/diff.py`
- Create: `backend/platform/app/plan_store.py`
- Test: `backend/platform/tests/test_zipper_diff.py`, `backend/platform/tests/test_plan_store.py`

**Interfaces:**
- Consumes: `ResourceDoc`, `WorkspaceDoc` (Task 1).
- Produces:
  - `zipper.zip_entries(files: dict[str, str | bytes]) -> bytes`, `zipper.unzip_entries(data: bytes) -> dict[str, bytes]`.
  - `diff.plan_diff(zip_docs, cur_docs) -> {"summary", "details"}` — actions `INSERT/UPDATE/NO-CHANGE/ORPHAN` (`ORPHAN` = có trong workspace, không còn trong bundle; mode `insert_update` Phase 1 KHÔNG xóa — hoãn `declarative_sync` như `kubectl apply --prune` là opt-in).
  - `plan_store.save_plan(zip_bytes, plan, base_apply_id) -> plan_id`; `plan_store.load_plan(plan_id) -> {plan, zip_bytes, base_apply_id}` — **Apply chỉ áp plan đã lưu**, hết cảnh review một đằng apply một nẻo (TOCTOU).
- Task 5 (apply engine) và Task 6 (API) tiêu thụ.

- [ ] **Step 1: Viết test fail trước** — `backend/platform/tests/test_zipper_diff.py`

```python
from app.bundle.zipper import zip_entries, unzip_entries
from app.bundle.diff import plan_diff, canonical_hash
from app.bundle.schema import ResourceDoc


def _doc(name, table="orders", kind="dlt_source"):
    return ResourceDoc(kind=kind, version=1,
                       metadata={"name": name, "pipeline": "p"},
                       spec={"table": table}, path=f"pipelines/p/{name}.yaml")


def test_zip_roundtrip():
    data = zip_entries({"a.yaml": "kind: x", "b.bin": b"\x00\x01"})
    out = unzip_entries(data)
    assert out["a.yaml"] == b"kind: x"
    assert out["b.bin"] == b"\x00\x01"


def test_canonical_hash_ignores_path():
    a, b = _doc("orders"), _doc("orders")
    b.path = "khac/duong/dan.yaml"
    assert canonical_hash(a) == canonical_hash(b)


def test_plan_diff_insert_update_orphan():
    zip_docs = [_doc("orders", "orders_v2"), _doc("customers")]
    cur_docs = [_doc("orders", "orders"), _doc("legacy")]
    out = plan_diff(zip_docs, cur_docs)
    actions = {d["name"]: d["action"] for d in out["details"]}
    assert actions["orders"] == "UPDATE"
    assert actions["customers"] == "INSERT"
    assert actions["legacy"] == "ORPHAN"    # không xóa ở mode insert_update
    assert out["summary"] == {"insert": 1, "update": 1, "unchanged": 0, "orphan": 1}
```

— `backend/platform/tests/test_plan_store.py`

```python
from app.plan_store import save_plan, load_plan


def test_plan_roundtrip_and_hash():
    plan = {"summary": {"insert": 1}, "details": []}
    plan_id = save_plan(b"zipbytes", plan, base_apply_id=None)
    assert plan_id.startswith("plan_")
    loaded = load_plan(plan_id)
    assert loaded["zip_bytes"] == b"zipbytes"
    assert loaded["plan"]["summary"]["insert"] == 1
    assert loaded["base_apply_id"] is None


def test_load_unknown_plan_returns_none():
    assert load_plan("plan_khong_ton_tai") is None
```

- [ ] **Step 2: Chạy, verify FAIL**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/test_zipper_diff.py tests/test_plan_store.py -v
```

- [ ] **Step 3: Viết `backend/platform/app/bundle/zipper.py`**

```python
"""Zip I/O cho workspace bundle."""
from __future__ import annotations

import io
import zipfile


def zip_entries(files: dict[str, str | bytes]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for path, content in files.items():
            zf.writestr(path, content)
    return buffer.getvalue()


def unzip_entries(data: bytes) -> dict[str, bytes]:
    out: dict[str, bytes] = {}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for name in z.namelist():
            if name.endswith("/"):
                continue
            out[name] = z.read(name)
    return out
```

- [ ] **Step 4: Viết `backend/platform/app/bundle/diff.py`**

```python
"""Diff engine (Plan) — so hash canonical giữa bundle zip và workspace hiện tại."""
from __future__ import annotations

import hashlib
import json
from typing import Any

from .schema import ResourceDoc


def canonical_hash(doc: ResourceDoc) -> str:
    """Hash nội dung khai báo — KHÔNG gồm path (đổi chỗ file không phải thay đổi)."""
    raw = {"kind": doc.kind, "version": doc.version,
           "metadata": doc.metadata.model_dump(), "spec": doc.spec}
    canonical = json.dumps(raw, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def plan_diff(zip_docs: list[ResourceDoc], cur_docs: list[ResourceDoc]) -> dict[str, Any]:
    zip_map = {f"{d.kind}:{d.metadata.name}": canonical_hash(d) for d in zip_docs}
    cur_map = {f"{d.kind}:{d.metadata.name}": canonical_hash(d) for d in cur_docs}
    details = []
    for key in sorted(set(zip_map) | set(cur_map)):
        hz, hc = zip_map.get(key), cur_map.get(key)
        kind, name = key.split(":", 1)
        if hz and not hc:
            action, reason = "INSERT", "New resource in bundle"
        elif hz and hc and hz != hc:
            action, reason = "UPDATE", "Modified specification"
        elif hz and hc:
            action, reason = "NO-CHANGE", "Identical specification"
        else:
            action, reason = "ORPHAN", "In workspace but not in bundle (declarative_sync would delete)"
        details.append({"kind": kind, "name": name, "action": action, "reason": reason})
    summary = {
        "insert": sum(1 for d in details if d["action"] == "INSERT"),
        "update": sum(1 for d in details if d["action"] == "UPDATE"),
        "unchanged": sum(1 for d in details if d["action"] == "NO-CHANGE"),
        "orphan": sum(1 for d in details if d["action"] == "ORPHAN"),
    }
    return {"summary": summary, "details": details}
```

- [ ] **Step 5: Viết `backend/platform/app/plan_store.py`**

```python
"""Plan artifact store (Terraform-style): Plan lưu bundle + diff, Apply chỉ áp plan_id.

Layout: {workspace}/plans/<plan_id>/{bundle.zip, plan.json}. GC giữ 20 plan gần nhất."""
from __future__ import annotations

import datetime
import hashlib
import json
import uuid
from pathlib import Path

from .config import get_settings


def plans_dir() -> Path:
    return Path(get_settings().workspace_dir) / "plans"


def save_plan(zip_bytes: bytes, plan: dict, base_apply_id: str | None) -> str:
    ts = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d_%H%M%S")
    plan_id = f"plan_{ts}_{uuid.uuid4().hex[:6]}"
    pdir = plans_dir() / plan_id
    pdir.mkdir(parents=True, exist_ok=True)
    (pdir / "bundle.zip").write_bytes(zip_bytes)
    (pdir / "plan.json").write_text(json.dumps({
        "plan_id": plan_id,
        "created_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "bundle_sha256": hashlib.sha256(zip_bytes).hexdigest(),
        "base_apply_id": base_apply_id,   # version active lúc plan — apply verify chưa đổi
        "plan": plan,
    }, indent=2, ensure_ascii=False))
    _gc(keep=20)
    return plan_id


def load_plan(plan_id: str) -> dict | None:
    pdir = plans_dir() / plan_id
    if not (pdir / "plan.json").exists():
        return None
    meta = json.loads((pdir / "plan.json").read_text())
    zip_bytes = (pdir / "bundle.zip").read_bytes()
    if hashlib.sha256(zip_bytes).hexdigest() != meta["bundle_sha256"]:
        return None   # artifact bị sửa tay — coi như không hợp lệ
    return {"plan": meta["plan"], "zip_bytes": zip_bytes,
            "base_apply_id": meta["base_apply_id"], "created_at": meta["created_at"]}


def _gc(keep: int) -> None:
    dirs = sorted((p for p in plans_dir().iterdir() if p.is_dir()), key=lambda p: p.name)
    for old in dirs[:-keep]:
        for f in old.rglob("*"):
            f.unlink()
        old.rmdir()
```

- [ ] **Step 6: Chạy test, verify PASS**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/test_zipper_diff.py tests/test_plan_store.py -v
# expected: 5 passed
```

- [ ] **Step 7: Commit**

```bash
git add backend/platform/app/bundle/zipper.py backend/platform/app/bundle/diff.py backend/platform/app/plan_store.py backend/platform/tests/
git commit -m "feat(platform): zip io + canonical diff + plan artifact store"
```

---

### Task 3: Connections Registry — secrets ngoài bundle (thay mask heuristic v1)

**Files:**
- Create: `backend/platform/app/connections.py`
- Test: `backend/platform/tests/test_connections.py`

**Interfaces:**
- Consumes: `get_settings().known_connections()` (Task 1).
- Produces: `list_connection_names() -> list[str]`, `env_var_for(name) -> str` (`PLATFORM_CONN_<NAME>`). Validator (Task 1) + compiler (Task 4) + API (Task 6) tiêu thụ.

> **Vì sao bỏ mask regex v1 (theo K8s Secret / Databricks Asset Bundles / Airflow Connections):** v1 mask cả `host`/`database`/`username` khi export → bundle export **không import lại được** (mất connection info), tự phá roundtrip mà spec yêu cầu. Chuẩn: secrets không bao giờ vào bundle — bundle ghi `connection: navision_prod`; giá trị thật là env `PLATFORM_CONN_NAVISION_PROD` (SQLAlchemy URL) **chỉ tồn tại trên worker** (mục 2/9). Control plane chỉ biết danh sách TÊN (env `PLATFORM_CONNECTION_NAMES`) để validate — không giữ secret nào.

- [ ] **Step 1: Viết test fail trước** — `backend/platform/tests/test_connections.py`

```python
from app.connections import list_connection_names, env_var_for


def test_names_from_env():
    # conftest set PLATFORM_CONNECTION_NAMES=navision_prod,mysql_orders
    assert set(list_connection_names()) == {"navision_prod", "mysql_orders"}


def test_env_var_for():
    assert env_var_for("navision_prod") == "PLATFORM_CONN_NAVISION_PROD"
```

- [ ] **Step 2: Verify FAIL, rồi viết `backend/platform/app/connections.py`**

```python
"""Connections Registry — bundle reference connection theo TÊN, secrets ở env worker.

Control plane: biết tên (PLATFORM_CONNECTION_NAMES) để validate + hiển thị UI.
Worker: giữ giá trị thật PLATFORM_CONN_<NAME> = SQLAlchemy URL nguồn
(vd mssql+pymssql://user:pass@navision-host/db). Đích raw luôn qua
DESTINATION__POSTGRES__CREDENTIALS__* (dlt_user) đã có sẵn trong compose."""
from __future__ import annotations

from .config import get_settings


def list_connection_names() -> list[str]:
    return sorted(get_settings().known_connections())


def env_var_for(name: str) -> str:
    return f"PLATFORM_CONN_{name.upper()}"
```

- [ ] **Step 3: Test PASS + commit**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/test_connections.py -v
git add backend/platform/app/connections.py backend/platform/tests/test_connections.py
git commit -m "feat(platform): connections registry (secrets by reference, ngoai bundle)"
```

---

### Task 4: Compiler — dlt (`sql_database` thật) / dbt (kèm macro + sources.yml) / DAG (Airflow 3 imports)

**Files:**
- Create: `backend/platform/app/compiler/__init__.py`
- Create: `backend/platform/app/compiler/dlt_compiler.py`
- Create: `backend/platform/app/compiler/dbt_compiler.py`
- Create: `backend/platform/app/compiler/dag_compiler.py`
- Test: `backend/platform/tests/test_compilers.py`

**Interfaces:**
- Consumes: `SourceSpec`, `ModelSpec`, `DagSpec` (Task 1), `env_var_for` (Task 3).
- Produces: compiler pure functions; `compile_workspace(ws) -> dict[str, str]` — dict `{path: content}` **tương đối với `build/`** (`dags/`, `sources/`, `dbt/`). Task 5 ghi ra đĩa.
- Điểm chốt so với v1:
  - dlt: sinh code dùng `dlt.sources.sql_database.sql_table` (dlt vốn đã declarative — không codegen reader stub trả sample data); `pipeline_name` **unique per source** (v1 dùng chung `archetype_phase1` → dlt state đụng nhau khi 2 task song song trên cùng worker).
  - DAG: `from airflow.sdk import DAG` + `airflow.providers.standard.operators.*` (khớp `backend/airflow/dags/daily_elt.py`; **`airflow.operators.bash` đã bị xóa ở Airflow 3** — template v1 sẽ ImportError ngay khi dag-processor scan), `start_date` tz-aware.
  - dbt: project compiled kèm macro `generate_schema_name` (copy y hệt `backend/dbt/macros/generate_schema_name.sql` — thiếu nó schema sẽ bị prefix `<target>_staging`, lệch hoàn toàn Plan B) + `sources.yml` schema `raw` + `profile: archetype` (dùng lại profiles `/opt/dbt` trên worker, không sinh profiles mới).

- [ ] **Step 1: Viết test fail trước** — `backend/platform/tests/test_compilers.py`

```python
from app.compiler.dlt_compiler import compile_dlt_source
from app.compiler.dbt_compiler import compile_dbt_model
from app.compiler.dag_compiler import compile_dag
from app.compiler import compile_workspace
from app.bundle.schema import SourceSpec, ModelSpec, DagSpec, WorkspaceDoc, ResourceDoc


def _source_spec(**kw):
    base = dict(source_type="mysql", connection="mysql_orders", table="orders",
                primary_key="id", incremental_key="updated_at", write_disposition="merge")
    base.update(kw)
    return SourceSpec(**base)


def test_compile_dlt_source_uses_sql_database_and_unique_pipeline():
    code = compile_dlt_source(_source_spec(), name="orders", pipeline="sales")
    assert "sql_table" in code                      # dlt declarative source, không stub _fetch
    assert 'dataset_name="raw"' in code
    assert 'pipeline_name="sales__orders"' in code  # unique per source — không đụng dlt state
    assert "PLATFORM_CONN_MYSQL_ORDERS" in code     # credential qua env, không hardcode
    assert "password" not in code.lower()


def test_compile_dbt_model_layer_schema_tests():
    sql, schema_yml = compile_dbt_model(
        ModelSpec(layer="staging", materialized="view", sql="select 1 as id",
                  tests={"id": ["not_null", "unique"]}), "stg_orders")
    assert sql.strip().startswith("select 1")
    assert "version: 2" in schema_yml and "not_null" in schema_yml


def test_compile_dag_airflow3_imports_and_shape():
    spec = DagSpec(schedule="@daily", dlt_sources=["navision", "mysql"])
    code = compile_dag(spec, "sales")
    assert "daily_elt_sales" in code
    assert "from airflow.sdk import DAG" in code
    assert "airflow.providers.standard.operators" in code   # KHÔNG airflow.operators.* (Airflow 3 đã xóa)
    assert "dlt_navision" in code and "dlt_mysql" in code
    assert "dbt_build" in code and "dbt_test" in code and "refresh_notify" in code
    assert "timezone.utc" in code                           # start_date tz-aware như daily_elt.py


def test_compile_workspace_paths_and_dbt_scaffold():
    ws = WorkspaceDoc(resources=[
        ResourceDoc(kind="dlt_source", metadata={"name": "orders", "pipeline": "sales"},
                    spec={"source_type": "mysql", "connection": "mysql_orders", "table": "orders"}),
        ResourceDoc(kind="dbt_model", metadata={"name": "stg_orders", "pipeline": "sales"},
                    spec={"layer": "staging", "sql": "select 1"}),
        ResourceDoc(kind="dag", metadata={"name": "daily", "pipeline": "sales"},
                    spec={"dlt_sources": ["orders"]}),
    ])
    out = compile_workspace(ws)
    assert "dags/daily_elt_sales.py" in out
    assert "sources/sales/orders.py" in out            # namespace sources/ — không shadow package dlt
    assert "dbt/models/staging/stg_orders.sql" in out
    assert "dbt/models/staging/stg_orders.yml" in out
    assert "dbt/models/staging/sources.yml" in out     # source raw cho dbt ref
    assert "backend/dbt/macros/generate_schema_name.sql" in out  # thiếu macro nay -> schema bi prefix, lech Plan B
    assert "profile: archetype" in out["backend/dbt/dbt_project.yml"]  # dung lai profiles /opt/dbt tren worker
```

- [ ] **Step 2: Chạy, verify FAIL**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/test_compilers.py -v
```

- [ ] **Step 3: Viết `backend/platform/app/compiler/dlt_compiler.py`**

```python
"""Compiler: dlt_source spec -> Python dùng dlt.sources.sql_database (đích raw, mục 9).

Không codegen reader tay: sql_table của dlt đã lo incremental/chunk/reflection.
Credential nguồn = env PLATFORM_CONN_<NAME> (worker); đích = DESTINATION__POSTGRES__* (dlt_user).
⚠️ Khi execute: verify chữ ký sql_table với dlt==1.29.1 (incremental/chunk_size kwargs)."""
from __future__ import annotations

from app.bundle.schema import SourceSpec
from app.connections import env_var_for


def compile_dlt_source(spec: SourceSpec, name: str, pipeline: str) -> str:
    conn_env = env_var_for(spec.connection)
    incremental_expr = (
        f'dlt.sources.incremental("{spec.incremental_key}")'
        if spec.incremental_key else "None"
    )
    schema_kwarg = f'        schema="{spec.source_schema}",\n' if spec.source_schema else ""
    return f'''"""Compiled by Declarative Platform — dlt source: {name} (pipeline {pipeline})."""
from __future__ import annotations

import os

import dlt
from dlt.sources.sql_database import sql_table


def build_resource():
    # Credential nguồn KHÔNG nằm trong code/bundle: worker cung cấp env {conn_env}
    # (SQLAlchemy URL). Đích raw dùng dlt_user qua DESTINATION__POSTGRES__* (mục 9).
    resource = sql_table(
        credentials=os.environ["{conn_env}"],
        table="{spec.table}",
{schema_kwarg}        incremental={incremental_expr},
        chunk_size={spec.chunk_size},
    )
    resource.apply_hints(
        primary_key={spec.primary_key!r},
        write_disposition="{spec.write_disposition}",
    )
    return resource


def ingest() -> None:
    """Điểm vào duy nhất mà DAG callable gọi. pipeline_name unique per source —
    dlt state không đụng nhau khi các task dlt chạy song song trên cùng worker."""
    pipeline = dlt.pipeline(
        pipeline_name="{pipeline}__{name}",
        destination="postgres",
        dataset_name="raw",
    )
    pipeline.run(build_resource())


if __name__ == "__main__":
    ingest()
'''
```

- [ ] **Step 4: Viết `backend/platform/app/compiler/dbt_compiler.py`**

```python
"""Compiler: dbt_model spec -> SQL + schema.yml; scaffold project (macro + sources.yml)."""
from __future__ import annotations

import yaml

from app.bundle.schema import ModelSpec, SourceSpec

_LAYER_SCHEMA = {"staging": "staging", "intermediate": "intermediate",
                 "dimensions": "dwh", "facts": "dwh", "marts": "mart"}


def compile_dbt_model(spec: ModelSpec, name: str) -> tuple[str, str]:
    sql = spec.sql or f"-- TODO: implement {name}\nselect 1 as id"
    schema_yml = yaml.safe_dump({
        "version": 2,
        "models": [{
            "name": name,
            "config": {"materialized": spec.materialized,
                       "schema": _LAYER_SCHEMA[spec.layer]},
            "columns": [{"name": col, "tests": tests}
                        for col, tests in spec.tests.items()],
        }],
    }, sort_keys=False)
    return sql, schema_yml


def compile_sources_yml(source_specs: list[tuple[str, SourceSpec]]) -> str:
    """sources.yml cho dbt: mọi bảng dlt đổ vào schema raw — model staging dùng source('raw', ...)."""
    tables = sorted({spec.table for _, spec in source_specs})
    return yaml.safe_dump({
        "version": 2,
        "sources": [{
            "name": "raw",
            "schema": "raw",
            "tables": [{"name": t} for t in tables],
        }],
    }, sort_keys=False)


# Copy Y HỆT backend/dbt/macros/generate_schema_name.sql của repo — thiếu macro này dbt sẽ
# prefix schema thành "<target_schema>_staging"..., lệch hoàn toàn convention Plan B.
GENERATE_SCHEMA_NAME_MACRO = """\
{% macro generate_schema_name(custom_schema_name, node) -%}
    {%- if custom_schema_name is none -%}
        {{ target.schema }}
    {%- else -%}
        {{ custom_schema_name | trim }}
    {%- endif -%}
{%- endmacro %}
"""

# profile "archetype" = profiles.yml sẵn có trên worker (/opt/dbt, DBT_PG_* env, dbt_user)
DBT_PROJECT_YML = """\
name: platform_dwh
version: "1.0.0"

model-paths: ["models"]
macro-paths: ["macros"]

profile: archetype

models:
  platform_dwh:
    staging:
      +schema: staging
      +materialized: view
    intermediate:
      +schema: intermediate
      +materialized: view
    dimensions:
      +schema: dwh
      +materialized: table
    facts:
      +schema: dwh
      +materialized: table
    marts:
      +schema: mart
      +materialized: table
"""
```

- [ ] **Step 5: Viết `backend/platform/app/compiler/dag_compiler.py`**

```python
"""Compiler: dag spec -> Airflow 3 DAG (sơ đồ mục 10, imports khớp daily_elt.py)."""
from __future__ import annotations

from app.bundle.schema import DagSpec


def compile_dag(spec: DagSpec, pipeline: str) -> str:
    dag_id = spec.dag_id or f"daily_elt_{pipeline}"
    dlt_tasks = "\n".join(
        f'    dlt_{s} = PythonOperator(\n'
        f'        task_id="dlt_{s}",\n'
        f'        python_callable=make_dlt_callable("{s}"),\n'
        f'    )'
        for s in spec.dlt_sources
    )
    dlt_ids = ", ".join(f"dlt_{s}" for s in spec.dlt_sources)
    return f'''"""Compiled DAG — pipeline {pipeline} (Declarative Platform)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from airflow.providers.standard.operators.bash import BashOperator
from airflow.providers.standard.operators.python import PythonOperator
from airflow.sdk import DAG

# build/dags/<file>.py -> BUILD_DIR = .../versions/<apply_id>/build
# resolve() xuyên symlink `current` ngay lúc parse — dlt + dbt trong CÙNG version dir.
BUILD_DIR = Path(__file__).resolve().parent.parent

DEFAULT_ARGS = {{"retries": 3, "retry_delay": timedelta(minutes=5), "owner": "data"}}


def make_dlt_callable(source: str):
    """Lazy import — dag-processor parse DAG không cần lib dlt (mục 2)."""
    def callable_func() -> None:
        import sys
        root = str(BUILD_DIR)
        # namespace sources/ (KHÔNG dlt/) để không shadow package dlt thật
        if root not in sys.path:
            sys.path.insert(0, root)
        mod = __import__(f"sources.{pipeline}.{{source}}", fromlist=[source])
        mod.ingest()
    return callable_func


with DAG(
    dag_id="{dag_id}",
    schedule="{spec.schedule}",
    start_date=datetime(2026, 1, 1, tzinfo=timezone.utc),
    catchup={spec.catchup},
    default_args=DEFAULT_ARGS,
    tags=["phase1", "elt", "platform", "{pipeline}"],
) as dag:
{dlt_tasks}
    # dbt project compiled nằm cùng version dir; profiles.yml của worker (/opt/dbt, dbt_user — mục 9)
    dbt_build = BashOperator(
        task_id="dbt_build",
        bash_command=f"mkdir -p /tmp/dbt-logs && cd {{BUILD_DIR}}/dbt && "
                     f"DBT_LOG_PATH=/tmp/dbt-logs dbt build --profiles-dir /opt/dbt",
    )
    dbt_test = BashOperator(
        task_id="dbt_test",
        bash_command=f"mkdir -p /tmp/dbt-logs && cd {{BUILD_DIR}}/dbt && "
                     f"DBT_LOG_PATH=/tmp/dbt-logs dbt test --profiles-dir /opt/dbt",
    )
    refresh_notify = BashOperator(task_id="refresh_notify", bash_command="{spec.notify_command}")

    [{dlt_ids}] >> dbt_build >> dbt_test >> refresh_notify
'''
```

> Giới hạn trung thực về version consistency: worker re-parse DAG file lúc chạy task, nên nếu Apply swap `current` **giữa lúc DAG đang chạy**, task sau có thể resolve sang version mới. Pin version trọn run cần versioned bundle của Airflow 3 (yêu cầu git — ngoài trade-off đã chốt). Phòng ngừa ở tầng quy trình: apply engine **guard DAG run đang active** trước khi activate (Task 5 + 7).

- [ ] **Step 6: Viết `backend/platform/app/compiler/__init__.py` — `compile_workspace`**

```python
"""compile_workspace: gộp 3 compiler thành dict {path: content} tương đối build/.

spec trong ResourceDoc là dict thô (để diff hash); tại đây parse sang typed model
(SourceSpec/ModelSpec/DagSpec) để validate + compile."""
from __future__ import annotations

from app.bundle.schema import DagSpec, ModelSpec, SourceSpec, WorkspaceDoc
from .dag_compiler import compile_dag
from .dbt_compiler import (DBT_PROJECT_YML, GENERATE_SCHEMA_NAME_MACRO,
                           compile_dbt_model, compile_sources_yml)
from .dlt_compiler import compile_dlt_source

__all__ = ["compile_workspace"]


def compile_workspace(ws: WorkspaceDoc) -> dict[str, str]:
    out: dict[str, str] = {
        "backend/dbt/dbt_project.yml": DBT_PROJECT_YML,
        "backend/dbt/macros/generate_schema_name.sql": GENERATE_SCHEMA_NAME_MACRO,
    }
    source_specs: list[tuple[str, SourceSpec]] = []
    for doc in ws.resources:
        pipeline = doc.metadata.pipeline or "default"
        if doc.kind == "dlt_source":
            spec = SourceSpec(**doc.spec)
            source_specs.append((doc.metadata.name, spec))
            out[f"sources/{pipeline}/{doc.metadata.name}.py"] = compile_dlt_source(
                spec, doc.metadata.name, pipeline)
            out.setdefault(f"sources/{pipeline}/__init__.py", "")
            out.setdefault("sources/__init__.py", "")
        elif doc.kind == "dbt_model":
            spec = ModelSpec(**doc.spec)
            sql, schema_yml = compile_dbt_model(spec, doc.metadata.name)
            out[f"dbt/models/{spec.layer}/{doc.metadata.name}.sql"] = sql
            out[f"dbt/models/{spec.layer}/{doc.metadata.name}.yml"] = schema_yml
        elif doc.kind == "dag":
            spec = DagSpec(**doc.spec)
            out[f"dags/{spec.dag_id or f'daily_elt_{pipeline}'}.py"] = compile_dag(spec, pipeline)
    if source_specs:
        out["dbt/models/staging/sources.yml"] = compile_sources_yml(source_specs)
    return out
```

- [ ] **Step 7: Chạy test, verify PASS**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/test_compilers.py -v
# expected: 4 passed
```

- [ ] **Step 8: Commit**

```bash
git add backend/platform/app/compiler/ backend/platform/tests/test_compilers.py
git commit -m "feat(platform): compilers dlt(sql_database)/dbt(+macro,sources)/dag(airflow3)"
```

---

### Task 5: Version store + Apply engine (bundle/build split, atomic swap, lock, guard, GC)

**Files:**
- Create: `backend/platform/app/store.py`
- Create: `backend/platform/app/apply_engine.py`
- Test: `backend/platform/tests/test_store_apply.py`

**Interfaces:**
- Consumes: `unzip_entries` (Task 2), `WorkspaceDoc`/`validate_workspace` (Task 1), `plan_store` (Task 2), `compile_workspace` (Task 4).
- Produces:
  - `store`: `versions_dir()/current_link()` (path đọc lazy qua settings — testable), `create_version(bundle_entries, build_files, apply_id, manifest)`, `activate_version(apply_id)` (**atomic**: symlink tạm + `os.replace` — v1 unlink-rồi-symlink có khoảnh khắc `current` biến mất, dag-processor scan đúng lúc đó thấy 0 DAG), `get_active_apply_id()`, `get_workspace_docs()` (chỉ đọc `current/bundle` — không lẫn compiled), `get_active_dag_ids() -> list[str]`, `save_history`/`list_history`, `workspace_lock()` (fcntl — tương đương state lock Terraform), `gc_versions(keep)`.
  - `apply_engine.apply_plan(plan_id, force=False) -> dict` — verify stale + guard in-flight runs + compile + create + activate; `apply_engine.rollback(apply_id)`.
- KHÔNG còn `_snapshot_before.zip` (v1 ghi ra nhưng không code nào đọc — mọi version đều immutable và giữ lại, rollback = activate version cũ).

- [ ] **Step 1: Viết test fail trước** — `backend/platform/tests/test_store_apply.py`

```python
"""Mỗi test độc lập (conftest cấp workspace tạm riêng) — không order-dependent như v1."""
import yaml

from app.bundle.zipper import zip_entries
from app.plan_store import save_plan
from app.apply_engine import apply_plan, rollback
from app import store


def _bundle_zip(table="orders"):
    return zip_entries({
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1,
                                       "metadata": {"name": "ws"}, "spec": {}}),
        "pipelines/sales/sources/orders.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "orders", "pipeline": "sales"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": table, "primary_key": "id",
                     "write_disposition": "merge"}}),
        "pipelines/sales/dag.yaml": yaml.safe_dump({
            "kind": "dag", "version": 1,
            "metadata": {"name": "daily", "pipeline": "sales"},
            "spec": {"dlt_sources": ["orders"]}}),
    })


def _plan_and_apply(table="orders", base=None):
    plan_id = save_plan(_bundle_zip(table), {"summary": {}, "details": []},
                        base_apply_id=base if base is not None else store.get_active_apply_id())
    return apply_plan(plan_id)


def test_apply_creates_active_version_with_build_split():
    res = _plan_and_apply()
    assert res["status"] == "applied"
    current = store.current_link()
    assert (current / "bundle" / "system.yaml").exists()
    assert (current / "build" / "sources" / "sales" / "orders.py").exists()
    assert (current / "build" / "dags" / "daily_elt_sales.py").exists()
    assert (current / "build" / "dbt" / "macros" / "generate_schema_name.sql").exists()
    assert (current / "manifest.json").exists()
    assert "sql_table" in (current / "build" / "sources" / "sales" / "orders.py").read_text()
    assert store.get_active_dag_ids() == ["daily_elt_sales"]


def test_apply_stale_plan_rejected():
    _plan_and_apply("orders")
    # plan dựa trên base cũ (None) trong khi workspace đã có version -> stale
    stale_plan = save_plan(_bundle_zip("orders_v2"), {"summary": {}, "details": []},
                           base_apply_id=None)
    res = apply_plan(stale_plan)
    assert res["status"] == "stale"
    assert apply_plan(stale_plan, force=True)["status"] == "applied"


def test_apply_then_rollback():
    first = _plan_and_apply("orders")
    second = _plan_and_apply("orders_v2")
    assert second["apply_id"] != first["apply_id"]
    out = rollback(first["apply_id"])
    assert out["status"] == "rolled_back"
    docs = store.get_workspace_docs()
    assert any(d.spec.get("table") == "orders" for d in docs)


def test_gc_keeps_recent_and_active():
    ids = [_plan_and_apply(f"t{i}")["apply_id"] for i in range(4)]
    store.gc_versions(keep=2)
    remaining = {p.name for p in store.versions_dir().iterdir()}
    assert ids[-1] in remaining and ids[-2] in remaining
    assert ids[0] not in remaining
```

- [ ] **Step 2: Chạy, verify FAIL**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/test_store_apply.py -v
```

- [ ] **Step 3: Viết `backend/platform/app/store.py`**

```python
"""Version store — versions/<apply_id>/{bundle/, build/, manifest.json}; current = symlink.

bundle/ = source of truth (nội dung zip — diff/export đọc đây)
build/  = compiled artifact (dags/, sources/, dbt/ — Airflow đọc đây)
Tách 2 tầng như dbt target/ hay terraform .terraform/ — v1 trộn chung root nên
export lẫn compiled code và diff phải lọc bằng heuristics."""
from __future__ import annotations

import fcntl
import json
import os
import shutil
from contextlib import contextmanager
from pathlib import Path

from app.bundle.schema import ResourceDoc, WorkspaceDoc
from app.config import get_settings


def workspace_dir() -> Path:
    return Path(get_settings().workspace_dir)


def versions_dir() -> Path:
    return workspace_dir() / "versions"


def current_link() -> Path:
    return workspace_dir() / "current"


def history_file() -> Path:
    return workspace_dir() / "history.json"


@contextmanager
def workspace_lock():
    """File lock cho apply/rollback/history — 2 apply đồng thời không giẫm nhau."""
    workspace_dir().mkdir(parents=True, exist_ok=True)
    lock_path = workspace_dir() / ".lock"
    with open(lock_path, "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def create_version(bundle_entries: dict[str, bytes], build_files: dict[str, str],
                   apply_id: str, manifest: dict) -> Path:
    vdir = versions_dir() / apply_id
    for rel, content in bundle_entries.items():
        if rel.startswith(("__MACOSX/", ".")):
            continue
        target = vdir / "bundle" / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    for rel, content in build_files.items():
        target = vdir / "build" / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)
    (vdir / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False))
    return vdir


def activate_version(apply_id: str) -> None:
    """Atomic swap: symlink tạm rồi os.replace — current không bao giờ 'biến mất'
    (v1 unlink trước, symlink sau -> dag-processor scan đúng khe hở thấy 0 DAG)."""
    vdir = versions_dir() / apply_id
    if not vdir.exists():
        raise FileNotFoundError(f"version {apply_id} not found")
    tmp = workspace_dir() / f".current_tmp_{os.getpid()}"
    if tmp.is_symlink() or tmp.exists():
        tmp.unlink()
    tmp.symlink_to(vdir, target_is_directory=True)
    os.replace(tmp, current_link())


def get_active_apply_id() -> str | None:
    link = current_link()
    if link.is_symlink():
        return Path(os.readlink(link)).name
    return None


def get_workspace_docs() -> list[ResourceDoc]:
    """Đọc CHỈ current/bundle — source of truth, không lẫn compiled code."""
    bundle_dir = current_link() / "bundle"
    if not bundle_dir.exists():
        return []
    entries = {str(p.relative_to(bundle_dir)): p.read_bytes()
               for p in bundle_dir.rglob("*") if p.is_file()}
    return WorkspaceDoc.load_from_entries(entries).resources


def get_active_dag_ids() -> list[str]:
    """Mọi dag_id compiled đang active (v1 lấy file đầu tiên — sai khi nhiều pipeline)."""
    dags_dir = current_link() / "build" / "dags"
    if not dags_dir.exists():
        return []
    return sorted(p.stem for p in dags_dir.glob("*.py"))


def save_history(record: dict) -> None:
    hist = list_history()
    hist.insert(0, record)
    history_file().parent.mkdir(parents=True, exist_ok=True)
    history_file().write_text(json.dumps(hist, indent=2, ensure_ascii=False))


def list_history() -> list[dict]:
    if not history_file().exists():
        return []
    try:
        return json.loads(history_file().read_text())
    except json.JSONDecodeError:
        return []


def gc_versions(keep: int = 20) -> list[str]:
    """Xóa version cũ, giữ `keep` gần nhất + version đang active. Trả list đã xóa."""
    active = get_active_apply_id()
    dirs = sorted((p for p in versions_dir().iterdir() if p.is_dir()),
                  key=lambda p: p.name)   # apply_id có timestamp -> sort được
    removed = []
    for old in dirs[:-keep] if keep else []:
        if old.name == active:
            continue
        shutil.rmtree(old)
        removed.append(old.name)
    return removed
```

- [ ] **Step 4: Viết `backend/platform/app/apply_engine.py`**

```python
"""Apply engine — áp ĐÚNG plan đã duyệt (plan_id), atomic activate, guard run đang chạy."""
from __future__ import annotations

import datetime
import uuid

from app.bundle.schema import WorkspaceDoc
from app.bundle.validator import validate_workspace
from app.bundle.zipper import unzip_entries
from app.compiler import compile_workspace
from app.config import get_settings
from app.plan_store import load_plan
from app import store


def _utcnow() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def _guard_active_runs() -> list[str]:
    """Warning nếu DAG platform đang chạy (mixed-version risk — xem Task 4).
    Best-effort: Airflow unreachable (dev chưa bật stack) -> chỉ warning, không chặn."""
    warnings = []
    try:
        from app.airflow_client import count_active_runs   # lazy — cần creds mới import
        for dag_id in store.get_active_dag_ids():
            n = count_active_runs(dag_id)
            if n:
                warnings.append(f"DAG {dag_id} đang có {n} run active — apply sẽ đổi code giữa run")
    except Exception as e:
        warnings.append(f"không kiểm tra được DAG run active ({e.__class__.__name__})")
    return warnings


def apply_plan(plan_id: str, force: bool = False) -> dict:
    loaded = load_plan(plan_id)
    if loaded is None:
        return {"status": "failed", "errors": [f"plan {plan_id} không tồn tại/không hợp lệ"]}

    with store.workspace_lock():
        # Terraform-style stale check: workspace đổi sau khi plan -> phải plan lại
        active = store.get_active_apply_id()
        if not force and loaded["base_apply_id"] != active:
            return {"status": "stale",
                    "errors": [f"plan dựa trên version '{loaded['base_apply_id']}' "
                               f"nhưng active là '{active}' — chạy Plan lại (hoặc force)"]}

        entries = unzip_entries(loaded["zip_bytes"])
        ws = WorkspaceDoc.load_from_entries(entries)
        errors = validate_workspace(ws, get_settings().known_connections())
        if errors:
            return {"status": "failed", "errors": errors}

        warnings = _guard_active_runs()
        if warnings and any("run active" in w for w in warnings) and not force:
            return {"status": "blocked", "errors": warnings}

        compiled = compile_workspace(ws)
        apply_id = ("apply_"
                    + datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d_%H%M%S")
                    + "_" + uuid.uuid4().hex[:6])
        store.create_version(entries, compiled, apply_id, manifest={
            "apply_id": apply_id, "plan_id": plan_id, "created_at": _utcnow(),
            "summary": loaded["plan"].get("summary", {}),
            "compiled_files": sorted(compiled),
        })
        store.activate_version(apply_id)
        store.save_history({"action": "apply", "apply_id": apply_id, "plan_id": plan_id,
                            "created_at": _utcnow(),
                            "summary": loaded["plan"].get("summary", {}),
                            "warnings": warnings})
        gc_removed = store.gc_versions(keep=20)
        return {"status": "applied", "apply_id": apply_id,
                "summary": loaded["plan"].get("summary", {}),
                "details": loaded["plan"].get("details", []),
                "compiled_files": sorted(compiled),
                "warnings": warnings, "gc_removed": gc_removed}


def rollback(apply_id: str) -> dict:
    with store.workspace_lock():
        try:
            store.activate_version(apply_id)
        except FileNotFoundError:
            return {"status": "failed", "error": f"version {apply_id} not found"}
        store.save_history({"action": "rollback", "to_apply_id": apply_id, "at": _utcnow()})
        return {"status": "rolled_back", "apply_id": apply_id}
```

- [ ] **Step 5: Chạy test, verify PASS**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/test_store_apply.py -v
# expected: 4 passed
```

- [ ] **Step 6: Commit**

```bash
git add backend/platform/app/store.py backend/platform/app/apply_engine.py backend/platform/tests/test_store_apply.py
git commit -m "feat(platform): version store (bundle/build) + apply engine (plan_id, atomic, lock, gc)"
```

---

### Task 6: FastAPI — Plan/Apply/Rollback/Export/History + auth token (khối 2 Backend)

**Files:**
- Create: `backend/platform/app/main.py`
- Create: `backend/platform/app/api.py`
- Test: `backend/platform/tests/test_api.py`

**Interfaces:**
- Consumes: `apply_plan`/`rollback` (Task 5), `plan_diff` (Task 2), `plan_store`, `store`, `connections` (Task 3).
- Produces (mọi route dưới prefix `/api` — KHÔNG lặp `/api` trong decorator, v1 bị `/api/api/trigger/test-run` → UI 404):
  - `POST /api/plan` (multipart zip) → `{plan_id, summary, details, errors}` + lưu plan artifact.
  - `POST /api/apply` (JSON `{plan_id, force}`) → kết quả apply (không nhận zip — chỉ áp plan đã duyệt).
  - `POST /api/rollback/{apply_id}`, `GET /api/history`, `GET /api/export` (zip của `current/bundle` — roundtrip được), `GET /api/connections` (chỉ TÊN), `GET /api/workspace/sources|models|dags`.
  - Auth: dependency check header `X-API-Token` khi `PLATFORM_API_TOKEN` set (apply = ghi code Airflow thực thi ⇒ bề mặt RCE — mục 11); chưa set → cho qua + log warning (dev).
- Task 8–11 (UI) tiêu thụ qua Next.js Route Handler proxy (same-origin — không cần CORS).

- [ ] **Step 1: Viết test fail trước** — `backend/platform/tests/test_api.py`

```python
import yaml
from fastapi.testclient import TestClient

from app.bundle.zipper import zip_entries
from app.main import app

client = TestClient(app)


def _zip(table="orders"):
    return zip_entries({
        "system.yaml": yaml.safe_dump({"kind": "system", "version": 1,
                                       "metadata": {"name": "ws"}, "spec": {}}),
        "pipelines/sales/sources/orders.yaml": yaml.safe_dump({
            "kind": "dlt_source", "version": 1,
            "metadata": {"name": "orders", "pipeline": "sales"},
            "spec": {"source_type": "mysql", "connection": "mysql_orders",
                     "table": table, "primary_key": "id"}}),
        "pipelines/sales/dag.yaml": yaml.safe_dump({
            "kind": "dag", "version": 1,
            "metadata": {"name": "daily", "pipeline": "sales"},
            "spec": {"dlt_sources": ["orders"]}}),
    })


def _plan_then_apply(table="orders"):
    p = client.post("/api/plan", files={"file": ("b.zip", _zip(table), "application/zip")}).json()
    r = client.post("/api/apply", json={"plan_id": p["plan_id"]}).json()
    return p, r


def test_plan_returns_plan_id_and_diff():
    r = client.post("/api/plan", files={"file": ("b.zip", _zip(), "application/zip")})
    assert r.status_code == 200
    body = r.json()
    assert body["plan_id"].startswith("plan_")
    assert body["summary"]["insert"] >= 1 and body["errors"] == []


def test_apply_uses_plan_id_then_history():
    _, applied = _plan_then_apply()
    assert applied["status"] == "applied"
    h = client.get("/api/history").json()
    assert h["items"][0]["apply_id"] == applied["apply_id"]


def test_apply_rejects_unknown_plan():
    r = client.post("/api/apply", json={"plan_id": "plan_xxx"})
    assert r.status_code == 404


def test_export_roundtrip_is_bundle_only():
    _plan_then_apply()
    r = client.get("/api/export")
    assert r.status_code == 200
    import io, zipfile
    names = zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    assert "system.yaml" in names
    assert not any(n.endswith(".py") for n in names)   # KHÔNG lẫn compiled code
    # roundtrip: export ra rồi Plan lại phải NO-CHANGE toàn bộ
    r2 = client.post("/api/plan", files={"file": ("b.zip", r.content, "application/zip")}).json()
    assert r2["summary"]["insert"] == 0 and r2["summary"]["update"] == 0


def test_workspace_sources_and_dags():
    _plan_then_apply()
    assert any(s["name"] == "orders"
               for s in client.get("/api/workspace/sources").json()["sources"])
    assert client.get("/api/workspace/dags").json()["dag_ids"] == ["daily_elt_sales"]


def test_auth_required_when_token_set(monkeypatch):
    monkeypatch.setenv("PLATFORM_API_TOKEN", "s3cret")
    assert client.get("/api/history").status_code == 401
    assert client.get("/api/history", headers={"X-API-Token": "s3cret"}).status_code == 200
```

- [ ] **Step 2: Chạy, verify FAIL**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/test_api.py -v
```

- [ ] **Step 3: Viết `backend/platform/app/main.py` + `backend/platform/app/api.py`**

```python
# backend/platform/app/main.py
from fastapi import FastAPI

from app.api import router

app = FastAPI(title="Declarative Data Platform API", version="2.0.0")
app.include_router(router)
# Không CORSMiddleware: UI gọi same-origin qua Next.js Route Handler proxy (Task 8).
# Nếu sau này cần gọi cross-origin trực tiếp -> thêm CORSMiddleware whitelist cụ thể.
```

```python
# backend/platform/app/api.py
from __future__ import annotations

import hmac
import logging

from fastapi import APIRouter, Depends, Header, HTTPException, Response, UploadFile
from pydantic import BaseModel

from app import store
from app.apply_engine import apply_plan, rollback
from app.bundle.diff import plan_diff
from app.bundle.schema import WorkspaceDoc
from app.bundle.validator import validate_workspace
from app.bundle.zipper import unzip_entries, zip_entries
from app.config import get_settings
from app.connections import list_connection_names
from app.plan_store import save_plan

logger = logging.getLogger(__name__)


def check_token(x_api_token: str | None = Header(default=None)) -> None:
    token = get_settings().api_token
    if token is None:
        logger.warning("PLATFORM_API_TOKEN chưa set — API không có auth (chỉ chấp nhận cho dev)")
        return
    if not (x_api_token and hmac.compare_digest(x_api_token, token)):
        raise HTTPException(status_code=401, detail="X-API-Token không hợp lệ")


router = APIRouter(prefix="/api", dependencies=[Depends(check_token)])


class ApplyBody(BaseModel):
    plan_id: str
    force: bool = False


@router.get("/health")
def health():
    return {"status": "ok", "active_apply_id": store.get_active_apply_id()}


@router.get("/history")
def history():
    return {"items": store.list_history()}


@router.get("/connections")
def connections():
    # CHỈ tên — giá trị connection không bao giờ đi qua control plane (Task 3)
    return {"connections": list_connection_names()}


@router.post("/plan")
async def plan(file: UploadFile):
    data = await file.read()
    try:
        entries = unzip_entries(data)
    except Exception:
        raise HTTPException(status_code=400, detail="file không phải zip hợp lệ")
    ws = WorkspaceDoc.load_from_entries(entries)
    errors = validate_workspace(ws, get_settings().known_connections())
    if errors:
        return {"plan_id": None, "errors": errors, "summary": {}, "details": []}
    diff = plan_diff(ws.resources, store.get_workspace_docs())
    plan_id = save_plan(data, diff, base_apply_id=store.get_active_apply_id())
    return {"plan_id": plan_id, "errors": [], **diff}


@router.post("/apply")
def apply(body: ApplyBody):
    res = apply_plan(body.plan_id, force=body.force)
    if res["status"] == "failed" and any("không tồn tại" in e for e in res.get("errors", [])):
        raise HTTPException(status_code=404, detail=res["errors"])
    if res["status"] == "stale":
        raise HTTPException(status_code=409, detail=res["errors"])
    return res


@router.post("/rollback/{apply_id}")
def rollback_route(apply_id: str):
    res = rollback(apply_id)
    if res["status"] == "failed":
        raise HTTPException(status_code=404, detail=res["error"])
    return res


@router.get("/export")
def export_workspace():
    """Export = current/bundle (source of truth). Không compiled code, không secrets
    (bundle chỉ chứa connection NAME — Task 3) => import lại là NO-CHANGE 100%."""
    bundle_dir = store.current_link() / "bundle"
    if not bundle_dir.exists():
        raise HTTPException(status_code=404, detail="no active workspace")
    files = {str(p.relative_to(bundle_dir)): p.read_bytes()
             for p in bundle_dir.rglob("*") if p.is_file()}
    return Response(content=zip_entries(files), media_type="application/zip",
                    headers={"Content-Disposition": 'attachment; filename="workspace.zip"'})


@router.get("/workspace/sources")
def workspace_sources():
    docs = store.get_workspace_docs()
    return {"sources": [{"name": d.metadata.name, "pipeline": d.metadata.pipeline,
                         "spec": d.spec, "path": d.path}
                        for d in docs if d.kind == "dlt_source"]}


@router.get("/workspace/models")
def workspace_models():
    docs = store.get_workspace_docs()
    return {"models": [{"name": d.metadata.name, "pipeline": d.metadata.pipeline,
                        "layer": (d.spec or {}).get("layer"), "spec": d.spec, "path": d.path}
                       for d in docs if d.kind == "dbt_model"]}


@router.get("/workspace/dags")
def workspace_dags():
    return {"dag_ids": store.get_active_dag_ids()}
```

- [ ] **Step 4: Chạy test, verify PASS**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/ -v
# expected: toàn bộ suite pass (chạy CẢ suite — xác nhận không cross-contaminate)
```

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/main.py backend/platform/app/api.py backend/platform/tests/test_api.py
git commit -m "feat(api): plan(plan_id)/apply/rollback/export/history + api token auth"
```

---

### Task 7: Airflow REST client — JWT + trigger/state/log/guard (mục 2, không subprocess)

**Files:**
- Create: `backend/platform/app/airflow_client.py`
- Modify: `backend/platform/app/api.py` (endpoints `/api/trigger/test-run`, `/api/dags`, `/api/dag-run/.../logs`)
- Test: `backend/platform/tests/test_airflow_client.py`

**Interfaces:**
- Consumes: `get_settings()` + `require_airflow_creds` (Task 1); Airflow 3.3.0 public REST API **v2** (`POST {base}/auth/token` → JWT; FAB auth manager đã bật trong compose).
- Produces:
  - `get_access_token(u, p)`, `trigger_dag_run(dag_id, conf) -> dag_run_id`, `get_dag_run_state(dag_id, run_id)`, `get_task_log(dag_id, run_id, task_id, try_number) -> list[str]`, `count_active_runs(dag_id) -> int` (guard cho Task 5), `list_dags()`.
  - `GET /api/dag-run/{dag_id}/{run_id}/logs?offset=N` → `{lines, next_offset, state}` — **HTTP polling có offset** thay WebSocket v1 (Route Handler proxy không hợp cho WS; v1 còn gửi lại toàn bộ log mỗi giây gây duplicate).
- KHÔNG import dlt/dbt, KHÔNG subprocess. Lazy import từ `api.py` (module này require creds khi gọi, không khi import).

- [ ] **Step 1: Viết test fail trước** — `backend/platform/tests/test_airflow_client.py`

```python
import pytest

from app.airflow_client import build_auth_headers, token_url, api_url
from app.config import Settings, require_airflow_creds


def test_build_auth_headers_bearer():
    assert build_auth_headers("jwt123") == {"Authorization": "Bearer jwt123"}


def test_urls_airflow3_v2(monkeypatch):
    monkeypatch.setenv("PLATFORM_AIRFLOW_API_URL", "http://airflow-api-server:8080/")
    assert token_url() == "http://airflow-api-server:8080/auth/token"     # KHÔNG /api/v1
    assert api_url("/dags") == "http://airflow-api-server:8080/api/v2/dags"


def test_require_creds_fails_without_env():
    s = Settings(airflow_username=None, airflow_password=None)
    with pytest.raises(RuntimeError):
        require_airflow_creds(s)   # không default admin/admin (mục 11)
```

- [ ] **Step 2: Verify FAIL, rồi viết `backend/platform/app/airflow_client.py`**

```python
"""Airflow REST client (Airflow 3 public API v2 + JWT) — control plane KHÔNG chạy dlt/dbt."""
from __future__ import annotations

import requests

from app.config import get_settings, require_airflow_creds

_token_cache: dict[str, str | None] = {"token": None}


def token_url() -> str:
    return f"{get_settings().airflow_api_url.rstrip('/')}/auth/token"


def api_url(path: str) -> str:
    return f"{get_settings().airflow_api_url.rstrip('/')}/api/v2{path}"


def build_auth_headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def get_access_token(username: str, password: str) -> str:
    resp = requests.post(token_url(), json={"username": username, "password": password}, timeout=10)
    resp.raise_for_status()
    data = resp.json()
    token = data.get("access_token") or data.get("token")
    if not token:
        raise RuntimeError(f"no token in response: {list(data)}")
    return token


def _headers(force: bool = False) -> dict:
    if force or _token_cache["token"] is None:
        u, p = require_airflow_creds(get_settings())
        _token_cache["token"] = get_access_token(u, p)
    return build_auth_headers(_token_cache["token"])


def _request(method: str, path: str, body: dict | None = None, params: dict | None = None) -> dict:
    resp = requests.request(method, api_url(path), json=body, params=params,
                            headers=_headers(), timeout=30)
    if resp.status_code == 401:            # JWT hết hạn -> refresh 1 lần
        resp = requests.request(method, api_url(path), json=body, params=params,
                                headers=_headers(force=True), timeout=30)
    resp.raise_for_status()
    return resp.json()


def trigger_dag_run(dag_id: str, conf: dict | None = None) -> str:
    data = _request("POST", f"/dags/{dag_id}/dagRuns", {"conf": conf or {}})
    return data["dag_run_id"]


def get_dag_run_state(dag_id: str, dag_run_id: str) -> str:
    return _request("GET", f"/dags/{dag_id}/dagRuns/{dag_run_id}")["state"]


def count_active_runs(dag_id: str) -> int:
    """Guard cho apply engine (Task 5): số run đang queued/running."""
    data = _request("GET", f"/dags/{dag_id}/dagRuns",
                    params={"state": ["queued", "running"], "limit": 1})
    return int(data.get("total_entries", 0))


def _format_log_entry(entry: dict) -> str:
    """1 entry log Airflow 3 -> 1 dòng người đọc được.

    Đã verify trên Airflow 3.3.0 thật: `content` là LIST OF DICT với key-set không đồng nhất
    (xem bảng dưới). Thông điệp nằm ở `event`; các key khác có thể vắng mặt hoàn toàn."""
    event = entry.get("event", "")
    ts = entry.get("timestamp")
    level = entry.get("level")
    prefix = " ".join(p for p in (ts, f"[{level}]" if level else None) if p)
    return f"{prefix} {event}".strip() if prefix else str(event)


def get_task_log(dag_id: str, dag_run_id: str, task_id: str, try_number: int = 1) -> list[str]:
    data = _request("GET",
                    f"/dags/{dag_id}/dagRuns/{dag_run_id}/taskInstances/{task_id}/logs/{try_number}")
    content = data.get("content", "")
    if isinstance(content, str):        # phòng hờ nếu Airflow đổi shape
        return content.splitlines()
    return [_format_log_entry(e) if isinstance(e, dict) else str(e) for e in content]


def list_task_ids(dag_id: str) -> list[str]:
    data = _request("GET", f"/dags/{dag_id}/tasks")
    return [t["task_id"] for t in data.get("tasks", [])]


def list_dags() -> list[dict]:
    return _request("GET", "/dags", params={"limit": 100}).get("dags", [])
```

> ✅ **Đã verify trên Airflow 3.3.0 đang chạy** (không còn là giả định):
> - `POST /auth/token` → HTTP **201**, body có `access_token`.
> - `GET /api/v2/dags` → `{dags, total_entries}`.
> - `GET /api/v2/dags/{id}/dagRuns?state=queued&state=running` → `{dag_runs, total_entries, next_cursor, previous_cursor}`; param `state` lặp được → `count_active_runs` dùng `total_entries` là đúng.
> - `POST /api/v2/dags/{id}/dagRuns` → HTTP **200**, body có `dag_run_id`.
> - `GET .../taskInstances/{task_id}/logs/{try}` → `{content, continuation_token}`, trong đó **`content` là LIST OF DICT**, key-set không đồng nhất:
>   `{event}` (dòng group marker) · `{event,level,logger,timestamp}` · `+{filename,lineno}` · `+{dag_id,task_id,run_id,try_number,ti_id,map_index}` · `+{category}` (warning) · `+{bundle_name,bundle_version,dag_file,...}` (dòng parse).
>   Thông điệp người đọc nằm ở `event` → phải format, KHÔNG `str(dict)` (sẽ ra repr Python không đọc được trên terminal UI).
> - `continuation_token` là cursor fetch tăng dần native của Airflow (null khi log đã hết) — cân nhắc dùng thay cho offset-slicing thủ công.

- [ ] **Step 3: Bổ sung endpoints vào `backend/platform/app/api.py`** (lazy import — creds chỉ require khi gọi thật)

```python
# backend/platform/app/api.py — bổ sung
class TestRunBody(BaseModel):
    dag_id: str | None = None


@router.post("/trigger/test-run")          # prefix router đã là /api — KHÔNG lặp /api ở đây
def trigger_test_run(body: TestRunBody):
    from app.airflow_client import trigger_dag_run
    dag_ids = store.get_active_dag_ids()
    dag_id = body.dag_id or (dag_ids[0] if dag_ids else None)
    if not dag_id:
        raise HTTPException(status_code=404, detail="chưa có DAG compiled nào — Apply bundle trước")
    return {"dag_id": dag_id, "dag_run_id": trigger_dag_run(dag_id, conf={"test": "true"})}


@router.get("/dags")
def dags():
    from app.airflow_client import list_dags
    return {"dags": list_dags()}


@router.get("/dag-run/{dag_id}/{dag_run_id}/logs")
def dag_run_logs(dag_id: str, dag_run_id: str, task_id: str = "dbt_build", offset: int = 0):
    """Polling có offset — client giữ next_offset, không nhận lại log cũ (v1 WS gửi
    lại toàn bộ mỗi giây). task_id mặc định dbt_build; UI có thể poll từng task."""
    from app.airflow_client import get_dag_run_state, get_task_log
    state = get_dag_run_state(dag_id, dag_run_id)
    try:
        lines = get_task_log(dag_id, dag_run_id, task_id)
    except Exception:
        lines = []          # task chưa chạy tới -> chưa có log
    return {"lines": lines[offset:], "next_offset": len(lines), "state": state}
```

- [ ] **Step 4: Chạy test, verify PASS + commit**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/ -v
git add backend/platform/app/airflow_client.py backend/platform/app/api.py backend/platform/tests/test_airflow_client.py
git commit -m "feat(api): airflow rest client v2 (jwt, trigger, guard, log offset polling)"
```

---

### Task 8: Web UI scaffold — Next.js 16 + Route Handler proxy + 4 pages (khối 3)

**Files:**
- Create: `frontend/package.json`, `frontend/next.config.mjs`, `frontend/tailwind.config.ts`, `frontend/postcss.config.mjs`, `frontend/tsconfig.json`
- Create: `frontend/src/app/api/[...path]/route.ts` (proxy runtime — thay `rewrites()`)
- Create: `frontend/public/.gitkeep` (v1 thiếu folder `public/` → `frontend/Dockerfile` fail ở `COPY /app/public`)
- Create: `frontend/src/app/layout.tsx`, `frontend/src/app/globals.css`, `frontend/src/app/page.tsx`
- Create: `frontend/src/app/{dlt,dbt,pipelines,workspace}/page.tsx` (placeholder)
- Create: `frontend/src/lib/api.ts`

**Interfaces:**
- Consumes: FastAPI (Task 6–7) qua **Route Handler proxy same-origin** — browser gọi `/api/*` trên chính origin của web, Route Handler (chạy trên Next server) đọc `process.env.PLATFORM_API_URL` **mỗi request** rồi forward sang `platform-api`. Hết CORS, hết `NEXT_PUBLIC_*`, và quan trọng là **thật sự đọc env lúc runtime** — khác `rewrites()` (bị đóng băng vào `routes-manifest.json` lúc build, đã kiểm chứng) và khác `NEXT_PUBLIC_*` (inline lúc build).
- Produces: shell UI 4 route render được, gọi được `/api/health`. Task 9–11 đổ nội dung.

- [ ] **Step 1: Scaffold + deps**

```bash
mkdir -p frontend/src/app/{dlt,dbt,pipelines,workspace} frontend/src/lib frontend/src/components frontend/public
touch frontend/public/.gitkeep
cat > frontend/package.json <<'EOF'
{
  "name": "archetype-dp-web",
  "private": true,
  "version": "0.2.0",
  "scripts": { "dev": "next dev", "build": "next build", "start": "next start" },
  "dependencies": {
    "@monaco-editor/react": "4.7.0",
    "@xyflow/react": "12.11.3",
    "next": "16.3.0",
    "react": "19.2.8",
    "react-dom": "19.2.8"
  },
  "devDependencies": {
    "typescript": "^5.6.2",
    "tailwindcss": "^3.4.13",
    "postcss": "^8.4.47",
    "autoprefixer": "^10.4.20",
    "@types/node": "26.2.0",
    "@types/react": "19.2.18",
    "@types/react-dom": "19.2.4"
  },
  "overrides": { "dompurify": "3.4.13" }
}
EOF
cd frontend && npm install
```

- [ ] **Step 2: `frontend/src/app/api/[...path]/route.ts`** — proxy đọc env MỖI REQUEST

> KHÔNG dùng `next.config.mjs` → `rewrites()`: destination bị serialize cứng vào `.next/routes-manifest.json`
> lúc `next build`, nên `PLATFORM_API_URL` đặt lúc container start bị bỏ qua (đã verify thực tế). `next.config.mjs`
> giữ lại nhưng không chứa rewrites cho `/api`.

```typescript
// Proxy runtime: đọc PLATFORM_API_URL mỗi request (KHÔNG cache ở module scope,
// vì module scope chỉ chạy 1 lần khi server khởi động — vẫn còn rủi ro build-time).
// dev: http://localhost:8000 · compose: http://platform-api:8000
export const dynamic = "force-dynamic";   // không prerender/cache route này
export const runtime = "nodejs";          // cần Node runtime để stream body upload

async function proxy(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const base = process.env.PLATFORM_API_URL ?? "http://localhost:8000";
  const { path } = await ctx.params;      // Next 16: params là Promise, phải await
  const url = new URL(req.url);
  const target = `${base}/api/${path.join("/")}${url.search}`;

  // forward nguyên method/header/body; loại host để không lệch Host header
  const headers = new Headers(req.headers);
  headers.delete("host");
  headers.delete("content-length");       // fetch tự tính lại khi stream

  const hasBody = !["GET", "HEAD"].includes(req.method);
  const res = await fetch(target, {
    method: req.method,
    headers,
    body: hasBody ? req.body : undefined,
    // @ts-expect-error duplex bắt buộc khi body là stream (upload multipart /api/plan)
    duplex: hasBody ? "half" : undefined,
    redirect: "manual",
  });

  // trả nguyên body (kể cả nhị phân: /api/export trả zip) + giữ content-type/disposition
  const outHeaders = new Headers(res.headers);
  outHeaders.delete("content-encoding");
  outHeaders.delete("transfer-encoding");
  return new Response(res.body, { status: res.status, headers: outHeaders });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
```

> 3 ca phải chạy đúng, hãy test cả 3: **upload multipart** (`POST /api/plan` — body là stream, cần `duplex: "half"`),
> **tải nhị phân** (`GET /api/export` trả zip — không được decode thành text), và **header `X-API-Token`** đi xuyên qua.

- [ ] **Step 3: `frontend/src/lib/api.ts`** — mọi call là relative path (same-origin qua proxy)

```typescript
async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`API ${res.url} -> ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

export const apiGet = <T>(path: string) => fetch(path).then((r) => handle<T>(r));

export async function apiPlan(file: File) {
  const fd = new FormData();
  fd.append("file", file);
  return handle<any>(await fetch("/api/plan", { method: "POST", body: fd }));
}

export async function apiApply(planId: string, force = false) {
  return handle<any>(await fetch("/api/apply", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plan_id: planId, force }),
  }));
}

export const apiRollback = (id: string) =>
  fetch(`/api/rollback/${id}`, { method: "POST" }).then((r) => handle<any>(r));

export const apiTriggerTestRun = (dagId?: string) =>
  fetch("/api/trigger/test-run", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dag_id: dagId ?? null }),
  }).then((r) => handle<any>(r));

export const apiRunLogs = (dagId: string, runId: string, taskId: string, offset: number) =>
  apiGet<{ lines: string[]; next_offset: number; state: string }>(
    `/api/dag-run/${dagId}/${runId}/logs?task_id=${taskId}&offset=${offset}`);
```

- [ ] **Step 4: `layout.tsx` (nav 4 link) + `globals.css` (@tailwind base/components/utilities) + 4 page placeholder** — pattern giống v1 (giữ nguyên), route `/dlt`, `/dbt`, `/pipelines`, `/workspace`.

- [ ] **Step 5: Build + verify**

```bash
cd frontend && npm run build
# expected: compiled successfully; 5 routes (/, /dlt, /dbt, /pipelines, /workspace)
```

- [ ] **Step 6: Commit**

```bash
git add frontend/
git commit -m "feat(web): next.js scaffold + route handler proxy (same-origin, khong CORS)"
```

---

### Task 9: Page `/workspace` — Import/Export + Plan/Apply dashboard (plan_id flow)

**Files:**
- Create: `frontend/src/components/PlanApplyPanel.tsx`
- Modify: `frontend/src/app/workspace/page.tsx` (replace placeholder)
- Test: UI bằng CDP + screenshot (AGENTS.md)

**Interfaces:**
- Consumes: `apiPlan`/`apiApply`/`apiRollback`/`apiGet("/api/history")`, `GET /api/export` (Task 6).
- Produces: upload `.zip` → **Plan** (bảng diff INSERT/UPDATE/NO-CHANGE/ORPHAN + `plan_id`) → **Apply** (chỉ enable sau khi có plan_id và errors rỗng — đúng flow Terraform, v1 cho Apply thẳng zip bỏ qua review) → history + Rollback + nút **Export** (`<a href="/api/export">`).

- [ ] **Step 1: Viết `frontend/src/components/PlanApplyPanel.tsx`**

```tsx
"use client";
import { useEffect, useState } from "react";
import { apiApply, apiGet, apiPlan, apiRollback } from "@/lib/api";

type Detail = { kind: string; name: string; action: string; reason: string };
type PlanResult = { plan_id: string | null; summary: any; details: Detail[]; errors: string[] };
type Hist = { action: string; apply_id?: string; to_apply_id?: string; created_at?: string; at?: string; summary?: any };

const ACTION_STYLE: Record<string, string> = {
  INSERT: "text-green-700", UPDATE: "text-amber-700",
  "NO-CHANGE": "text-slate-500", ORPHAN: "text-red-700",
};

export default function PlanApplyPanel() {
  const [file, setFile] = useState<File | null>(null);
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [history, setHistory] = useState<Hist[]>([]);
  const [msg, setMsg] = useState("");

  const refreshHistory = () =>
    apiGet<{ items: Hist[] }>("/api/history").then((h) => setHistory(h.items));
  useEffect(() => { refreshHistory(); }, []);

  async function doPlan() {
    if (!file) return;
    const p = await apiPlan(file);
    setPlan(p);
    setMsg(p.errors?.length ? `Plan lỗi: ${p.errors.join("; ")}` : `Plan ${p.plan_id}`);
  }

  async function doApply() {
    if (!plan?.plan_id) return;
    try {
      const r = await apiApply(plan.plan_id);
      setMsg(`Apply: ${r.status} (${r.apply_id ?? ""}) ${r.warnings?.join("; ") ?? ""}`);
      setPlan(null);
      await refreshHistory();
    } catch (e: any) {
      setMsg(`Apply thất bại: ${e.message}`);   // 409 stale -> yêu cầu Plan lại
    }
  }

  async function doRollback(id: string) {
    const r = await apiRollback(id);
    setMsg(`Rollback: ${r.status} -> ${r.apply_id}`);
    await refreshHistory();
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2 items-center flex-wrap">
        <input type="file" accept=".zip" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button onClick={doPlan} disabled={!file} className="px-3 py-1 bg-slate-800 text-white rounded disabled:opacity-40">Plan</button>
        <button onClick={doApply} disabled={!plan?.plan_id || !!plan?.errors?.length}
                className="px-3 py-1 bg-blue-600 text-white rounded disabled:opacity-40">
          Apply {plan?.plan_id ? `(${plan.plan_id})` : ""}
        </button>
        <a href="/api/export" className="px-3 py-1 border rounded">Export workspace (.zip)</a>
      </div>
      {msg && <p className="text-sm text-slate-600">{msg}</p>}
      {plan?.errors?.length ? (
        <ul className="text-sm text-red-700 list-disc pl-5">{plan.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
      ) : null}
      {plan?.details?.length ? (
        <table className="w-full text-sm border">
          <thead><tr className="bg-slate-100 text-left"><th className="p-1">Kind</th><th>Name</th><th>Action</th><th>Reason</th></tr></thead>
          <tbody>{plan.details.map((d, i) => (
            <tr key={i} className="border-t">
              <td className="p-1">{d.kind}</td><td>{d.name}</td>
              <td className={ACTION_STYLE[d.action] ?? ""}>{d.action}</td><td>{d.reason}</td>
            </tr>))}
          </tbody>
        </table>
      ) : null}
      <h2 className="font-semibold">Lịch sử</h2>
      <table className="w-full text-sm border">
        <thead><tr className="bg-slate-100 text-left"><th className="p-1">action</th><th>apply_id</th><th>thời điểm</th><th>summary</th><th></th></tr></thead>
        <tbody>{history.map((h, i) => (
          <tr key={i} className="border-t">
            <td className="p-1">{h.action}</td><td>{h.apply_id ?? h.to_apply_id}</td>
            <td>{h.created_at ?? h.at}</td><td>{h.summary ? JSON.stringify(h.summary) : ""}</td>
            <td>{h.action === "apply" && h.apply_id && (
              <button onClick={() => doRollback(h.apply_id!)} className="text-red-600">Rollback về đây</button>)}</td>
          </tr>))}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 2: Đổ vào `frontend/src/app/workspace/page.tsx`** (heading + `<PlanApplyPanel />` — như v1).

- [ ] **Step 3: Start stack dev + CDP test (AGENTS.md)**

```bash
cd backend/platform && source .venv/bin/activate && uvicorn app.main:app --host 0.0.0.0 --port 8000 &
cd frontend && npm run dev &
```

```text
CDP mô phỏng người dùng thật:
1. mở http://localhost:3000/workspace
2. upload bundle.zip mẫu (kéo file thật qua input)
3. click "Plan" -> bảng diff + plan_id hiện; nút Apply enable
4. click "Apply" -> history có record mới; click "Rollback về đây" trên record cũ -> status rolled_back
5. click "Export workspace (.zip)" -> file tải về
6. Screenshot: bảng diff, history sau apply, sau rollback
```

- [ ] **Step 4: Commit**

```bash
git add frontend/src/
git commit -m "feat(web): workspace page - plan_id flow + export + history/rollback"
```

---

### Task 10: Page `/dlt` — source list + Monaco + Test Run (polling log có offset)

**Files:**
- Create: `frontend/src/components/MonacoYaml.tsx`
- Create: `frontend/src/components/RunTerminal.tsx`
- Modify: `frontend/src/app/dlt/page.tsx` (replace placeholder)
- Test: UI bằng CDP + screenshot

**Interfaces:**
- Consumes: `GET /api/workspace/sources`, `POST /api/trigger/test-run`, `GET /api/dag-run/.../logs?offset=` (Task 6–7).
- Produces: danh sách source active; Monaco YAML viewer/editor spec; **Test Run** = trigger DAG compiled qua Airflow REST (worker chạy — control plane không chạy dlt) + terminal poll log 1.5s/lần theo offset, dừng khi state `success|failed`.

- [ ] **Step 1: `frontend/src/components/MonacoYaml.tsx`** — như v1 (Editor `defaultLanguage="yaml"`, theme `vs-dark`, height 400).

- [ ] **Step 2: Viết `frontend/src/components/RunTerminal.tsx`**

```tsx
"use client";
import { useEffect, useRef, useState } from "react";
import { apiRunLogs } from "@/lib/api";

export default function RunTerminal({ dagId, runId, taskId = "dbt_build" }:
  { dagId: string; runId: string; taskId?: string }) {
  const [lines, setLines] = useState<string[]>([]);
  const [state, setState] = useState("running");
  const offset = useRef(0);

  useEffect(() => {
    offset.current = 0;
    setLines([]);
    const timer = setInterval(async () => {
      try {
        const r = await apiRunLogs(dagId, runId, taskId, offset.current);
        if (r.lines.length) setLines((prev) => [...prev, ...r.lines]);
        offset.current = r.next_offset;      // offset -> không nhận lại log cũ
        setState(r.state);
        if (r.state === "success" || r.state === "failed") clearInterval(timer);
      } catch { /* giữ poll — Airflow có thể chưa sẵn sàng */ }
    }, 1500);
    return () => clearInterval(timer);
  }, [dagId, runId, taskId]);

  return (
    <div>
      <p className="text-xs text-slate-500">run: {runId} — state: {state}</p>
      <pre className="bg-black text-green-400 text-xs p-3 h-48 overflow-auto whitespace-pre-wrap">
        {lines.join("\n") || "(chờ log từ worker...)"}
      </pre>
    </div>
  );
}
```

- [ ] **Step 3: Viết `frontend/src/app/dlt/page.tsx`**

```tsx
"use client";
import { useEffect, useState } from "react";
import MonacoYaml from "@/components/MonacoYaml";
import RunTerminal from "@/components/RunTerminal";
import { apiGet, apiTriggerTestRun } from "@/lib/api";

export default function DltPage() {
  const [sources, setSources] = useState<any[]>([]);
  const [yaml, setYaml] = useState("# chọn source để xem spec");
  const [run, setRun] = useState<{ dag_id: string; dag_run_id: string } | null>(null);

  useEffect(() => {
    apiGet<{ sources: any[] }>("/api/workspace/sources").then((d) => setSources(d.sources));
  }, []);

  async function testRun() {
    // dag_id không hardcode: backend tự lấy DAG compiled đang active
    setRun(await apiTriggerTestRun());
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">dlt — Ingestion Sources</h1>
      <div className="grid grid-cols-2 gap-4">
        <ul className="border rounded divide-y">
          {sources.map((s) => (
            <li key={s.name}>
              <button onClick={() => setYaml(JSON.stringify(s, null, 2))}
                      className="w-full text-left px-3 py-2 hover:bg-slate-100">
                {s.name} <span className="text-xs text-slate-500">({s.pipeline})</span>
              </button>
            </li>))}
        </ul>
        <div className="space-y-2">
          <MonacoYaml value={yaml} onChange={setYaml} />
          <button onClick={testRun} className="px-3 py-1 bg-green-600 text-white rounded">Test Run</button>
          {run && <RunTerminal dagId={run.dag_id} runId={run.dag_run_id} />}
        </div>
      </div>
    </section>
  );
}
```

- [ ] **Step 4: CDP test + screenshot** — cần stack compose (Task 12) cho Test Run thật; ở task này verify list + editor render, Test Run trả lỗi rõ ràng khi Airflow chưa chạy (không trắng trang).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/
git commit -m "feat(web): dlt page - sources + monaco + test-run polling terminal"
```

---

### Task 11: Page `/dbt` — lineage THẬT từ ref()/source() + `/pipelines` — DAG manager

**Files:**
- Modify: `backend/platform/app/api.py` (thêm `GET /api/workspace/lineage`, `POST /api/dags/{dag_id}/pause`)
- Create: `frontend/src/components/LineageGraph.tsx`
- Modify: `frontend/src/app/dbt/page.tsx`, `frontend/src/app/pipelines/page.tsx`
- Test: `backend/platform/tests/test_lineage.py` + CDP screenshot

**Interfaces:**
- Consumes: `get_workspace_docs` (Task 5), `list_dags` (Task 7).
- Produces: lineage edges dựng **từ SQL thật** bằng regex `{{ ref('x') }}` / `{{ source('raw', 'y') }}` (v1 nối node `i-1 → i` tuần tự — placeholder trá hình, vi phạm chính rule placeholder của plan); `/pipelines` list DAG + pause/unpause + trigger.

- [ ] **Step 1: Viết test fail trước** — `backend/platform/tests/test_lineage.py`

```python
from app.api import build_lineage


def test_build_lineage_from_refs():
    models = [
        {"name": "stg_orders", "layer": "staging",
         "sql": "select * from {{ source('raw', 'orders') }}"},
        {"name": "fact_orders", "layer": "facts",
         "sql": "select * from {{ ref('stg_orders') }}"},
    ]
    out = build_lineage(models)
    ids = {n["id"] for n in out["nodes"]}
    assert {"raw.orders", "stg_orders", "fact_orders"} <= ids
    assert {"source": "raw.orders", "target": "stg_orders"} in out["edges"]
    assert {"source": "stg_orders", "target": "fact_orders"} in out["edges"]
```

- [ ] **Step 2: Verify FAIL, rồi bổ sung vào `backend/platform/app/api.py`**

```python
# backend/platform/app/api.py — bổ sung
import re as _re

_REF_RE = _re.compile(r"{{\s*ref\(\s*['\"]([\w.]+)['\"]\s*\)\s*}}")
_SOURCE_RE = _re.compile(r"{{\s*source\(\s*['\"](\w+)['\"]\s*,\s*['\"]([\w.]+)['\"]\s*\)\s*}}")


def build_lineage(models: list[dict]) -> dict:
    """Nodes + edges từ ref()/source() trong SQL — lineage thật, không nối tuần tự giả."""
    nodes = [{"id": m["name"], "layer": m.get("layer") or "staging"} for m in models]
    edges, source_nodes = [], {}
    for m in models:
        sql = m.get("sql") or ""
        for src_name, table in _SOURCE_RE.findall(sql):
            sid = f"{src_name}.{table}"
            source_nodes[sid] = {"id": sid, "layer": "raw"}
            edges.append({"source": sid, "target": m["name"]})
        for ref in _REF_RE.findall(sql):
            edges.append({"source": ref, "target": m["name"]})
    return {"nodes": list(source_nodes.values()) + nodes, "edges": edges}


@router.get("/workspace/lineage")
def workspace_lineage():
    docs = store.get_workspace_docs()
    models = [{"name": d.metadata.name, "layer": (d.spec or {}).get("layer"),
               "sql": (d.spec or {}).get("sql", "")}
              for d in docs if d.kind == "dbt_model"]
    return build_lineage(models)


@router.post("/dags/{dag_id}/pause")
def pause_dag(dag_id: str, is_paused: bool = True):
    from app.airflow_client import _request
    return _request("PATCH", f"/dags/{dag_id}", {"is_paused": is_paused})
```

- [ ] **Step 3: `frontend/src/components/LineageGraph.tsx`** — layout theo layer (cột x = raw/staging/intermediate/dwh/mart), node/edge từ `/api/workspace/lineage`:

```tsx
"use client";
import { useMemo } from "react";
import { ReactFlow, Background, type Node, type Edge } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

const LAYER_X: Record<string, number> = {
  raw: 0, staging: 1, intermediate: 2, dimensions: 3, facts: 3, marts: 4,
};

export default function LineageGraph({ data }:
  { data: { nodes: { id: string; layer: string }[]; edges: { source: string; target: string }[] } }) {
  const { nodes, edges } = useMemo(() => {
    const counters: Record<string, number> = {};
    const nodes: Node[] = data.nodes.map((n) => {
      const col = LAYER_X[n.layer] ?? 1;
      const row = (counters[n.layer] = (counters[n.layer] ?? 0) + 1);
      return { id: n.id, position: { x: col * 220 + 40, y: row * 90 }, data: { label: n.id } };
    });
    const edges: Edge[] = data.edges.map((e, i) => ({ id: `e${i}`, ...e }));
    return { nodes, edges };
  }, [data]);
  return (
    <div style={{ height: 420 }} className="border rounded">
      <ReactFlow nodes={nodes} edges={edges} fitView><Background /></ReactFlow>
    </div>
  );
}
```

- [ ] **Step 4: `frontend/src/app/dbt/page.tsx`** — fetch `/api/workspace/lineage` + `<LineageGraph/>` + Monaco hiển thị SQL model chọn từ `/api/workspace/models`. **`frontend/src/app/pipelines/page.tsx`** — fetch `/api/dags`, mỗi row: `dag_id`, schedule, nút Trigger (`apiTriggerTestRun(dag_id)`) và Pause/Unpause (`POST /api/dags/{id}/pause`).

- [ ] **Step 5: Test + build + commit**

```bash
cd backend/platform && source .venv/bin/activate && python -m pytest tests/ -v
cd frontend && npm run build
# CDP: /dbt hiển thị graph đúng edges theo ref, /pipelines list dags; screenshot từng trang
git add backend/platform/ frontend/src/
git commit -m "feat(web): real ref-based lineage + pipelines dag manager"
```

---

### Task 12: Compose integration — GIỮ DAGS_FOLDER, symlink platform dags, tune hot-reload (khối 4)

**Files:**
- Create: `backend/platform/Dockerfile`, `frontend/Dockerfile`
- Create: `docker-compose.platform.yml`
- Create: symlink `backend/airflow/dags/platform` + `.gitignore` entry `workspace/`
- Modify: worker image requirements (thêm `dlt[sql_database]`, `pymssql`, `pymysql` — pin, mục 7)
- Test: boot stack + curl health + verify CẢ `daily_elt` cũ LẪN DAG compiled đều hiện

**Interfaces:**
- Consumes: compose gốc (mọi service Airflow đã mount `./backend/airflow/dags:/opt/airflow/dags` qua anchor chung), Airflow REST, workspace dir.
- Produces: `platform-api` + `platform-web` chạy 24/7; workspace bind-mount `./workspace` chia sẻ cho platform-api + 4 service Airflow; DAG compiled xuất hiện qua symlink — **KHÔNG đổi `AIRFLOW__CORE__DAGS_FOLDER`** (v1 đổi → `daily_elt` biến mất → tự mâu thuẫn với Task e2e "Plan B vẫn green").

- [ ] **Step 1: Symlink + gitignore + workspace dir**

```bash
mkdir -p workspace
echo "workspace/" >> .gitignore
# symlink RELATIVE trong repo dags -> broken trên host (vô hại), valid trong container
ln -s /opt/platform/workspace/current/build/dags backend/airflow/dags/platform
git add .gitignore backend/airflow/dags/platform
```

> Airflow dag-processor scan `DAGS_FOLDER` theo symlink (`os.walk(followlinks=True)`); khi chưa có `current` thì symlink broken → Airflow bỏ qua, không lỗi. **Verify khi execute**: sau apply đầu tiên, `airflow dags list` phải thấy cả `daily_elt` lẫn `daily_elt_sales`.

- [ ] **Step 2: `backend/platform/Dockerfile`**

```dockerfile
FROM python:3.11-slim

WORKDIR /srv
COPY backend/platform/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/platform/app ./app

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

- [ ] **Step 3: `frontend/Dockerfile`** (public/ đã tồn tại từ Task 8 — v1 fail ở đây)

```dockerfile
FROM node:20-alpine AS deps
WORKDIR /app
COPY frontend/package.json web/package-lock.json* ./
RUN npm ci || npm install

FROM node:20-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY web/ .
RUN npm run build

FROM node:20-alpine AS run
WORKDIR /app
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
EXPOSE 3000
CMD ["npm", "run", "start"]
```

- [ ] **Step 4: `docker-compose.platform.yml`**

```yaml
# Override platform: KHÔNG đổi DAGS_FOLDER — DAG compiled vào Airflow qua symlink
# backend/airflow/dags/platform -> /opt/platform/workspace/current/build/dags.
# Mount ./workspace vào 4 service Airflow để symlink resolve được (compose merge
# volumes theo kiểu APPEND vào anchor chung — mount ./backend/airflow/dags cũ vẫn còn).
services:
  platform-api:
    build: { context: ., dockerfile: backend/platform/Dockerfile }
    environment:
      PLATFORM_WORKSPACE_DIR: /opt/platform/workspace
      PLATFORM_AIRFLOW_API_URL: http://airflow-api-server:8080
      PLATFORM_AIRFLOW_USERNAME: ${AIRFLOW_ADMIN_USER}
      PLATFORM_AIRFLOW_PASSWORD: ${AIRFLOW_ADMIN_PASSWORD}
      PLATFORM_API_TOKEN: ${PLATFORM_API_TOKEN}
      PLATFORM_CONNECTION_NAMES: ${PLATFORM_CONNECTION_NAMES:-}
    volumes:
      - ./workspace:/opt/platform/workspace
    ports: ["8000:8000"]
    networks: [airflow-net]
    depends_on:
      airflow-api-server:
        condition: service_healthy

  platform-web:
    build: { context: ., dockerfile: frontend/Dockerfile }
    environment:
      PLATFORM_API_URL: http://platform-api:8000   # Route Handler đọc mỗi request (KHÔNG rewrites, KHÔNG NEXT_PUBLIC)
    ports: ["3000:3000"]
    networks: [airflow-net]

  # Hot-reload: mặc định dag-processor re-parse mỗi 30s+ — "pickup trong giây" của spec
  # cần tune. 10s là cân bằng CPU/latency cho Phase 1.
  airflow-dag-processor:
    volumes: [ "./workspace:/opt/platform/workspace" ]
    environment:
      AIRFLOW__DAG_PROCESSOR__MIN_FILE_PROCESS_INTERVAL: "10"
      AIRFLOW__DAG_PROCESSOR__REFRESH_INTERVAL: "10"
  airflow-scheduler:
    volumes: [ "./workspace:/opt/platform/workspace" ]
  airflow-api-server:
    volumes: [ "./workspace:/opt/platform/workspace" ]
  airflow-worker:
    volumes: [ "./workspace:/opt/platform/workspace" ]
    environment:
      # Connections Registry (Task 3): giá trị THẬT chỉ ở worker — ví dụ trong .env:
      # PLATFORM_CONN_NAVISION_PROD=mssql+pymssql://user:pass@navision-host/NAV
      # PLATFORM_CONN_MYSQL_ORDERS=mysql+pymysql://user:pass@mysql-host/orders
      PLATFORM_CONN_NAVISION_PROD: ${PLATFORM_CONN_NAVISION_PROD:-}
      PLATFORM_CONN_MYSQL_ORDERS: ${PLATFORM_CONN_MYSQL_ORDERS:-}
```

> ⚠️ Verify khi execute: tên config `AIRFLOW__DAG_PROCESSOR__*` với Airflow 3.3 config reference (section đổi giữa 2.x→3.x). Worker image: thêm `dlt[sql_database]==1.29.1`, `pymssql`, `pymysql` (pin exact) vào requirements của worker image rồi rebuild — đúng quy trình mục 6/7 (đổi dependency = rebuild image qua CI, không mount thêm).

- [ ] **Step 5: Boot + verify**

```bash
docker compose -f docker-compose.yml -f docker-compose.platform.yml up -d --build
curl -s http://localhost:8000/api/health                     # {"status":"ok",...}
docker compose -f docker-compose.yml -f docker-compose.platform.yml exec airflow-scheduler airflow dags list
# expected: daily_elt (cũ) VẪN CÒN; sau khi apply bundle qua UI -> daily_elt_<pipeline> xuất hiện <=10-20s
```

- [ ] **Step 6: CDP test end-to-end** — `/workspace` apply bundle mẫu → `/pipelines` thấy DAG mới → Trigger → `/dlt` Test Run terminal có log worker → kiểm tra bảng trong schema `raw` → screenshot từng bước.

- [ ] **Step 7: Commit**

```bash
git add backend/platform/Dockerfile frontend/Dockerfile docker-compose.platform.yml .gitignore backend/airflow/dags/platform
git commit -m "feat(infra): platform services + workspace mount + dags symlink (giu DAGS_FOLDER)"
```

---

### Task 13: Migration — seed bundle từ repo hiện tại + parity e2e

**Files:**
- Create: `scripts/make_seed_bundle.py`
- Create: `examples/` (output bundle mẫu, commit làm tài liệu)
- Test: apply seed bundle qua API + `scripts/e2e_elt.sh` vẫn green

**Interfaces:**
- Consumes: dbt models hiện có (`backend/dbt/models/**`), cấu trúc `daily_elt` hiện có, API Plan/Apply (Task 6).
- Produces: bundle `.zip` phản chiếu pipeline hiện tại (kiểu `terraform import` — thế giới cũ có đường vào thế giới declarative; v1 thiếu hẳn bước này → 2 hệ song song vĩnh viễn không có lộ trình hợp nhất).

- [ ] **Step 1: Viết `scripts/make_seed_bundle.py`** — đọc `backend/dbt/models/**/**.sql` + `schema.yml` sinh `dbt_model` YAML (layer từ tên folder, SQL giữ nguyên `ref()`/`source()`); sinh 2 `dlt_source` YAML (`navision`, `mysql` — connection `navision_prod`/`mysql_orders`, bảng theo `dlt/` hiện có); sinh `dag.yaml` pipeline `sales` khớp sơ đồ `daily_elt`; đóng gói `seed_bundle.zip` + giải nén bản copy vào `examples/seed_bundle/` để làm tài liệu bundle chuẩn.

- [ ] **Step 2: Apply seed + verify parity**

```bash
python scripts/make_seed_bundle.py --out /tmp/seed_bundle.zip
curl -s -H "X-API-Token: $PLATFORM_API_TOKEN" -F "file=@/tmp/seed_bundle.zip" http://localhost:8000/api/plan
# review diff (toàn INSERT) -> apply bằng plan_id trả về
curl -s -H "X-API-Token: $PLATFORM_API_TOKEN" -H "Content-Type: application/json" \
     -d '{"plan_id": "<plan_id>"}' http://localhost:8000/api/apply
# verify: dag daily_elt_sales xuất hiện; trigger nó; dbt build green trên schema staging/dwh/mart
bash scripts/e2e_elt.sh          # Plan B smoke — daily_elt CŨ vẫn green (không đụng)
```

> Ghi chú lộ trình: khi seed bundle chạy ổn định 1 thời gian, việc gỡ `daily_elt` cũ (để platform là single source) là quyết định riêng ngoài scope plan này — 2 DAG dùng chung schema `raw`/`staging` nên KHÔNG bật schedule song song cả hai (pause 1 trong 2 ngay sau apply seed).

- [ ] **Step 3: Commit**

```bash
git add scripts/make_seed_bundle.py examples/
git commit -m "feat(platform): seed bundle migration tu repo hien tai + parity e2e"
```

---

### Task 14: Security hardening + docs chốt (mục 11)

**Files:**
- Modify: `SECURITY.md`, `README.md`
- Modify: `docs/superpowers/plans/README-deploy.md` (runbook platform)

- [ ] **Step 1: Cập nhật `SECURITY.md`**

```markdown
Đã làm (bổ sung Declarative Platform v2):
- [x] Control plane (FastAPI) KHÔNG chạy dlt/dbt — mọi thực thi qua Airflow REST v2 + JWT (mục 2)
- [x] Secrets KHÔNG vào bundle: connection reference theo tên; giá trị thật chỉ ở env worker (PLATFORM_CONN_*)
- [x] Export = bundle source (không compiled, không secret) — roundtrip import NO-CHANGE
- [x] Platform API bảo vệ bằng PLATFORM_API_TOKEN (X-API-Token) — apply là bề mặt RCE nếu mở
- [x] Apply = plan_id đã duyệt (không TOCTOU) + file lock + version immutable + rollback không git
- [x] Roles theo tầng: dlt_user (raw), dbt_user (staging/dwh/mart), bi_user (mart read-only)
- [ ] TLS cho platform-api/platform-web (trước go-live; hiện chỉ bind trong VM)
- [ ] RBAC người dùng Web UI (admin vs engineer vs viewer) — Phase 2
- [ ] Giới hạn notify_command trong bundle (hiện là bash tự do trên worker — chỉ chấp nhận
      khi bundle đến từ người vận hành tin cậy; cân nhắc allowlist lệnh ở Phase 2)
```

- [ ] **Step 2: Cập nhật `README.md`** — mục Platform: workspace layout (`versions/<id>/{bundle,build}`, `plans/`, `current`), flow Plan→Apply→Rollback, connections registry, cách thêm connection mới (.env + rebuild không cần — chỉ restart worker).

- [ ] **Step 3: Runbook `README-deploy.md`** — deploy platform (compose 2 file), rollback (`POST /api/rollback/{apply_id}` hoặc UI), khôi phục khi symlink hỏng (`ln -sfn versions/<id> current`), GC/backup thư mục `workspace/`.

- [ ] **Step 4: E2E cuối + commit**

```bash
bash scripts/e2e_elt.sh
docker compose -f docker-compose.yml -f docker-compose.platform.yml ps
curl -s http://localhost:8000/api/health
git add SECURITY.md README.md docs/superpowers/plans/README-deploy.md
git commit -m "docs: platform v2 security checklist + runbook"
```

---

## Self-Review (writing-plans skill)

**1. Spec coverage (spec 2026-08-13 + architecture phase1):**
- Bundle zip `system.yaml` + `pipelines/*/sources|models|dag`: Task 1–2 (schema/validator/zipper, normalize root folder). ✓
- Plan (lint + diff + lineage validation): Task 1 (validator: kind/connection/dag-refs) + Task 2 (diff INSERT/UPDATE/NO-CHANGE/ORPHAN) + Task 11 (lineage thật). Connectivity check = TODO(POC) có chủ đích (control plane không giữ credential nguồn — mục 9). ✓
- Apply (compile + write + hot-reload): Task 4 (compilers) + Task 5 (version store atomic) + Task 12 (symlink + tune interval). Git commit của spec **thay đổi có chủ đích** → version immutable không git (bitex_refactor, user đã chốt). ✓
- Dual UX 4 pages: Task 8–11. Export/Import: Task 6 + 9 (roundtrip test). ✓
- Mục 2 (Celery, control plane sạch): Task 6–7 — REST v2 + JWT, không subprocess. ✓ Mục 6/7 (immutable image, pin): deps mới pin trong worker image, Task 12. ✓ Mục 9 (roles + secrets): connections registry Task 3. ✓ Mục 10 (1 task dbt_build): dag_compiler Task 4. ✓ Mục 11: Task 14. ✓

**2. Các bug v1 đã fix trong v2:** route `/api/api/*`; thiếu CORS/`NEXT_PUBLIC` build-time (→ rewrites proxy); `airflow.operators.bash` không tồn tại ở Airflow 3 (→ providers.standard + airflow.sdk, khớp `daily_elt.py`); đổi `DAGS_FOLDER` xóa DAG cũ (→ symlink, giữ nguyên); test order-dependent + KeyError noop (→ conftest tmp_path per-test, apply theo plan_id); env `PLATFORM_PLATFORM_WORKSPACE_DIR` (→ field `workspace_dir`); zip có folder gốc (→ `_strip_root_prefix`); `pipeline_name` dlt dùng chung (→ unique per source); `frontend/Dockerfile` COPY public thiếu (→ tạo từ scaffold); package `platform` shadow stdlib (→ package `app`, không `platform/__init__.py`); symlink swap không atomic (→ temp + `os.replace`); mask secret phá roundtrip (→ connections registry); lineage giả (→ ref/source parse); WS duplicate log (→ polling offset); snapshot dead-code (→ bỏ); `get_active_dag_id` lấy file đầu (→ list).

**3. Type/name consistency:** `app.bundle.schema` (ResourceDoc/WorkspaceDoc/SourceSpec/ModelSpec/DagSpec) ↔ validator ↔ diff ↔ compiler ↔ store ↔ apply_engine ↔ api nhất quán; `plan_id`/`apply_id`/`base_apply_id` xuyên suốt plan_store → apply_engine → api → UI; env `PLATFORM_WORKSPACE_DIR`/`PLATFORM_AIRFLOW_*`/`PLATFORM_API_TOKEN`/`PLATFORM_CONN_*`/`PLATFORM_CONNECTION_NAMES` nhất quán config.py ↔ compose ↔ compiled code; DAG id `daily_elt_{pipeline}`, tasks `dlt_<source>`/`dbt_build`/`dbt_test`/`refresh_notify` khớp mục 10 và `daily_elt.py`; dbt `profile: archetype` khớp profiles worker.

**4. Điểm cần verify lúc execute (đánh dấu ⚠️ tại chỗ):** chữ ký `sql_table` (incremental/chunk_size) với dlt 1.29.1; shape response log + filter `state` của Airflow 3.3 REST; tên config `AIRFLOW__DAG_PROCESSOR__*`; dag-processor follow symlink (smoke ngay Task 12 Step 5). Đây là các điểm phụ thuộc version — plan chỉ định verify tại task tương ứng thay vì khẳng định chay.

**5. Giới hạn trung thực (đã ghi trong plan):** mixed-version khi apply giữa lúc DAG chạy (guard + force, pin trọn run cần git-based bundle — ngoài trade-off đã chốt); `notify_command` là bash tự do (ghi SECURITY.md, allowlist Phase 2); connectivity check hoãn POC; 2 DAG (cũ + seed) không schedule song song (pause 1).

---

## Execution Handoff

**Plan saved** tại `docs/superpowers/plans/2026-08-13-declarative-data-platform.md` (v2). Hai lựa chọn chạy:
**1. Subagent-Driven (recommended)** — dispatch subagent mới mỗi task, review giữa task.
**2. Inline Execution** — chạy trong session này bằng executing-plans, kiểm tra theo checkpoint.



