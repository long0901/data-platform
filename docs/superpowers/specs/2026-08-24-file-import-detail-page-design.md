# Tài liệu Thiết Kế: Trang Chi Tiết Nạp File (`/dlt/files/[file]`)

Tài liệu đặc tả thiết kế trang chi tiết **File Import Detail (`/dlt/files/[file]`)** trong phân hệ **INGESTION**, cung cấp trải nghiệm quản trị toàn diện cho từng file nạp vào Data Warehouse.

---

## 1. Mục Tiêu & Route URL
- **URL**: `http://localhost:3010/dlt/files/[file]` (Ví dụ: `/dlt/files/sales_orders_hcm.csv`)
- **Điều hướng**: 
  - Người dùng bấm vào bất kỳ dòng file nào trên bảng `File Ingestion History` tại `/dlt/files` sẽ chuyển hướng vào trang detail này.
  - Có nút `← Back to Import Files` quay lại danh sách.

---

## 2. Header & Action Bar

### Thông tin Header:
- **Tên File**: `sales_orders_hcm.csv`
- **Format Badge**: `CSV` / `PARQUET` / `JSONL`
- **Dung lượng**: `280 B`
- **Destination Link**: `raw.sales_orders` (Bấm vào nhảy tới schema table)
- **Entity Badge**: `HCM (branch_id)`
- **Status Badge**: `🟢 Success (5 rows)`

### Bộ Action Buttons:
1. `[▶ Run / Rerun Ingestion]`: Mở `SourceRunConfirmModal` cho phép chọn chạy Ingest độc lập hoặc Ingest kèm downstream dbt models.
2. `[✏ Edit Configuration]`: Mở `SourceFormModal` với dữ liệu cấu hình hiện tại để người dùng sửa bảng đích, primary key, column mapping, entity tagging.
3. `[⬇ Download Raw File]`: Tải file gốc từ Landing Zone về máy tính.
4. `[🗑 Delete File]`: Hộp thoại xác nhận xoá an toàn file khỏi Landing Zone.

---

## 3. Hệ thống 4 Tabs Nội Dung Chuyên Biệt

```text
┌───────────────────────────────────────────────────────────────────────────┐
│ [Data Preview (50 Rows)]  [Column Mapping]  [Configuration]  [Load Logs]  │
└───────────────────────────────────────────────────────────────────────────┘
```

### Tab 1: `Data Preview (50 Rows)`
- Bảng hiển thị 50 dòng dữ liệu mẫu đầu tiên từ file gốc.
- Header từng cột hiển thị Tên cột + Kiểu dữ liệu nhận diện (`string`, `float64`, `int64`...).
- Ô tìm kiếm/lọc nhanh dữ liệu mẫu.
- Nút tải file gốc.

### Tab 2: `Column Mapping`
- Bảng đối chiếu ánh xạ:
  - `Source File Column` (Cột file gốc)
  - `→`
  - `DWH Target Column` (Cột đích trong PostgreSQL RAW snake_case)
  - `Data Type`
  - `Status` (Mapped / Direct / Skipped)
- Box hiển thị **Entity Tagging Injection**: Cột bổ sung tự động (ví dụ: `branch_id = 'HCM'`).
- Nút `[✏ Chỉnh sửa ánh xạ]` mở modal cấu hình.

### Tab 3: `Ingestion Configuration`
- Thông tin tổng quan cấu hình nạp:
  - **Destination Schema & Table**: `raw.sales_orders`
  - **Write Disposition**: `MERGE (Upsert / Deduplicate by PK)`
  - **Primary Key**: `order_id`
  - **Landing Zone Path**: `/opt/landing/sales_orders_hcm.csv`
  - **Downstream dbt Models**: Danh sách các model dbt hạ nguồn phụ thuộc vào bảng RAW này (ví dụ: `stg_sales_orders`, `fct_sales_orders`).

### Tab 4: `Load History & Logs`
- Lịch sử các lần nạp (`_dlt_loads`): Load ID, Thời gian chạy, Số dòng nạp, Trạng thái.
- Live Terminal / Execution Logs viewer khi bấm Rerun.

---

## 4. Kế hoạch Triển khai & Kiểm thử
1. Tạo file component route `frontend/src/app/dlt/files/[file]/page.tsx`.
2. Cập nhật `frontend/src/app/dlt/files/page.tsx` để row click dẫn tới `/dlt/files/[file]`.
3. Kiểm tra build `next build` và Docker container `platform-web`.
4. Browser automation Playwright/Puppeteer kiểm thử tương tác thực tế và chụp ảnh làm bằng chứng nghiệm thu.
