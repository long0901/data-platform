# Thiết Kế Kiến Trúc Chuẩn Hóa Tầng RAW $\to$ STAGING (Phương Án 1)

## 1. Mục Tiêu
Chuẩn hóa và gia cố toàn diện tầng **STAGING (9 models)** đọc từ tầng **RAW (9 tables)** theo chuẩn mực Enterprise Data Engineering:
- Biến tầng Staging thành **tuyến phòng thủ dữ liệu đầu tiên (First Line of Defense)**.
- Xóa bỏ mọi rủi ro khoảng trắng thừa (whitespace) ở các trường khóa chính, khóa ngoại, email, mã pháp nhân và enum.
- Bổ sung các cột kiểm toán quan trọng (`created_at`) bị bỏ sót từ hệ thống nguồn OMS.
- Thống nhất 100% kiểu dữ liệu thời gian sang `timestamp without time zone` (tránh timezone skew giữa PostgreSQL và MySQL/SQL Server).
- Gia cố bộ test chất lượng dữ liệu dbt (not_null, unique, accepted_values).
- Dọn sạch bảng tàn dư trong schema `raw`.

---

## 2. Nguyên Tắc Thiết Kế (Design Principles)

1. **String Hygiene & Sanitization (Vệ sinh chuỗi bắt buộc)**:
   - Toàn bộ mã định danh, khóa chính/ngoại: `TRIM(col)`.
   - Toàn bộ email: `LOWER(TRIM(email))`.
   - Toàn bộ enum trạng thái: `LOWER(TRIM(status))` hoặc `UPPER(TRIM(region))`.
   - Toàn bộ tên, mô tả: `TRIM(name)`.

2. **Audit Column Preservation (Bảo tồn cột kiểm toán)**:
   - Các bảng giao dịch OMS (`oms_orders`, `oms_order_items`, `oms_payments`) bắt buộc phải chuyển tiếp cả `created_at` (thời điểm tạo bản ghi nguồn) và `updated_at` (thời điểm cập nhật cuối) để phục vụ audit và đo lường độ trễ xử lý.

3. **Timezone Normalization (Chuẩn hóa múi giờ)**:
   - Tất cả các trường ngày giờ từ mọi nguồn đều được cast tường minh `::timestamp` để đồng nhất với schema DWH của hệ thống.

4. **Domain Integrity Testing (Kiểm thử miền giá trị)**:
   - Đánh giá sao (`rating`): Bắt buộc `accepted_values: [1, 2, 3, 4, 5]`.
   - Hạng khách hàng (`customer_tier`): `accepted_values: ['vip', 'standard', 'business']`.
   - Trạng thái đơn (`order_status`): `accepted_values: ['completed', 'cancelled', 'returned']`.
   - Trạng thái thanh toán (`payment_status`): `accepted_values: ['paid', 'voided']`.
   - Phương thức thanh toán (`payment_method`): `accepted_values: ['cod', 'credit_card', 'bank_transfer']`.
   - Ràng buộc không rỗng (`not_null`) trên toàn bộ các trường số lượng, đơn giá, số tiền, tên sản phẩm và danh mục.

5. **Defensive Value Fallbacks (Phòng vệ giá trị mặc định)**:
   - Bọc `COALESCE(..., 0)` trên các trường tiền tệ, chiết khấu, giá vốn, giá bán.
   - Bọc `COALESCE(is_active, false)` trên trường cờ trạng thái.

---

## 3. Danh Mục Thay Đổi Chi Tiết

### 3.1. Dọn dẹp Database
- Drop bảng tàn dư: `DROP TABLE IF EXISTS raw.preview_test CASCADE;`

### 3.2. Cập nhật 9 Staging Models
1. `stg_categories.yaml`: Trim `category_id`, `category_name`, `department`. Test `not_null` trên cả 3 cột.
2. `stg_customers.yaml`: Trim & lower `email`, `customer_tier`. Trim `customer_id`, `full_name`, `city`. Test `not_null` cho `full_name`.
3. `stg_stores.yaml`: Trim `store_id`, `store_name`, `city`, `entity_code`. Upper trim `region`. Test `not_null` cho `region`.
4. `stg_orders.yaml`: Bổ sung `created_at::timestamp`. Trim các trường ID và lower trim `order_status`. Test `not_null` cho `order_at`.
5. `stg_order_items.yaml`: Bổ sung `created_at::timestamp`. Trim ID. Test `not_null` cho `quantity`, `unit_price`.
6. `stg_payments.yaml`: Bổ sung `created_at::timestamp`. Trim ID, lower trim method và status. Bọc `coalesce(paid_amount, 0)`. Test `not_null` cho `paid_amount`.
7. `stg_products.yaml`: Trim ID, SKU, product_name, category_id. Bọc `coalesce` cho `cost_price`, `retail_price`, `is_active`. Test `not_null` cho `product_name`, `retail_price`.
8. `stg_product_reviews.yaml`: Trim ID, review_title, review_text. Test `accepted_values: [1, 2, 3, 4, 5]` cho `rating`. Test `not_null` cho `product_id`.
9. `stg_sales_targets.yaml`: Bọc `coalesce(target_vnd, 0)`. Test `not_null` cho `target_vnd`.

---

## 4. Kế Hoạch Xác Minh & Tự Review
1. Plan/Apply bundle qua Platform API (`POST /api/plan` $\to$ `POST /api/apply`).
2. Chạy `dbt build` trong container `airflow-scheduler` (mục tiêu 100% tests pass, dự kiến > 105 tests).
3. Kiểm tra dữ liệu SQL trong PostgreSQL.
4. Chạy Playwright chụp ảnh màn hình 3 tabs Metabase và platform webapp.
5. **Agent Visual Self-Review**: Agent dùng tool `view_file` mở trực tiếp các file ảnh PNG để kiểm tra thực tế giao diện và dữ liệu.
