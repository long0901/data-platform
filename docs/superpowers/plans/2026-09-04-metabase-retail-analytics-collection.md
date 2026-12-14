# Metabase Retail Analytics Collection Organization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Automate the organization of Metabase Collection 5 ("Retail Analytics") to display a 3-tier hierarchy: Pinned Unified Dashboard, 4 Pinned Curated Mart Models, and 18 categorized Question cards in the table.

**Architecture:** Python REST API and PostgreSQL synchronization script in `setup_metabase_retail_dashboard.py` to provision cards with `type='model'`, pin them to `collection_position`, and pin the Unified Dashboard (`collection_position=1`). Validation via Playwright headless browser automation.

**Tech Stack:** Python 3.12, Metabase REST API (v0.63+), PostgreSQL 18 (`metabase` database and `dwh` database), Playwright / Node.js.

## Global Constraints
- Trả lời bằng tiếng Việt.
- Tên hàm/model/table giữ tiếng Anh (`snake_case`).
- Commit local sau mỗi phần quan trọng hoàn thành, KHÔNG push.
- Bắt buộc kiểm thử Web UI & chụp ảnh bằng chứng (Mandatory Gate).

---

### Task 1: Clean Up Legacy Models and Update Script for 4 Curated Models

**Files:**
- Modify: `backend/platform/scripts/setup_metabase_retail_dashboard.py:500-545`

**Interfaces:**
- Consumes: Metabase REST API (`/api/card`, `/api/dashboard/:id`), PostgreSQL connection to `metabase` db.
- Produces: 4 Pinned Models (`type='model'`, `collection_position` 1-4), 1 Pinned Dashboard (`collection_position=1`).

- [ ] **Step 1: Write model provisioning logic using Metabase REST API and DB sync**
  Remove ad-hoc temporary models (`Orders + Customers`, `Sales + Products`) and define 4 canonical models:
  1. `Executive Daily KPIs (Mart)` (`mart_executive_daily_kpis`) -> `collection_position = 1`
  2. `Regional & Entity Sales (Mart)` (`mart_regional_sales`) -> `collection_position = 2`
  3. `Product Profitability & Margins (Mart)` (`mart_product_performance`) -> `collection_position = 3`
  4. `Customer Retention & Segments (Mart)` (`mart_customer_retention`) -> `collection_position = 4`

- [ ] **Step 2: Ensure dashboard #36 is pinned**
  Ensure `report_dashboard.collection_position = 1` via `PUT /api/dashboard/36` and DB update.

- [ ] **Step 3: Run the updated provisioning script**
  Command:
  ```bash
  ./backend/platform/.venv/bin/python3 backend/platform/scripts/setup_metabase_retail_dashboard.py
  ```
  Expected output: "Metabase app DB tabs, pinned dashboard and curated models synchronized successfully!" with return code 0.

- [ ] **Step 4: Verify Metabase API response for Collection 5 items**
  Verify that collection 5 has 1 pinned dashboard, 4 pinned models, and 18 unpinned question cards.

- [ ] **Step 5: Commit changes to git**
  ```bash
  git add backend/platform/scripts/setup_metabase_retail_dashboard.py
  git commit -m "feat(metabase): provision 4 curated mart models and pin dashboard in retail analytics collection"
  ```

---

### Task 2: Visual Evidence Verification with Playwright

**Files:**
- Modify: `frontend/scripts/capture_collection.mjs`
- Test Output: `docs/e2e-evidence/06_metabase_retail_analytics_collection.png`

**Interfaces:**
- Consumes: Metabase running on `http://127.0.0.1:3020/collection/5`.
- Produces: Full-page screenshot showing Dashboards, Models, and Questions sections.

- [ ] **Step 1: Execute capture script**
  Command:
  ```bash
  NODE_PATH=frontend/node_modules node frontend/scripts/capture_collection.mjs
  ```
  Expected output: "Screenshot saved successfully!"

- [ ] **Step 2: Inspect screenshot for visual compliance**
  Verify the image displays:
  - Header: `Retail Analytics`
  - Section 1: `Dashboards` with `Retail Analytics — Unified Executive Studio`
  - Section 2: `Models` with all 4 curated models
  - Section 3: Questions list table at the bottom

- [ ] **Step 3: Commit visual evidence and script**
  ```bash
  git add frontend/scripts/capture_collection.mjs docs/e2e-evidence/06_metabase_retail_analytics_collection.png
  git commit -m "test(ui): capture metabase retail analytics collection with pinned dashboard and 4 models"
  ```
