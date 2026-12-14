# Design Spec: Multi-Source Ingestion with Schema Differences, Incremental Loading, and Entity Tagging

## 1. Mục tiêu và Bối cảnh
Xác minh thực tế trên hệ thống thật (End-to-End Test) khả năng tích hợp dữ liệu từ nhiều nguồn khác nhau (Heterogeneous Database Ingestion) vào chung một bảng đích RAW trong PostgreSQL Data Warehouse, đáp ứng các tiêu chuẩn:
- **Schema Evolution / Heterogeneous Schema**: 2 database nguồn có cấu trúc bảng khác nhau (MySQL có `payment_method`, MSSQL trong schema `dbo` có `shipping_address`).
- **Source Schema Handling**: Nhập rõ schema nguồn (`dbo` cho MSSQL).
- **Incremental Cursor Management**: Quản lý mốc thời gian lấy dữ liệu tăng dần qua `created_at` (DATETIME).
- **Entity Tagging & Collision Prevention**: Gắn mã chi nhánh tùy biến (`branch_code = 'HN'` và `branch_code = 'HCM'`) kết hợp với Composite Primary Key (`['order_id', 'branch_code']`) để chống ghi đè dữ liệu.
- **Incremental Data Insertion Verification**: Chạy lần 1 (Initial Load) $\to$ Bổ sung dữ liệu mới vào nguồn $\to$ Chạy lần 2 (Incremental Load) để kiểm tra cursor hoạt động chuẩn xác.

## 2. Thiết Kế Kỹ Thuật

### 2.1. Cấu Hình Nguồn Dữ Liệu
| Thông Số | Nguồn 1: Hà Nội (MySQL) | Nguồn 2: Hồ Chí Minh (MSSQL) |
| :--- | :--- | :--- |
| **Identifier** | `hn_pos_orders` | `hcm_erp_orders` |
| **Connection** | `mysql_analytics` | `mssql_analytics` |
| **Source Schema** | *(mặc định)* | `dbo` |
| **Source Table** | `hn_orders` | `hcm_orders` |
| **Cột Dữ Liệu Riêng** | `payment_method VARCHAR(50)` | `shipping_address VARCHAR(200)` |
| **Incremental Key** | `created_at DATETIME` | `created_at DATETIME` |
| **Destination Table** | `raw_multi_branch_orders` | `raw_multi_branch_orders` |
| **Entity Code** | `HN` | `HCM` |
| **Entity Column** | `branch_code` | `branch_code` |
| **Primary Key** | `order_id` | `order_id` |

### 2.2. Kịch Bản Kiểm Thử Thực Nghiệm
1. **Lần chạy 1 (Initial Load)**:
   - MySQL `hn_orders` có 3 dòng (ID 1, 2, 3, `created_at = 2026-08-20`).
   - MSSQL `dbo.hcm_orders` có 3 dòng (ID 1, 2, 3, `created_at = 2026-08-20`).
   - Kết quả sau Run 1: PostgreSQL `raw.raw_multi_branch_orders` có đúng **6 dòng** với đầy đủ các cột `order_id`, `order_date`, `customer_name`, `amount`, `payment_method`, `shipping_address`, `created_at`, `branch_code`.
2. **Bổ sung dữ liệu mới (New Data Insertion)**:
   - Insert vào MySQL: ID 4, 5 (`created_at = 2026-08-21 14:00:00`).
   - Insert vào MSSQL: ID 4, 5 (`created_at = 2026-08-21 15:00:00`).
3. **Lần chạy 2 (Incremental Load)**:
   - Kích hoạt chạy Ingestion lần 2 cho `hn_pos_orders` và `hcm_erp_orders`.
   - dlt chỉ nạp các dòng có `created_at > mốc cũ`.
   - Kết quả sau Run 2: PostgreSQL `raw.raw_multi_branch_orders` có đúng **10 dòng**.
