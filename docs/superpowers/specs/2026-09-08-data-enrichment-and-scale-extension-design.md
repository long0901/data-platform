# Thiết Kế Kiến Trúc: Data Enrichment & Scale Extension (Phương Án 1)

## 1. Mục Tiêu & Bối Cảnh (Context & Objectives)

Kho dữ liệu bán lẻ hiện tại đã vận hành ổn định qua 4 tầng kiến trúc với 137 tests dbt đạt 100% PASS và có audit timestamp `_ingested_at`. Tuy nhiên, dữ liệu hiện tại còn mỏng (180 đơn) và bị ngắt quãng ở ngày 22/08/2026 (thiếu 17 ngày gần nhất đến ngày hệ thống 08/09/2026), đồng thời chưa có chiều phân tích bán hàng đa kênh (Omnichannel).

Mục tiêu của thiết kế này là:
1. Mở rộng dải thời gian liên tục từ **01/06/2026 đến 08/09/2026** (99 ngày liên tiếp, cập nhật đến thời điểm hiện tại).
2. Tăng quy mô dữ liệu giao dịch lên **1,000+ đơn hàng** và **200 khách hàng**.
3. Bổ sung chiều phân tích **Kênh bán hàng (`sales_channel`)** từ Source qua RAW $\to$ Staging $\to$ DWH $\to$ Marts $\to$ Metabase Dashboard.
4. Đảm bảo 100% tính toàn vẹn tham chiếu, đối soát tài chính và vượt qua toàn bộ dbt data tests.

---

## 2. Thiết Kế Tầng Dữ Liệu Nguồn (Source Layer Generation)

### 2.1. MySQL Source (`analytics.sales_orders`, `order_items`, `order_payments`)
- Thêm cột `sales_channel VARCHAR(32) NOT NULL DEFAULT 'POS_Store'` vào bảng `sales_orders`.
- Cấu hình phân bổ kênh phân phối:
  - `POS_Store` (45%): Mua tại cửa hàng trực tiếp
  - `Ecom_Web` (20%): Đặt hàng qua website
  - `Shopee` (25%): Đặt qua sàn thương mại điện tử Shopee Mall
  - `TikTok_Shop` (10%): Đặt qua livestream/giỏ hàng TikTok Shop
- Quy mô sinh dữ liệu:
  - Vòng lặp sinh `n = 1` đến `1,000`.
  - Mốc thời gian bắt đầu: `'2026-06-01 08:00:00'`, khoảng cách trung bình: `INTERVAL n * 142 MINUTE` ($\approx 2.36$ giờ/đơn, trải đều đến `2026-09-08`).
  - Đảm bảo logic kế toán:
    - Đơn hủy (`cancelled`, mod 17): payment status `voided`, paid amount `0`.
    - Đơn trả hàng (`returned`, mod 11): net revenue `0`.
    - Đơn hoàn tất (`completed`): net revenue = GMV - discount + shipping.
  - Sửa lỗi tỷ suất lợi nhuận âm (`line_margin < 0`): Điều chỉnh `cost_price` luôn thấp hơn `unit_price` (biên lợi nhuận gộp dương 25% - 40%).

### 2.2. MSSQL Source (`analytics.dbo.customers`)
- Mở rộng số lượng khách hàng từ 60 lên **200 khách hàng** (`CUS-0001` đến `CUS-0200`).
- Phân khúc khách hàng: `standard` (50%), `vip` (30%), `business` (20%).
- Địa bàn: Phủ khắp 6 tỉnh/thành phố lớn (`Hà Nội`, `Hải Phòng`, `Đà Nẵng`, `Hồ Chí Minh`, `Cần Thơ`, `Nha Trang`).

### 2.3. Landing Zone Filesystem (`sales_targets.csv`)
- Bổ sung chỉ tiêu doanh thu hàng ngày từ ngày **23/08/2026 đến 08/09/2026** cho cả 3 pháp nhân/vùng miền (`VN_NORTH`, `VN_CENTRAL`, `VN_SOUTH`).
- Tổng số bản ghi tăng từ 120 lên **170 bản ghi**, đảm bảo các biểu đồ Target Attainment trên Metabase hiển thị liên tục không đứt gãy.

### 2.4. PostgreSQL Source (`pim_product_reviews`)
- Mở rộng số lượng đánh giá sản phẩm từ 120 lên **250 đánh giá** trải dài đến tháng 09/2026, gắn với 200 khách hàng và 24 sản phẩm.

---

## 3. Thiết Kế Mô Hình Kho Dữ Liệu (Warehouse Models & Lineage)

### 3.1. Staging Layer
- Cập nhật `examples/retail_analytics_bundle/transformation/staging/stg_orders.yaml`:
  - Thêm trường `trim(sales_channel) as sales_channel`.
  - Thêm test `not_null` cho `sales_channel`.

### 3.2. DWH Layer
- Cập nhật `examples/retail_analytics_bundle/transformation/dwh/fct_orders.yaml`:
  - Kế thừa trường `coalesce(o.sales_channel, 'POS_Store') as sales_channel`.
  - Bổ sung test `not_null` và index trên `[sales_channel]`.
- Cập nhật `examples/retail_analytics_bundle/transformation/dwh/fct_order_items.yaml`:
  - Kế thừa `sales_channel` từ `stg_orders` để phục vụ phân tích sản phẩm theo kênh.

### 3.3. Mart Layer
- Cập nhật `examples/retail_analytics_bundle/transformation/mart/mart_regional_sales.yaml`:
  - Bổ sung `sales_channel` vào danh sách select và group by, cho phép cắt lát doanh số theo cả Vùng Miền và Kênh Phân Phối.

---

## 4. Thiết Kế Trực Quan Hóa (Metabase BI Dashboard)

- Thêm Card phân tích kênh bán hàng trên Dashboard #36:
  - **Tên**: "Cơ Cấu Doanh Thu Theo Kênh Bán Hàng (Omnichannel)"
  - **Loại hình**: Donut Chart thể hiện tỷ trọng doanh số `POS_Store`, `Ecom_Web`, `Shopee`, `TikTok_Shop`.
- Bổ sung bộ lọc Dashboard: `Kênh Bán Hàng` liên kết với trường `sales_channel`.

---

## 5. Kế Hoạch Kiểm Thử & Nghiệm Thu (Verification Plan)

1. **Kiểm tra CSDL nguồn**: Số dòng tại MySQL, MSSQL, Postgres, Filesystem CSV đúng quy mô kỳ vọng.
2. **Kiểm tra Ingestion & RAW**: Chạy Ingest nạp đủ 1,000+ đơn vào `raw.oms_orders` có `_ingested_at`.
3. **Kiểm tra dbt**: Chạy `dbt build` đạt 100% PASS toàn bộ models và tests.
4. **Kiểm tra đối soát**: Chạy script `audit_data.py` xác nhận 0 orphan, 0 mismatched GMV/Net Revenue.
5. **Kiểm thử giao diện Playwright**: Chụp ảnh màn hình Metabase Dashboard và Platform UI, Agent tự kiểm tra trực quan bằng `view_file`.
