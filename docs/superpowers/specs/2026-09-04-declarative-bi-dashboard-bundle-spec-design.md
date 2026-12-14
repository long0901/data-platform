# Design Document: Declarative BI Dashboard Resource & Modern Bundle Taxonomy (`ingestion/`, `transformation/`, `pipelines/`, `dashboards/`)

**Status:** Approved by User  
**Date:** 2026-09-04  
**Author:** Antigravity  

---

## 1. Context & Motivation

Trong hệ thống Archetype Data Platform, toàn bộ hạ tầng dữ liệu được quản lý theo mô hình **Declarative Bundle (GitOps / Infrastructure-as-Data-Platform)** đóng gói dưới dạng workspace zip.

Để cấu trúc bundle phản ánh đúng quy trình hiện đại của Modern Data Stack và tích hợp báo cáo BI thành tài nguyên chuẩn mực, hệ thống chuẩn hóa cây thư mục bundle thành 4 phân hệ chính:
1. **`ingestion/`** (thay thế/tương thích `sources/`): Các nguồn nạp dữ liệu (`kind: dlt_source`).
2. **`transformation/`** (thay thế/tương thích `models/`): Các mô hình biến đổi dữ liệu 3 layer: `staging/`, `dwh/`, `mart/` (`kind: dbt_model`).
3. **`pipelines/`** (thay thế/tương thích `dags/`): Các luồng điều phối ingestion & refresh (`kind: dag`).
4. **`dashboards/`**: Báo cáo phân tích điều hành BI (`kind: bi_dashboard`).

---

## 2. Cấu Trúc Bundle Chuẩn Mới (`examples/retail_analytics_bundle`)

```
examples/retail_analytics_bundle/
├── system.yaml
├── ingestion/                          # [Trước: sources/]
│   ├── mysql_orders.yaml
│   ├── mysql_order_items.yaml
│   ├── mysql_payments.yaml
│   ├── mssql_customers.yaml
│   ├── mssql_stores.yaml
│   ├── mssql_user_entity_access.yaml
│   ├── postgres_products.yaml
│   ├── postgres_categories.yaml
│   └── postgres_product_reviews.yaml
├── transformation/                     # [Trước: models/]
│   ├── staging/                        # stg_orders, stg_products...
│   ├── dwh/                            # fct_orders, dim_products...
│   └── mart/                           # mart_executive_daily_kpis, mart_regional_sales...
├── pipelines/                          # [Trước: dags/]
│   ├── retail_ingest_oms_15m.yaml
│   ├── retail_refresh_sales_ops_15m.yaml
│   ├── retail_ingest_master_daily.yaml
│   ├── retail_refresh_executive_daily.yaml
│   └── retail_refresh_customer_retention_daily.yaml
└── dashboards/                         # [Tài nguyên BI mới]
    └── retail_executive_studio.yaml    # Dashboard Trung Tâm Điều Hành Bán Lẻ
```

---

## 3. Declarative Schema: `kind: bi_dashboard`

```yaml
kind: bi_dashboard
version: 1
metadata:
  name: retail_executive_studio
  display_name: "Trung Tâm Điều Hành Bán Lẻ Toàn Diện"
  collection: "Phân Tích Bán Lẻ"
  description: "Báo cáo điều hành bán lẻ đa chiều: Tổng quan doanh thu, Bán hàng theo vùng miền & pháp nhân, Hiệu quả sản phẩm & Phân khúc khách hàng"

spec:
  engine: metabase                    # Target BI engine (metabase / superset)
  pinned: true                        # Pin to top of collection
  collection_position: 1              # Pinned index

  # 3 Tabs điều hành
  tabs:
    - name: "Tổng Quan Điều Hành"
      position: 1
      cards:
        - name: "Tổng GMV (Gross Merchandise Value)"
          display: scalar
          grid: {size_x: 6, size_y: 4, col: 0, row: 0}
          query: "SELECT coalesce(sum(gmv), 0) AS gmv FROM {{ ref('mart_executive_daily_kpis') }}"
          viz_settings:
            scalar.field: "gmv"
            column_settings:
              '["name","gmv"]': {number_style: currency, currency: VND, currency_style: symbol}

        - name: "Đơn Hàng Hoàn Tất"
          display: scalar
          grid: {size_x: 6, size_y: 4, col: 6, row: 0}
          query: "SELECT coalesce(sum(completed_orders), 0) AS completed_orders FROM {{ ref('mart_executive_daily_kpis') }}"

        - name: "Giá Trị Đơn Trung Bình (AOV)"
          display: scalar
          grid: {size_x: 6, size_y: 4, col: 12, row: 0}
          query: "SELECT coalesce(round(avg(aov), 0), 0) AS aov FROM {{ ref('mart_executive_daily_kpis') }}"

        - name: "Tỷ Lệ Hủy & Hoàn Trả (%)"
          display: scalar
          grid: {size_x: 6, size_y: 4, col: 18, row: 0}
          query: "SELECT coalesce(round(avg(cancellation_return_rate), 2), 0) AS cancellation_return_rate FROM {{ ref('mart_executive_daily_kpis') }}"

        - name: "Xu Hướng Doanh Thu Thuần & Đơn Hàng Theo Ngày"
          display: line
          grid: {size_x: 12, size_y: 8, col: 0, row: 4}
          query: "SELECT order_date, sum(net_revenue) AS revenue, sum(completed_orders) AS orders FROM {{ ref('mart_executive_daily_kpis') }} GROUP BY 1 ORDER BY 1"

        - name: "Tỷ Lệ Hủy/Hoàn Theo Khu Vực"
          display: bar
          grid: {size_x: 6, size_y: 8, col: 12, row: 4}
          query: "SELECT region, round(avg(cancellation_return_rate), 2) AS return_rate FROM {{ ref('mart_executive_daily_kpis') }} GROUP BY 1 ORDER BY return_rate DESC"

        - name: "Cơ Cấu Trạng Thái Đơn Hàng"
          display: pie
          grid: {size_x: 6, size_y: 8, col: 18, row: 4}
          query: "SELECT 'Hoàn tất' AS status, sum(completed_orders) AS count FROM {{ ref('mart_executive_daily_kpis') }} UNION ALL SELECT 'Hủy bỏ', sum(cancelled_orders) FROM {{ ref('mart_executive_daily_kpis') }} UNION ALL SELECT 'Trả hàng', sum(returned_orders) FROM {{ ref('mart_executive_daily_kpis') }}"

    - name: "Hiệu Quả Kinh Doanh & Khu Vực"
      position: 2
      cards:
        - name: "Doanh Thu & Sản Lượng Bán Theo Vùng Miền"
          display: bar
          grid: {size_x: 12, size_y: 8, col: 0, row: 0}
          query: "SELECT region, sum(gross_revenue) AS gross_revenue, sum(units_sold) AS units_sold FROM {{ ref('mart_regional_sales') }} GROUP BY 1 ORDER BY gross_revenue DESC"

        - name: "Tỷ Trọng Doanh Thu Theo Pháp Nhân / Chi Nhánh"
          display: pie
          grid: {size_x: 12, size_y: 8, col: 12, row: 0}
          query: "SELECT entity_code, sum(gross_revenue) AS revenue FROM {{ ref('mart_regional_sales') }} GROUP BY 1 ORDER BY revenue DESC"

        - name: "Top Ngành Hàng Bán Chạy Nhất"
          display: row
          grid: {size_x: 12, size_y: 8, col: 0, row: 8}
          query: "SELECT category_name, sum(gross_revenue) AS revenue FROM {{ ref('mart_regional_sales') }} GROUP BY 1 ORDER BY revenue DESC"

        - name: "Xu Hướng Doanh Thu Từng Ngành Hàng Theo Ngày"
          display: line
          grid: {size_x: 12, size_y: 8, col: 12, row: 8}
          query: "SELECT order_date, category_name, sum(gross_revenue) AS revenue FROM {{ ref('mart_regional_sales') }} GROUP BY 1, 2 ORDER BY 1"

        - name: "Bảng Kê Chi Tiết Doanh Số & Đơn Hàng Khu Vực"
          display: table
          grid: {size_x: 24, size_y: 8, col: 0, row: 16}
          query: "SELECT region AS \"Khu Vực\", entity_code AS \"Pháp Nhân\", category_name AS \"Ngành Hàng\", sum(units_sold) AS \"Số Lượng Bán\", sum(completed_orders) AS \"Đơn Hoàn Tất\", sum(gross_revenue) AS \"Doanh Thu (VND)\" FROM {{ ref('mart_regional_sales') }} GROUP BY 1, 2, 3 ORDER BY 6 DESC"

    - name: "Lợi Nhuận Sản Phẩm & Khách Hàng"
      position: 3
      cards:
        - name: "Top 10 Sản Phẩm Doanh Thu Cao Nhất"
          display: row
          grid: {size_x: 12, size_y: 8, col: 0, row: 0}
          query: "SELECT product_name, sum(gross_revenue) AS revenue FROM {{ ref('mart_product_performance') }} GROUP BY 1 ORDER BY revenue DESC LIMIT 10"

        - name: "Tỷ Suất Lợi Nhuận Gộp Theo Ngành Hàng (%)"
          display: bar
          grid: {size_x: 12, size_y: 8, col: 12, row: 0}
          query: "SELECT category_name, round(avg(margin_pct), 1) AS avg_margin_pct FROM {{ ref('mart_product_performance') }} GROUP BY 1 ORDER BY avg_margin_pct DESC"

        - name: "Điểm Đánh Giá Sản Phẩm Trung Bình (Rating / 5.0)"
          display: gauge
          grid: {size_x: 8, size_y: 7, col: 0, row: 8}
          query: "SELECT round(avg(average_rating), 2) AS avg_rating FROM {{ ref('mart_product_performance') }} WHERE average_rating > 0"

        - name: "Lợi Nhuận Gộp & Đánh Giá Theo Ngành Hàng"
          display: bar
          grid: {size_x: 16, size_y: 7, col: 8, row: 8}
          query: "SELECT category_name, sum(gross_margin) AS total_margin, round(avg(average_rating), 2) AS avg_rating FROM {{ ref('mart_product_performance') }} GROUP BY 1 ORDER BY total_margin DESC"

        - name: "Phân Khúc Khách Hàng (Mới vs Quay Lại) & Giá Trị Vòng Đời LTV"
          display: bar
          grid: {size_x: 12, size_y: 8, col: 0, row: 15}
          query: "SELECT customer_segment, customer_tier, count(*) AS customers, round(avg(lifetime_value), 0) AS avg_ltv FROM {{ ref('mart_customer_retention') }} GROUP BY 1, 2 ORDER BY 1, 3 DESC"

        - name: "Bảng Xếp Hạng Lợi Nhuận & Biên Lợi Nhuận Chi Tiết Sản Phẩm"
          display: table
          grid: {size_x: 12, size_y: 8, col: 12, row: 15}
          query: "SELECT sku AS \"Mã SKU\", product_name AS \"Tên Sản Phẩm\", category_name AS \"Danh Mục\", units_sold AS \"Số Lượng Bán\", gross_revenue AS \"Doanh Thu\", gross_margin AS \"Lợi Nhuận Gộp\", margin_pct AS \"Biên LN (%)\", average_rating AS \"Rating\" FROM {{ ref('mart_product_performance') }} ORDER BY gross_margin DESC LIMIT 25"

  # 4 Curated Models chuẩn bị sẵn cho Self-service Analytics
  curated_models:
    - name: "Chỉ Số Điều Hành Hàng Ngày (Mart)"
      ref: mart_executive_daily_kpis
      description: "Chỉ số điều hành kinh doanh cấp cao (GMV, doanh thu thuần, đơn hủy/hoàn, AOV theo ngày)"
      pinned: true
      position: 1

    - name: "Doanh Số Bán Hàng & Pháp Nhân (Mart)"
      ref: mart_regional_sales
      description: "Dữ liệu bán hàng phân tích đa chiều theo vùng miền, pháp nhân và ngành hàng"
      pinned: true
      position: 2

    - name: "Lợi Nhuận & Hiệu Quả Sản Phẩm (Mart)"
      ref: mart_product_performance
      description: "Phân tích lợi nhuận gộp, tỷ suất biên lợi nhuận (%) và đánh giá chất lượng sản phẩm"
      pinned: true
      position: 3

    - name: "Phân Khúc & Giá Trị Khách Hàng (Mart)"
      ref: mart_customer_retention
      description: "Phân khúc khách hàng mới vs quay lại, giá trị vòng đời khách hàng (LTV)"
      pinned: true
      position: 4

  # 4 Bộ lọc toàn cục (Global Dashboard Filters)
  filters:
    - id: param_date
      name: "Khoảng Thời Gian"
      slug: date_range
      type: "date/all-options"
    - id: param_entity
      name: "Pháp Nhân / Chi Nhánh"
      slug: legal_entity
      type: "string/="
    - id: param_category
      name: "Ngành Hàng"
      slug: product_category
      type: "string/="
    - id: param_region
      name: "Khu Vực"
      slug: region
      type: "string/="
```

---

## 4. Kỹ Thuật Tương Thích Ngược (Dual-Path Compatibility)

1. **Parser**:
   - `WorkspaceDoc.load_from_entries`: Quét mọi file `.yaml`/`.yml` bất kể nằm trong `ingestion/` hay `sources/`, `transformation/` hay `models/`, `pipelines/` hay `dags/`.
2. **Workspace Edit & DAG Edit**:
   - Mở rộng regex và tìm kiếm path để nhận cả `ingestion/` lẫn `sources/`, `pipelines/` lẫn `dags/`.
3. **Compiler**:
   - Hỗ trợ biên dịch `bi_dashboard`: giải mã `{{ ref('model_name') }}` $\to$ schema-qualified table name (`mart.model_name`).
4. **Apply Engine**:
   - Khi bundle có resource `bi_dashboard`, `apply_engine.py` tự động kích hoạt tiến trình đồng bộ Metabase qua REST API.

---

## 5. Verification Plan

1. Rename thư mục trong `examples/retail_analytics_bundle/`:
   - `sources/` $\to$ `ingestion/`
   - `models/` $\to$ `transformation/`
   - `dags/` $\to$ `pipelines/`
   - Thêm `dashboards/retail_executive_studio.yaml`
2. Chạy toàn bộ test suite của platform (`pytest backend/platform/tests/`) để kiểm tra tương thích ngược.
3. Test Plan/Apply với bundle cấu trúc mới.
