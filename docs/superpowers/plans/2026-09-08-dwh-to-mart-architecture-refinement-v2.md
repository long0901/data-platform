# Kế Hoạch Chuẩn Hóa Toàn Diện Kiến Trúc DWH $\to$ MART & Tối Ưu BI Dashboard

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuẩn hóa toàn diện luồng dữ liệu từ DWH sang MART: (1) Bổ sung dữ liệu kế hoạch bán hàng phong phú (80+ records) từ tháng 6 đến tháng 8/2026 cho cả 3 miền để kích hoạt biểu đồ Sales Target Attainment với tỷ lệ thực tế; (2) Nâng cấp grain `mart_product_performance` bổ sung dimension `region` để các thẻ Tab 3 lọc được theo Khu Vực; (3) Loại bỏ model mồ côi `stg_user_entity_access`; (4) Chuẩn hoá nhãn và định nghĩa metric Net vs Gross; (5) Rebuild dbt, cập nhật Metabase và kiểm thử trực quan CDP/Playwright.

**Architecture:** Giữ vững mô hình Kimball 4 layers chuẩn (`raw` $\to$ `staging` $\to$ `dwh` $\to$ `mart`). Bổ sung dimension `region` vào `mart_product_performance` để tăng khả năng slice-and-dice của BI mà không tạo thêm hay xoá bỏ bất kỳ mart nào trong 5 core marts. Mở rộng dataset target nạp qua DLT pipeline.

**Tech Stack:** dbt 1.11, PostgreSQL 18, dlt 1.30, Python 3.12, Metabase REST API (v0.63.15.3), Playwright Automation.

**Spec:** Đã thống nhất lựa chọn Phương án 1 (Chuẩn hóa toàn diện) cùng yêu cầu mở rộng nhiều data cho Target Attainment.

## Global Constraints

- Giữ nguyên số lượng đúng 5 core marts (`mart_executive_daily_kpis`, `mart_regional_sales`, `mart_product_performance`, `mart_customer_retention`, `mart_sales_target_attainment`).
- Toàn bộ 5 marts bắt buộc bật RLS (`rls: true`) với policy `p_entity_isolation` qua `entity_code`.
- User `bi_user` chỉ có quyền SELECT duy nhất trên schema `mart`.
- Bắt buộc kiểm thử trực quan bằng Browser Automation CDP/Playwright chụp ảnh màn hình trước khi báo hoàn thành (MANDATORY GATE).
- Commit local sau mỗi phần quan trọng, không force push, không push remote.

---

### Task 1: Mở rộng dữ liệu `sales_targets.csv` và Nạp lại vào `raw.sales_targets`

**Files:**
- Modify: `examples/retail_analytics_bundle/data/sales_targets.csv`
- Runtime DB: `dwh.raw.sales_targets`

**Interfaces:**
- Consumes: Cấu trúc CSV hiện tại (`target_id`, `order_date`, `entity_code`, `region`, `target_vnd`)
- Produces: Dataset 80+ records phủ các ngày phát sinh đơn hàng từ `2026-06-01` đến `2026-08-22` cho cả 3 vùng:
  - `NORTH` (`VN_NORTH`): 40+ mốc ngày, target 4tr - 8tr VND/ngày.
  - `SOUTH` (`VN_SOUTH`): 50+ mốc ngày, target 5tr - 12tr VND/ngày.
  - `CENTRAL` (`VN_CENTRAL`): 25+ mốc ngày, target 8tr - 15tr VND/ngày.

- [ ] **Step 1: Sinh dữ liệu target đa dạng và cập nhật `sales_targets.csv`**
  Tạo tập target tương ứng với các ngày bán hàng thực tế của từng miền, đảm bảo attainment rate dao động thực tế từ 75% đến 125%.
- [ ] **Step 2: Nạp dữ liệu vào PostgreSQL `raw.sales_targets`**
  Thực thi ingest cập nhật bảng `raw.sales_targets` qua script/dlt pipeline.
- [ ] **Step 3: Xác minh số dòng và dải ngày trong `raw.sales_targets`**
  Chạy query kiểm tra `min(order_date)`, `max(order_date)`, `count(*)` trong DB.
- [ ] **Step 4: Commit local thay đổi**
  ```bash
  git add examples/retail_analytics_bundle/data/sales_targets.csv
  git commit -m "feat(data): expand sales targets dataset with realistic daily targets for 2026-06 to 2026-08"
  ```

---

### Task 2: Nâng cấp Grain `mart_product_performance` bổ sung Dimension `region`

**Files:**
- Modify: `examples/retail_analytics_bundle/transformation/mart/mart_product_performance.yaml`

**Interfaces:**
- Consumes: `dwh.fct_order_items` (`product_id`, `entity_code`, `region`, `category_name`, `quantity`, `line_revenue`, `order_status`), `dim_products`, `fct_product_reviews`
- Produces: `mart.mart_product_performance` với các cột:
  - `entity_code` (Text, not null)
  - `region` (Text, not null) [NEW DIMENSION]
  - `product_id` (Text/Int, not null)
  - `sku`, `product_name`, `category_name`, `units_sold`, `gross_revenue`, `gross_margin`, `margin_pct`, `average_rating`, `review_count`
  - Indexes: `[entity_code, region]`, `[product_id]`, `[category_name]`

- [ ] **Step 1: Cập nhật SQL trong `mart_product_performance.yaml`**
  Bổ sung `region` vào CTE `sales` và câu SELECT chính:
  ```sql
  with sales as (
    select product_id, entity_code, region, category_name,
      sum(quantity) filter (where order_status='completed') as units_sold,
      sum(line_revenue) filter (where order_status='completed') as gross_revenue
    from {{ ref('fct_order_items') }} group by 1,2,3,4
  ), reviews as (
    select product_id, round(avg(rating),2) as average_rating, count(*) as review_count
    from {{ ref('fct_product_reviews') }} group by 1
  )
  select s.entity_code, s.region, s.product_id, p.sku, p.product_name, s.category_name, s.units_sold, s.gross_revenue,
    round(s.gross_revenue - (s.units_sold * p.cost_price), 2) as gross_margin,
    round(100.0 * (s.gross_revenue - (s.units_sold * p.cost_price)) / nullif(s.gross_revenue,0), 2) as margin_pct,
    coalesce(r.average_rating,0) as average_rating, coalesce(r.review_count,0) as review_count
  from sales s join {{ ref('dim_products') }} p using (product_id) left join reviews r using (product_id)
  ```
- [ ] **Step 2: Cập nhật indexes trong model spec**
  Bổ sung `[entity_code, region]` vào danh sách `indexes`.
- [ ] **Step 3: Commit local thay đổi**
  ```bash
  git add examples/retail_analytics_bundle/transformation/mart/mart_product_performance.yaml
  git commit -m "feat(mart): add region dimension to mart_product_performance for regional slice-and-dice"
  ```

---

### Task 3: Dọn dẹp Model Mồ Côi `stg_user_entity_access.yaml`

**Files:**
- Delete: `examples/retail_analytics_bundle/transformation/staging/stg_user_entity_access.yaml`

**Interfaces:**
- Consumes: None (không có model nào phụ thuộc)
- Produces: Clean dbt lineage DAG

- [ ] **Step 1: Xóa file `stg_user_entity_access.yaml`**
  Xóa file khỏi repo.
- [ ] **Step 2: Drop view mồ côi trong DB `dwh`**
  ```sql
  DROP VIEW IF EXISTS staging.stg_user_entity_access CASCADE;
  ```
- [ ] **Step 3: Commit local thay đổi**
  ```bash
  git rm examples/retail_analytics_bundle/transformation/staging/stg_user_entity_access.yaml
  git commit -m "chore(dbt): remove orphaned stg_user_entity_access staging model"
  ```

---

### Task 4: Chuẩn hóa Định Nghĩa Metric và Mô Tả Card trên Metabase

**Files:**
- Modify: `examples/retail_analytics_bundle/transformation/mart/mart_regional_sales.yaml`
- Modify: `examples/retail_analytics_bundle/transformation/mart/mart_executive_daily_kpis.yaml`
- Modify: `backend/platform/scripts/setup_metabase_retail_dashboard.py`

**Interfaces:**
- Cập nhật mô tả để phân biệt rõ `net_revenue` (Order level, sau voucher & ship) vs `gross_revenue` (Item level, dòng hàng).
- Cập nhật tiêu đề thẻ trên Metabase Tab 2 và Tab 3 để rõ ràng và hỗ trợ filter `param_region` trên các thẻ sản phẩm.

- [ ] **Step 1: Cập nhật mô tả trong YAML của `mart_regional_sales` và `mart_executive_daily_kpis`**
- [ ] **Step 2: Cập nhật script provisioning Metabase**
  Đảm bảo Metabase nhận diện `region` trên `mart_product_performance` và tự động link `param_region` tới các card sản phẩm Tab 3.
- [ ] **Step 3: Commit local thay đổi**
  ```bash
  git add examples/retail_analytics_bundle/transformation/mart/ backend/platform/scripts/setup_metabase_retail_dashboard.py
  git commit -m "docs(bi): standardize metric descriptions for gross vs net revenue and update dashboard definitions"
  ```

---

### Task 5: Tái Biên Dịch Toàn Bộ dbt Pipeline & Đồng Bộ Metabase

**Files:**
- Test / Execution: dbt build command, Metabase sync script

- [ ] **Step 1: Chạy dbt build toàn diện (Staging, DWH, Mart)**
  Thực thi build tất cả các model và verify pass 100% test (not_null, unique).
- [ ] **Step 2: Xác minh kết quả `mart_sales_target_attainment` trong Postgres**
  Query kiểm tra `actual_revenue_vnd > 0` và `attainment_rate_pct > 0` cho các vùng.
- [ ] **Step 3: Chạy script cập nhật Metabase**
  Cập nhật Dashboard #36 và refresh database metadata để nhận diện cột `region` mới.

---

### Task 6: Kiểm Thử Trực Quan Trình Duyệt Tự Động (MANDATORY GATE)

**Files:**
- Script: `frontend/scripts/capture_live_verification.mjs`
- Screenshots: `docs/e2e-evidence/live_metabase_tab1_target_attainment.png`, `docs/e2e-evidence/live_metabase_tab3_regional_filter.png`

- [ ] **Step 1: Chụp ảnh Tab 1 Metabase**
  Xác nhận biểu đồ "Tỷ Lệ Đạt Mục Tiêu Doanh Thu Theo Vùng" hiển thị cột tỷ lệ thực tế (> 0%) rõ ràng, cân đối.
- [ ] **Step 2: Tương tác lọc Khu Vực trên Tab 3 và chụp ảnh**
  Xác nhận các card Top Sản Phẩm và Biên Lợi Nhuận phản hồi chính xác khi chọn filter Khu Vực (ví dụ: `region=NORTH`).
- [ ] **Step 3: Commit snapshot và kết quả kiểm thử trực quan**
  ```bash
  git add docs/e2e-evidence/
  git commit -m "test(e2e): capture visual verification evidence for target attainment and product regional filters"
  ```
