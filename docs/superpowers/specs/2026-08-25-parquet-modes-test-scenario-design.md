# Design Spec: Comprehensive Parquet File Ingestion Testing Across All Modes

**Date**: 2026-08-25  
**Topic**: End-to-End Visual Verification of Parquet File Ingestion (`merge`, `append`, `replace` + Schema Evolution)

---

## 1. Context & Objectives

Hệ thống Archetype hỗ trợ Direct File Ingestion cho các file nhị phân chuẩn cột **Apache Parquet (`.parquet`)**. Để đảm bảo độ tin cậy tuyệt đối và chứng minh trực quan cho người dùng:
1. Tạo bộ dữ liệu thử nghiệm chuẩn Parquet mô phỏng các đơn hàng đa chi nhánh (`test_parquet_merge.parquet`, `test_parquet_append.parquet`, `test_parquet_replace.parquet`).
2. Kiểm thử đầy đủ 3 chế độ nạp:
   - **`merge`**: Upsert và Deduplication theo Primary Key (`order_id, _entity_code`).
   - **`append`**: Nối tiếp bản ghi mới cho chi nhánh mới.
   - **`replace`**: Làm mới toàn bộ bảng và kích hoạt **Schema Evolution** tự động (thêm cột mới).
3. Đảm bảo chuyển đổi chính xác các kiểu dữ liệu Parquet: `DATE32` $\to$ `DATE`, `DECIMAL128` $\to$ `NUMERIC`, `INT64` $\to$ `BIGINT`, `TIMESTAMP` $\to$ `TIMESTAMP`, `STRING` $\to$ `VARCHAR`.
4. Ghi lại bằng chứng trực quan (screenshots) ở từng bước thao tác giao diện UI và xem trước dữ liệu trong PostgreSQL DWH.

---

## 2. Test Scenarios Definition

### Scenario 1: `replace` (Khởi tạo bảng với Parquet ban đầu)
- **File**: `parquet_scenario_base.parquet` (3 rows: `PQ-001`, `PQ-002`, `PQ-003`, Entity: `HN`)
- **Destination Table**: `raw.sales_orders_parquet_matrix`
- **Disposition**: `replace`
- **Kỳ vọng**: Tạo bảng `raw.sales_orders_parquet_matrix` với 3 dòng, Audit Trail hiển thị `● Success`.

### Scenario 2: `merge` (Upsert & Cập nhật dữ liệu từ Parquet)
- **File**: `parquet_scenario_merge.parquet` (2 rows: `PQ-001` cập nhật doanh thu `8888.00`, `PQ-004` chèn mới, Entity: `HN`)
- **Destination Table**: `raw.sales_orders_parquet_matrix`
- **Disposition**: `merge` (Primary Key: `order_id, _entity_code`)
- **Kỳ vọng**: `PQ-001` được cập nhật tại chỗ, `PQ-004` được chèn thêm mới, `PQ-002` và `PQ-003` giữ nguyên. Tổng số dòng: 4 dòng.

### Scenario 3: `append` (Nạp nối tiếp chi nhánh mới)
- **File**: `parquet_scenario_append.parquet` (2 rows: `PQ-HP-001`, `PQ-HP-002`, Entity: `HP`)
- **Destination Table**: `raw.sales_orders_parquet_matrix`
- **Disposition**: `append`
- **Kỳ vọng**: Nối tiếp 2 dòng chi nhánh Hải Phòng. Tổng số dòng trong bảng đạt 6 dòng.

### Scenario 4: `replace` + Schema Evolution (Mở rộng cấu trúc cột)
- **File**: `parquet_scenario_schema_evolution.parquet` (2 rows: `PQ-EVO-01`, `PQ-EVO-02`, chứa thêm 2 cột mới `warranty_period_months` INT64 và `is_vip_delivery` BOOLEAN)
- **Destination Table**: `raw.sales_orders_parquet_matrix`
- **Disposition**: `replace`
- **Kỳ vọng**: Bảng tự động mở rộng 2 cột mới, xóa dữ liệu cũ và nạp đúng 2 dòng thay thế.

---

## 3. Visual Verification Steps (Playwright / Puppeteer)

1. **Step 1**: Upload `parquet_scenario_base.parquet` $\to$ Cấu hình Mode `replace` $\to$ Chụp ảnh Modal (`parquet_step1_modal_base.png`).
2. **Step 2**: Kiểm tra Audit Trail & Database sau bước 1 (`parquet_step2_audit_base.png`).
3. **Step 3**: Upload `parquet_scenario_merge.parquet` $\to$ Cấu hình Mode `merge` $\to$ Chụp ảnh Modal (`parquet_step3_modal_merge.png`).
4. **Step 4**: Kiểm tra Audit Trail sau bước 2 (`parquet_step4_audit_merge.png`).
5. **Step 5**: Upload `parquet_scenario_append.parquet` $\to$ Cấu hình Mode `append` $\to$ Chụp ảnh Modal (`parquet_step5_modal_append.png`).
6. **Step 6**: Upload `parquet_scenario_schema_evolution.parquet` $\to$ Cấu hình Mode `replace` với schema mới $\to$ Chụp ảnh Modal (`parquet_step6_modal_schema_evolution.png`).
7. **Step 7**: Kiểm tra Bảng Audit Trail tổng hợp đầy đủ (`parquet_step7_final_audit.png`).
8. **Step 8**: Xem trước trực tiếp trên PostgreSQL Catalog (`parquet_step8_postgres_preview.png`).
