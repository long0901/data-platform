# Kịch Bản Kiểm Thử Chi Tiết: Upload & Direct File Import End-to-End (Kèm Bằng Chứng Trực Quan Từng Bước)

## 1. Mục Tiêu & Bối Cảnh

Thực hiện kiểm thử người dùng thật (End-to-End Browser Automation) mô phỏng chính xác hành vi người dùng:
1. Mở trang Landing Zone (`/dlt/files`).
2. Click nút **Upload & Import New File**.
3. Kéo thả file dữ liệu chi nhánh Cần Thơ (`cantho_sales_orders.csv`).
4. Điền cấu hình nạp: bảng đích `sales_orders_shared`, chế độ `merge`, khóa chính `order_id`, entity tag `CT`, bật `with_dbt`.
5. Bấm nút **"Import Directly to RAW Layer"** (chứng minh không sinh file YAML).
6. Kiểm tra trạng thái chuyển đổi trên UI (`running` $\to$ `success`).
7. Kiểm tra dữ liệu thực tế trong database PostgreSQL `raw.sales_orders_shared` và dbt mart tables.
8. Chụp ảnh màn hình ở từng bước để làm bằng chứng trực quan (Visual Evidence).

---

## 2. Kế Hoạch 8 Bước Kiểm Thử Chi Tiết

```mermaid
flowchart TD
    M1["Bước 1: Baseline Check<br/>(PostgreSQL & UI ban đầu)"] --> M2["Bước 2: Mở Modal Upload<br/>(Click + Upload & Import)"]
    M2 --> M3["Bước 3: Tải file CSV lên<br/>(cantho_sales_orders.csv preview)"]
    M3 --> M4["Bước 4: Điền cấu hình nạp<br/>(Table, PK, Entity Code CT, Merge)"]
    M4 --> M5["Bước 5: Bấm Import Direct<br/>(Nạp thẳng vào RAW, 0 YAML)"]
    M5 --> M6["Bước 6: Kiểm tra Audit Trail<br/>(Status Success trên UI)"]
    M6 --> M7["Bước 7: Đối soát DWH<br/>(Postgres 15 rows + dbt Mart)"]
    M7 --> M8["Bước 8: Kiểm tra Workspace<br/>(/dlt sạch 4 nguồn DB chuẩn)"]
```

### Chi Tiết Từng Bước:

1. **Bước 1: Baseline Check & Chuẩn bị File Mẫu**:
   - Tạo file `landing/cantho_sales_orders.csv` (3 đơn hàng chi nhánh Cần Thơ: `CT-001`, `CT-002`, `CT-003`).
   - Kiểm tra số dòng ban đầu trong `raw.sales_orders_shared` (12 dòng: `HCM: 8, DN: 4`).
   - Chụp ảnh `01_baseline_landing.png`.

2. **Bước 2: Mở Modal Upload trên Web UI**:
   - Tương tác browser click nút `+ Upload & Import New File`.
   - Modal `SourceFormModal` mở ra ở chế độ Landing Zone.
   - Chụp ảnh `02_upload_modal_opened.png`.

3. **Bước 3: Chọn File & Xem trước Cấu trúc Dữ liệu**:
   - Chọn file `cantho_sales_orders.csv`.
   - Giao diện parse tự động hiển thị 3 dòng sample và 14 cột.
   - Chụp ảnh `03_file_preview.png`.

4. **Bước 4: Điền Thông Tin Cấu Hình**:
   - Target Table: `sales_orders_shared`
   - Write Mode: `merge`
   - Primary Key: `order_id`
   - Entity Code: `CT`
   - Entity Column: `_entity_code`
   - Toggle: `Run Downstream dbt` (bật)
   - Chụp ảnh `04_form_configured.png`.

5. **Bước 5: Thực Thi Direct Import**:
   - Click nút **"Import Directly to RAW Layer"**.
   - Chờ toast thông báo kích hoạt và DAG Airflow hoàn tất.
   - Chụp ảnh `05_import_executed.png`.

6. **Bước 6: Kiểm Tra Audit Trail trên UI**:
   - Reload trang `/dlt/files`, kiểm tra dòng `cantho_sales_orders.csv` hiển thị `status: success`.
   - Chụp ảnh `06_audit_trail_success.png`.

7. **Bước 7: Đối Soát Dữ Liệu PostgreSQL & dbt**:
   - Kiểm tra bảng `raw.sales_orders_shared` có đủ 15 dòng (`HCM: 8, DN: 4, CT: 3`).
   - Kiểm tra bảng `dwh.fact_unified_sales` và `mart.mart_regional_sales` được cập nhật doanh thu Cần Thơ.
   - Chụp ảnh `07_postgres_mart_data.png`.

8. **Bước 8: Kiểm Tra Workspace & Database Sources**:
   - Truy cập `/dlt` và `/workspace` để chứng minh không có file YAML rác nào bị sinh ra.
   - Chụp ảnh `08_dlt_clean_sources.png`.
