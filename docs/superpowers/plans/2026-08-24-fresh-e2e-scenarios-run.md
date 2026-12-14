# File Ingestion Clean Reset & Comprehensive E2E Scenarios Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Perform a complete clean reset of Landing Zone and audit logs, update status taxonomy (`Unassigned` $\to$ `Ready` $\to$ `Success`), and execute 6 complete end-to-end scenarios with browser automation evidence.

**Architecture:**
1. Status resolution:
   - File without source: **`Unassigned`** (warning badge)
   - Configured source, pending first execution: **`Ready`** (cyan badge)
   - Ingestion succeeded: **`Success`** (green badge)
   - Running / Failed: **`Running`** / **`Failed`**
2. Clean reset of Landing Zone & Database state.
3. Automated Playwright/Puppeteer execution across all 6 scenarios.

---

### Task 1: Update Status Taxonomy in Frontend

**Files:**
- Modify: `frontend/src/app/dlt/files/page.tsx`
- Modify: `frontend/src/app/dlt/files/[file]/page.tsx`

- [ ] **Step 1: Update `getEffectiveStatus` to return `unassigned`, `ready`, `success`, `running`, `failed`**
- [ ] **Step 2: Update KPI Ingestion Health calculation**
- [ ] **Step 3: Update Detail Page Tab 4 to render clear badges**
- [ ] **Step 4: Build `platform-web` container and verify compilation**

---

### Task 2: Reset System State to Clean Baseline

**Files:**
- Run commands inside containers

- [ ] **Step 1: Clean files in `/opt/landing/` and reset `.import_logs.json` to `[]`**
- [ ] **Step 2: Clean `raw.sales_orders` and `raw._dlt_loads` in Postgres**

---

### Task 3: Execute Comprehensive 6 E2E Scenarios with Browser Automation

**Files:**
- Test Script: `scratch/run_all_fresh_scenarios.mjs`

- [ ] **Step 1: Scenario 1 — Clean empty landing state**
  - Capture: `fresh_s1_empty_landing.png`
- [ ] **Step 2: Scenario 2 — Upload `sales_orders_hcm.csv` & Configure Source**
  - Upload file $\to$ Verify `Unassigned` $\to$ Configure `hcm_sales_orders` $\to$ Plan & Apply $\to$ Verify `Ready`.
  - Capture: `fresh_s2_hcm_ready.png`
- [ ] **Step 3: Scenario 3 — Live Run `hcm_sales_orders`**
  - Trigger Run with downstream dbt $\to$ Verify status turns `Success`.
  - Capture: `fresh_s3_hcm_success.png`
- [ ] **Step 4: Scenario 4 — Upload `sales_orders_danang.csv`, Configure & Run**
  - Upload $\to$ Configure `dn_sales_orders` $\to$ Run $\to$ Verify both show `Success` with 0 duplicate rows.
  - Capture: `fresh_s4_both_sources_success.png`
- [ ] **Step 5: Scenario 5 — 4-Tab Detail Page Inspection**
  - Verify Data Preview, Column Mapping, Ingestion Configuration, Load History & Logs.
  - Capture: `fresh_s5_detail_4tabs.png`
- [ ] **Step 6: Scenario 6 — 3-Dots Menu & Danger Delete**
  - Upload `temp_to_delete.csv` $\to$ Open 3-dots $\to$ Danger Delete $\to$ Verify removal.
  - Capture: `fresh_s6_deleted_clean.png`

---

### Task 4: Commit & Verification Walkthrough

- [ ] **Step 1: Commit all code and test artifacts**
- [ ] **Step 2: Document walkthrough with all screenshot evidence**
