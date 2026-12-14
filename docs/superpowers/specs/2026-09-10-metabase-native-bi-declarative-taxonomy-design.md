# Design Document: Metabase-Native Declarative Taxonomy (`metabase/<collection>/[models, questions, dashboards]`)

**Status:** Proposed & Approved in Brainstorming  
**Date:** 2026-09-10  
**Author:** Antigravity & User  

---

## 1. Context & Motivation

Trong hệ thống Archetype Data Platform, hiện tại cấu trúc phân hệ BI đang bị gom toàn bộ vào một file duy nhất `dashboards/retail_executive_studio.yaml` dài gần 200 dòng, trộn lẫn giữa:
1. Định nghĩa Dashboard và Tabs
2. Định nghĩa câu hỏi trực quan (Cards) với SQL inline và Visualization settings
3. Định nghĩa các Curated Models (`curated_models`) vốn là các Data Marts dùng cho Self-service
4. Định nghĩa các Global Filters

### Vấn đề cốt lõi (Domain Mismatch so với Metabase):
Khi đối chiếu với kiến trúc thực tế của **Metabase v0.63.15+**:
* **Collection** là container cha cấp cao nhất.
* Trong Collection, có **3 thực thể con ngang hàng**:
  1. **Models (Datasets)** (`/api/card` với `type: "model"`): Dành cho Analyst kéo thả Self-service.
  2. **Questions (Cards)** (`/api/card` với `type: "question"`): Các biểu đồ/bảng số liệu độc lập có thể tái sử dụng trên nhiều Dashboard.
  3. **Dashboards** (`/api/dashboard`): Bảng điều khiển bố cục (tabs, dashcards trỏ tới cards, filters).

Việc nhồi nhét `curated_models` và `cards` inline vào trong một file Dashboard duy nhất dẫn đến:
- **Sai quyền sở hữu**: Models thuộc Collection nhưng lại bị quản lý bởi 1 Dashboard.
- **Không tái sử dụng được**: Một Card muốn dùng ở 2 Dashboards khác nhau phải copy-paste lại cả đoạn SQL dài.
- **Monolithic Bloat**: Khó review git diff, dễ conflict khi nhiều người cùng làm việc.

---

## 2. Cấu Trúc Bundle Chuẩn Mới (Collection-Driven Taxonomy: `metabase/`)

Thay vì dùng tên trừu tượng `bi/` hay `dashboards/`, thư mục được đặt đích danh là **`metabase/`** để người dùng và Data Engineer hiểu ngay lập tức 100% mục đích và cơ chế hoạt động:

```text
examples/retail_analytics_bundle/
├── system.yaml
├── ingestion/                          # kind: dlt_source
├── transformation/                     # kind: dbt_model
│   ├── staging/
│   ├── dwh/
│   └── mart/
├── pipelines/                          # kind: dag
└── metabase/                           # [Phân hệ Metabase chuẩn 100% Domain Model]
    └── retail_analytics/               # Tương ứng Collection: "Phân Tích Bán Lẻ"
        ├── collection.yaml             # metadata của collection (kind: metabase_collection)
        │
        ├── models/                     # 1. Metabase Models (Datasets - type: "model")
        │   ├── mart_executive_daily_kpis.yaml
        │   ├── mart_regional_sales.yaml
        │   ├── mart_product_performance.yaml
        │   ├── mart_customer_retention.yaml
        │   └── mart_sales_target_attainment.yaml
        │
        ├── questions/                  # 2. Metabase Questions (Cards - type: "question")
        │   ├── kpi_total_gmv.yaml
        │   ├── kpi_completed_orders.yaml
        │   ├── kpi_aov.yaml
        │   ├── kpi_cancellation_rate.yaml
        │   ├── chart_revenue_orders_trend.yaml
        │   ├── chart_order_status_pie.yaml
        │   ├── chart_return_rate_by_region.yaml
        │   ├── chart_target_attainment_by_region.yaml
        │   ├── chart_sales_by_region.yaml
        │   ├── chart_revenue_by_entity_pie.yaml
        │   ├── chart_top_categories_row.yaml
        │   ├── chart_category_revenue_trend_line.yaml
        │   ├── table_regional_sales_detail.yaml
        │   ├── chart_top_products_row.yaml
        │   ├── chart_margin_pct_by_category.yaml
        │   ├── gauge_avg_product_rating.yaml
        │   ├── chart_gross_margin_rating_combo.yaml
        │   ├── chart_customer_segment_ltv.yaml
        │   └── table_product_ranking_detail.yaml
        │
        └── dashboards/                 # 3. Metabase Dashboards (/api/dashboard)
            └── retail_executive_studio.yaml
```

*(Ghi chú tương thích: Hệ thống parser tự động hỗ trợ cả thư mục `metabase/`, `bi/` và `dashboards/` để các bundle cũ không bị gián đoạn).*

---

## 3. Đặc Tả Schema (Declarative Resource Specifications)

Hỗ trợ cả tiền tố `metabase_*` (chuẩn khuyến nghị) lẫn alias `bi_*` (tương thích ngược).

### 3.1. `kind: metabase_collection` (hoặc `bi_collection`)
Định nghĩa metadata của Metabase Collection:
```yaml
kind: metabase_collection
version: 1
metadata:
  name: retail_analytics
  title: "Phân Tích Bán Lẻ"
  description: "Trung tâm dữ liệu và báo cáo phân tích kinh doanh bán lẻ đa kênh"
spec:
  color: "#509EE3"
  pinned: true
```

### 3.2. `kind: metabase_model` (hoặc `bi_model`)
Tương ứng với Metabase Model (`dataset_query` trong `/api/card` với `type: "model"`):
```yaml
kind: metabase_model
version: 1
metadata:
  name: mart_executive_daily_kpis
  title: "Chỉ Số Điều Hành Hàng Ngày (Mart)"
  collection: retail_analytics
  description: "Chỉ số điều hành kinh doanh cấp cao (GMV, doanh thu thuần, đơn hủy/hoàn, AOV theo ngày)"
spec:
  ref: mart_executive_daily_kpis         # Tham chiếu dbt model (tự động phân giải schema.table)
  pinned: true
  position: 1
```

### 3.3. `kind: metabase_question` (hoặc `bi_question`)
Tương ứng với Metabase Saved Question (`/api/card` với `type: "question"`):
```yaml
kind: metabase_question
version: 1
metadata:
  name: kpi_total_gmv
  title: "Tổng GMV (Gross Merchandise Value)"
  collection: retail_analytics
spec:
  display: scalar                       # scalar, table, bar, line, pie, row, gauge, area, combo...
  model_ref: mart_executive_daily_kpis  # Model nguồn
  query: "SELECT coalesce(sum(gmv), 0) AS gmv FROM {{ ref('mart_executive_daily_kpis') }}"
  viz_settings:
    scalar.field: "gmv"
    column_settings:
      '["name","gmv"]': {number_style: currency, currency: VND, currency_style: symbol}
```

### 3.4. `kind: metabase_dashboard` (hoặc `bi_dashboard`)
Tương ứng với Metabase Dashboard (`/api/dashboard`):
```yaml
kind: metabase_dashboard
version: 1
metadata:
  name: retail_executive_studio
  title: "Trung Tâm Điều Hành Bán Lẻ Đa Chi Nhánh"
  collection: retail_analytics
  description: "Báo cáo điều hành bán lẻ đa chiều"
spec:
  pinned: true
  collection_position: 1

  tabs:
    - name: "Tổng Quan Điều Hành"
      position: 1
      cards:
        - question_ref: kpi_total_gmv
          grid: {size_x: 6, size_y: 4, col: 0, row: 0}
        - question_ref: kpi_completed_orders
          grid: {size_x: 6, size_y: 4, col: 6, row: 0}
        - question_ref: chart_revenue_orders_trend
          grid: {size_x: 14, size_y: 8, col: 0, row: 4}

    - name: "Hiệu Quả Kinh Doanh & Khu Vực"
      position: 2
      cards:
        - question_ref: chart_sales_by_region
          grid: {size_x: 12, size_y: 8, col: 0, row: 0}

  filters:
    - id: param_date
      name: "Khoảng Thời Gian"
      slug: date_range
      type: "date/all-options"
    - id: param_region
      name: "Khu Vực"
      slug: region
      type: "string/="
```

---

## 4. Kiến Trúc Compiler & Đồng Bộ API Metabase

1. **Schema Validation (`app.bundle.schema`)**:
   - Khai báo các Pydantic classes: `MetabaseCollectionSpec`, `MetabaseModelSpec`, `MetabaseQuestionSpec`, `MetabaseDashboardSpec`.
   - Bổ sung vào `ResourceDoc.kind`:
     - `"metabase_collection"`, `"metabase_model"`, `"metabase_question"`, `"metabase_dashboard"`
     - và alias: `"bi_collection"`, `"bi_model"`, `"bi_question"`, `"bi_dashboard"`.
   - `WorkspaceDoc.load_from_entries`: Quét các file dưới `metabase/`, `bi/` và `dashboards/`.

2. **BI / Metabase Compiler (`app.compiler.bi_compiler`)**:
   - Đọc quan hệ phụ thuộc: `metabase_question` tham chiếu tới `metabase_model` hoặc `dbt_model`.
   - `metabase_dashboard` tham chiếu tới `question_ref`.
   - Biên dịch ra thư mục `build/metabase/`:
     - `build/metabase/<collection>/collection.json`
     - `build/metabase/<collection>/models/<model_name>.json`
     - `build/metabase/<collection>/questions/<question_name>.json`
     - `build/metabase/<collection>/dashboards/<dash_name>.json`

3. **Metabase Provisioner (`scripts/setup_metabase_retail_dashboard.py`)**:
   - Đồng bộ theo đúng thứ tự 4 bước:
     1. Collection (`/api/collection`)
     2. Models / Datasets (`/api/card` với `type: "model"`)
     3. Questions / Saved Cards (`/api/card` với `type: "question"`)
     4. Dashboards & Dashcards (`/api/dashboard` và `/api/dashboard/:id/cards`)

4. **Backward Compatibility**:
   - Tương thích 100% với các file `dashboards/*.yaml` cũ nếu người dùng chưa chuyển đổi.

---

## 5. Kế Hoạch Triển Khai

1. **Bước 1**: Cập nhật Pydantic Schema trong `backend/platform/app/bundle/schema.py` và validator trong `app/bundle/validator.py` hỗ trợ `metabase_*` và `bi_*`.
2. **Bước 2**: Nâng cấp `bi_compiler.py` để biên dịch các entity `metabase_model`, `metabase_question`, `metabase_dashboard`.
3. **Bước 3**: Chuyển đổi và tổ chức lại `examples/retail_analytics_bundle/metabase/retail_analytics/[models, questions, dashboards]`.
4. **Bước 4**: Cập nhật script đồng bộ `setup_metabase_retail_dashboard.py` và cập nhật các unit tests `test_retail_bundle_structure.py`, `test_bundle_schema.py`.
5. **Bước 5**: Cập nhật Frontend UI Workspace Studio để hiển thị đúng cây thư mục `Metabase` và icon tương ứng cho models, questions và dashboards.
