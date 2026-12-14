# Design Spec: Column Mapping, Missing/Extra Columns & Typo Discrepancy Testing

**Date**: 2026-08-25  
**Topic**: End-to-End Verification of Column Renaming / Mapping, Typo Handling, Missing Columns & Extra Columns (Schema Evolution)

---

## 1. Context & Objectives

Trong thực tế Data Engineering, dữ liệu từ các chi nhánh hoặc file đối tác thường xuyên gặp các vấn đề:
1. **Sai lệch tên cột (Typo / Aliases)**: Cùng 1 ý nghĩa nhưng file đặt là `dob` hoặc `bithday` thay vì `birthday`, `cust_id` thay vì `customer_id`, `name` thay vì `full_name`.
2. **Thừa cột (Extra Columns / Schema Evolution)**: File đối tác gửi thêm các trường mới (`membership_tier`, `loyalty_points`).
3. **Thiếu cột (Missing Columns)**: File chỉ gửi một tập hợp con các trường (ví dụ chỉ có `customer_id`, `full_name`, `city` mà thiếu `phone`, `birthday`, `membership_tier`).

Hệ thống Direct Ingestion phải xử lý mượt mà tất cả các trường hợp trên:
- **Column Mapping Engine**: Ánh xạ chính xác các trường nguồn sang cột đích trong DWH RAW.
- **Missing Columns Tolerance**: Tự động điền `NULL` cho các cột thiếu mà không báo lỗi.
- **Schema Evolution for Extra Columns**: Tự động `ALTER TABLE ADD COLUMN` để dung nạp cột mới.

---

## 2. Kịch Bản Chi Tiết 4 Giai Đoạn

### Giai đoạn 1: Khởi Tạo Bảng Base Chuẩn (`cust_base.csv`)
- **File**: `cust_base.csv` (2 dòng: `CUST-001`, `CUST-002`)
- **Cột chuẩn**: `customer_id`, `full_name`, `birthday`, `phone`, `city`
- **Bảng đích**: `raw.customers_schema_matrix`
- **Chế độ**: `replace` (`PK: customer_id`)

### Giai đoạn 2: Nạp File Sai Khác Tên Cột & Thêm Cột Mới (`cust_diff_mapping.csv`)
- **File**: `cust_diff_mapping.csv`
- **Cột trong file**: `cust_id`, `name`, `dob`, `phone`, `city`, `membership_tier`, `loyalty_points`
- **Ánh xạ cột**: `{"cust_id": "customer_id", "name": "full_name", "dob": "birthday"}`
- **Chế độ**: `merge` (`PK: customer_id`)
- **Kỳ vọng**:
  - `CUST-001` được cập nhật tại chỗ thành VIP.
  - `CUST-003` được chèn mới.
  - Bảng tự động mở rộng thêm 2 cột mới `membership_tier`, `loyalty_points`.

### Giai đoạn 3: Nạp File BỊ THIẾU CỘT (`cust_missing_cols.csv`)
- **File**: `cust_missing_cols.csv`
- **Cột trong file**: Chỉ có `customer_id`, `full_name`, `city` (Hoàn toàn thiếu `birthday`, `phone`, `membership_tier`, `loyalty_points`)
- **Chế độ**: `append`
- **Kỳ vọng**:
  - Nối tiếp 2 dòng `CUST-004`, `CUST-005`.
  - Các cột bị thiếu tự động nhận `NULL`.

### Giai đoạn 4: Nạp File Parquet có Typo `bithday` (`cust_typo_parquet.parquet`)
- **File**: `cust_typo_parquet.parquet`
- **Cột trong file**: `customer_id`, `full_name`, `bithday` (Typo cố ý), `phone`, `city`
- **Ánh xạ cột**: `{"bithday": "birthday"}`
- **Chế độ**: `append`
- **Kỳ vọng**:
  - Cột `bithday` được ánh xạ mượt mà vào `birthday`.
  - `CUST-006` nạp thành công với ngày sinh chuẩn xác.
