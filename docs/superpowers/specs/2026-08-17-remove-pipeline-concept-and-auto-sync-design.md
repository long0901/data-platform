# Design Spec: Remove Pipeline Concept from Sources & DAGs, and Remove Auto-DAG-Sync

## 1. Context & Motivation

Trong kiến trúc ban đầu, khái niệm `pipeline` (như `sales`, `finance`) được gán trực tiếp vào metadata của từng `dlt_source` và `dag`. Điều này gây ra 4 hạn chế nghiêm trọng:

1. **Lỗi Runtime `ModuleNotFoundError`**: Airflow DAG compile import source theo đường dẫn phân cấp `sources.<pipeline>.<source>`. Khi một DAG gom các source thuộc các pipeline khác nhau, worker nổ lỗi runtime do không tìm thấy module Python tương ứng.
2. **Xung đột Auto-DAG-Sync (Magic DAG Collision)**: Backend tự động sinh/sửa file DAG `daily_elt_<pipeline>.yaml` mỗi khi có source mới được tạo trong Ingestion Hub, xung đột với các custom DAG được tạo và quản lý độc lập trên trang **Pipelines**.
3. **Giao diện cồng kềnh**: Trường `Target Pipeline` ở form tạo Source và `Pipeline (domain)` ở form tạo DAG gây thừa thãi và khó hiểu cho người dùng.
4. **Landing Zone phân mảnh**: Bắt buộc tạo thư mục con theo pipeline (`landing/<pipeline>/`), làm phức tạp hóa việc upload và match file.

**Mục tiêu thiết kế:**
- Loại bỏ hoàn toàn trường `pipeline` khỏi `DocMetadata`, `dlt_source` và `dag`.
- Chuyển cấu trúc mã sinh ra sang dạng phẳng: `sources/{name}.py` (chỉ cần 1 file `sources/__init__.py`), DAG import thẳng `sources.{name}`.
- Loại bỏ logic auto-sync DAG ngầm trong `workspace_edit.py`; source tạo ra là độc lập (Standalone), được gán vào DAG qua trang Pipelines.
- Phẳng hóa Landing Zone: Upload trực tiếp vào `<LANDING_DIR>/`, quét đệ quy qua `rglob` để tương thích các file cũ.
- Bổ sung cơ chế fallback trong `ingestion_status.py` để lịch sử nạp cũ (khóa `__{name}`) không bị mất.

---

## 2. Detailed Technical Design

### 2.1. Backend Core Changes

#### A. Data Models & Validation (`backend/platform/app/bundle/`)
1. **`schema.py`**:
   - Xóa trường `pipeline: str | None = None` khỏi `DocMetadata`.
   - Cập nhật mô tả `DagSpec.dag_id`: Mặc định lấy theo `metadata.name`.
2. **`validator.py`**:
   - Xóa bỏ kiểm tra `NAME_RE` đối với `metadata.pipeline`.
   - Giữ nguyên các ràng buộc logic: `dlt_sources` phải tồn tại trong workspace, và mỗi source chỉ thuộc tối đa 1 DAG.

#### B. Compilers (`backend/platform/app/compiler/`)
1. **`dlt_compiler.py`**:
   - Bỏ tham số `pipeline` khỏi `compile_dlt_source` và các hàm con `_compile_*`.
   - Đặt `pipeline_name = name` (thay vì `f"{pipeline}__{name}"`).
2. **`dag_compiler.py`**:
   - Cập nhật `compile_dag(spec, default_dag_id)`: `dag_id = spec.dag_id or default_dag_id`.
   - Cập nhật import source trong DAG: `__import__(f"sources.{source}")` (hoặc `from sources.{source} import ...`).
   - Cập nhật tags Airflow: dùng `dag_id` thay cho `pipeline`.
3. **`__init__.py`**:
   - Sinh file mã nguồn phẳng: `build/sources/{name}.py` kèm 1 file `build/sources/__init__.py`.
   - Sinh file DAG: `build/dags/{dag_id}.py`.

#### C. Bundle Editors & APIs (`backend/platform/app/bundle/` & `api.py`)
1. **`workspace_edit.py`**:
   - Xóa bỏ toàn bộ block `_auto_sync_dag_for_source` (không tự động tạo/sửa DAG khi thêm/sửa source).
   - Trong `delete_source_from_bundle`: Tiếp tục gỡ bỏ tên source khỏi danh sách `dlt_sources` của các DAG liên quan để tránh dangling reference.
   - Ghi file source mới vào đường dẫn `sources/{name}.yaml`.
2. **`dag_edit.py`**:
   - Bỏ tham số `pipeline` khỏi `upsert_dag_in_bundle`; ghi metadata chỉ gồm `{name: dag_name}`.
3. **`api.py`**:
   - Bỏ trường `pipeline` khỏi `SourceUpsertBody` và `DagUpsertBody`.
   - Cập nhật các endpoint đọc file compiled: đọc từ `build/sources/{name}.py`.
   - Endpoint landing: Upload không nhận form field `pipeline`; delete nhận `file_path:path`.
4. **`ingestion_status.py`**:
   - Xác định `dag_id = spec.dag_id or metadata.name`.
   - Nếu source chưa được gán vào DAG nào: trả về `dag_id: None`, `task_state: "unassigned"`.
   - Tra cứu state dlt theo `name`, fallback tìm kiếm key kết thúc bằng `__{name}` (để đọc lại lịch sử cũ).
5. **`landing.py`**:
   - Lưu file upload trực tiếp vào `<LANDING_DIR>/<filename>`.
   - `list_landing_files()` dùng `rglob("*")` quét đệ quy (hỗ trợ cả file cũ trong `landing/sales/`).
   - `_match_file_to_source` chỉ so khớp dựa trên pattern `file_glob`.

---

### 2.2. Frontend UI Changes (`frontend/src/`)

1. **`lib/api.ts`**:
   - Xóa trường `pipeline` khỏi các interfaces (`LandingFileInfo`, `PlanDiffItem`, `DagDoc`, `SourceRuntimeStatus`, `SourceDetailResponse`,...).
   - Bỏ tham số `pipeline` trong các hàm API (`apiUploadLandingFile`, `apiCreateSourcePlan`, `apiUpsertDagPlan`,...).
2. **`components/ui/SourceFormModal.tsx`**:
   - Xóa bỏ state `pipeline` và ô nhập `Target Pipeline`.
   - `Source Identifier (unique)` hiển thị full-width trong khối General.
   - Bảng Plan Diff review bỏ cột `Pipeline`.
3. **`components/ui/PipelineFormModal.tsx`**:
   - Xóa bỏ state `pipeline` và ô nhập `Pipeline (domain)`.
   - `Pipeline DAG Name` hiển thị full-width trong khối General.
4. **`app/pipelines/page.tsx` & `app/dlt/page.tsx`**:
   - Cột hiển thị `Pipeline` đổi thành cột **`DAG`**, hiển thị `src.dag_id ?? "unassigned"`.
   - Xóa bộ lọc/filter theo pipeline.
5. **`components/ui/FileDropzone.tsx`**:
   - Bỏ dropdown chọn pipeline, cho phép kéo thả/upload trực tiếp file vào Landing Zone.

---

## 3. Backward Compatibility & Migration Strategy

1. **Declarative Bundle YAMLs**:
   - Pydantic bỏ qua các key lạ khi parse (`extra = "ignore"`), do đó các file YAML cũ có trường `metadata.pipeline` vẫn được parse bình thường mà không bị crash hay tạo ra UPDATE diff không mong muốn.
2. **Incremental State Migration**:
   - Tên pipeline dlt đổi từ `sales__app_events` sang `app_events`. Lần chạy đầu tiên dlt sẽ đồng bộ lại cursor.
   - Vì các source live hiện tại đều sử dụng `write_disposition: "merge"` với khóa chính rõ ràng (PK `event_id`), lần chạy reload đầu tiên diễn ra an toàn và không gây trùng lặp dữ liệu.
3. **Landing Zone Compatibility**:
   - Quét đệ quy qua `rglob` giúp các file dữ liệu đã tồn tại trong `landing/sales/` vẫn được hệ thống nhận diện và khớp chính xác theo `file_glob`.

---

## 4. Verification Plan

1. **Backend Tests**:
   - Chạy toàn bộ test suite: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/` (đảm bảo 100% pass).
   - Bổ sung unit tests cho:
     - Khả năng tương thích với file YAML legacy có key `pipeline`.
     - Biên dịch cấu trúc phẳng `build/sources/{name}.py`.
     - Import phẳng trong DAG file.
     - Fallback tra cứu trạng thái lịch sử nạp `__{name}` trong `ingestion_status.py`.
2. **Frontend Compilation**:
   - `npm --prefix frontend run build` (xác nhận 0 lỗi TypeScript).
3. **End-to-End Verification (CDP Browser Automation)**:
   - Tạo source mới trên Ingestion Hub (xác nhận không còn trường Target Pipeline, source tạo ra ở trạng thái `unassigned`).
   - Mở trang Pipelines, tạo DAG mới (không còn trường Pipeline domain) và gán source vừa tạo vào DAG.
   - Áp dụng Plan & Apply thành công.
   - Upload file Landing Zone không cần chọn pipeline.
   - Chụp ảnh màn hình làm bằng chứng trực quan.
