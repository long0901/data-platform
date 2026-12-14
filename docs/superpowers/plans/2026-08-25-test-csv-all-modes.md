# Kế Hoạch Kiểm Thử Toàn Diện File CSV Trên Cả 3 Chế Độ Nạp (Merge, Append, Replace)

## 1. Mục Tiêu Kiểm Thử

Kiểm chứng thực tế 100% khả năng hoạt động của cơ chế **Direct File Import** đối với file **CSV** qua tất cả 3 chế độ `write_disposition`:
1. **Mode 1: `merge` (Upsert / Deduplicate by PK + Entity Code)**:
   - Cập nhật dòng đã tồn tại (Update in-place).
   - Thêm mới dòng chưa có (Insert).
2. **Mode 2: `append` (Append-Only)**:
   - Nạp nối tiếp toàn bộ dòng mới mà không cần dedup.
3. **Mode 3: `replace` (Truncate & Replace)**:
   - Xóa sạch dữ liệu cũ trong bảng và thay thế hoàn toàn bằng dữ liệu từ file mới.

---

## 2. Ma Trận Kịch Bản Kiểm Thử (Test Matrix)

### Kịch Bản 1: Kiểm Thử `merge` (Upsert)
- **File đầu vào**: `landing/test_csv_merge.csv`
  ```csv
  order_id,order_date,customer_id,customer_name,product,category,quantity,unit_price,revenue,region,status,branch_id,created_at,updated_at
  CT-001,2026-08-24,CUST-CT-201,Vo Van Can Tho,Laptop Dell XPS 15,Electronics,1,9999.00,9999.00,South,updated_in_merge,BRANCH-CT-01,2026-08-24 08:30:00,2026-08-25 10:00:00
  CT-004,2026-08-25,CUST-CT-204,Pham Thi Binh Thuy,Gaming Monitor 4K,Electronics,1,1200.00,1200.00,South,completed,BRANCH-CT-01,2026-08-25 10:00:00,2026-08-25 10:00:00
  ```
- **Kỳ vọng**:
  - Dòng `CT-001` được cập nhật `revenue = 9999.00` và `status = 'updated_in_merge'`.
  - Dòng `CT-004` được thêm mới.
  - Tổng số dòng của chi nhánh `CT` tăng từ 3 lên 4 dòng.

---

### Kịch Bản 2: Kiểm Thử `append` (Nối Tiếp)
- **File đầu vào**: `landing/test_csv_append.csv` (Chi nhánh Hà Nội `HN`):
  ```csv
  order_id,order_date,customer_id,customer_name,product,category,quantity,unit_price,revenue,region,status,branch_id,created_at,updated_at
  HN-001,2026-08-25,CUST-HN-301,Hoang Van Ha Noi,Mechanical Keyboard,Accessories,2,150.00,300.00,North,completed,BRANCH-HN-01,2026-08-25 09:00:00,2026-08-25 09:00:00
  HN-002,2026-08-25,CUST-HN-302,Nguyen Thi Cau Giay,Webcam 4K Ultra,Accessories,1,250.00,250.00,North,completed,BRANCH-HN-01,2026-08-25 09:30:00,2026-08-25 09:30:00
  ```
- **Cấu hình**: `write_disposition: "append"`, `entity_code: "HN"`.
- **Kỳ vọng**:
  - 2 dòng mới của `HN` được nạp nối tiếp vào `raw.sales_orders_shared`.
  - Tổng số dòng toàn bảng tăng lên `15 + 1 (mới từ merge) + 2 (từ append) = 18 dòng`.

---

### Kịch Bản 3: Kiểm Thử `replace` (Ghi Đè Toàn Bộ)
- **Bảng mục tiêu thử nghiệm**: `raw.sales_orders_standalone_test`
- **Bước 1**: Nạp trước 5 dòng ban đầu vào bảng.
- **Bước 2**: Nạp file `landing/test_csv_replace.csv` với 2 dòng mới ở chế độ `replace`.
- **Kỳ vọng**:
  - Toàn bộ 5 dòng cũ bị xóa sạch (Truncate).
  - Bảng chỉ còn đúng 2 dòng mới từ file thay thế.
