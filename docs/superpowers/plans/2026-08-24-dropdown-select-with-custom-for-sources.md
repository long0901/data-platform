# Implementation Plan: SelectWithCustom Dropdowns for Destination Tables & Columns

Nâng cấp giao diện cấu hình Ingestion Source (`SourceFormModal.tsx`) để hỗ trợ chọn nhanh từ danh sách bảng/cột có sẵn trong PostgreSQL DWH hoặc nhập tùy chỉnh (Custom) cho cả Database Sources và Import File.

## Proposed Changes

### Frontend UI Components

#### [MODIFY] [SourceFormModal.tsx](file:///home/cthuy/archetype/architype/frontend/src/components/ui/SourceFormModal.tsx)
- **`destTableOptions`**: Tổng hợp danh sách bảng hiện có từ `rawTables` (`pgListTables("raw")`) và danh sách các bảng đích từ `workspaceSources`.
- **`Destination Table`**: Chuyển từ `<Input />` sang `<SelectWithCustom />` với options `destTableOptions`, placeholder `-- Select Existing RAW Table or Type New --`, custom label `Custom Table Name…`.
- **`primaryKeyOptions`**: Tổng hợp cột từ `rawTableColumns` + `sourceColumns` (từ file inspection hoặc source schema) + presets composite PK (`id, _legal_entity`, `id, branch_id`).
- **`Primary Key`**: Luôn hiển thị `<SelectWithCustom />` cho phép chọn cột gợi ý hoặc gõ custom composite key.
- **`incrementalKeyOptions`**: Tổng hợp các cột thời gian/cursor (`updated_at`, `created_at`, `order_date`, `occurred_at`, `timestamp`...) từ `sourceColumns` và `rawTableColumns`.
- **`Incremental Column`**: Chuyển sang `<SelectWithCustom />` với custom placeholder `e.g. updated_at, order_date`.
- **`Entity Column`**: Cung cấp gợi ý nhanh (`branch_id`, `_entity_code`, `legal_entity`, `store_id`) với `<SelectWithCustom />`.

---

## Verification Plan

### Automated Browser Testing
- Chạy script Puppeteer `scratch/verify_source_dropdowns.mjs`:
  1. Mở modal `Add Database Ingestion Source` trên `/dlt`:
     - Kiểm tra dropdown `Destination Table` hiển thị danh sách bảng RAW có sẵn (`sales_orders`, etc.).
     - Chọn 1 bảng RAW $\to$ Kiểm tra dropdown `Primary Key` và `Incremental Column` tự động hiển thị các cột tương ứng.
     - Chụp ảnh `test_database_source_dropdowns.png`.
  2. Mở modal `Add File Source` trên `/dlt/files`:
     - Upload `sales_orders_hcm.csv` $\to$ Kiểm tra `Destination Table` tự động gợi ý bảng và `Primary Key` gợi ý các cột trong file (`order_id`, `customer_name`, `order_date`, `amount`, `region`).
     - Chụp ảnh `test_file_source_dropdowns.png`.
  3. Kiểm tra chế độ `Custom…` trên cả 2 modal: Gõ giá trị tùy chỉnh và kiểm tra form lưu đúng giá trị.
