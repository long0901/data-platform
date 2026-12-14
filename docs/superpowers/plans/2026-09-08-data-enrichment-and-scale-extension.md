# Data Enrichment & Scale Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mở rộng dải thời gian liên tục từ 01/06/2026 đến 08/09/2026, nâng quy mô dữ liệu lên 1,000+ đơn hàng, bổ sung chiều phân tích bán hàng đa kênh (`sales_channel`) từ Source qua RAW $\to$ Staging $\to$ DWH $\to$ Marts $\to$ Metabase BI.

**Architecture:** Nâng cấp thủ tục sinh mock data tại 3 CSDL nguồn (MySQL, MSSQL, Postgres) và file CSV landing zone; cập nhật các dbt model specs (`stg_orders`, `fct_orders`, `fct_order_items`, `mart_regional_sales`) để truyền dẫn `sales_channel`; thực thi nạp dữ liệu vào RAW có audit `_ingested_at`, kiểm thử `dbt build` 100% PASS và cập nhật trực quan hóa trên Metabase Dashboard.

**Tech Stack:** MySQL 8.0, MSSQL 2022, PostgreSQL 18, dlt 1.30, dbt 1.11, Metabase API, Playwright CDP.

**Spec:** `docs/superpowers/specs/2026-09-08-data-enrichment-and-scale-extension-design.md`

## Global Constraints

- Trả lời và tài liệu bằng tiếng Việt; tên hàm/model/table giữ nguyên tiếng Anh (snake_case).
- Commit local sau mỗi task hoàn thành (KHÔNG push git remote, không amend/force).
- Duy trì chuẩn 4 layer: `raw` $\to$ `staging` $\to$ `dwh` $\to$ `mart`.
- Mandatory Gate: Chạy Playwright và Agent bắt buộc mở ảnh PNG bằng `view_file` để tự kiểm tra trực quan.

---

### Task 1: Seed MySQL Source with 1,000 Orders & Omnichannel Dimension (`sales_channel`)

**Files:**
- Modify: `mock_sources/init_scripts/mysql/01_init_analytics.sql`
- Runtime: Container `mysql_mock` (database `analytics`)

**Interfaces:**
- Consumes: MySQL mock database schema `analytics`.
- Produces: 1,000 rows in `sales_orders` (with `sales_channel`), 1,500+ rows in `order_items`, 1,000 rows in `order_payments` spanning from `2026-06-01` to `2026-09-08`.

- [ ] **Step 1: Cập nhật file script init MySQL**
Thêm cột `sales_channel VARCHAR(32) NOT NULL DEFAULT 'POS_Store'` vào bảng `sales_orders`. Cập nhật procedure `seed_retail_oms()` chạy vòng lặp `n` từ 1 đến 1000, thời gian `DATE_ADD('2026-06-01 08:00:00', INTERVAL n * 142 MINUTE)`, phân bổ 4 kênh (`POS_Store`, `Ecom_Web`, `Shopee`, `TikTok_Shop`), và đảm bảo `unit_price > cost_price`.

- [ ] **Step 2: Thực thi nạp dữ liệu vào container `mysql_mock`**
Chạy nạp lại script vào database `analytics` trong container `mysql_mock`.

- [ ] **Step 3: Kiểm tra tính đúng đắn và quy mô dữ liệu trên MySQL**
Chạy query kiểm tra:
```sql
SELECT count(*) as total_orders, min(order_at), max(order_at), count(distinct sales_channel) FROM analytics.sales_orders;
```
Kỳ vọng: 1,000 orders, min 2026-06-01, max 2026-09-08, 4 channels.

- [ ] **Step 4: Commit local**
```bash
git add mock_sources/init_scripts/mysql/01_init_analytics.sql
git commit -m "feat(source): scale mysql oms orders to 1000 with sales_channel through 2026-09-08"
```

---

### Task 2: Expand MSSQL Customers (200), PostgreSQL Reviews (250) & Filesystem Sales Targets (170)

**Files:**
- Modify: `mock_sources/init_scripts/mssql/01_init_analytics.sql`
- Modify: `mock_sources/init_scripts/postgres/01_init_analytics.sql`
- Modify: `examples/retail_analytics_bundle/data/sales_targets.csv`
- Runtime: Containers `mssql_mock`, `postgres_mock`

**Interfaces:**
- Consumes: Mock containers & CSV landing file.
- Produces: 200 customers in `dbo.customers`, 250 reviews in `public.product_reviews`, 170 target rows in `sales_targets.csv`.

- [ ] **Step 1: Cập nhật và thực thi MSSQL customers**
Cập nhật vòng lặp `@n <= 200` trong `01_init_analytics.sql` và thực thi trên `mssql_mock`.

- [ ] **Step 2: Cập nhật và thực thi PostgreSQL product reviews**
Cập nhật `generate_series(1, 250)` trong `01_init_analytics.sql` và thực thi trên `postgres_mock`.

- [ ] **Step 3: Bổ sung chỉ tiêu bán hàng trong `sales_targets.csv`**
Thêm các dòng chỉ tiêu từ ngày 2026-08-23 đến 2026-09-08 cho 3 vùng miền (tổng cộng 170 bản ghi).

- [ ] **Step 4: Verify số lượng dữ liệu ở cả 3 nguồn**
Xác nhận MSSQL có 200 customers, Postgres mock có 250 reviews, CSV có 170 rows.

- [ ] **Step 5: Commit local**
```bash
git add mock_sources/init_scripts/mssql/01_init_analytics.sql mock_sources/init_scripts/postgres/01_init_analytics.sql examples/retail_analytics_bundle/data/sales_targets.csv
git commit -m "feat(source): expand customers to 200, reviews to 250, and sales targets through 2026-09-08"
```

---

### Task 3: Re-Ingest Dữ Liệu Mới Vào Schema RAW với `_ingested_at`

**Files:**
- Target Database: PostgreSQL `dwh` (schema `raw`)
- Execution: dlt Ingestion runner / Airflow Task SDK

**Interfaces:**
- Consumes: Dữ liệu nguồn từ MySQL (1,000 orders), MSSQL (200 customers), Postgres mock (250 reviews), Filesystem CSV (170 targets).
- Produces: Bảng `raw.*` trên PostgreSQL `dwh` với đầy đủ bản ghi mới và audit timestamp `_ingested_at`.

- [ ] **Step 1: Kích hoạt đồng bộ Ingestion**
Chạy ingest các pipeline nguồn (MySQL OMS, MSSQL Master, Postgres Product, Filesystem Sales Targets) nạp vào schema `raw`.

- [ ] **Step 2: Kiểm tra cấu trúc và số lượng bản ghi schema `raw`**
Chạy query kiểm tra:
```sql
SELECT count(*) FROM raw.oms_orders; -- Kỳ vọng >= 1000
SELECT count(*) FROM raw.crm_customers; -- Kỳ vọng 200
SELECT count(*) FROM raw.sales_targets; -- Kỳ vọng 170
SELECT count(*) FROM raw.pim_product_reviews; -- Kỳ vọng 250
```
Xác nhận cột `sales_channel` và `_ingested_at` có đầy đủ giá trị.

- [ ] **Step 3: Commit local**
```bash
git commit --allow-empty -m "test(ingest): sync 1000 orders and expanded dimensions into raw schema"
```

---

### Task 4: Cập Nhật Staging, DWH & Mart Models với `sales_channel`

**Files:**
- Modify: `examples/retail_analytics_bundle/transformation/staging/stg_orders.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/dwh/fct_orders.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/dwh/fct_order_items.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/mart/mart_regional_sales.yaml`

**Interfaces:**
- Consumes: Cột `sales_channel` từ `source('raw', 'oms_orders')`.
- Produces: `sales_channel` trong `stg_orders`, `fct_orders`, `fct_order_items`, `mart_regional_sales`.

- [ ] **Step 1: Cập nhật `stg_orders.yaml`**
Thêm `coalesce(trim(sales_channel), 'POS_Store') as sales_channel` và test `not_null`.

- [ ] **Step 2: Cập nhật `fct_orders.yaml`**
Thêm `sales_channel` vào select list, test `not_null`, và bổ sung index trên cột `sales_channel`.

- [ ] **Step 3: Cập nhật `fct_order_items.yaml`**
Join với `stg_orders` để lấy `sales_channel`.

- [ ] **Step 4: Cập nhật `mart_regional_sales.yaml`**
Bổ sung `sales_channel` vào select và `group by` để phân tích doanh thu đa kênh theo vùng miền.

- [ ] **Step 5: Kiểm tra bundle syntax bằng bundle validator**
Chạy kiểm thử validator đảm bảo bundle spec hợp lệ.

- [ ] **Step 6: Commit local**
```bash
git add examples/retail_analytics_bundle/transformation/
git commit -m "feat(dwh): propagate sales_channel across staging, fct_orders, and mart_regional_sales"
```

---

### Task 5: Re-Compile Bundle, Plan & Apply Vào Nền Tảng

**Files:**
- Target: Platform Control Plane API (`/api/plan`, `/api/apply`)

**Interfaces:**
- Consumes: Bundle mới hoàn chỉnh trong `examples/retail_analytics_bundle/`.
- Produces: Bundle version mới active trên nền tảng.

- [ ] **Step 1: Đóng gói bundle zip**
Gói thư mục `examples/retail_analytics_bundle` thành `retail_analytics_bundle.zip`.

- [ ] **Step 2: Submit POST /api/plan**
Kiểm tra plan diff xác nhận cập nhật các model `stg_orders`, `fct_orders`, `mart_regional_sales`.

- [ ] **Step 3: Submit POST /api/apply**
Kích hoạt phiên bản mới thành công (HTTP 200).

- [ ] **Step 4: Commit local**
```bash
git commit --allow-empty -m "chore(platform): apply bundle version with omnichannel sales_channel models"
```

---

### Task 6: Thực Thi dbt Build & Comprehensive Data Integrity Audit

**Files:**
- Runtime: Container `airflow-scheduler` (dbt workspace)
- Script: `scratch/audit_data.py`

**Interfaces:**
- Consumes: Data trong schema `raw`, `staging`, `dwh`, `mart`.
- Produces: 100% tests PASS và báo cáo audit không có lỗi dữ liệu.

- [ ] **Step 1: Chạy `dbt build` trong container scheduler**
Chạy `dbt build` trên toàn bộ 137+ models và tests. Kỳ vọng PASS 100%.

- [ ] **Step 2: Chạy `dbt source freshness`**
Xác nhận toàn bộ 9 sources đều PASS.

- [ ] **Step 3: Chạy script `audit_data.py`**
Xác nhận:
  - `orders_orphaned_customers`: 0
  - `mismatched_gmv_items`: 0
  - `mismatched_net_revenue`: 0
  - `date_range`: min 2026-06-01, max 2026-09-08, active days = 99.

- [ ] **Step 4: Commit local**
```bash
git commit --allow-empty -m "test(dbt): verify 100% build pass on 1000 orders and zero integrity mismatches"
```

---

### Task 7: Cập Nhật Trực Quan Hóa Metabase & Agent Visual Self-Review

**Files:**
- Target: Metabase Dashboard #36
- Scripts: `frontend/scripts/capture_live_verification.mjs`
- Artifacts: Screenshots trong `<appDataDir>/brain/<conversation-id>/`

**Interfaces:**
- Consumes: Headless Chromium via Playwright.
- Produces: Ảnh chụp màn hình chất lượng cao và Agent visual self-review report.

- [ ] **Step 1: Cập nhật card hoặc filter Kênh Bán Hàng trên Metabase**
Đảm bảo Dashboard #36 hiển thị phân tích Kênh Bán Hàng (`sales_channel`).

- [ ] **Step 2: Chạy Playwright capture toàn bộ các tab Metabase và Platform UI**
Chụp màn hình Tab 1, Tab 2, Tab 3 và các trang Platform.

- [ ] **Step 3: Agent Visual Self-Review**
Agent bắt buộc dùng `view_file` mở trực tiếp từng file PNG để kiểm tra độ hoàn thiện dữ liệu và giao diện.

- [ ] **Step 4: Cập nhật `walkthrough.md` và commit local cuối cùng**
```bash
git add frontend/scripts/ docs/
git commit -m "docs: complete data scale extension walkthrough and visual verification evidence"
```
