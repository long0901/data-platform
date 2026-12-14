# Thiết Kế Kiến Trúc Chuẩn Hóa Tầng STAGING -> DWH (Phương Án 1)

## 1. Mục Tiêu
Nâng cấp và chuẩn hóa toàn bộ luồng dữ liệu trung tâm từ **STAGING (9 models) -> DWH (7 models)** đạt chuẩn Enterprise Data Warehouse (Kimball Architecture), loại bỏ hoàn toàn các rủi ro mất dữ liệu ngầm do `INNER JOIN`, bổ sung các metric kinh doanh cốt lõi (giá vốn, lợi nhuận gộp), khôi phục dbt lineage graph và dọn sạch các tài nguyên mồ côi.

---

## 2. Nguyên Tắc Thiết Kế (Design Principles)

1. **Phòng Vệ Trước Khóa Ngoại Lệch (Defensive Joins)**:
   - Các bảng Dimension và Fact không được dùng `INNER JOIN` với các bảng danh mục phụ thuộc nếu khóa ngoại có thể bị NULL hoặc đồng bộ trễ.
   - Luôn sử dụng `LEFT JOIN` và dùng `COALESCE` để gán nhãn dự phòng (`'Chưa phân loại'`, `'UNKNOWN'`, `'LE_UNKNOWN'`).

2. **Additive Metrics Chuẩn Mực Trong Fact Table (Kimball Fact Item)**:
   - Bảng Fact chi tiết `fct_order_items` phải chứa đầy đủ 3 thước đo tài chính cộng dồn được (fully additive metrics):
     - `line_revenue`: Doanh thu dòng bán hàng
     - `line_cost`: Chi phí giá vốn dòng (`quantity * cost_price`)
     - `line_margin`: Lợi nhuận gộp dòng (`line_revenue - line_cost`)
   - Tầng downstream (Marts hoặc BI query) dùng trực tiếp các metric này mà không cần nhân lại giá vốn hay tự định nghĩa lại công thức lợi nhuận.

3. **Lineage DAG Toàn Vẹn & Khử Hardcoded Schema**:
   - Mọi model staging trỏ vào raw table đều phải thông qua macro Jinja `{{ source('raw', 'table_name') }}`.
   - Tuyệt đối không viết cứng `from raw.<table_name>`.

4. **Kiểm Thử Nghiêm Ngặt (Data Quality & Integrity Tests)**:
   - Khóa chính, grain và các cột quan trọng phải có test `not_null` và `unique`.
   - Các cột enum / trạng thái (`order_status`, `payment_status`, `payment_method`, `customer_tier`) phải có test `accepted_values`.
   - Đảm bảo index hiệu năng cao trên các trường tham chiếu (`dim_products.product_id`).

5. **Tinh Gọn Hệ Thống (Zero Orphan Resources)**:
   - Loại bỏ triệt để file nguồn `ingestion/mssql_user_entity_access.yaml` và drop các bảng tàn dư `raw.erp_user_entity_access`.

---

## 3. Chi Tiết Thay Đổi Theo Từng Model

### 3.1. Tầng Staging (`transformation/staging/`)
1. **`stg_sales_targets.yaml`**:
   - Sửa `from raw.sales_targets` -> `from {{ source('raw', 'sales_targets') }}`.
2. **`stg_orders.yaml`**:
   - Thêm `COALESCE(discount_amount, 0)` và `COALESCE(shipping_fee, 0)`.
   - Thêm test `accepted_values: ['completed', 'cancelled', 'returned']` cho `order_status`.
3. **`stg_order_items.yaml`**:
   - Thêm `COALESCE(line_discount, 0)`.
4. **`stg_customers.yaml`**:
   - Thêm test `accepted_values: ['vip', 'standard', 'business']` cho `customer_tier`.
5. **`stg_payments.yaml`**:
   - Thêm test `accepted_values` cho `payment_status: ['paid', 'voided']` và `payment_method: ['cod', 'credit_card', 'bank_transfer']`.

### 3.2. Tầng DWH (`transformation/dwh/`)
1. **`dim_products.yaml`**:
   - Chuyển `join stg_categories` sang `LEFT JOIN`.
   - Bọc `COALESCE(c.category_name, 'Chưa phân loại')` và `COALESCE(c.department, 'Chưa xác định')`.
   - Bổ sung index trên `[product_id]`.
2. **`fct_orders.yaml`**:
   - Chuyển `join items` và `join dim_stores` sang `LEFT JOIN`.
   - Bọc `COALESCE(i.gross_merchandise_value, 0)`, `COALESCE(s.region, 'UNKNOWN')`, `COALESCE(s.entity_code, 'LE_UNKNOWN')`.
   - Tính an toàn `net_revenue`:
     ```sql
     case when o.order_status = 'completed'
          then coalesce(i.gross_merchandise_value, 0) - coalesce(o.discount_amount, 0) + coalesce(o.shipping_fee, 0)
          else 0
     end as net_revenue
     ```
   - Thêm test `not_null` cho `order_date`.
3. **`fct_order_items.yaml`**:
   - Bổ sung `p.cost_price`.
   - Bổ sung `(i.quantity * p.cost_price)::numeric(14,2) as line_cost`.
   - Bổ sung `((i.quantity * i.unit_price - coalesce(i.line_discount,0)) - (i.quantity * p.cost_price))::numeric(14,2) as line_margin`.
   - Thêm tests `not_null` cho `order_date`, `line_revenue`.
4. **`fct_product_reviews.yaml`**:
   - Chuyển `join dim_products` sang `LEFT JOIN`.
   - Bọc `COALESCE(p.category_name, 'Chưa phân loại')`.
5. **`fct_sales_targets.yaml`**:
   - Thêm test `not_null` cho `region`.

### 3.3. Tầng Mart (`transformation/mart/`)
1. **`mart_product_performance.yaml`**:
   - Tận dụng trực tiếp `sum(line_cost) as total_cost` và `sum(line_margin) as gross_margin` từ `fct_order_items` mà không cần nhân lại `cost_price`.

### 3.4. Dọn Dẹp Ingestion & Database
1. Xóa file `examples/retail_analytics_bundle/ingestion/mssql_user_entity_access.yaml`.
2. Chạy SQL drop:
   ```sql
   DROP TABLE IF EXISTS raw.erp_user_entity_access CASCADE;
   DROP TABLE IF EXISTS raw_staging.erp_user_entity_access CASCADE;
   ```
