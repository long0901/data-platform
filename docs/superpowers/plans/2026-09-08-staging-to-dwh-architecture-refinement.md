# Chuẩn Hóa Kiến Trúc STAGING -> DWH Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuẩn hóa toàn diện tầng STAGING -> DWH theo mô hình Kimball: chuyển đổi sang Left Join phòng vệ, tích hợp additive financial metrics (line_cost, line_margin) vào Fact Line Item, sửa dbt source macro, dọn sạch tài nguyên mồ côi và bổ sung bộ test ràng buộc chất lượng dữ liệu.

**Architecture:** Áp dụng Defensive Data Warehousing: DWH Dimensions & Facts sử dụng `LEFT JOIN` và `COALESCE` để bảo toàn dữ liệu khi có orphan keys; `fct_order_items` lưu trữ additive metrics để downstream mart không phải join lại; `stg_sales_targets` dùng `source('raw', ...)` khôi phục dbt DAG; loại bỏ triệt để file và bảng tàn dư.

**Tech Stack:** dbt-core 1.11, PostgreSQL 18, dlt 1.30, Docker, Python 3.11, Playwright.

**Spec:** `docs/superpowers/specs/2026-09-08-staging-to-dwh-architecture-refinement-design.md`

## Global Constraints
- Tuân thủ cấu trúc 4 layer: `raw` -> `staging` -> `dwh` -> `mart`.
- Giữ nguyên 5 core marts, không thêm bớt bảng mart.
- Mọi thay đổi qua dbt model bundle trong `examples/retail_analytics_bundle/` đều phải plan/apply qua Platform API.
- Không push git remote (chỉ commit local).
- Kiểm thử trực quan browser Playwright trước khi hoàn thành.

---

### Task 1: Dọn Dẹp Tài Nguyên Mồ Côi (Cleanup Ingestion & Raw Tables)

**Files:**
- Delete: `examples/retail_analytics_bundle/ingestion/mssql_user_entity_access.yaml`

**Interfaces:**
- Consumes: PostgreSQL DB `dwh`
- Produces: Sạch schema `raw` và `raw_staging`, loại bỏ source mồ côi

- [ ] **Step 1: Xóa file ingestion mồ côi `mssql_user_entity_access.yaml`**
- [ ] **Step 2: Drop các bảng tàn dư trong PostgreSQL `dwh`**
  ```bash
  docker exec archetype-dp-postgres-1 psql -U postgres -d dwh -c "DROP TABLE IF EXISTS raw.erp_user_entity_access CASCADE; DROP TABLE IF EXISTS raw_staging.erp_user_entity_access CASCADE;"
  ```
- [ ] **Step 3: Commit Task 1**
  ```bash
  git add examples/retail_analytics_bundle/ingestion/mssql_user_entity_access.yaml
  git commit -m "refactor(ingestion): remove orphan mssql_user_entity_access source"
  ```

---

### Task 2: Chuẩn Hóa Tầng Staging (Source Macro, Defensive Coalesce & Accepted Values Tests)

**Files:**
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_sales_targets.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_orders.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_order_items.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_customers.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_payments.yaml`

**Interfaces:**
- Consumes: `source('raw', ...)`
- Produces: Clean staging views với schema an toàn, không NULL trong số liệu tài chính, đầy đủ enum tests

- [ ] **Step 1: Sửa `stg_sales_targets.yaml` dùng `source('raw', 'sales_targets')`**
- [ ] **Step 2: Sửa `stg_orders.yaml` thêm coalesce discount_amount, shipping_fee và test accepted_values `order_status`**
- [ ] **Step 3: Sửa `stg_order_items.yaml` thêm coalesce `line_discount`**
- [ ] **Step 4: Sửa `stg_customers.yaml` thêm test accepted_values `customer_tier`**
- [ ] **Step 5: Sửa `stg_payments.yaml` thêm test accepted_values `payment_status` và `payment_method`**
- [ ] **Step 6: Commit Task 2**
  ```bash
  git add examples/retail_analytics_bundle/transformation/staging/
  git commit -m "feat(staging): use source macro, defensive coalesce and accepted values tests"
  ```

---

### Task 3: Nâng Cấp DWH Dimensions (`dim_products`, `dim_customers`)

**Files:**
- Modify: `examples/retail_analytics_bundle/transformation/dwh/dim_products.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/dwh/dim_customers.yaml`

**Interfaces:**
- Consumes: `stg_products`, `stg_categories`, `stg_customers`
- Produces: Safe dimension tables với fallback cho category orphan keys và B-Tree index trên `product_id`

- [ ] **Step 1: Cập nhật `dim_products.yaml` sang `LEFT JOIN` và bổ sung index `[product_id]`**
- [ ] **Step 2: Cập nhật `dim_customers.yaml` thêm test `not_null` cho `email`**
- [ ] **Step 3: Commit Task 3**
  ```bash
  git add examples/retail_analytics_bundle/transformation/dwh/dim_products.yaml examples/retail_analytics_bundle/transformation/dwh/dim_customers.yaml
  git commit -m "feat(dwh): enhance dim_products with left join fallback and pk index, test dim_customers"
  ```

---

### Task 4: Nâng Cấp DWH Facts (`fct_orders`, `fct_order_items`, `fct_product_reviews`, `fct_sales_targets`)

**Files:**
- Modify: `examples/retail_analytics_bundle/transformation/dwh/fct_orders.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/dwh/fct_order_items.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/dwh/fct_product_reviews.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/dwh/fct_sales_targets.yaml`

**Interfaces:**
- Consumes: `stg_orders`, `stg_order_items`, `stg_payments`, `dim_stores`, `dim_products`
- Produces: `fct_order_items` có `line_cost` và `line_margin`; `fct_orders` có defensive left joins và safe net revenue; `fct_sales_targets` có test `region`

- [ ] **Step 1: Cập nhật `fct_orders.yaml` dùng `LEFT JOIN` items & stores, coalesce, thêm test `order_date not_null`**
- [ ] **Step 2: Cập nhật `fct_order_items.yaml` bổ sung `cost_price`, `line_cost`, `line_margin` và tests**
- [ ] **Step 3: Cập nhật `fct_product_reviews.yaml` dùng `LEFT JOIN` và fallback category_name**
- [ ] **Step 4: Cập nhật `fct_sales_targets.yaml` thêm test `region not_null`**
- [ ] **Step 5: Commit Task 4**
  ```bash
  git add examples/retail_analytics_bundle/transformation/dwh/
  git commit -m "feat(dwh): add additive metrics to fct_order_items, defensive joins to fct_orders and reviews"
  ```

---

### Task 5: Đồng Bộ Tầng Mart Downstream (`mart_product_performance`)

**Files:**
- Modify: `examples/retail_analytics_bundle/transformation/mart/mart_product_performance.yaml`

**Interfaces:**
- Consumes: `fct_order_items` với `line_cost` và `line_margin` có sẵn
- Produces: Clean CTE sales không cần re-join để nhân giá vốn

- [ ] **Step 1: Cập nhật `mart_product_performance.yaml` sử dụng `sum(line_cost)` và `sum(line_margin)` trực tiếp từ `fct_order_items`**
- [ ] **Step 2: Commit Task 5**
  ```bash
  git add examples/retail_analytics_bundle/transformation/mart/mart_product_performance.yaml
  git commit -m "refactor(mart): use line_margin and line_cost directly from fct_order_items"
  ```

---

### Task 6: Re-plan/Apply Bundle, Chạy `dbt build` & Kiểm Thử Trực Quan

**Files:**
- Run scripts & verification

- [ ] **Step 1: Đóng gói bundle zip và gọi Platform API Plan & Apply**
- [ ] **Step 2: Chạy `dbt build` trong container `airflow-scheduler` kiểm tra 100% tests pass**
- [ ] **Step 3: Query kiểm tra dữ liệu mẫu trong `fct_order_items` và các bảng DWH**
- [ ] **Step 4: Chạy script Playwright chụp ảnh màn hình Metabase kiểm tra 3 tabs**
- [ ] **Step 5: Commit & cập nhật Walkthrough**
