# Remove Pipeline Concept from Sources & DAGs, and Remove Auto-DAG-Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Loại bỏ hoàn toàn khái niệm `pipeline` khỏi metadata của `dlt_source` và `dag`, xóa bỏ cơ chế auto-sync DAG ngầm, phẳng hóa cấu trúc mã nguồn sinh ra (`sources/{name}.py`), phẳng hóa Landing Zone và tinh gọn giao diện modal Source/DAG.

**Architecture:**
- Backend: Phẳng hóa `DocMetadata` (chỉ còn `name`), `dlt_compiler` sinh `pipeline_name = name`, `dag_compiler` import phẳng `sources.{name}`, xóa `_auto_sync_dag_for_source` trong `workspace_edit.py`. `ingestion_status.py` hỗ trợ fallback tra cứu key cũ `__{name}`. `landing.py` quét đệ quy `rglob`.
- Frontend: Xóa bỏ ô `Target Pipeline` khỏi `SourceFormModal.tsx`, xóa ô `Pipeline (domain)` khỏi `PipelineFormModal.tsx`, cập nhật `FileDropzone.tsx`, `dlt/page.tsx`, `pipelines/page.tsx`.

**Tech Stack:** Python 3.11+, FastAPI, Pydantic, dlt 1.29.1, Airflow 3.3.0, React 19, Next.js 16, TypeScript, Playwright CDP.

## Global Constraints

- Không đổi pin version trong `AGENTS.md` (`apache/airflow:3.3.0`, `dlt[postgres]==1.29.1`).
- Mọi thay đổi test phải pass 100% bằng `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/`.
- Frontend build phải pass bằng `npm --prefix frontend run build`.
- BẮT BUỘC chụp ảnh màn hình bằng chứng trực quan sau khi hoàn thiện UI.
- Commit local sau mỗi task, KHÔNG push.

---

### Task 1: Backend Data Models & Core Schema/Validator

**Files:**
- Modify: `backend/platform/app/bundle/schema.py:11-14`
- Modify: `backend/platform/app/bundle/validator.py:60-70`
- Test: `backend/platform/tests/test_bundle_schema.py`

**Interfaces:**
- Consumes: `DocMetadata(name: str)`
- Produces: `DocMetadata` không còn field `pipeline`, parse tự động bỏ qua key `pipeline` lạ (Pydantic `extra="ignore"`).

- [ ] **Step 1: Viết test cho schema không có pipeline và test tương thích YAML cũ**

Trong `backend/platform/tests/test_bundle_schema.py`:
```python
def test_doc_metadata_no_pipeline_field():
    doc = DocMetadata(name="orders")
    assert doc.name == "orders"
    assert not hasattr(doc, "pipeline") or getattr(doc, "pipeline", None) is None

def test_legacy_yaml_with_pipeline_parses_without_error():
    legacy_yaml = "metadata:\n  name: orders\n  pipeline: sales\nkind: dlt_source\nspec:\n  table: orders\n"
    res = parse_bundle_yaml(legacy_yaml, "sources/orders.yaml")
    assert res.metadata.name == "orders"
```

- [ ] **Step 2: Chạy test để xác nhận fail hoặc pass**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_schema.py`

- [ ] **Step 3: Cập nhật `schema.py` và `validator.py`**

- Trong `backend/platform/app/bundle/schema.py`:
  Xóa `pipeline: str | None = None` khỏi `DocMetadata`.
- Trong `backend/platform/app/bundle/validator.py`:
  Xóa đoạn kiểm tra regex cho `r.metadata.pipeline`.

- [ ] **Step 4: Chạy test xác nhận pass**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_schema.py`
Expected: PASS

- [ ] **Step 5: Commit task 1**

```bash
git add backend/platform/app/bundle/schema.py backend/platform/app/bundle/validator.py backend/platform/tests/test_bundle_schema.py
git commit -m "refactor(schema): remove pipeline from DocMetadata and validator"
```

---

### Task 2: Compilers Flattening (dlt, dag, build structure)

**Files:**
- Modify: `backend/platform/app/compiler/dlt_compiler.py`
- Modify: `backend/platform/app/compiler/dag_compiler.py`
- Modify: `backend/platform/app/compiler/__init__.py`
- Test: `backend/platform/tests/test_compilers.py`
- Test: `backend/platform/tests/test_dlt_compiler_3tier.py`

**Interfaces:**
- `compile_dlt_source(name: str, spec: dict) -> str`
- `compile_dag(spec: dict, default_dag_id: str) -> str`
- `compile_workspace(ws: WorkspaceDoc) -> dict[str, str]` (trả về paths dạng `sources/{name}.py`, `sources/__init__.py`, `dags/{dag_id}.py`)

- [ ] **Step 1: Cập nhật unit tests cho compilers phẳng**

Trong `backend/platform/tests/test_compilers.py` & `test_dlt_compiler_3tier.py`:
- Bỏ tham số `pipeline` khỏi các hàm `compile_dlt_source` và `compile_dag`.
- Sửa assertion đường dẫn compile: `sources/orders.py` thay vì `sources/sales/orders.py`.
- Assertion `pipeline_name`: `pipeline_name="orders"` thay vì `pipeline_name="sales__orders"`.
- DAG import: `__import__("sources.orders")` hoặc `from sources.orders import ...`.

- [ ] **Step 2: Chạy test để xác nhận lỗi chữ ký hàm**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_compilers.py`

- [ ] **Step 3: Triển khai cập nhật compilers**

1. `dlt_compiler.py`:
   - Bỏ param `pipeline` khỏi `compile_dlt_source`, `_compile_database_source`, `_compile_navision_source`, `_compile_filesystem_source`.
   - Gán `pipeline_name = name`.
2. `dag_compiler.py`:
   - `dag_id = spec.get("dag_id") or default_dag_id`.
   - Sinh câu lệnh import: `__import__(f"sources.{source}")`.
   - Tags Airflow: `tags=[dag_id, "archetype", "elt"]`.
3. `compiler/__init__.py`:
   - Xuất file: `sources/{name}.py`.
   - Tạo 1 file `sources/__init__.py`.
   - Xuất file DAG: `dags/{dag_id}.py`.

- [ ] **Step 4: Chạy test xác nhận pass**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_compilers.py backend/platform/tests/test_dlt_compiler_3tier.py`
Expected: PASS

- [ ] **Step 5: Commit task 2**

```bash
git add backend/platform/app/compiler/ backend/platform/tests/test_compilers.py backend/platform/tests/test_dlt_compiler_3tier.py
git commit -m "refactor(compiler): flatten source file output and DAG import paths"
```

---

### Task 3: Bundle Editors, API Endpoints, Landing & Ingestion Status

**Files:**
- Modify: `backend/platform/app/bundle/workspace_edit.py`
- Modify: `backend/platform/app/bundle/dag_edit.py`
- Modify: `backend/platform/app/api.py`
- Modify: `backend/platform/app/ingestion_status.py`
- Modify: `backend/platform/app/landing.py`
- Test: `backend/platform/tests/test_workspace_edit_api.py`
- Test: `backend/platform/tests/test_landing_api.py`
- Test: `backend/platform/tests/test_ingestion_status.py`
- Test: `backend/platform/tests/test_dag_edit.py`

**Interfaces:**
- `upsert_source_to_bundle(entries, source_name, spec) -> list[BundleEntry]` (lưu `sources/{name}.yaml`, KHÔNG tự tạo DAG)
- `upsert_dag_in_bundle(entries, dag_name, spec) -> list[BundleEntry]` (lưu `dags/{dag_name}.yaml`)
- `GET /api/ingestion/status` (trả về trạng thái tra cứu theo `name`, fallback `__{name}`, `dag_id: None` nếu unassigned)
- `POST /api/landing/upload` (lưu thẳng `<LANDING_DIR>/<filename>`)

- [ ] **Step 1: Cập nhật tests cho bundle edit, landing và ingestion status**

- `test_workspace_edit_api.py`: Xóa test auto-sync DAG, assert thêm source không tự sinh DAG nào; giữ test delete gỡ source khỏi DAG.
- `test_landing_api.py`: Upload không gửi field `pipeline`, test file trong thư mục con legacy vẫn match glob.
- `test_ingestion_status.py`: Test key mới `app_events` và fallback key cũ `sales__app_events`.

- [ ] **Step 2: Triển khai cập nhật backend**

1. `workspace_edit.py`: Xóa `_auto_sync_dag_for_source`; đường dẫn file mới là `sources/{name}.yaml`.
2. `dag_edit.py`: Bỏ param `pipeline` khỏi `upsert_dag_in_bundle`; metadata `{name: dag_name}`.
3. `api.py`:
   - `SourceUpsertBody` và `DagUpsertBody` bỏ field `pipeline`.
   - `compiled` endpoint đọc `build/sources/{name}.py`.
   - Landing upload không nhận field `pipeline`.
4. `ingestion_status.py`:
   - Tra cứu state dlt theo `name`, fallback `__{name}`.
   - Nếu source không thuộc DAG nào ➔ `dag_id: None`, `task_state: "unassigned"`.
5. `landing.py`:
   - Upload ghi vào `<LANDING_DIR>/<filename>`.
   - Quét file qua `rglob("*")`.

- [ ] **Step 3: Chạy toàn bộ backend test suite**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/`
Expected: 100% PASS

- [ ] **Step 4: Commit task 3**

```bash
git add backend/platform/app/ backend/platform/tests/
git commit -m "feat(bundle): remove auto-sync DAG, flatten landing zone, and add ingestion status fallback"
```

---

### Task 4: Seed Scripts Update

**Files:**
- Modify: `scripts/make_seed_bundle.py`
- Modify: `scripts/test_make_seed_bundle.py` (nếu có)

- [ ] **Step 1: Cập nhật generator seed bundle**

- Xóa `pipeline` khỏi metadata của sources và dags trong `scripts/make_seed_bundle.py`.
- Đảm bảo DAG `daily_elt_sales` có `spec.dag_id: "daily_elt_sales"` và danh sách `dlt_sources` rõ ràng.

- [ ] **Step 2: Chạy kiểm thử seed bundle generator**

Run: `python3 -m unittest discover -s scripts/ -p "*test*.py"` hoặc chạy trực tiếp `python3 scripts/make_seed_bundle.py` để verify tạo bundle thành công.

- [ ] **Step 3: Commit task 4**

```bash
git add scripts/
git commit -m "chore(seed): remove pipeline metadata from seed bundle generator"
```

---

### Task 5: Frontend UI & API Client Updates

**Files:**
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`
- Modify: `frontend/src/components/ui/PipelineFormModal.tsx`
- Modify: `frontend/src/components/ui/FileDropzone.tsx`
- Modify: `frontend/src/app/pipelines/page.tsx`
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/app/dlt/[source]/page.tsx`

**Interfaces:**
- Cleaned TypeScript types without `pipeline` on Source/DAG docs.
- UI Modals without `Target Pipeline` / `Pipeline (domain)` fields.
- Tables showing `DAG` column instead of `Pipeline` column.

- [ ] **Step 1: Cập nhật `frontend/src/lib/api.ts`**

- Xóa `pipeline` khỏi `LandingFileInfo`, `PlanDiffItem`, `DagDoc`, `SourceRuntimeStatus`, `SourceDetailResponse`,...
- Cập nhật payload `apiCreateSourcePlan({ name, spec })`, `apiUpsertDagPlan({ name, spec })`, `apiUploadLandingFile(file)`.

- [ ] **Step 2: Cập nhật `SourceFormModal.tsx` và `PipelineFormModal.tsx`**

- `SourceFormModal.tsx`: Xóa bỏ ô `Target Pipeline`. `Source Identifier (unique)` chiếm full width. Bảng review plan diff bỏ cột `Pipeline`.
- `PipelineFormModal.tsx`: Xóa bỏ ô `Pipeline (domain)`. `Pipeline DAG Name` chiếm full width.

- [ ] **Step 3: Cập nhật các trang `dlt/page.tsx`, `pipelines/page.tsx`, `dlt/[source]/page.tsx`, `FileDropzone.tsx`**

- `dlt/page.tsx`: Cột `Pipeline` đổi thành cột `DAG`, hiển thị `src.dag_id ?? "unassigned"`. Bỏ filter theo pipeline.
- `FileDropzone.tsx`: Bỏ dropdown chọn pipeline, upload trực tiếp file.

- [ ] **Step 4: Kiểm tra build Frontend**

Run: `npm --prefix frontend run build`
Expected: Compile thành công trong < 5s, 0 lỗi TypeScript.

- [ ] **Step 5: Commit task 5**

```bash
git add frontend/
git commit -m "feat(ui): remove pipeline fields from source/dag modals and update table views"
```

---

### Task 6: Container Rebuild, End-to-End Verification & Visual Evidence

**Files:**
- Test: `scripts/e2e_source_combobox_test.mjs`
- Artifacts: `/home/cthuy/.gemini/antigravity-ide/brain/57368f76-94b3-4ba9-a3b9-4dee55cd8b29/unassigned_source_evidence.png`
- Walkthrough: `/home/cthuy/.gemini/antigravity-ide/brain/57368f76-94b3-4ba9-a3b9-4dee55cd8b29/walkthrough.md`

- [ ] **Step 1: Rebuild containers**

```bash
docker compose build platform-api platform-web && docker compose up -d --no-deps platform-api platform-web
```

- [ ] **Step 2: Chạy toàn bộ backend unit tests**

```bash
PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/
```

- [ ] **Step 3: Chạy Browser Automation Test E2E**

- Mở `http://localhost:3010/dlt`, mở form tạo source: xác nhận không còn ô Target Pipeline.
- Tạo source mới (hoặc preview plan): kiểm tra plan diff chỉ có 1 row `dlt_source`, KHÔNG có row `dag` auto-sync.
- Chụp ảnh màn hình bằng chứng trực quan.

- [ ] **Step 4: Cập nhật walkthrough.md với đầy đủ bằng chứng và kết quả xác minh**
