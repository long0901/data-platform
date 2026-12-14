# Design Spec: Comprehensive Database Ingestion End-to-End Test Scenario

**Date**: 2026-08-25  
**Topic**: End-to-End Verification of Database Ingestion (PostgreSQL, MySQL, MS SQL) via dlt, Preflight Smoke Testing, Plan/Apply Engine & PostgreSQL RAW Layer Verification

---

## 1. Context & Objectives

Trang **Database Sources (`/dlt`)** là trung tâm điều khiển (Control Plane) cho việc kết nối và trích xuất dữ liệu từ các hệ quản trị cơ sở dữ liệu doanh nghiệp (`PostgreSQL`, `MySQL`, `MS SQL Server`) vào schema `raw` của Data Warehouse qua thư viện **dlt (data load tool) 1.30+** và **Airflow 3 LocalExecutor**.

Mục tiêu kịch bản:
1. **Khám phá & Giám sát**: Xác thực hiển thị tổng quan kết nối, bảng đích, số dòng hiện có, và mô hình dbt hạ nguồn (downstream dbt models).
2. **Tạo mới nguồn qua UI Modal**: Chọn kết nối, chọn bảng, cấu hình chế độ nạp (`merge`/`append`/`replace`), khóa chính (`primary_key`), và con trỏ tăng dần (`incremental_key`).
3. **Preflight Smoke Test**: Kiểm tra kết nối và trích xuất thử nghiệm 100 dòng mẫu vào schema cách ly `raw_smoke` trước khi lưu cấu hình.
4. **Plan/Apply Engine**: Xem diff YAML và áp dụng cấu hình tự động vào Workspace (`workspace/sources/*.yaml`).
5. **Thực thi & Live Drawer**: Kích hoạt trích xuất (Run Now / Test Run) và theo dõi trực tiếp qua Ingestion Drawer (Logs, Schema, Data Preview).
6. **Đối soát DWH**: Xác thực dữ liệu và metadata bảng trong PostgreSQL DWH.

---

## 2. Kịch Bản Chi Tiết Từng Bước

### Bước 1: Khám Phá & Bung Mở Danh Mục Nguồn Database (Overview & Grouping)
- **URL**: `http://localhost:3010/dlt`
- **Hành động**: Mở trang, bung mở các nhóm kết nối `mssql_analytics`, `mysql_analytics`, `pg_analytics`.
- **Kỳ vọng**: Hiển thị đầy đủ thông tin: Table, Dest Table, Write Disposition, PK, Incremental Key, Row Count, và Downstream DBT Models tag.
- **Chụp ảnh**: `db_step1_sources_catalog_expanded.png`

### Bước 2: Mở Modal "Create Database Source" & Cấu Hình Nguồn Mới
- **Hành động**: Bấm `+ Create Database Source`, chọn Connection `pg_analytics`, bảng `analytics_users`, đặt Dest Table `analytics_users_dwh`, Mode `merge`, PK `id`, Cursor `created_at`.
- **Kỳ vọng**: Modal hiển thị đầy đủ các trường nhập liệu chuẩn hóa.
- **Chụp ảnh**: `db_step2_modal_config.png`

### Bước 3: Chạy Preflight Smoke Test (Kiểm Tra Kết Nối & Schema Trước Khi Lưu)
- **Hành động**: Bấm nút **"Test Connection & Schema"**.
- **Kỳ vọng**: Kích hoạt task preflight trong Airflow nạp vào `raw_smoke`, hiển thị badge xanh `Preflight Passed` cùng log trích xuất 100 dòng mẫu.
- **Chụp ảnh**: `db_step3_preflight_passed.png`

### Bước 4: Xem Review Plan Diff & Apply Cấu Hình Vào Workspace
- **Hành động**: Bấm "Generate Plan" $\to$ Modal Zipper Diff mở ra hiển thị mã nguồn declarative `sources/pg_analytics_users_dwh.yaml`. Bấm "Apply Plan".
- **Kỳ vọng**: Cập nhật thành công vào workspace mà không cần người dùng chỉnh sửa file thủ công.
- **Chụp ảnh**: `db_step4_plan_applied.png`

### Bước 5: Mở Live Ingestion Drawer (Logs, Schema, Preview)
- **Hành động**: Kích hoạt trích xuất hoặc mở Drawer chi tiết của một database source.
- **Kỳ vọng**: Ingestion Drawer mở từ cạnh phải màn hình với 3 tab:
  - Tab 1: **Preview** (Xem dữ liệu mẫu của bảng RAW).
  - Tab 2: **Schema** (Xem danh sách cột và kiểu dữ liệu).
  - Tab 3: **Logs** (Xem stream logs từ dlt/Airflow).
- **Chụp ảnh**: `db_step5_drawer_preview.png`, `db_step6_drawer_schema.png`, `db_step7_drawer_logs.png`

### Bước 6: Đối Soát Dữ Liệu Trực Tiếp Trong PostgreSQL DWH & Catalog Preview
- **Hành động**: Mở PostgreSQL Catalog (`/postgres?schema=raw&table=analytics_users`).
- **Kỳ vọng**: Hiển thị dữ liệu thực tế đã nạp trong `raw.analytics_users`.
- **Chụp ảnh**: `db_step8_postgres_catalog.png`
