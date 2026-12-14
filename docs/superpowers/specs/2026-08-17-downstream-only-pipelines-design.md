# Design Spec: Downstream-Only Pipeline Modal & Pipelines Page Fixes

**Tài liệu thiết kế**: Tối giản PipelineFormModal sang Downstream-only, khắc phục các lỗi Critical/High, dọn dẹp tàn dư khái niệm pipeline và hoàn thiện UI Runs Visibility (Phase C).

---

## 1. Bối cảnh & Mục tiêu

Sau khi khảo sát bundle thực tế và đối chiếu với thiết kế hệ thống:
1. **6/6 models dbt** hiện tại trong hệ thống đều là downstream của 3 nguồn ingestion (`orders_navision`, `customers_navision`, `app_events_mysql`).
2. Việc duy trì 5 chế độ transform (*Downstream, By tag, All models, Ingestion Only, Custom selector*) trên UI gây phức tạp không cần thiết, dễ phát sinh lỗi 400 (do `no_dbt`) và làm rối trải nghiệm người dùng.
3. Người dùng đã chốt: **Chỉ giữ lại mode Downstream (Auto) trên UI**, tự động sinh dbt selector dựa trên các nguồn Ingestion được chọn. Backend vẫn giữ nguyên tính tương thích với các DAG cũ (`no_dbt`, custom `dbt_selector` trong bundle/schema).
4. Khắc phục các lỗi còn tồn đọng:
   - Lineage `downstream_models` đọc sai nguồn (`manifest.json` thay vì `lineage.json`).
   - Connection leak trong `ingestion_status.py`.
   - Silent rename `dag_id` và fallback sai khi edit DAG.
   - Delete flow thiếu `expectedInput` và chưa bắt lỗi HTTP 423 (Locked).
   - Dọn dẹp tàn dư field `pipeline` trong các interfaces và API bodies.
   - Triển khai Runs Visibility, Live Log RunTerminal và bảng dbt per-model results.

---

## 2. Kiến trúc & Thiết kế Chi tiết

### Task 1: Downstream-Only PipelineFormModal
- **File**: `frontend/src/components/ui/PipelineFormModal.tsx`
- **Thay đổi UI**:
  - Xóa bỏ `type TransformMode`, các state `transformMode`, `transformTag`, `customSelector` và logic infer mode.
  - Xóa bỏ toàn bộ UI radio group 5 modes, dropdown chọn tag, ô input custom selector và banner cảnh báo All-models.
  - Bỏ prop `availableTags`.
  - Form thu gọn gồm:
    1. **Pipeline DAG Name**: ô text input, disabled khi edit.
    2. **Schedule**: Cron preset selector (`@daily`, `@hourly`, presets...) + custom cron input.
    3. **Ingestion Sources**: Checkbox danh sách nguồn dữ liệu, tự động disable nguồn đã thuộc DAG khác kèm badge `in <dag_id>`.
    4. **Auto Downstream Preview**: Hiển thị selector tự động sinh `source:raw.<dest_table>+` và các badges model dbt tương ứng.
    5. **Notice Legacy Config**: Nếu đang edit DAG cũ có `no_dbt: true` hoặc selector không bắt đầu bằng `source:raw.`, hiển thị notice: *"DAG này đang dùng cấu hình cũ (...); lưu sẽ chuyển về Downstream tự động"* (không chặn lưu).
    6. **Notify Command**: Text input tùy chọn.
- **Validation**: Bắt buộc chọn ít nhất $\ge 1$ source.
- **Payload**:
  ```json
  {
    "dag_id": "dag_name",
    "schedule": "@daily",
    "dlt_sources": ["app_events_mysql"],
    "dbt_selector": "source:raw.app_events_mysql+",
    "notify_command": "echo 'done'"
  }
  ```
  *(Không gửi `no_dbt`, backend strict whitelist giữ nguyên).*
- **Backend Test**: Thêm test trong `tests/test_api.py` gửi đúng payload này tới `POST /api/workspace/dags`.

---

### Task 2: Cải tiến & Bảo vệ Page `/pipelines`
- **File**: `frontend/src/app/pipelines/page.tsx`
- **Fallback `dag_id`**: Dùng `(doc.spec?.dag_id as string) || doc.name`.
- **Tối ưu Network**: Xóa lệnh gọi `apiGetModelDocs()` và state `availableTags`.
- **Degraded Mode Banner**: Nếu `apiGetDagDocs` hoặc `apiGetIngestionStatus` bị reject, hiển thị warning banner. `pendingParse` chỉ tính khi `dags !== null`.
- **Delete An Toàn**:
  - `expectedInput={deleteConfirm ?? undefined}` trong `ConfirmDangerDialog`.
  - Bắt lỗi `ApiError.status === 423` (DAG đang chạy trên Airflow), hiển thị confirm thứ hai để "Force Delete" (`apiApply(plan_id, true)`).
  - Toast thông báo lỗi nếu `plan_id` null hoặc apply không thành công.
- **Coverage Warning**: Gọi `/api/workspace/lineage`, duyệt BFS từ các node `raw.*`. Nếu có model không reachable từ bất kỳ source nào, hiển thị info banner: *"N model không thuộc downstream của source nào — sẽ không được DAG nào build"*.

---

### Task 3: Trích xuất `downstream_models` từ `lineage.json`
- **Files**: `backend/platform/app/store.py`, `backend/platform/app/compiler/dbt_manifest_lineage.py`, `backend/platform/app/ingestion_status.py`
- `store.py`: Thêm `get_current_dbt_lineage()` đọc `current/build/dbt/lineage.json`.
- `dbt_manifest_lineage.py`: Tách hàm BFS:
  ```python
  def find_downstream_models_from_lineage(dest_table: str, lineage: dict[str, Any] | None) -> list[str]: ...
  ```
- `ingestion_status.py`: Gọi `store.get_current_dbt_lineage()` và `find_downstream_models_from_lineage`.
- **Unit Tests**: Thêm test kiểm tra trích xuất downstream từ file lineage trong `tests/test_dbt_manifest_lineage.py`.

---

### Task 4: Khắc phục Connection Leak trong `ingestion_status.py`
- **File**: `backend/platform/app/ingestion_status.py`
- Sửa cả 2 vị trí lấy kết nối pool:
  ```python
  conn = pool.getconn()
  try:
      with conn.cursor(cursor_factory=RealDictCursor) as cur:
          # Thao tác database
  finally:
      pool.putconn(conn)
  ```
- **Test**: `tests/test_ingestion_status_leak.py` thực hiện 25 truy vấn liên tiếp vượt giới hạn pool (maxconn=10).

---

### Task 5: Dọn dẹp tàn dư Pipeline Concept
- **Frontend**:
  - `frontend/src/lib/api.ts`: Xóa field `pipeline?` khỏi `SourceRuntimeStatus`, `PipelineSourceOption`, `SourceSummaryItem`...
  - `frontend/src/app/pipelines/page.tsx`: Bỏ map `pipeline: s.pipeline`.
  - `frontend/src/components/ui/SourceFormModal.tsx`: Xóa cột `Pipeline` trong diff table.
- **Backend**:
  - `backend/platform/app/api.py`: Xóa `SourceUpsertBody.pipeline` và `DagUpsertBody.pipeline`.
  - Cập nhật stale comments trong `store.py`, `validator.py`, `workspace_edit.py`, `apply_engine.py`, `zipper.py`, `airflow_client.py`.

---

### Task 6: Runs Visibility, Live Log & dbt Results (Phase C)
- **Files**: `frontend/src/app/pipelines/page.tsx`, `frontend/src/lib/api.ts`, `backend/platform/app/api.py`
- **Endpoint Backend**: `GET /api/dags/{dag_id}/runs?limit=5` trả về danh sách run gần nhất từ Airflow.
- **UI Table / Accordion**:
  - Mỗi dòng DAG có nút mở rộng lịch sử runs (`apiGetDagRuns(dag_id, 5)`).
  - Cung cấp nút **Logs** mở modal `RunTerminal` với các tabs task ingestion & transformation.
  - Cung cấp nút **dbt Results** hiển thị bảng kết quả dbt per-model từ `apiGetDbtResults(dag_id, run_id)`.
- **Tự động mở**: Mở ngay panel run mới khi click Trigger thành công.
- **Auto-polling**: Tự động poll refresh mỗi 10s khi có run đang ở trạng thái active.

---

### Task 7: Minor Fixes & Documentation
- **File**: `backend/platform/app/bundle/validator.py`
  - Sửa message hiển thị lỗi selector: `[A-Za-z0-9_:+.,*@\\s-]`.
- **Docs**: Cập nhật `PLAN.md` và `AGENTS.md` (pin version dlt 1.30.0, ghi chú Downstream-only).

---

## 3. Kế hoạch Kiểm thử & Xác minh (Verification)

1. **Backend Tests**: Chạy toàn bộ 250+ unit tests với `PYTHONPATH=backend/platform pytest backend/platform/tests`.
2. **Frontend TypeCheck & Build**: `npm --prefix frontend run build` và `npx eslint .`.
3. **Browser Automation (Playwright / CDP)**:
   - Tạo pipeline DAG mới với 2 sources -> xem plan diff -> apply thành công.
   - Edit DAG cũ có cấu hình legacy -> hiển thị thông báo chuyển đổi.
   - Thử nghiệm Delete với `expectedInput` và xử lý HTTP 423 Force Delete.
   - Trigger DAG -> kiểm tra live log `RunTerminal` và bảng dbt results per-model.
   - Chụp ảnh màn hình làm bằng chứng trực quan lưu vào Artifacts.
