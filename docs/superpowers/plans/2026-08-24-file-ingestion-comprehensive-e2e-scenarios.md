# File Ingestion & Management Comprehensive E2E Testing Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Execute and verify 6 end-to-end scenarios covering file landing, schema inspection, plan/apply engine, live Airflow execution with downstream dbt build, 4-tab detail page, config editing, and danger delete with audit cleanup.

**Architecture:** Next.js 16 UI with shared `DataTablePreview` and `ConfirmDangerDialog`, FastAPI backend, dlt 1.30 landing zone loader, dbt 1.11 transformations, and PostgreSQL 18.

**Tech Stack:** Next.js 16, TypeScript, Tailwind CSS, FastAPI, PostgreSQL 18, dlt, Airflow 3, Puppeteer.

## Global Constraints
- No hardcoded row counts: rely strictly on dlt pipeline states and metadata.
- 100% English UI for all file import and detail pages.
- Mandatory browser automation verification and screenshot visual evidence for every scenario.
- All code and tests must pass with 0 lint/TypeScript errors.

---

### Task 1: Scenario 1 — File Upload & Ingestion Creation (End-to-End)

**Files:**
- Test script: `scratch/e2e_scenario1_upload_and_plan.mjs`
- Evidence: `scenario1_step1_upload_inspect.png`, `scenario1_step2_plan_diff.png`, `scenario1_step3_table_created.png`

**Interfaces:**
- Consumes: `apiInspectUploadLandingFile()`, `apiCreateSourcePlan()`, `apiApply()`.
- Produces: Landing file `sales_orders_danang.csv` and source `sales_danang_csv` in workspace.

- [ ] **Step 1: Write automated scenario script to upload and inspect file**
  - Create CSV content for `sales_orders_danang.csv` (order_id, customer_name, order_date, amount, region).
  - Upload to `/api/landing/inspect-upload` and assert 200 response with detected schema.

- [ ] **Step 2: Generate plan diff and apply to workspace**
  - Create source spec with `source_type: "filesystem"`, `dest_table: "sales_orders"`, `entity_code: "DN"`.
  - Submit `POST /api/plan` and `POST /api/apply`.

- [ ] **Step 3: Verify `/dlt/files` lists new file**
  - Use Puppeteer to navigate to `http://localhost:3010/dlt/files` and verify row appears with entity tag `DN`.
  - Capture screenshot `scenario1_step3_table_created.png`.

---

### Task 2: Scenario 2 — Live Ingestion Run with Downstream dbt Build

**Files:**
- Test script: `scratch/e2e_scenario2_live_run.mjs`
- Evidence: `scenario2_step1_run_modal.png`, `scenario2_step2_live_run_stream.png`, `scenario2_step3_postgres_verification.png`

**Interfaces:**
- Consumes: `apiRunSource(name, { test: false, with_dbt: true })`.
- Produces: Merged rows in `raw.sales_orders`, transformed rows in `mart.mart_sales_summary`.

- [ ] **Step 1: Trigger run from UI with downstream dbt checked**
  - Open `SourceRunConfirmModal` for `sales_danang_csv`.
  - Confirm execution with `with_dbt = true`.
  - Capture screenshot `scenario2_step1_run_modal.png`.

- [ ] **Step 2: Stream Airflow runtime execution and verify success**
  - Monitor execution until DAG run status is `success`.
  - Capture screenshot `scenario2_step2_live_run_stream.png`.

- [ ] **Step 3: Verify PostgreSQL raw & mart table contents**
  - Query PostgreSQL `dwh` database: `SELECT * FROM raw.sales_orders WHERE _legal_entity = 'DN'` and `SELECT * FROM mart.mart_sales_summary`.
  - Capture screenshot `scenario2_step3_postgres_verification.png`.

---

### Task 3: Scenario 3 — File Detail Page & 4-Tab Verification

**Files:**
- Test script: `scratch/e2e_scenario3_detail_tabs.mjs`
- Evidence: `scenario3_tab1_preview.png`, `scenario3_tab2_mapping.png`, `scenario3_tab3_config.png`, `scenario3_tab4_logs.png`

**Interfaces:**
- Consumes: `/dlt/files/sales_orders_danang.csv`.
- Produces: Full verification of Tab 1 (`DataTablePreview`), Tab 2 (`ColumnMapping`), Tab 3 (`Config`), Tab 4 (`LoadHistory`).

- [ ] **Step 1: Test Tab 1 Data Preview (DataTablePreview)**
  - Verify filter input, hover copy, column headers.
  - Capture `scenario3_tab1_preview.png`.

- [ ] **Step 2: Test Tab 2 Column Mapping**
  - Verify mapping table headers, target columns, data types.
  - Capture `scenario3_tab2_mapping.png`.

- [ ] **Step 3: Test Tab 3 Ingestion Configuration**
  - Verify dlt spec details (destination, write disposition, primary key, glob).
  - Capture `scenario3_tab3_config.png`.

- [ ] **Step 4: Test Tab 4 Load History & Logs**
  - Verify execution history list, status badges, timestamps, Airflow DAG run link.
  - Capture `scenario3_tab4_logs.png`.

---

### Task 4: Scenario 4 — Edit Configuration Flow

**Files:**
- Test script: `scratch/e2e_scenario4_edit_config.mjs`
- Evidence: `scenario4_step1_edit_modal.png`, `scenario4_step2_plan_applied.png`

**Interfaces:**
- Consumes: Modal edit button on `/dlt/files/[file]`.
- Produces: Updated spec applied without affecting unrelated sources.

- [ ] **Step 1: Open Edit Modal on Detail Page**
  - Verify modal title `Edit File Ingestion: ...` (no source type switcher).
  - Change write disposition or mapping.
  - Capture `scenario4_step1_edit_modal.png`.

- [ ] **Step 2: Review Plan Diff and Apply**
  - Submit changes and verify updated config is saved in workspace.
  - Capture `scenario4_step2_plan_applied.png`.

---

### Task 5: Scenario 5 — Danger Delete Confirmation & Audit Log Cleanup

**Files:**
- Test script: `scratch/e2e_scenario5_delete_audit.mjs`
- Evidence: `scenario5_step1_delete_modal.png`, `scenario5_step2_deleted_success.png`

**Interfaces:**
- Consumes: `apiDeleteLandingFile()`, `ConfirmDangerDialog`.
- Produces: Physical file removal + `file_import_logs.json` cleanup + UI row removal.

- [ ] **Step 1: Open Delete Confirmation from 3-dots Menu**
  - Verify `ConfirmDangerDialog` appears with exact required filename.
  - Verify Confirm button is disabled until filename is typed.
  - Capture `scenario5_step1_delete_modal.png`.

- [ ] **Step 2: Type filename and Confirm Delete**
  - Verify file deleted from disk, removed from `file_import_logs.json`, and removed from UI table.
  - Capture `scenario5_step2_deleted_success.png`.

---

### Task 6: Scenario 6 — Database Source Isolation & Modal Independence

**Files:**
- Test script: `scratch/e2e_scenario6_database_source_isolation.mjs`
- Evidence: `scenario6_step1_db_sources_hub.png`, `scenario6_step2_db_modal.png`

**Interfaces:**
- Consumes: `/dlt` (Database Sources).
- Produces: Verification that database sources page and modal remain 100% independent.

- [ ] **Step 1: Open Database Sources Hub**
  - Verify all 3 database connections (`mssql_analytics`, `mysql_analytics`, `pg_analytics`) are listed.
  - Capture `scenario6_step1_db_sources_hub.png`.

- [ ] **Step 2: Open Create Database Source Modal**
  - Verify title `Add Database Ingestion Source` and strictly SQL connection inputs (no file inputs, no source type switcher).
  - Capture `scenario6_step2_db_modal.png`.
