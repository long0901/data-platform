# Refine DWH-to-Mart Architecture & Status Card Filters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tinh chỉnh kiến trúc chuyển đổi từ DWH sang MART: (1) Cắt đứt phụ thuộc chéo Mart $\to$ Mart trong `mart_sales_target_attainment` bằng cách trỏ trực tiếp về `dwh.fct_order_items`, (2) Tối ưu query thẻ `Cơ Cấu Trạng Thái Đơn Hàng` sang cú pháp `CROSS JOIN LATERAL` không dùng `UNION ALL` để gắn được 100% Global Filters (Thời gian, Khu vực, Pháp nhân) và hiển thị Pie chart hoàn chỉnh, (3) Build dbt và cập nhật Metabase kèm kiểm thử trực quan.

**Architecture:** Giữ nguyên cấu trúc 5 marts hiện tại (không thêm/xoá mart). Cập nhật SQL logic trong dbt model spec và Metabase provisioning script. Tái biên dịch dbt models, chạy cập nhật Metabase qua REST API, và thực thi browser automation để chụp ảnh bằng chứng trực quan.

**Tech Stack:** dbt 1.11, PostgreSQL 18, Python 3.12, Metabase REST API (v0.63.15.3), Playwright / CDP Browser Automation.

**Spec:** Đã thống nhất với người dùng: không thêm/xoá mart nào, tinh chỉnh sạch sẽ quan hệ phụ thuộc và khắc phục giới hạn `UNION ALL`.

## Global Constraints

- Không thêm, không xoá bảng trong schema `mart` (giữ nguyên 5 marts).
- `bi_user` chỉ truy cập schema `mart`.
- Các quy tắc bảo mật RLS trên cả 5 marts được giữ nguyên.
- Kiểm thử trực quan browser automation bắt buộc (MANDATORY GATE).

---

### Task 1: Khử phụ thuộc Mart $\to$ Mart trong `mart_sales_target_attainment`

**Files:**
- Modify: `examples/retail_analytics_bundle/transformation/mart/mart_sales_target_attainment.yaml:10-20`

**Interfaces:**
- Consumes: `dwh.fct_order_items` (`order_date`, `entity_code`, `region`, `line_revenue`, `order_status`)
- Produces: `mart.mart_sales_target_attainment` (`order_date`, `entity_code`, `region`, `target_vnd`, `actual_revenue_vnd`, `attainment_rate_pct`)

- [ ] **Step 1: Cập nhật SQL trong `mart_sales_target_attainment.yaml`**
  Đổi CTE `actuals` từ `mart_regional_sales` sang `fct_order_items`:
  ```sql
  with actuals as (
    select order_date, entity_code, region, sum(line_revenue)::numeric(18,2) as actual_revenue_vnd
    from {{ ref('fct_order_items') }}
    where order_status = 'completed'
    group by 1,2,3
  )
  ```

- [ ] **Step 2: Chạy dbt build để xác thực model**
  Chạy build `mart_sales_target_attainment` và xác nhận test pass.

- [ ] **Step 3: Commit local thay đổi**
  ```bash
  git add examples/retail_analytics_bundle/transformation/mart/mart_sales_target_attainment.yaml
  git commit -m "refactor(dbt): decouple mart_sales_target_attainment to query dwh.fct_order_items directly"
  ```

---

### Task 2: Tối ưu Card "Cơ Cấu Trạng Thái Đơn Hàng" với Unpivot Lateral (Full Global Filters & Pie Chart)

**Files:**
- Modify: `backend/platform/scripts/setup_metabase_retail_dashboard.py:255-265`
- Modify: `examples/retail_analytics_bundle/dashboards/retail_executive_studio.yaml:47-57`

**Interfaces:**
- Consumes: `mart.mart_executive_daily_kpis` (`completed_orders`, `cancelled_orders`, `returned_orders`)
- Produces: Unpivoted dataset with columns `status` (Text) and `count` (Numeric) supporting `param_date`, `param_entity`, `param_region` filters.

- [ ] **Step 1: Cập nhật query trong `setup_metabase_retail_dashboard.py`**
  Thay thế câu `UNION ALL` bằng `CROSS JOIN LATERAL`:
  ```sql
  SELECT u.status, sum(u.count) AS count FROM mart.mart_executive_daily_kpis k CROSS JOIN LATERAL (VALUES ('Hoàn tất', k.completed_orders), ('Hủy bỏ', k.cancelled_orders), ('Trả hàng', k.returned_orders)) AS u(status, count) GROUP BY 1
  ```
  Và cấu hình viz_settings cho Pie chart:
  ```python
  "viz_settings": {
      "pie.dimension": "status",
      "pie.metric": "count",
      "pie.show_legend": True,
      "pie.show_labels": True
  }
  ```

- [ ] **Step 2: Đồng bộ vào `retail_executive_studio.yaml`**
  Cập nhật query tương ứng cho thẻ `Cơ Cấu Trạng Thái Đơn Hàng`.

- [ ] **Step 3: Commit local thay đổi**
  ```bash
  git add backend/platform/scripts/setup_metabase_retail_dashboard.py examples/retail_analytics_bundle/dashboards/retail_executive_studio.yaml
  git commit -m "feat(bi): enable full global filters on order status card via lateral unpivot"
  ```

---

### Task 3: Triển khai Cập nhật lên Metabase và Kiểm thử Trực quan (MANDATORY GATE)

**Files:**
- Modify: Metabase Dashboard #36
- Test: `frontend/scripts/capture_live_verification.mjs`

- [ ] **Step 1: Chạy provisioning cập nhật Metabase**
  ```bash
  python3 backend/platform/scripts/setup_metabase_retail_dashboard.py
  ```

- [ ] **Step 2: Chạy kiểm thử tự động Playwright chụp ảnh màn hình**
  Chụp màn hình Tab 1 và lưu vào `docs/e2e-evidence/live_metabase_dashboard_tab1.png`.
  Xác nhận: Thẻ Pie chart hiển thị đầy đủ hình tròn trạng thái (Hoàn tất / Hủy / Trả) và hỗ trợ đầy đủ filter.

- [ ] **Step 3: Commit snapshot và kết quả kiểm thử**
  ```bash
  git add docs/e2e-evidence/
  git commit -m "chore(docs): update visual evidence for order status pie chart"
  ```
