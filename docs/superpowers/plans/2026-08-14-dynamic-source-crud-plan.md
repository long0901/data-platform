# Dynamic Source CRUD & DAG Synchronization Plan

## Context & Architecture
Trang `/dlt` (Ingestion Hub) hiện có danh sách source, xem spec YAML, phân rã 15 pháp nhân Navision, và File Landing Zone.
Để hỗ trợ tạo/sửa/xóa Source trực tiếp từ UI theo đúng triết lý **Declarative Bundle (Config as Code)**:
1. **Không tạo endpoint "Lưu & Apply" trực tiếp**: Endpoint mới `POST /api/workspace/sources` và `DELETE /api/workspace/sources/{name}` chỉ đóng vai trò sinh Plan (`plan_diff` + `save_plan`). UI hiển thị diff modal để người dùng xác nhận trước khi gọi `POST /api/apply`. Nhờ đó giữ nguyên các guard quan trọng: `409 Conflict` (stale workspace), `423 Locked` (DAG đang chạy), versioning, và Rollback.
2. **Tự động đồng bộ `dags/daily_elt_<pipeline>.yaml`**:
   - Khi tạo/sửa source: Thêm tên source vào trường `dlt_sources` của DAG tương ứng (hoặc tự tạo `dags/daily_elt_<pipeline>.yaml` nếu pipeline chưa có DAG).
   - Khi xóa source: Gỡ tên source khỏi `dlt_sources` của DAG (tránh validator báo lỗi tham chiếu source không tồn tại).
3. **Python Hook**: Giữ đúng vai trò Escape Hatch qua code repository; modal UI chỉ hiển thị hướng dẫn convention.
4. **Nối Tab 2 (Landing Zone) với Tab 1 (Sources)**: Action *"Tạo source từ file này"* trên từng file tải lên giúp auto-fill thông tin vào SourceFormModal.

---

## Tasks

### Task 1: Backend Workspace Edit Module & CRUD Plan Endpoints
- **File**: `backend/platform/app/bundle/workspace_edit.py`
  - Đọc bundle hiện tại từ workspace store hoặc fallback sample bundle.
  - Hàm `upsert_source_to_bundle(ws_doc, source_name, source_yaml_content, pipeline)`:
    - Ghi/cập nhật `sources/<source_name>.yaml`.
    - Tìm file `dags/daily_elt_<pipeline>.yaml` (hoặc `dags/<pipeline>.yaml`). Nếu chưa có, sinh file DAG template chuẩn với `pipeline: <pipeline>`, `schedule: 0 6 * * *`, `dlt_sources: [<source_name>]`. Nếu đã có, append `source_name` vào `dlt_sources` (tránh duplicate).
  - Hàm `delete_source_from_bundle(ws_doc, source_name)`:
    - Xóa `sources/<source_name>.yaml`.
    - Duyệt qua toàn bộ DAGs trong `dags/*.yaml`, gỡ `source_name` khỏi `dlt_sources`.
- **File**: `backend/platform/app/api.py`
  - `POST /api/workspace/sources`: Nhận `{ name: str, pipeline: str, spec: dict }`, gọi `upsert_source_to_bundle`, validate workspace, tạo `plan_diff`, lưu plan và trả về `{ plan_id, diff, status: "planned" }`.
  - `DELETE /api/workspace/sources/{name}`: Gọi `delete_source_from_bundle`, validate workspace, tạo `plan_diff`, lưu plan và trả về `{ plan_id, diff, status: "planned" }`.
- **Tests**: `backend/platform/tests/test_workspace_edit_api.py` (kiểm tra upsert SQL source, Navision multi-entity, filesystem, delete source, DAG sync 2 chiều, lỗi validate).

### Task 2: Frontend API Client & SourceFormModal UI Component
- **File**: `frontend/src/lib/api.ts`
  - Thêm `apiCreateSourcePlan(payload: { name: string, pipeline: string, spec: Record<string, unknown> })`
  - Thêm `apiDeleteSourcePlan(name: string)`
- **File**: `frontend/src/components/ui/SourceFormModal.tsx`
  - **Bước 1 (Form Wizard)**: Chọn loại nguồn (`Navision 15 entities`, `MySQL 5.7`, `PostgreSQL 18`, `Filesystem CSV/Excel`, `Custom Python Guide`).
    - Tab Navision: Chọn table, primary key, incremental key, write disposition, toggle danh sách entities (`vn01`–`vn15`).
    - Tab Database (MySQL/Postgres): Tên connection, schema, table, primary key, incremental key, write disposition.
    - Tab Filesystem: Pipeline, định dạng file, file glob, primary key, sheet (Excel).
    - Tab Custom Python: Hiển thị code convention `@dlt.source` và file path trong bundle.
  - **Bước 2 (Review Diff & Apply)**: Khi bấm *"Tạo Plan"*, hiển thị bảng diff (`INSERT` / `UPDATE` / `DELETE` cho file `sources/<name>.yaml` và `dags/<pipeline>.yaml`). Bấm *"Xác nhận & Apply"* để gọi `apiApplyPlan(plan_id)`.

### Task 3: Ingestion Hub Integration & Landing Zone Action
- **File**: `frontend/src/app/dlt/page.tsx`
  - Thêm nút `+ Tạo Source Mới` ở PageHeader và TableToolbar.
  - Thêm nút `Sửa` và `Xóa` trên từng dòng source trong accordion.
  - Trên Tab 2 (Landing Zone): Thêm nút *"Tạo Source từ file"* trên bảng file để mở modal và tự động fill thông tin file.
- **Frontend Verification**: Chạy `npm run lint && npm run typecheck`.

### Task 4: Integration Verification & CDP Browser Simulation
- Rebuild containers `platform-api`, `platform-web`.
- Chạy script CDP Real User Simulation:
  - Tạo source mới qua Modal.
  - Xem diff và bấm Apply.
  - Kiểm tra source mới xuất hiện trong danh sách Ingestion Sources.
  - Tạo source từ File trong Landing Zone.
  - Chụp ảnh màn hình bằng chứng.
