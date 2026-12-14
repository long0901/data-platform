# Specification: Metabase Unified Multi-Tab Retail Analytics Dashboard

## 1. Bối Cảnh & Mục Tiêu

Hệ thống Data Platform của Archetype đã hoàn thiện pipeline ELT với bundle mẫu [`examples/retail_analytics_bundle`](file:///home/cthuy/archetype/architype/examples/retail_analytics_bundle). Bundle này sản sinh ra 4 data marts cốt lõi trong PostgreSQL schema `mart`:
1. `mart.mart_executive_daily_kpis`: Chỉ số kinh doanh điều hành cấp cao (GMV, doanh thu thuần, AOV, đơn hủy/hoàn).
2. `mart.mart_regional_sales`: Doanh số và sản lượng phân rã theo vùng miền, pháp nhân và ngành hàng.
3. `mart.mart_product_performance`: Lợi nhuận gộp, biên lợi nhuận và điểm đánh giá theo từng sản phẩm & danh mục.
4. `mart.mart_customer_retention`: Giá trị vòng đời khách hàng (LTV), phân khúc New vs Returning và Customer Tier.

Hiện tại, Metabase (v0.63.15.3) đã có Dashboard mẫu nội bộ (#1: *"E-commerce Insights"*) với cấu trúc chuẩn mực: **Single Unified Dashboard with Multi-Tabs**, **Global Parameter Filters**, và hệ thống visual cards phong phú (Scorecard scalar, Combo chart, Row chart, Line chart, Gauge, Pivot, Detail table).

Mục tiêu của tài liệu này là chuẩn hóa kiến trúc và thiết kế kịch bản **tự động khởi tạo (Automated Provisioning via Metabase REST API)** một Dashboard toàn diện chuẩn mực tên là **`Retail Analytics — Unified Executive Studio`** dựa trên chính 4 data marts thực tế.

---

## 2. Kiến Trúc & Phương Pháp Tiếp Cận

### 2.1 Phương Pháp Tiếp Cận: Infrastructure-as-Code qua Script Provisioning
* **Script thực thi**: [`backend/platform/scripts/setup_metabase_retail_dashboard.py`](file:///home/cthuy/archetype/architype/backend/platform/scripts/setup_metabase_retail_dashboard.py).
* **Cơ chế**:
  - Giao tiếp với Metabase REST API cổng `:3020` (container `metabase:3000`).
  - Sử dụng thông tin đăng nhập admin từ biến môi trường `METABASE_ADMIN_EMAIL` và `METABASE_ADMIN_PASSWORD`.
  - Đảm bảo kết nối database `Archetype Data Warehouse` (`dwh`) với tài khoản an toàn `bi_user` (chỉ đọc schema `mart`).
  - Tự động tạo Collection `Retail Analytics` (nếu chưa có).
  - Khởi tạo toàn bộ Question Cards tương ứng với 3 chủ đề phân tích.
  - Tạo Dashboard với 3 Tabs logic, xếp tọa độ lưới chuẩn (Grid layout 24 columns), gắn 4 bộ lọc toàn cục (Parameters) và cấu hình nhúng công khai/signed embedding.

---

## 3. Thiết Kế Chi Tiết Dashboard `Retail Analytics — Unified Executive Studio`

### 3.1 Bộ Lọc Toàn Cục (Dashboard Parameters)
Thanh lọc ở đầu trang áp dụng đồng bộ cho các thẻ trên cả 3 tabs:
1. **Khoảng ngày (`date_range`)**: Type `date/all-options`, ánh xạ tới trường `order_date`.
2. **Pháp nhân / Chi nhánh (`entity_code`)**: Type `string/=`, dropdown lọc theo các chi nhánh (`VN_CORP_01`, `SG_CORP_02`,...).
3. **Ngành hàng (`category_name`)**: Type `string/=`, lọc theo danh mục sản phẩm.
4. **Khu vực (`region`)**: Type `string/=`, lọc theo vùng miền (`North`, `Central`, `South`,...).

---

### 3.2 Cấu Trúc Phân Tầng 3 Tabs

#### **Tab 1: Executive Overview (Điều hành & Doanh thu Cấp cao)**
Tập trung vào bức tranh tổng thể về sức khỏe tài chính và vận hành đơn hàng.

| STT | Tên Card | Visual Type | Kích thước (W x H) | Tọa độ (Col, Row) | Truy vấn / Dữ liệu Nguồn |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Tổng GMV** | `scalar` | 6 x 4 | (0, 0) | `SELECT coalesce(sum(gmv), 0) AS gmv FROM mart.mart_executive_daily_kpis` (Format: VND) |
| 2 | **Đơn Hoàn Tất** | `scalar` | 6 x 4 | (6, 0) | `SELECT coalesce(sum(completed_orders), 0) AS completed_orders FROM mart.mart_executive_daily_kpis` |
| 3 | **Giá Trị Đơn TB (AOV)** | `scalar` | 6 x 4 | (12, 0) | `SELECT coalesce(round(avg(aov), 0), 0) AS aov FROM mart.mart_executive_daily_kpis` (Format: VND) |
| 4 | **Tỷ Lệ Hủy & Hoàn** | `scalar` | 6 x 4 | (18, 0) | `SELECT coalesce(round(avg(cancellation_return_rate), 2), 0) AS return_rate FROM mart.mart_executive_daily_kpis` (Format: %) |
| 5 | **Xu Hướng Doanh Thu & Đơn Hàng** | `combo` / `line` | 24 x 8 | (0, 4) | `SELECT order_date, sum(net_revenue) AS revenue, sum(completed_orders) AS orders FROM mart.mart_executive_daily_kpis GROUP BY 1 ORDER BY 1` |
| 6 | **Tỷ Lệ Hủy/Hoàn Theo Khu Vực** | `bar` | 12 x 7 | (0, 12) | `SELECT region, round(avg(cancellation_return_rate), 2) AS return_rate FROM mart.mart_executive_daily_kpis GROUP BY 1 ORDER BY return_rate DESC` |
| 7 | **Cơ Cấu Trạng Thái Đơn Hàng** | `pie` | 12 x 7 | (12, 12) | `SELECT 'Hoàn tất' AS status, sum(completed_orders) AS count FROM mart.mart_executive_daily_kpis UNION ALL SELECT 'Hủy bỏ', sum(cancelled_orders) FROM mart.mart_executive_daily_kpis UNION ALL SELECT 'Trả hàng', sum(returned_orders) FROM mart.mart_executive_daily_kpis` |

---

#### **Tab 2: Sales & Regional Performance (Bán Hàng & Phân Tích Khu Vực)**
Tập trung vào hiệu suất bán lẻ theo địa bàn và nhóm ngành hàng.

| STT | Tên Card | Visual Type | Kích thước (W x H) | Tọa độ (Col, Row) | Truy vấn / Dữ liệu Nguồn |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Doanh Thu Theo Vùng Miền** | `bar` | 14 x 8 | (0, 0) | `SELECT region, sum(gross_revenue) AS revenue, sum(units_sold) AS units FROM mart.mart_regional_sales GROUP BY 1 ORDER BY revenue DESC` |
| 2 | **Cơ Cấu Doanh Thu Theo Pháp Nhân** | `pie` | 10 x 8 | (14, 0) | `SELECT entity_code, sum(gross_revenue) AS revenue FROM mart.mart_regional_sales GROUP BY 1 ORDER BY revenue DESC` |
| 3 | **Top Ngành Hàng Bán Chạy** | `row` | 12 x 8 | (0, 8) | `SELECT category_name, sum(gross_revenue) AS revenue FROM mart.mart_regional_sales GROUP BY 1 ORDER BY revenue DESC` |
| 4 | **Xu Hướng Doanh Thu Ngành Hàng** | `line` | 12 x 8 | (12, 8) | `SELECT order_date, category_name, sum(gross_revenue) AS revenue FROM mart.mart_regional_sales GROUP BY 1, 2 ORDER BY 1` |
| 5 | **Bảng Kê Chi Tiết Doanh Số Khu Vực** | `table` | 24 x 8 | (0, 16) | `SELECT region AS "Khu Vực", entity_code AS "Pháp Nhân", category_name AS "Ngành Hàng", sum(units_sold) AS "Số Lượng Bán", sum(completed_orders) AS "Đơn Hoàn Tất", sum(gross_revenue) AS "Doanh Thu (VND)" FROM mart.mart_regional_sales GROUP BY 1, 2, 3 ORDER BY 6 DESC` |

---

#### **Tab 3: Product Profitability & Customer Retention (Sản Phẩm & Khách Hàng)**
Tập trung vào lợi nhuận gộp, chất lượng phản hồi sản phẩm và chỉ số khách hàng trung thành.

| STT | Tên Card | Visual Type | Kích thước (W x H) | Tọa độ (Col, Row) | Truy vấn / Dữ liệu Nguồn |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Top 10 Sản Phẩm Doanh Thu Cao Nhất** | `row` | 12 x 8 | (0, 0) | `SELECT product_name, sum(gross_revenue) AS revenue FROM mart.mart_product_performance GROUP BY 1 ORDER BY revenue DESC LIMIT 10` |
| 2 | **Biên Lợi Nhuận Theo Danh Mục (%)** | `bar` | 12 x 8 | (12, 0) | `SELECT category_name, round(avg(margin_pct), 1) AS avg_margin_pct FROM mart.mart_product_performance GROUP BY 1 ORDER BY avg_margin_pct DESC` |
| 3 | **Điểm Đánh Giá Sản Phẩm TB** | `gauge` | 8 x 7 | (0, 8) | `SELECT round(avg(average_rating), 2) AS avg_rating FROM mart.mart_product_performance WHERE average_rating > 0` (Thang điểm: 0 - 5.0) |
| 4 | **Đánh Giá & Lợi Nhuận Gộp Theo Ngành Hàng** | `bar` | 16 x 7 | (8, 8) | `SELECT category_name, sum(gross_margin) AS total_margin, round(avg(average_rating), 2) AS avg_rating FROM mart.mart_product_performance GROUP BY 1 ORDER BY total_margin DESC` |
| 5 | **Phân Khúc Khách Hàng (Mới vs Quay Lại)** | `bar` | 12 x 8 | (0, 15) | `SELECT customer_segment, customer_tier, count(*) AS customers, round(avg(lifetime_value), 0) AS avg_ltv FROM mart.mart_customer_retention GROUP BY 1, 2 ORDER BY 1, 3 DESC` |
| 6 | **Bảng Xếp Hạng Lợi Nhuận Sản Phẩm** | `table` | 12 x 8 | (12, 15) | `SELECT sku, product_name, category_name, units_sold, gross_revenue, gross_margin, margin_pct, average_rating FROM mart.mart_product_performance ORDER BY gross_margin DESC LIMIT 25` |

---

## 4. Tích Hợp Archetype BI Portal

Khi script provisioning chạy hoàn tất:
1. Dashboard mới sẽ xuất hiện trong Collection `Retail Analytics` trên Metabase với ID xác định (ví dụ Dashboard #3).
2. Tự động cập nhật danh sách Dashboard tại `GET /api/bi/dashboards` để hiển thị trong Tab **Curated Dashboards & Reports** của trang [`/dashboards`](file:///home/cthuy/archetype/architype/frontend/src/app/dashboards).
3. Người dùng từ Archetype Portal chỉ cần click **`[Open Dashboard in Metabase ↗]`** là mở thẳng dashboard với giao diện 3 tabs và thanh lọc hoàn chỉnh.

---

## 5. Kế Hoạch Xác Thực (Verification Plan)

1. **Script Provisioning Test**:
   - Chạy script Python: `python3 backend/platform/scripts/setup_metabase_retail_dashboard.py`.
   - Script phải hoàn thành với Exit Code 0, in ra ID của Dashboard và xác nhận đã tạo đủ 18 Question Cards, 3 Tabs và 4 Parameters.
2. **Metabase API Verification**:
   - Query lại `/api/dashboard/{id}` qua session token kiểm tra:
     - Số lượng tabs = 3 (`Overview`, `Sales & Regional Performance`, `Product Profitability & Customer Retention`).
     - Số lượng dashcards = 18 cards phân bố đúng trên 3 tabs.
     - Các parameter mappings kết nối chính xác.
3. **Trực Quan Hóa & Chụp Bằng Chứng (Visual Evidence)**:
   - Dùng Playwright / Browser Automation mở trực tiếp Dashboard trên cổng `http://127.0.0.1:3020`.
   - Điều hướng qua từng Tab (Overview, Sales, Products/Customers).
   - Chụp ảnh màn hình lưu vào `docs/e2e-evidence/` để làm bằng chứng hoàn thành.
