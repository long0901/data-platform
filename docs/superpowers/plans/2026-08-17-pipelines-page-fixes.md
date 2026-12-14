# Pipelines Page Fixes, Cleanup & Phase C Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khắc phục triệt để các lỗi chặn tính năng (B1–B8), dọn dẹp tàn dư khái niệm pipeline (C1–C2), và bổ sung tính năng Phase C (G1: Expandable run history, RunTerminal log, per-model dbt status) trên trang `/pipelines`.

**Architecture:** Backend bổ sung `no_dbt` vào `_ALLOWED_SPEC_KEYS`, trích xuất `downstream_models` chính xác từ `dbt/lineage.json`, vá connection leak và bảo vệ endpoint `dag_id`; Frontend chuẩn hóa fallback `dag_id`, modal edit/delete an toàn, bổ sung Expandable Row cho mỗi DAG hiển thị Recent Runs, `RunTerminal` live logs và bảng per-model dbt results.

**Tech Stack:** FastAPI, Python 3.11, Next.js 16 (Turbopack), React 19, Tailwind CSS, Playwright E2E.

## Global Constraints
- Tuân thủ quy tắc `AGENTS.md`: commit local sau mỗi task hoàn thành (KHÔNG push).
- Không dùng `dbt_utils`. Mọi lệnh chạy trong container hoặc tool bash.
- Mọi thay đổi UI bắt buộc chạy E2E CDP browser automation và chụp ảnh màn hình lưu vào Artifacts Directory.

---

### Task 1: (B1) Bổ sung `no_dbt` vào `_ALLOWED_SPEC_KEYS` trong `dag_edit.py`

**Files:**
- Modify: `backend/platform/app/bundle/dag_edit.py:18-21`
- Test: `backend/platform/tests/test_dag_edit.py`

**Interfaces:**
- Consumes: `_sanitize_dag_spec` in `dag_edit.py`
- Produces: Cho phép lưu `no_dbt: true` hoặc `no_dbt: false` khi gọi `upsert_dag_in_bundle` mà không bị HTTP 400.

- [ ] **Step 1: Viết failing test**

```python
# Thêm vào backend/platform/tests/test_dag_edit.py
def test_upsert_dag_in_bundle_supports_no_dbt():
    from app.bundle.dag_edit import upsert_dag_in_bundle, _sanitize_dag_spec
    spec = {
        "schedule": "@hourly",
        "dlt_sources": ["orders"],
        "no_dbt": True,
    }
    sanitized = _sanitize_dag_spec(spec)
    assert sanitized["no_dbt"] is True

    entries = {}
    updated = upsert_dag_in_bundle(entries, "ingest_fast", spec)
    assert "dags/ingest_fast.yaml" in updated
    doc = yaml.safe_load(updated["dags/ingest_fast.yaml"])
    assert doc["spec"]["no_dbt"] is True
```

- [ ] **Step 2: Chạy test để xác nhận fail**

Run: `pytest backend/platform/tests/test_dag_edit.py::test_upsert_dag_in_bundle_supports_no_dbt`
Expected: FAIL with `ValueError: spec chứa key không hỗ trợ: ['no_dbt']`

- [ ] **Step 3: Cập nhật code `dag_edit.py`**

```python
# backend/platform/app/bundle/dag_edit.py
_ALLOWED_SPEC_KEYS = {
    "dag_id", "schedule", "catchup", "dlt_sources", "dbt_selector", "no_dbt", "notify_command",
}
```

- [ ] **Step 4: Chạy lại test để xác nhận pass**

Run: `pytest backend/platform/tests/test_dag_edit.py`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/bundle/dag_edit.py backend/platform/tests/test_dag_edit.py
git commit -m "fix(dag_edit): allow no_dbt in dag spec sanitize"
```

---

### Task 2: (B2) Đọc đúng `dbt/lineage.json` cho `downstream_models`

**Files:**
- Modify: `backend/platform/app/store.py`
- Modify: `backend/platform/app/compiler/dbt_manifest_lineage.py`
- Modify: `backend/platform/app/ingestion_status.py:215-235,560-580`
- Test: `backend/platform/tests/test_dbt_manifest_lineage.py`

**Interfaces:**
- Consumes: `current/build/dbt/lineage.json` (sinh ra từ dbt parse)
- Produces: `store.get_current_dbt_lineage()` & `find_downstream_models_from_lineage(dest_table, lineage) -> list[str]`

- [ ] **Step 1: Viết failing test cho `find_downstream_models_from_lineage`**

```python
# backend/platform/tests/test_dbt_manifest_lineage.py
def test_find_downstream_models_from_lineage_graph():
    from app.compiler.dbt_manifest_lineage import find_downstream_models_from_lineage
    lineage = {
        "origin": "manifest",
        "nodes": [
            {"id": "raw.orders", "name": "orders", "type": "source"},
            {"id": "stg_orders", "name": "stg_orders", "type": "model"},
            {"id": "int_orders", "name": "int_orders", "type": "model"},
            {"id": "mart_sales", "name": "mart_sales", "type": "model"},
            {"id": "raw.customers", "name": "customers", "type": "source"},
            {"id": "stg_customers", "name": "stg_customers", "type": "model"},
        ],
        "edges": [
            {"source": "raw.orders", "target": "stg_orders"},
            {"source": "stg_orders", "target": "int_orders"},
            {"source": "int_orders", "target": "mart_sales"},
            {"source": "raw.customers", "target": "stg_customers"},
        ]
    }
    models = find_downstream_models_from_lineage("orders", lineage)
    assert set(models) == {"stg_orders", "int_orders", "mart_sales"}
    assert "stg_customers" not in models
```

- [ ] **Step 2: Chạy test để xác nhận fail**

Run: `pytest backend/platform/tests/test_dbt_manifest_lineage.py::test_find_downstream_models_from_lineage_graph`
Expected: FAIL (function not defined)

- [ ] **Step 3: Cập nhật `store.py`, `dbt_manifest_lineage.py`, `ingestion_status.py`**

1. `backend/platform/app/store.py`:
```python
def get_current_dbt_lineage() -> dict[str, Any] | None:
    """Đọc lineage.json từ current active dbt build."""
    lpath = current_link() / "build" / "dbt" / "lineage.json"
    if lpath.exists():
        try:
            return json.loads(lpath.read_text(encoding="utf-8"))
        except Exception:
            return None
    return None
```

2. `backend/platform/app/compiler/dbt_manifest_lineage.py`:
```python
def find_downstream_models_from_lineage(dest_table: str, lineage: dict[str, Any] | None) -> list[str]:
    """Find all dbt models directly or indirectly downstream from raw.<dest_table> given extracted lineage dict."""
    if not lineage:
        return []
    target_source_id = f"raw.{dest_table}"

    # Build adjacency list: parent -> list of children
    children_map: dict[str, list[str]] = {}
    for edge in lineage.get("edges", []):
        src = edge.get("source")
        tgt = edge.get("target")
        if src and tgt:
            children_map.setdefault(src, []).append(tgt)

    visited: set[str] = set()
    queue = [target_source_id]
    downstream: list[str] = []

    while queue:
        curr = queue.pop(0)
        for child in children_map.get(curr, []):
            if child not in visited:
                visited.add(child)
                downstream.append(child)
                queue.append(child)

    return sorted(downstream)


def find_downstream_models(dest_table: str, manifest: dict[str, Any] | None) -> list[str]:
    if not manifest:
        return []
    lineage = extract_dbt_lineage(manifest)
    return find_downstream_models_from_lineage(dest_table, lineage)
```

3. `backend/platform/app/ingestion_status.py`:
Đổi `manifest = store.get_current_manifest()` sang `lineage = store.get_current_dbt_lineage()`, và `find_downstream_models(dest_table, manifest)` sang `find_downstream_models_from_lineage(dest_table, lineage)`.

- [ ] **Step 4: Chạy test để xác nhận pass**

Run: `pytest backend/platform/tests/test_dbt_manifest_lineage.py`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/store.py backend/platform/app/compiler/dbt_manifest_lineage.py backend/platform/app/ingestion_status.py backend/platform/tests/test_dbt_manifest_lineage.py
git commit -m "fix(lineage): extract downstream models from dbt lineage.json"
```

---

### Task 3: (B4) Sửa Connection Leak trong `ingestion_status.py`

**Files:**
- Modify: `backend/platform/app/ingestion_status.py`

**Interfaces:**
- Sửa cả 2 vị trí query database trong `ingestion_status.py` sử dụng `try ... finally: pool.putconn(conn)` hoặc context manager `app.catalog.get_connection()`.

- [ ] **Step 1: Viết test kiểm tra connection pool không bị cạn sau lỗi**

```python
# backend/platform/tests/test_ingestion_status_leak.py
def test_ingestion_status_no_connection_leak():
    from app.ingestion_status import get_ingestion_status
    # Chạy lặp 20 lần (vượt quá maxconn=10)
    for _ in range(20):
        res = get_ingestion_status()
        assert "sources" in res
```

- [ ] **Step 2: Cập nhật `ingestion_status.py`**

Đảm bảo mọi block lấy `conn = pool.getconn()` đều có cấu trúc:
```python
conn = pool.getconn()
try:
    with conn.cursor(...) as cur:
        ...
finally:
    pool.putconn(conn)
```

- [ ] **Step 3: Chạy test xác nhận pass**

Run: `pytest backend/platform/tests/test_ingestion_status_leak.py`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add backend/platform/app/ingestion_status.py backend/platform/tests/test_ingestion_status_leak.py
git commit -m "fix(ingestion_status): ensure database connections are always returned to pool"
```

---

### Task 4: (B6) Sửa Validation `dag_id` trên API routes

**Files:**
- Modify: `backend/platform/app/api.py:555-630`
- Test: `backend/platform/tests/test_api_dag_routes.py`

**Interfaces:**
- `/api/trigger/test-run`, `/api/dags/{dag_id}/pause`, `/api/dag-run/{dag_id}/{dag_run_id}/logs`, `/api/dag-run/{dag_id}/{dag_run_id}/dbt-results`

- [ ] **Step 1: Viết failing test**

```python
# backend/platform/tests/test_api_dag_routes.py
def test_trigger_rejects_invalid_or_unknown_dag_id(client):
    # 1. Invalid name format
    res = client.post("/api/trigger/test-run", json={"dag_id": "../../evil"})
    assert res.status_code == 400 or res.status_code == 404

    # 2. Unknown active dag
    res = client.post("/api/trigger/test-run", json={"dag_id": "non_existent_dag"})
    assert res.status_code == 404
```

- [ ] **Step 2: Cập nhật validation trong `api.py`**

```python
from app.bundle.validator import NAME_RE

def _validate_active_dag_id(dag_id: str) -> str:
    if not NAME_RE.match(dag_id):
        raise HTTPException(status_code=400, detail=f"dag_id '{dag_id}' không hợp lệ")
    active_dags = store.get_active_dag_ids()
    if dag_id not in active_dags:
        raise HTTPException(status_code=404, detail=f"DAG '{dag_id}' không nằm trong workspace active")
    return dag_id
```
Áp dụng cho `trigger_test_run`, `pause_dag_route`, `get_dag_run_logs`, `get_dbt_results`.

- [ ] **Step 3: Chạy test xác nhận pass**

Run: `pytest backend/platform/tests/test_api_dag_routes.py`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add backend/platform/app/api.py backend/platform/tests/test_api_dag_routes.py
git commit -m "fix(api): validate dag_id against NAME_RE and active dag_ids"
```

---

### Task 5: (C1, C2) Dọn dẹp tàn dư `pipeline` & Minor Backend Cleanups

**Files:**
- Modify: `backend/platform/app/api.py`
- Modify: `backend/platform/app/bundle/validator.py`
- Modify: `backend/platform/app/bundle/dag_edit.py`
- Modify: `backend/platform/app/store.py`
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`

- [ ] **Step 1: Cập nhật code**
  - `validator.py`: Cập nhật regex error message selector phản ánh đúng regex (hỗ trợ `\s`).
  - `dag_edit.py`: Dùng `NAME_RE` thay cho `SAFE_NAME_RE`.
  - `store.py`: Thêm `from typing import Any`.
  - `SourceFormModal.tsx`: Xóa bỏ cột `Pipeline` thừa trong bảng Diff.
  - Xóa bỏ stale comments liên quan đến pipeline.

- [ ] **Step 2: Chạy toàn bộ pytest backend**

Run: `pytest backend/platform/tests/`
Expected: 245+ passed.

- [ ] **Step 3: Commit**

```bash
git add backend/platform/app/ frontend/src/components/ui/SourceFormModal.tsx
git commit -m "chore: cleanup pipeline remnants and minor fixes in validator and store"
```

---

### Task 6: (B3, B5, B7, B8) Frontend Fixes trên `/pipelines` & `PipelineFormModal`

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx`
- Modify: `frontend/src/components/ui/PipelineFormModal.tsx`

- [ ] **Step 1: Cập nhật `pipelines/page.tsx`**
  - B3: Fallback `dagId = (doc.spec?.dag_id as string) || doc.name;`
  - B5: Thêm `expectedInput={deleteConfirm}` vào `ConfirmDangerDialog` khi xóa DAG; xử lý HTTP 423 (Locked).
  - B8: Hiển thị cảnh báo degraded mode khi sub-call fail; chỉ kích hoạt `pendingParse` khi `dags !== null`.
  - C2: Render `PlanResult.warnings` trong Modal review step.
  - Xóa dead field `LastTrigger.at` hoặc dùng format thời gian.

- [ ] **Step 2: Cập nhật `PipelineFormModal.tsx`**
  - B7: Khi Edit, giữ nguyên `initialSpec.dag_id || initialData.name` thay vì ghi đè bằng `name.trim()`.
  - C2: Nới lỏng tag regex thành `/^tag:[A-Za-z0-9_-]+$/`.

- [ ] **Step 3: Chạy lint & typecheck frontend**

Run: `cd frontend && npm run typecheck && npx eslint src/ --quiet`
Expected: 0 errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/app/pipelines/page.tsx frontend/src/components/ui/PipelineFormModal.tsx
git commit -m "fix(pipelines): fix dag_id fallback, safe delete dialog, edit preserving dag_id and degraded mode"
```

---

### Task 7: (G1) Phase C: Expandable Row với Recent Runs, RunTerminal & dbt Results

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx`

- [ ] **Step 1: Cập nhật `pipelines/page.tsx`**
  - Thêm state `expandedDagId: string | null` để quản lý DAG row đang mở rộng.
  - Thêm nút mũi tên (ChevronDown / ChevronRight) ở đầu mỗi hàng DAG.
  - Khi mở rộng:
    1. Render sub-panel với trạng thái run gần nhất (dagRunId, status, duration).
    2. Nút "View Run Logs": Mở `RunTerminal` (`dagId`, `runId`, `taskId="dbt_build"`).
    3. Bảng per-model dbt results: Gọi `apiGetDbtResults(dagId, runId, "dbt_build")` hiển thị danh sách các models dbt (`node`, `resource_type`, `status`, `execution_time`, `message`).
  - Sau khi Trigger run thành công: Tự động mở rộng dòng DAG và kích hoạt `RunTerminal` để theo dõi tiến trình.

- [ ] **Step 2: Chạy lint, typecheck và build frontend**

Run: `cd frontend && npm run typecheck && npx eslint src/ --quiet && npm run build`
Expected: 0 errors, build thành công.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/app/pipelines/page.tsx
git commit -m "feat(pipelines): add expandable row with recent runs, RunTerminal and dbt per-model table"
```

---

### Task 8: (Verification & Visual Evidence) E2E Test Browser Playwright

**Files:**
- Create: `scripts/e2e_pipelines_test.mjs`
- Modify: `walkthrough.md`

- [ ] **Step 1: Viết kịch bản Playwright E2E `scripts/e2e_pipelines_test.mjs`**
  - Khởi động browser với Chrome Playwright.
  - Truy cập `http://localhost:3010/pipelines`. Chụp ảnh 1: `pipelines_overview.png`.
  - Bấm "Create Pipeline DAG" -> Nhập tên `ingest_fast`, chọn Ingestion-Only mode -> Bấm Plan -> Apply. Chụp ảnh 2: `pipelines_ingestion_only_modal.png`.
  - Mở rộng Expandable Row của DAG `daily_elt_sales` -> Kiểm tra vùng Run details, dbt per-model table và RunTerminal. Chụp ảnh 3: `pipelines_expanded_run_details.png`.
  - Bấm nút Delete DAG `ingest_fast` -> Kiểm tra dialog yêu cầu nhập `ingest_fast` để xóa -> Xác nhận xóa. Chụp ảnh 4: `pipelines_delete_modal.png`.

- [ ] **Step 2: Rebuild container & Chạy E2E test**

```bash
docker compose up -d --build platform-api platform-web
node scripts/e2e_pipelines_test.mjs
```

- [ ] **Step 3: Cập nhật `walkthrough.md` với các screenshot minh chứng trực quan**

- [ ] **Step 4: Commit**

```bash
git add scripts/e2e_pipelines_test.mjs walkthrough.md
git commit -m "test(pipelines): verify pipelines page fixes and Phase C features with visual evidence"
```
