# Source File Ingestion & Production Run Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng cơ chế Ingestion hướng sự kiện hoàn chỉnh: Upload file vào Landing Zone (theo subfolder per-source) tự động trigger Pipeline (Airflow DAG) chạy production thật (dlt nạp vào `raw` + dbt chạy downstream `source:raw.<dest>+` + archive file sang `processed/`).

**Architecture:** 
1. `dag_compiler.py`: Biên dịch DAG với hợp đồng `dag_run.conf` (`sources`, `skip_dbt`), lazy import `AirflowSkipException`, `trigger_rule="none_failed_min_one_success"` trên `dbt_build` và Jinja targeted `--select`.
2. `dlt_compiler.py`: Biên dịch `_compile_filesystem_source` chuẩn dlt 1.30: mở file qua `FileItemDict.open()`, streaming batch qua `pyarrow` / `openpyxl`, `pipelines_dir` per-run tạm, `raise_on_failed_jobs()` và di chuyển file sang `LANDING_DIR/processed/<source>/<ts>__<name>`.
3. `landing.py` & `api.py`: Quản lý thư mục con landing per-source (`sales/*.csv` -> `/opt/landing/sales/`), stream upload 50MB, và endpoint `POST /api/trigger/run`.
4. Frontend: Thêm chọn source trên Dropzone, tự động trigger sau khi upload, bổ sung nút `Run` production trên Ingestion Hub.

**Tech Stack:** Python 3.11/3.13, Airflow 3.3.0 (CeleryExecutor, Task SDK), dlt 1.30.0, pyarrow 24.0.0, openpyxl 3.1.5, Next.js 16 (App Router), Tailwind CSS.

## Global Constraints

- **Executor**: Bắt buộc `CeleryExecutor`. Task nặng chạy ở `airflow-worker`, control plane không xử lý data.
- **Roles & Layer**: `dlt_user` ghi `raw`, `dbt_user` đọc `raw` và ghi `staging/intermediate/dwh/mart`.
- **An toàn Injection**: `conf` không mang string selector tự do vào shell. Mapping `{source_name: dest_table}` được nhúng cứng lúc compile và validate qua `require_valid_name`.
- **Commit Local**: Commit sau mỗi task hoàn thành, không push remote.

---

### Task 1: DAG Compiler & Workspace Integration (`dag_compiler.py`, `compiler/__init__.py`)

**Files:**
- Modify: `backend/platform/app/compiler/dag_compiler.py`
- Modify: `backend/platform/app/compiler/__init__.py`
- Create: `backend/platform/tests/test_dag_compiler_targeted.py`

**Interfaces:**
- Consumes: `DagSpec`, `require_valid_name`, `require_valid_selector`
- Produces: `compile_dag(spec: DagSpec, default_dag_id: str, source_dest: dict[str, str] | None = None) -> str`

- [ ] **Step 1: Write failing test for targeted DAG compiler**

```python
# backend/platform/tests/test_dag_compiler_targeted.py
from app.bundle.schema import DagSpec
from app.compiler.dag_compiler import compile_dag


def test_compile_dag_targeted_conf_and_trigger_rule():
    spec = DagSpec(
        dag_id="test_dag",
        schedule="@daily",
        dlt_sources=["sales_src", "orders_src"],
        dbt_selector="tag:daily",
    )
    source_dest = {"sales_src": "sales_raw", "orders_src": "orders_raw"}
    code = compile_dag(spec, "test_dag", source_dest=source_dest)

    assert "AirflowSkipException" in code
    assert 'trigger_rule="none_failed_min_one_success"' in code
    assert "source_dest = {'sales_src': 'sales_raw', 'orders_src': 'orders_raw'}" in code
    assert 'conf.get("skip_dbt")' in code
    assert '--select "source:raw.' in code

    # Test compilation valid python syntax
    compiled = compile(code, "<string>", "exec")
    assert compiled is not None
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_dag_compiler_targeted.py -v`
Expected: FAIL

- [ ] **Step 3: Implement targeted DAG compilation in `dag_compiler.py` and `compiler/__init__.py`**

Update `dag_compiler.py`:
- Thêm `source_dest: dict[str, str] | None = None` vào `compile_dag`.
- Validate từng key/value của `source_dest` bằng `require_valid_name`.
- Trong `make_dlt_callable`: đọc `conf.get("sources")`, nếu có và `source not in sel` -> lazy import `from airflow.sdk.exceptions import AirflowSkipException` (fallback `airflow.exceptions`) và raise `AirflowSkipException`.
- Trong `dbt_build` và `refresh_notify`: thêm `trigger_rule="none_failed_min_one_success"`.
- Trong `dbt_build` và `dbt_test`: thêm Jinja template mapping `source_dest`, guard `skip_dbt`, và targeted `--select`.
- Trong `compiler/__init__.py`: build `source_dest` cho từng DAG từ dlt_source specs (`dest = spec.dest_table or spec.table or name`) và truyền vào `compile_dag`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_dag_compiler_targeted.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/compiler/dag_compiler.py backend/platform/app/compiler/__init__.py backend/platform/tests/test_dag_compiler_targeted.py
git commit -m "feat(compiler): support targeted dag run with skip exception and downstream dbt selector"
```

---

### Task 2: DLT Filesystem Source Compiler & Archiving (`dlt_compiler.py`)

**Files:**
- Modify: `backend/platform/app/compiler/dlt_compiler.py`
- Create: `backend/platform/tests/test_dlt_compiler_filesystem.py`

**Interfaces:**
- Consumes: `DltSourceSpec`, `require_valid_name`
- Produces: `_compile_filesystem_source(name: str, spec: DltSourceSpec) -> str`

- [ ] **Step 1: Write failing test for DLT filesystem source compiler**

```python
# backend/platform/tests/test_dlt_compiler_filesystem.py
from app.bundle.schema import DltSourceSpec
from app.compiler.dlt_compiler import compile_dlt_source


def test_compile_dlt_filesystem_streaming_and_archive():
    spec = DltSourceSpec(
        source_type="filesystem",
        file_format="csv",
        file_glob="sales/*.csv",
        dest_table="daily_sales",
        write_disposition="append",
    )
    code = compile_dlt_source("daily_sales", spec)

    assert "def _archive_ingested_files():" in code
    assert "_INGESTED_FILES" in code
    assert "add_map" in code
    assert "raise_on_failed_jobs" in code
    assert "pipelines_dir" in code
    assert "pyarrow" in code or "openpyxl" in code

    compiled = compile(code, "<string>", "exec")
    assert compiled is not None
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_dlt_compiler_filesystem.py -v`
Expected: FAIL

- [ ] **Step 3: Implement streaming readers and archive-after-ingest in `dlt_compiler.py`**

- `_compile_filesystem_source`:
  - Mở file an toàn qua `FileItemDict.open()`, chuẩn hóa batch `file_list = items if isinstance(items, list) else [items]`.
  - CSV / Parquet: streaming batch qua `pyarrow` (hoặc open file), bổ sung cột `_file_name`.
  - Excel: openpyxl `read_only=True` stream từng hàng.
  - Track danh sách file qua `add_map`.
  - `ingest(test_mode)`: tạo `pipelines_dir` tạm per-run, chạy `pipeline.run(src, loader_file_format="csv")`, kiểm tra `raise_on_failed_jobs()`, nếu thành công và không phải test_mode thì gọi `_archive_ingested_files()` di chuyển file sang `LANDING_DIR/processed/<source>/<timestamp>__<name>`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_dlt_compiler_filesystem.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/compiler/dlt_compiler.py backend/platform/tests/test_dlt_compiler_filesystem.py
git commit -m "feat(compiler): emit filesystem source with streaming readers, failure guard and processed archive"
```

---

### Task 3: Landing Zone API & Subfolder Per-Source Routing (`landing.py`, `bundle/validator.py`)

**Files:**
- Modify: `backend/platform/app/landing.py`
- Modify: `backend/platform/app/bundle/validator.py`
- Create: `backend/platform/tests/test_landing_subfolders.py`

**Interfaces:**
- Consumes: Landing storage directory, workspace filesystem specs
- Produces: `resolve_upload_target(source_name, filename)`, `save_landing_file(filename, content_stream, source=None)`

- [ ] **Step 1: Write failing test for landing subfolder routing and glob validation**

```python
# backend/platform/tests/test_landing_subfolders.py
import pytest
from app.landing import resolve_upload_target, validate_file_name


def test_resolve_upload_target_subfolder():
    # Test valid filename
    assert validate_file_name("sales_august.csv") == "sales_august.csv"

    # Test glob mismatch raises 400
    with pytest.raises(Exception):
        resolve_upload_target("invalid/path..csv")
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_landing_subfolders.py -v`
Expected: FAIL

- [ ] **Step 3: Implement subfolder routing and glob checking in `landing.py`**

- `resolve_upload_target(source_name, filename)`: Nếu có `source_name`, tra cứu `file_glob`. Tách subdir = `posixpath.dirname(file_glob)`. Kiểm tra `fnmatch(rel_path, file_glob)` -> nếu không khớp, trả về lỗi 400.
- `save_landing_file(filename, stream, source=None)`: Stream copy chunk 1MB, chặn tối đa 50MB.
- `list_landing_files()`: Nhận diện file trong `processed/` với `status="processed"`.
- `bundle/validator.py`: Bổ sung cảnh báo khi `append` không có `primary_key`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_landing_subfolders.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/landing.py backend/platform/app/bundle/validator.py backend/platform/tests/test_landing_subfolders.py
git commit -m "feat(landing): add per-source subfolder routing, glob validation and processed listing"
```

---

### Task 4: Backend Production Trigger Endpoint (`api.py`)

**Files:**
- Modify: `backend/platform/app/api.py`
- Create: `backend/platform/tests/test_trigger_run.py`

**Interfaces:**
- Consumes: `airflow_client`, lineage metadata
- Produces: `POST /api/trigger/run` endpoint

- [ ] **Step 1: Write failing test for `/api/trigger/run`**

```python
# backend/platform/tests/test_trigger_run.py
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_trigger_run_endpoint_validation():
    # Source not found -> 404
    response = client.post("/api/trigger/run", json={"source": "non_existent_source"})
    assert response.status_code in [404, 409]
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest backend/platform/tests/test_trigger_run.py -v`
Expected: FAIL

- [ ] **Step 3: Implement `POST /api/trigger/run` and update `landing_upload` in `api.py`**

- `landing_upload`: Thêm `source: str | None = Form(None)`, truyền vào `save_landing_file`.
- `POST /api/trigger/run`:
  1. Tra cứu dlt_source doc theo name -> 404 nếu không thấy.
  2. Tìm DAG active chứa source -> 409 nếu unassigned.
  3. Tính downstream dbt models từ lineage -> nếu không có thì set `skip_dbt = True`.
  4. Kiểm tra active runs -> nếu có thì 409.
  5. Gọi `airflow_client.trigger_dag_run(dag_id, conf={"triggered_by": "upload", "sources": [name], ...})`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest backend/platform/tests/test_trigger_run.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/api.py backend/platform/tests/test_trigger_run.py
git commit -m "feat(api): add production trigger run endpoint with lineage downstream detection"
```

---

### Task 5: Frontend UI Integration (`api.ts`, `FileDropzone.tsx`, `page.tsx`, `SourceFormModal.tsx`)

**Files:**
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/components/ui/FileDropzone.tsx`
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`

- [ ] **Step 1: Update API client functions in `frontend/src/lib/api.ts`**
  - Cập nhật `apiUploadLandingFile(file: File, sourceName?: string)` gửi `source` trong FormData.
  - Thêm `apiTriggerRun(sourceName: string): Promise<TriggerRunResponse>`.
  - Mở rộng kiểu `LandingFileInfo.status` với `"processed"`.

- [ ] **Step 2: Add source selector on `FileDropzone.tsx`**
  - Thêm dropdown chọn Source đích (danh sách filesystem sources hoặc flat).
  - Truyền `sourceName` vào `apiUploadLandingFile`.

- [ ] **Step 3: Update Ingestion Hub page (`frontend/src/app/dlt/page.tsx`)**
  - Sau khi upload thành công với source đích: tự động gọi `apiTriggerRun(selectedSource)` và mở Run Drawer để xem live logs.
  - Tab Ingestion Sources: Thêm nút **`Run`** (production) bên cạnh **`Test Run`** cho các source đã gán vào Pipeline.
  - Tab File Landing Zone: Hiển thị badge `Processed` cho các file đã nạp xong và nằm trong `processed/`.

- [ ] **Step 4: Verify Frontend build**
  - Run: `cd frontend && npm run build`
  - Expected: PASS with 0 TypeScript/ESLint errors.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/api.ts frontend/src/components/ui/FileDropzone.tsx frontend/src/app/dlt/page.tsx frontend/src/components/ui/SourceFormModal.tsx
git commit -m "feat(frontend): integrate target source upload, production run trigger and processed status"
```

---

### Task 6: End-to-End Verification & Browser Automation Testing

**Files:**
- Create/Modify: `scripts/e2e_source_file_production_flow.mjs`

- [ ] **Step 1: Rebuild containers and apply workspace**
  - Run: `docker compose up -d --build platform-api platform-web`
  - Re-apply workspace bundle to generate fresh DAGs and DLT sources.

- [ ] **Step 2: Run real browser E2E test script**
  - Upload file `daily_sales_2026_08.csv` vào source `daily_sales_2026_08`.
  - Verify `POST /api/trigger/run` được kích hoạt.
  - Verify Celery worker skip các dlt source khác và chạy `dlt_daily_sales_2026_08`.
  - Verify `dbt_build` chạy với `--select "source:raw.daily_sales_2026_08+"`.
  - Verify file được dời vào `/opt/landing/processed/`.
  - Chụp ảnh màn hình toàn bộ các bước và đối chiếu UI.

- [ ] **Step 3: Commit**

```bash
git add scripts/e2e_source_file_production_flow.mjs
git commit -m "test(e2e): verify end-to-end event-driven file upload to production dlt and dbt"
```
