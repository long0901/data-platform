# Thiết Kế: Sửa Lỗi, Dọn Dẹp & Hoàn Thiện Trang Pipelines (`/pipelines`)

- **Ngày tạo**: 2026-08-17
- **Trạng thái**: Proposed
- **Phạm vi**: Backend Platform API (`dag_edit`, `ingestion_status`, `store`, `dbt_manifest_lineage`, `api.py`), Frontend UI (`pipelines/page.tsx`, `PipelineFormModal.tsx`, `ConfirmDangerDialog.tsx`), Tests & Verification.

---

## 1. Mục Tiêu & Bối Cảnh

Trang `/pipelines` đóng vai trò là Orchestration Builder & Monitor cho các Airflow DAGs được đồng bộ từ Workspace Bundle.
Sau khi rà soát và đối chiếu với các bản thiết kế chuẩn (`PLAN.md`, `2026-08-17-dbt-downstream-selectors-and-dag-modes-design.md`, `2026-08-17-remove-pipeline-concept-and-auto-sync-design.md`), hệ thống cần:
1. Khắc phục các lỗi chặn tính năng (B1: HTTP 400 do thiếu `no_dbt`, B2: `downstream_models` luôn rỗng do đọc sai file manifest, B3: fallback `daily_elt_undefined`).
2. Sửa các lỗi tiềm ẩn (B4: connection leak trong `ingestion_status.py`, B5: thiếu xác nhận an toàn khi xóa DAG và xử lý HTTP 423, B6: thiếu validation trên endpoint trigger/pause, B7: đổi tên `dag_id` ngoài ý muốn khi edit, B8: xử lý chế độ degraded khi Airflow chưa khởi động).
3. Dọn dẹp triệt để tàn dư của khái niệm `pipeline` cũ (C1) và các lỗi lặt vặt (C2).
4. Bổ sung tính năng Phase C (G1): Vùng xem lịch sử DAG Run, xem live log qua `RunTerminal`, và bảng trạng thái chi tiết per-model dbt results trực tiếp trên `/pipelines`.

---

## 2. Thiết Kế Chi Tiết

### 2.1. Backend Fixes & Enhancements

#### **B1: Bổ sung `no_dbt` vào `_ALLOWED_SPEC_KEYS` (`dag_edit.py`)**
- Trong `backend/platform/app/bundle/dag_edit.py`:
  ```python
  _ALLOWED_SPEC_KEYS = {
      "dag_id", "schedule", "catchup", "dlt_sources", "dbt_selector", "no_dbt", "notify_command",
  }
  ```
- Thêm unit test kiểm tra `upsert_dag_in_bundle` với `no_dbt=True` và `no_dbt=False`.

#### **B2: Trích xuất đúng `dbt/lineage.json` cho `downstream_models`**
- Trong `backend/platform/app/store.py`:
  - Thêm `get_current_dbt_lineage() -> dict[str, Any] | None` đọc file `current/build/dbt/lineage.json`.
- Trong `backend/platform/app/compiler/dbt_manifest_lineage.py`:
  - Refactor hàm `find_downstream_models_from_lineage(dest_table: str, lineage: dict[str, Any] | None) -> list[str]`:
    Duyệt BFS từ node `raw.<dest_table>` theo đồ thị `lineage["edges"]` và trả về danh sách tên models.
  - Giữ `find_downstream_models(dest_table, manifest)` bọc lại hàm trên nếu cần.
- Trong `backend/platform/app/ingestion_status.py`:
  - Thay vì gọi `manifest = store.get_current_manifest()`, gọi `lineage = store.get_current_dbt_lineage()` và `find_downstream_models_from_lineage(dest_table, lineage)`.

#### **B4: Khắc phục Connection Leak trong `ingestion_status.py`**
- Sử dụng context manager `app.catalog.get_connection()` (hoặc đảm bảo `try ... finally: pool.putconn(conn)`) cho cả 2 hàm `_query_pg_raw_metadata()` và hàm query chi tiết, đảm bảo connection luôn được trả về pool dù có exception.

#### **B6: Validate `dag_id` trên các routes Trigger / Pause / Logs**
- Trong `backend/platform/app/api.py`:
  - Validate `dag_id` bằng `NAME_RE.match(dag_id)`.
  - Kiểm tra `dag_id in store.get_active_dag_ids()`. Nếu không tồn tại, trả HTTP 404 thay vì chuyển tiếp chuỗi tùy ý tới Airflow REST API.

#### **C1: Dọn dẹp tàn dư khái niệm `pipeline`**
- Xóa bỏ field `pipeline` không sử dụng trong `SourceUpsertBody` và `DagUpsertBody` (nếu có giữ lại để backward compatibility với payload cũ thì đánh dấu rõ comment).
- Dọn dẹp các comment lỗi thời nhắc tới pipeline namespace trong `store.py`, `validator.py`, `workspace_edit.py`, `zipper.py`.

#### **C2: Các tinh chỉnh nhỏ Backend**
- `validator.py`: Cập nhật thông báo lỗi selector khớp với regex cho phép ký tự khoảng trắng `\s`.
- `dag_edit.py`: Đồng bộ sử dụng `NAME_RE` thay vì `SAFE_NAME_RE` (chặn tên bắt đầu bằng số).
- `store.py`: Import đầy đủ `from typing import Any`.

---

### 2.2. Frontend Fixes & G1 Architecture

#### **B3 & B7: Chuẩn hóa `dag_id` & logic Edit trong `PipelineFormModal` & `page.tsx`**
- Trong `pipelines/page.tsx`:
  - Fallback `dag_id`: `const dagId = (doc.spec?.dag_id as string) || doc.name;`
- Trong `PipelineFormModal.tsx`:
  - Khi Edit: Giữ nguyên `initialSpec.dag_id || initialData.name` thay vì tự ý đổi `dag_id` thành `name.trim()`.
  - Nới lỏng tag regex thành `/^tag:[A-Za-z0-9_-]+$/` để không bị nhảy nhầm về Custom mode khi edit.

#### **B5 & B8: An toàn khi Xóa & Xử lý Degraded Mode**
- Trong `pipelines/page.tsx`:
  - Modal xóa DAG: Yêu cầu gõ chính xác tên DAG (`expectedInput={deleteConfirm}`) trong `ConfirmDangerDialog`.
  - Bổ sung xử lý HTTP 423 (Locked) khi xóa DAG (hỗ trợ Force Apply nếu cần).
  - Xử lý lỗi load: Gom thông báo degraded mode nếu một trong các sub-queries fail. Chỉ kích hoạt `pendingParse` khi Airflow đã kết nối thành công (`dags !== null`).

#### **G1: Expandable Row cho Run History, Live Log Terminal & dbt Results**
- **Cấu trúc UI trên mỗi hàng DAG (`pipelines/page.tsx`)**:
  - Thêm nút mũi tên mở rộng (Chevron) ở đầu mỗi hàng trong bảng DAG.
  - Khi mở rộng một dòng DAG:
    1. **Vùng "Recent Runs"**: Danh sách các run gần nhất lấy từ Airflow (`/api/dag-run/...` hoặc `/api/dags`).
    2. **Nút "Live Logs"**: Bấm để mở `RunTerminal` (`dagId`, `runId`, `taskId="dbt_build"` hoặc `taskId="dlt_<source>"`).
    3. **Bảng "dbt Model Results"**: Gọi `GET /api/dag-run/{dag_id}/{dag_run_id}/dbt-results` hiển thị trạng thái chi tiết từng dbt model (`Pass`, `Fail`, `Skipped`, `Execution Time`, `Error Message`).

---

## 3. Kế Hoạch Kiểm Thử & Xác Minh

1. **Unit & Integration Tests (Backend)**:
   - `backend/platform/tests/test_dag_edit.py`: Test upsert DAG với các tổ hợp `no_dbt=True`, `no_dbt=False`, selector downstream, tag, custom.
   - `backend/platform/tests/test_dbt_manifest_lineage.py`: Test trích xuất `find_downstream_models_from_lineage` từ lineage fixture.
   - `backend/platform/tests/test_api.py`: Test validate `dag_id` trên `/api/trigger/test-run` và `/api/dags/{dag_id}/pause`.
   - Chạy toàn bộ pytest suite (243+ tests).

2. **Frontend Typecheck & Lint**:
   - `npm run typecheck`
   - `npx eslint src/ --quiet`
   - `npm run build`

3. **E2E Browser Automation (Bắt buộc theo `AGENTS.md`)**:
   - Viết/chạy script Playwright E2E mô phỏng người dùng thật:
     - Tạo mới Pipeline DAG với chế độ `Ingestion-Only` (xác nhận B1 đã fix).
     - Tạo Pipeline DAG với chế độ `Auto Downstream` (xác nhận B2 `downstream_models` hiển thị đúng).
     - Mở rộng Expandable Row của DAG, kiểm tra `RunTerminal` và bảng dbt per-model (xác nhận G1).
     - Xóa Pipeline DAG với hộp thoại xác nhận yêu cầu nhập đúng tên DAG (xác nhận B5).
   - Chụp ảnh màn hình lưu vào Artifacts Directory làm bằng chứng trực quan.
