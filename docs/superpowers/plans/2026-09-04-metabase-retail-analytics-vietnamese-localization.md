# Metabase 100% Vietnamese Localization & Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Standardize Collection 5, Dashboard #36, Tabs, Filters, 4 Mart Models, and Question Cards to 100% Vietnamese, and delete all obsolete legacy items from Metabase.

**Architecture:** Update `setup_metabase_retail_dashboard.py` with localized names for collection, dashboard, tabs, filters, and models, and an automated SQL/REST cleanup block. Re-provision and verify via database checks and Playwright screenshot automation.

**Tech Stack:** Python 3.12, Metabase REST API (v0.63+), PostgreSQL 18, Playwright / Node.js.

## Global Constraints
- Trả lời bằng tiếng Việt.
- Tên hàm/model/table giữ tiếng Anh (`snake_case`).
- Commit local sau mỗi phần quan trọng hoàn thành, KHÔNG push.
- Bắt buộc kiểm thử Web UI & chụp ảnh bằng chứng (Mandatory Gate).

---

### Task 1: Update Script for 100% Vietnamese Localization & Obsolete Item Cleanup

**Files:**
- Modify: `backend/platform/scripts/setup_metabase_retail_dashboard.py`

**Interfaces:**
- Consumes: Metabase REST API, PostgreSQL database `metabase`.
- Produces: Collection 5 renamed to "Phân Tích Bán Lẻ", Dashboard #36 renamed to "Trung Tâm Điều Hành Bán Lẻ Toàn Diện" with 3 Vietnamese tabs and 4 Vietnamese filters, 4 Vietnamese Curated Models, 0 obsolete cards or dashboards.

- [ ] **Step 1: Implement collection renaming and obsolete item deletion**
  - Update collection name to `Phân Tích Bán Lẻ` and description to `Trung tâm dữ liệu và báo cáo phân tích kinh doanh bán lẻ đa kênh`.
  - Delete obsolete dashboard #2 (`Executive KPI — Retail Health`).
  - Delete obsolete cards (IDs 40-50 and any card not in standard 18 questions and 4 canonical models).

- [ ] **Step 2: Localize Dashboard #36 title, description, tabs, and filters**
  - Name: `Trung Tâm Điều Hành Bán Lẻ Toàn Diện`
  - Tabs:
    - Tab 1: `Tổng Quan Điều Hành`
    - Tab 2: `Hiệu Quả Kinh Doanh & Khu Vực`
    - Tab 3: `Lợi Nhuận Sản Phẩm & Khách Hàng`
  - Filters:
    - `Khoảng Thời Gian`
    - `Pháp Nhân / Chi Nhánh`
    - `Ngành Hàng`
    - `Khu Vực`

- [ ] **Step 3: Localize 4 Curated Models in Models section**
  - Model 1: `Chỉ Số Điều Hành Hàng Ngày (Mart)` (Position 1)
  - Model 2: `Doanh Số Bán Hàng & Pháp Nhân (Mart)` (Position 2)
  - Model 3: `Lợi Nhuận & Hiệu Quả Sản Phẩm (Mart)` (Position 3)
  - Model 4: `Phân Khúc & Giá Trị Khách Hàng (Mart)` (Position 4)

- [ ] **Step 4: Execute provisioning script**
  Run:
  ```bash
  ./backend/platform/.venv/bin/python3 backend/platform/scripts/setup_metabase_retail_dashboard.py
  ```
  Verify output logs indicate successful execution with 0 errors.

- [ ] **Step 5: Verify clean database state**
  Run psql queries to confirm:
  - 1 Dashboard in Collection 5 (`collection_position = 1`).
  - 4 Models in Collection 5 (`type = 'model'`, `collection_position` 1-4).
  - Exactly 18 Question cards in Collection 5 (`type = 'question'`, `collection_position IS NULL`).
  - 0 obsolete items.

- [ ] **Step 6: Commit changes to git**
  ```bash
  git add backend/platform/scripts/setup_metabase_retail_dashboard.py
  git commit -m "feat(metabase): 100% vietnamese localization and cleanup of obsolete items"
  ```

---

### Task 2: Visual Evidence Capture for Localized Collection and Dashboard

**Files:**
- Modify: `frontend/scripts/capture_collection.mjs`
- Modify: `frontend/scripts/verify_metabase_retail_dashboard.mjs`
- Test Output:
  - `docs/e2e-evidence/06_metabase_retail_analytics_collection.png`
  - `docs/e2e-evidence/03_metabase_retail_dashboard_overview.png`
  - `docs/e2e-evidence/04_metabase_retail_dashboard_sales.png`
  - `docs/e2e-evidence/05_metabase_retail_dashboard_products.png`

**Interfaces:**
- Consumes: Metabase web interface at `http://127.0.0.1:3020`.
- Produces: Visual screenshots demonstrating 100% Vietnamese localization and clean UI.

- [ ] **Step 1: Run capture script for Collection 5**
  ```bash
  NODE_PATH=frontend/node_modules node frontend/scripts/capture_collection.mjs
  ```

- [ ] **Step 2: Run verification script for 3 Dashboard Tabs**
  ```bash
  NODE_PATH=frontend/node_modules node frontend/scripts/verify_metabase_retail_dashboard.mjs
  ```

- [ ] **Step 3: Inspect all captured screenshots**
  Ensure all titles, tabs, filter labels, and model cards are 100% in Vietnamese.

- [ ] **Step 4: Commit scripts to git**
  ```bash
  git add frontend/scripts/capture_collection.mjs frontend/scripts/verify_metabase_retail_dashboard.mjs
  git commit -m "test(ui): update e2e verification scripts for 100% vietnamese metabase assets"
  ```
