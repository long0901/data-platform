# Thiết kế Kỹ thuật: Trang Chi tiết Ingestion Source Riêng (`/dlt/[source]`)

- **Ngày tạo**: 2026-08-15
- **Trạng thái**: Draft / Đã thống nhất thiết kế
- **Tác giả**: Antigravity & Team Archetype Data Platform

---

## 1. Bối cảnh & Mục tiêu

### 1.1. Bối cảnh
Hệ thống Declarative Data Platform đã thực thi thành công quy trình ELT End-to-End với `source-mysql`, nạp dữ liệu thật vào PostgreSQL schema `raw` và theo dõi qua Airflow `daily_elt_sales`.

Trước đây, giao diện Ingestion Hub (`/dlt`) sử dụng dạng bảng với accordion mở rộng trực tiếp bên dưới mỗi hàng. Thiết kế này có 2 hạn chế lớn:
1. Gây vỡ layout khi mở rộng nhiều thông tin và khó hiển thị sâu các artifact chuyên ngành của dlt.
2. Không thể hiện đầy đủ 5 lớp dữ liệu thực tế mà dlt sinh ra trong database và Airflow.

### 1.2. Mục tiêu
1. Xây dựng trang chi tiết riêng biệt tại route `/dlt/[source]` hiển thị trung thực 5 lớp dữ liệu do dlt và Airflow tạo ra:
   - **Lớp 1 (Bảng RAW)**: Dữ liệu đã nạp, schema inferred, các cột hệ thống `_dlt_load_id`, `_dlt_id`.
   - **Lớp 2 (`raw._dlt_loads`)**: Lịch sử các gói nạp (`load_id`, `status=0`, `inserted_at`, số dòng mỗi lần nạp).
   - **Lớp 3 (`raw._dlt_version`)**: Lịch sử tiến hóa schema (Schema Evolution).
   - **Lớp 4 (`raw._dlt_pipeline_state`)**: Giá trị con trỏ High-Water Mark Incremental.
   - **Lớp 5 (Airflow Task Runs)**: Lịch sử thực thi task, trạng thái, thời lượng, và terminal log inline.
2. Tinh giản trang danh sách `/dlt`: Bỏ accordion nội tuyến, thêm nút điều hướng sang `/dlt/[source]`.

---

## 2. Kiến trúc Backend

### 2.1. Endpoint Tổng hợp: `GET /api/ingestion/sources/{name}/detail`

Endpoint được bổ sung vào `backend/platform/app/ingestion_status.py` và khai báo route trong `backend/platform/app/api.py`.

#### Logic truy vấn & tổng hợp:
1. **Lấy Metadata Source từ Workspace**:
   - Đọc active bundle từ `store.get_workspace_docs()` để tìm source có tên `{name}`. Nếu không tìm thấy $\rightarrow$ HTTP 404.
2. **Truy vấn PostgreSQL Catalog (`dwh`)**:
   - Xác định tên bảng đích `dest_table = spec.get("dest_table") or source.name`.
   - Kiểm tra sự tồn tại của `raw.<dest_table>`.
   - Nếu bảng tồn tại:
     - Lấy tổng số dòng: `SELECT count(*) FROM raw.<dest_table>`.
     - Lấy dung lượng bảng: `SELECT pg_size_pretty(pg_total_relation_size('raw.<dest_table>'))`.
     - Lấy danh sách cột từ `information_schema.columns` (đánh dấu `is_system = True` nếu bắt đầu bằng `_dlt_`).
     - Tính số dòng theo từng `_dlt_load_id`: `SELECT _dlt_load_id, count(*) AS rows FROM raw.<dest_table> GROUP BY 1`.
     - Lấy lịch sử load từ `raw._dlt_loads`: `SELECT load_id, schema_name, status, inserted_at FROM raw._dlt_loads WHERE schema_name = %s ORDER BY inserted_at DESC LIMIT 20`. Ghép `rows` từ câu query trên.
     - Lấy lịch sử schema evolution từ `raw._dlt_version`: `SELECT version, schema_name, inserted_at FROM raw._dlt_version WHERE schema_name = %s ORDER BY version DESC`.
     - Nếu là filesystem source: Lấy số dòng theo từng file: `SELECT _file_name, count(*) AS rows FROM raw.<dest_table> GROUP BY 1`.
   - Nếu bảng chưa tồn tại (chưa chạy load lần nào):
     - Trả về `total_rows: 0`, `loads: []`, `schema.columns: []`, `schema.versions: []`, không gây lỗi HTTP 500.
3. **Truy vấn Cursor Incremental**:
   - Sử dụng hàm decode `_extract_cursor_value(pipeline_name, dest_table)` từ `raw._dlt_pipeline_state`.
4. **Truy vấn Airflow Run History**:
   - Gọi `list_dag_runs(dag_id, limit=10)` và `list_task_instances(dag_id, task_id=f"dlt_{name}")` từ `airflow_client.py`.

#### Schema JSON Response:
```json
{
  "source": {
    "name": "e2e_mysql_events",
    "pipeline": "sales",
    "dag_id": "daily_elt_sales",
    "source_type": "mysql",
    "connection": {
      "name": "mysql_orders",
      "type": "mysql",
      "is_multi_entity": false,
      "entities": null
    },
    "table": "app_events",
    "dest_table": "e2e_events_raw",
    "primary_key": "event_id",
    "incremental_key": "occurred_at",
    "write_disposition": "merge",
    "spec": { ... }
  },
  "kpi": {
    "task_state": "success",
    "last_run_at": "2026-08-15T12:08:51.408694Z",
    "total_rows": 55,
    "last_load_rows": 55,
    "cursor": "2026-08-15 10:00:00",
    "table_size": "32 kB"
  },
  "loads": [
    {
      "load_id": "1786795725.616747",
      "schema_name": "sales_e2e_mysql_events",
      "status": 0,
      "status_label": "Hoàn tất",
      "inserted_at": "2026-08-15T12:08:51.408694Z",
      "rows": 55
    }
  ],
  "runs": [
    {
      "dag_run_id": "manual__2026-08-15T12:08:20.733300+00:00",
      "state": "success",
      "start_date": "2026-08-15T12:08:22Z",
      "duration": 12.4,
      "task_state": "success"
    }
  ],
  "schema": {
    "columns": [
      { "name": "event_id", "data_type": "bigint", "is_nullable": "NO", "is_system": false },
      { "name": "event_name", "data_type": "text", "is_nullable": "YES", "is_system": false },
      { "name": "amount", "data_type": "numeric(12,2)", "is_nullable": "YES", "is_system": false },
      { "name": "occurred_at", "data_type": "timestamp", "is_nullable": "YES", "is_system": false },
      { "name": "_dlt_load_id", "data_type": "text", "is_nullable": "NO", "is_system": true },
      { "name": "_dlt_id", "data_type": "text", "is_nullable": "NO", "is_system": true }
    ],
    "versions": [
      { "version": 1, "schema_name": "sales_e2e_mysql_events", "inserted_at": "2026-08-15T12:08:51Z" }
    ]
  },
  "files": []
}
```

---

## 3. Kiến trúc Frontend

### 3.1. Trang Chi tiết Mới: `frontend/src/app/dlt/[source]/page.tsx`

1. **Header & Navigation**:
   - Breadcrumbs: `← dlt Sources / <source_name>`
   - Tiêu đề: Tên Source + Badge loại nguồn (`MySQL`, `Navision`, `CSV`, `Python`) + Pipeline + Tên kết nối Registry.
   - Nút hành động:
     - `▶ Test Run`: Kích hoạt Airflow DAG run và mở Terminal Drawer.
     - `✏️ Sửa`: Mở modal `SourceFormModal` với dữ liệu prefill của source hiện tại.
     - `🗑️ Xóa`: Mở dialog xác nhận xóa `ConfirmDangerDialog` và điều hướng về `/dlt` sau khi xóa.
2. **KPI Strip (4 StatCards)**:
   - Card 1: **Trạng thái Airflow** (StatusBadge: Thành công / Đang chạy / Thất bại / Sẵn sàng).
   - Card 2: **Tổng số dòng RAW** (Số lượng rows hiện có trong bảng PostgreSQL).
   - Card 3: **Số dòng lần nạp cuối** (`last_load_rows`).
   - Card 4: **Con trỏ Incremental** (High-water mark cursor: ví dụ `2026-08-15 10:00:00`).
3. **Hệ thống Tabs Chuyên sâu**:
   - **Tab 1: `Lịch sử nạp` (Mặc định)**:
     - Bảng `_dlt_loads`: Hiển thị từng gói nạp (`load_id`, thời điểm nạp, số dòng, trạng thái `status=0` $\rightarrow$ "Hoàn tất").
     - Hàng chi tiết liên kết với Airflow Run. Click 1 run mở `RunTerminal` inline ngay bên dưới bảng.
   - **Tab 2: `Schema`**:
     - Bảng chi tiết các cột trong bảng `raw.<dest_table>`: Tên cột, kiểu dữ liệu, bắt buộc/nullable. Các cột `_dlt_*` được gắn tag `Hệ thống` màu tím/xanh nhạt.
     - Dòng thời gian tiến hóa cấu trúc bảng từ bảng `raw._dlt_version`.
   - **Tab 3: `Dữ liệu`**:
     - Bảng xem trước 20 dòng dữ liệu đầu tiên (gọi `apiGetPostgresDataPreview("raw", dest_table)`).
     - Nút "Mở trong Postgres" liên kết trực tiếp sang `/postgres?schema=raw&table=<dest_table>`.
   - **Tab 4: `Code`**:
     - Bộ chuyển đổi `Spec YAML` vs `Python (compiled)` (tái sử dụng API `apiGetCompiledSource`).
     - Nút Copy mã nguồn và hướng dẫn Escape Hatch tùy chỉnh Python.
   - **Tab 5: `Files` (Chỉ hiện với Filesystem source)**:
     - Thống kê chi tiết từng file trong Landing Zone và số dòng tương ứng đã được nạp vào bảng.

### 3.2. Cập nhật Trang Danh sách: `frontend/src/app/dlt/page.tsx`
- Loại bỏ toàn bộ phần accordion mở rộng phức tạp nằm dưới mỗi hàng bảng.
- Mỗi hàng trong bảng hiển thị:
  - Tên Source & Bảng đích.
  - Pipeline & Chế độ ghi (`merge`, `append`, `replace`).
  - Cột Incremental.
  - Trạng thái Task Airflow.
  - Số dòng RAW trong PostgreSQL.
  - Lần nạp gần nhất.
  - Thao tác: Nút **`Chi tiết`** (`<Link href={`/dlt/${src.name}`}>`) và nút **`Test Run`**.

---

## 4. Kế hoạch Kiểm thử & Tiêu chuẩn Nghiệm thu

1. **Unit Tests (Backend)**:
   - Thêm `test_source_detail_api` trong `backend/platform/tests/test_api.py` kiểm tra các trường hợp: bảng đã có dữ liệu, bảng chưa có dữ liệu, source không tồn tại (404).
   - Kiểm tra `pytest backend/platform/tests` đạt 100% pass.
2. **Gate Frontend**:
   - `npm run typecheck` và `npm run lint` trong `frontend/` đạt 0 lỗi.
3. **Live E2E Verification**:
   - Truy cập `/dlt/e2e_mysql_events` và kiểm tra toàn bộ 5 Tabs hiển thị dữ liệu thật:
     - KPI: 55 rows, cursor `2026-08-15 10:00:00`.
     - Lịch sử nạp: Có 2 `load_id` với status Hoàn tất (50 rows ban đầu + 5 rows incremental).
     - Schema: 4 cột nghiệp vụ + 2 cột hệ thống `_dlt_*`.
     - Preview: 20 dòng dữ liệu thật từ bảng `raw.e2e_events_raw`.
     - Code: Python script compiled thật.
4. **Bằng chứng Real User CDP**:
   - Kịch bản Playwright CDP kiểm tra điều hướng từ `/dlt` $\rightarrow$ `/dlt/e2e_mysql_events` $\rightarrow$ chuyển từng Tab $\rightarrow$ chụp ảnh toàn bộ màn hình báo cáo trực quan.
