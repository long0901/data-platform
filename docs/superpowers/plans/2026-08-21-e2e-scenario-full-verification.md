# End-to-End Multi-Branch Ingestion & Telemetry Verification Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thoroughly test the complete end-to-end multi-branch ingestion scenario (HN MySQL + HCM MSSQL into shared `raw.raw_multi_branch_orders`), verifying initial load, incremental cursor, telemetry capture into `raw._dlt_load_metrics`, and Light Mode Modal UI.

**Architecture:** 
- Ingestion sources `hn_pos_orders` (MySQL) and `hcm_erp_orders` (MSSQL) write into shared table `raw.raw_multi_branch_orders` with composite primary key `['order_id', 'branch_code']` and tagged entity `branch_code`.
- Execution triggers compiled `ingest()` hooks that record native `LoadInfo` & `PipelineTrace` into `raw._dlt_load_metrics`.
- PostgreSQL DWH is verified directly via SQL queries for row counts, columns, and data correctness.
- Automated browser testing captures UI screenshots across all states (Hub, Detail, Load Packages Table, 3 Modal Tabs in Light Mode, Postgres Explorer).

**Tech Stack:** dlt 1.30.0, Postgres 18, MySQL, MSSQL, FastAPI Backend, Next.js 16 Frontend, Puppeteer / CDP Automation.

## Global Constraints
- Tất cả schema và bảng thuộc `raw` layer trên PostgreSQL 18.
- Nguồn dữ liệu sử dụng secret-by-reference (`PLATFORM_CONN_MYSQL_ANALYTICS`, `PLATFORM_CONN_MSSQL_ANALYTICS`).
- Composite PK `order_id, branch_code` và write_disposition `merge` để tránh trùng lặp dữ liệu giữa 2 chi nhánh.
- Giao diện tuân thủ 100% Light Mode design system.

---

### Task 1: Environment & Initial State Reset
**Files:**
- Test/Run: `scratch/reset_and_seed_databases.py`

**Interfaces:**
- Consumes: MySQL `analytics.orders`, MSSQL `analytics.dbo.hcm_orders`, Postgres `dwh.raw.raw_multi_branch_orders`, `raw._dlt_loads`, `raw._dlt_load_metrics`.
- Produces: Clean baseline state with 5 seed rows in MySQL and 5 seed rows in MSSQL.

- [ ] **Step 1: Clean raw destination table and dlt load states in PostgreSQL**
  Reset `raw.raw_multi_branch_orders`, `raw._dlt_loads`, `raw._dlt_load_metrics`, and pipeline state tables in PostgreSQL.
- [ ] **Step 2: Seed baseline 5 rows in MySQL and 5 rows in MSSQL**
  Ensure MySQL has `order_id` 1..5 and MSSQL has `order_id` 101..105 with initial timestamps.
- [ ] **Step 3: Verify clean database baseline**
  Run SQL queries against MySQL, MSSQL, and PostgreSQL to verify initial row counts.

---

### Task 2: Execution Run 1 (Initial Backfill Load)
**Files:**
- Execute: `backend/airflow/dags/` / `sources.hn_pos_orders` & `sources.hcm_erp_orders`
- Verify: `raw.raw_multi_branch_orders`, `raw._dlt_load_metrics`

**Interfaces:**
- Consumes: Baseline MySQL & MSSQL rows.
- Produces: 5 rows with `branch_code='HN'` and 5 rows with `branch_code='HCM'` in `raw.raw_multi_branch_orders` (total 10 rows).

- [ ] **Step 1: Run ingestion for `hn_pos_orders`**
  Execute `ingest(test_mode=False)` for HN branch.
- [ ] **Step 2: Run ingestion for `hcm_erp_orders`**
  Execute `ingest(test_mode=False)` for HCM branch.
- [ ] **Step 3: Verify PostgreSQL data correctness**
  Query `raw.raw_multi_branch_orders`: verify exactly 10 rows, with correct `branch_code` column and no NULLs.
- [ ] **Step 4: Verify telemetry persisted in `raw._dlt_load_metrics`**
  Query `raw._dlt_load_metrics`: verify `row_counts`, `jobs`, `summary_text`, `elapsed_seconds` are populated.

---

### Task 3: Execution Run 2 (Incremental Load with New Transactions)
**Files:**
- Execute: Incremental inserts into MySQL & MSSQL, then run `ingest()`
- Verify: `raw.raw_multi_branch_orders`, `raw._dlt_load_metrics`

**Interfaces:**
- Consumes: 2 new rows in MySQL (orders 6, 7) and 2 new rows in MSSQL (orders 106, 107).
- Produces: 14 rows total in `raw.raw_multi_branch_orders` (7 HN + 7 HCM).

- [ ] **Step 1: Insert 2 new transactions in MySQL (HN) and 2 new transactions in MSSQL (HCM)**
  Insert transactions with newer timestamps.
- [ ] **Step 2: Run incremental ingestion for `hn_pos_orders` and `hcm_erp_orders`**
  Execute `ingest(test_mode=False)` for both sources.
- [ ] **Step 3: Verify incremental merge without duplicates in PostgreSQL**
  Verify total rows = 14 (7 HN + 7 HCM), verify no duplicate `order_id` values per branch.
- [ ] **Step 4: Verify new load package metrics in `raw._dlt_load_metrics`**
  Verify second load package recorded `+2` rows for each source.

---

### Task 4: Automated Browser Proof & Visual Capture
**Files:**
- Create/Run: `scratch/test_scenario_full_verification.mjs`
- Artifacts: Screenshot evidence for all steps and Light Mode Modal tabs

**Interfaces:**
- Consumes: Next.js Frontend at `http://127.0.0.1:3010`.
- Produces: High-resolution screenshots embedded in `walkthrough.md`.

- [ ] **Step 1: Capture Ingestion Hub showing both sources & load counts**
- [ ] **Step 2: Capture Source Detail page `/dlt/hcm_erp_orders` Load Packages tab**
- [ ] **Step 3: Open LoadPackageDetailModal and capture Tab 1 (Metrics & Breakdown)**
- [ ] **Step 4: Capture Tab 2 (Job Files List)**
- [ ] **Step 5: Capture Tab 3 (Native dlt Log in Light Mode)**
- [ ] **Step 6: Capture PostgreSQL Data Explorer showing all 14 rows with `branch_code`**

---

### Task 5: Documentation & Git Commit
**Files:**
- Update: `walkthrough.md`
- Commit: git dev branch

- [ ] **Step 1: Update `walkthrough.md` with complete execution proof and embedded images**
- [ ] **Step 2: Commit all verification artifacts locally to git**
