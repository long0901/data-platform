# Fix Metabase Dashboard Tab 1 Grid Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khắc phục hoàn toàn khoảng trống bị rỗng trên Tab 1 ("Tổng Quan Điều Hành") của Dashboard Metabase #36 bằng cách tái cấu trúc lưới 24 cột cân đối: đưa biểu đồ Xu Hướng (rộng 14) song song cùng biểu đồ Cơ Cấu Trạng Thái Đơn Hàng (rộng 10) ở Tầng 2, và đưa Tỷ Lệ Hủy/Hoàn (rộng 12) song song Tỷ Lệ Đạt Mục Tiêu (rộng 12) ở Tầng 3.

**Architecture:** Điều chỉnh toạ độ grid trong script provisioning `setup_metabase_retail_dashboard.py` và declarative bundle `retail_executive_studio.yaml`. Chạy cập nhật trực tiếp lên Metabase qua REST API (`PUT /api/dashboard/{id}/cards`), sau đó chạy browser automation để chụp ảnh bằng chứng trực quan xác nhận giao diện không còn bị rỗng.

**Tech Stack:** Python 3.12 (urllib, json), Metabase REST API (v0.63.15.3), YAML spec, Playwright / CDP Browser Automation.

**Spec:** Kế hoạch bố cục Tab 1 24 cột đối xứng đã được người dùng phê duyệt trong lượt hội thoại trước.

## Global Constraints

- Metabase URL: `http://127.0.0.1:3020` (container `archetype-dp-metabase-1`).
- Giữ nguyên toàn bộ 4 KPI cards trên Row 0 (`size_x: 6, size_y: 4`).
- Tầng 2 (`row: 4`, cao 8): `trend_revenue_orders` (col 0, size_x 14) + `order_status_breakdown` (col 14, size_x 10).
- Tầng 3 (`row: 12`, cao 8): `return_rate_by_region` (col 0, size_x 12) + `sales_target_attainment` (col 12, size_x 12).
- Mandatory Gate: Chụp ảnh màn hình thực tế bằng browser automation và nhúng vào báo cáo nghiệm thu.

---

### Task 1: Cập nhật toạ độ Grid trong Setup Script và Declarative Bundle

**Files:**
- Modify: `backend/platform/scripts/setup_metabase_retail_dashboard.py:230-275`
- Modify: `examples/retail_analytics_bundle/dashboards/retail_executive_studio.yaml:43-63`

**Interfaces:**
- Consumes: Metabase Grid 24 columns format `{size_x, size_y, col, row}`
- Produces: Updated card grid coordinates for Tab 1

- [ ] **Step 1: Cập nhật toạ độ trong `backend/platform/scripts/setup_metabase_retail_dashboard.py`**
  - `trend_revenue_orders`: `grid: {"size_x": 14, "size_y": 8, "col": 0, "row": 4}`
  - `order_status_breakdown`: `grid: {"size_x": 10, "size_y": 8, "col": 14, "row": 4}`
  - `return_rate_by_region`: `grid: {"size_x": 12, "size_y": 8, "col": 0, "row": 12}`
  - `sales_target_attainment`: `grid: {"size_x": 12, "size_y": 8, "col": 12, "row": 12}`

- [ ] **Step 2: Cập nhật toạ độ trong `examples/retail_analytics_bundle/dashboards/retail_executive_studio.yaml`**
  - Đồng bộ hoá cùng toạ độ trên cho các thẻ của Tab 1.

- [ ] **Step 3: Commit local thay đổi**
  ```bash
  git add backend/platform/scripts/setup_metabase_retail_dashboard.py examples/retail_analytics_bundle/dashboards/retail_executive_studio.yaml
  git commit -m "fix(bi): optimize tab 1 24-column grid layout to eliminate whitespace"
  ```

---

### Task 2: Triển khai Cập nhật lên Metabase và Xác thực Bằng chứng Trực quan

**Files:**
- Modify: `backend/platform/scripts/setup_metabase_retail_dashboard.py` (chạy script)
- Test: `docs/e2e-evidence/03_metabase_retail_dashboard_overview.png`

- [ ] **Step 1: Chạy script cập nhật layout Metabase**
  ```bash
  python3 backend/platform/scripts/setup_metabase_retail_dashboard.py
  ```
  Expected: In ra `Cards placement completed!` và cập nhật thành công dashboard #36.

- [ ] **Step 2: Chạy kiểm thử tự động chụp ảnh màn hình (MANDATORY GATE)**
  Chụp màn hình Tab 1 của Dashboard #36 và lưu vào `docs/e2e-evidence/03_metabase_retail_dashboard_overview.png`.
  Expected: Biểu đồ đường và biểu đồ tròn đặt cạnh nhau ở hàng 2, biểu đồ khu vực và mục tiêu đặt cạnh nhau ở hàng 3, không còn khoảng trống màu trắng ở bên phải.

- [ ] **Step 3: Commit snapshot và bằng chứng trực quan**
  ```bash
  git add docs/e2e-evidence/
  git commit -m "chore(docs): update visual evidence for tab 1 balanced layout"
  ```
