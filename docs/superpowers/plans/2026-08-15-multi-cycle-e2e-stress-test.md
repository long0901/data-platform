# Multi-Cycle E2E Stress & Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Execute a thorough 4-cycle E2E stress test with Playwright CDP real-user simulation across full load, incremental load, 5-layer inspection, and deletion lifecycle with 16 visual screenshot checkpoints.

**Architecture:** Automated Playwright script driving real user actions (click, type, navigate) against Platform Web (`http://localhost:3010`) and Platform API (`http://localhost:8010`), coordinating with MySQL container (`source-mysql`) and PostgreSQL container (`postgres`) for exact data assertion at every step.

**Tech Stack:** Playwright CDP, MySQL 5.7, PostgreSQL 18, Airflow 3.3.0 REST API, FastAPI, Next.js 15.

## Global Constraints
- Real user simulation via Chrome DevTools Protocol (CDP) with natural keyboard typing delays and real click events.
- Capture visual screenshot proof at every single checkpoint (16 checkpoints).
- Strict database assertion: PostgreSQL `raw.stress_events_raw` row counts must match MySQL `orders_db.app_events` counts exactly at each cycle.
- Local commits after each task, no push.

---

### Task 1: Setup Multi-Cycle CDP Harness & MySQL Initial Seed
**Files:**
- Create: `scratch/cdp_multi_round_stress_test.mjs`
- Test: PostgreSQL & MySQL database CLI

- [ ] **Step 1: Seed MySQL initial dataset (55 rows) and drop old test table in PostgreSQL if exists**
- [ ] **Step 2: Initialize Playwright CDP driver structure with 16 screenshot handlers**
- [ ] **Step 3: Commit Task 1 setup**

---

### Task 2: Execute Cycle 1 (Create Source & Full Load 55 Rows)
**Files:**
- Modify: `scratch/cdp_multi_round_stress_test.mjs`
- Screenshots: `01_v1_create_modal_opened.png`, `02_v1_form_filled.png`, `03_v1_plan_diff_review.png`, `04_v1_source_created_in_hub.png`, `05_v1_test_run_terminal_running.png`, `06_v1_run_success.png`

- [ ] **Step 1: Run Cycle 1 script actions (Open modal $\rightarrow$ Fill form $\rightarrow$ Plan diff $\rightarrow$ Apply $\rightarrow$ Test Run $\rightarrow$ Wait completion)**
- [ ] **Step 2: Assert PostgreSQL `raw.stress_events_raw` has exactly 55 rows and `_dlt_loads` has status 0**
- [ ] **Step 3: Commit Cycle 1**

---

### Task 3: Execute Cycle 2 (Incremental Sync: Insert 20 New Rows)
**Files:**
- Modify: `scratch/cdp_multi_round_stress_test.mjs`
- Screenshots: `07_v2_incremental_test_run_triggered.png`, `08_v2_incremental_verified.png`

- [ ] **Step 1: Insert 20 new records (IDs 56-75) into MySQL `orders_db.app_events`**
- [ ] **Step 2: Trigger Test Run from UI and wait for execution**
- [ ] **Step 3: Assert PostgreSQL `raw.stress_events_raw` has exactly 75 rows (incremental high-water mark verified)**
- [ ] **Step 4: Commit Cycle 2**

---

### Task 4: Execute Cycle 3 (5-Layer Inspection on `/dlt/e2e_stress_mysql`)
**Files:**
- Modify: `scratch/cdp_multi_round_stress_test.mjs`
- Screenshots: `09_v3_detail_kpi_loads.png`, `10_v3_detail_schema.png`, `11_v3_detail_data_preview.png`, `12_v3_detail_code.png`

- [ ] **Step 1: Navigate to `/dlt/e2e_stress_mysql` and capture KPI + Loads tab**
- [ ] **Step 2: Click Schema tab and capture schema evolution + system column badges**
- [ ] **Step 3: Click Data tab and capture 20-row PostgreSQL data preview**
- [ ] **Step 4: Click Code tab and capture compiled Python source code**
- [ ] **Step 5: Commit Cycle 3**

---

### Task 5: Execute Cycle 4 (Edit & Safe Delete Lifecycle)
**Files:**
- Modify: `scratch/cdp_multi_round_stress_test.mjs`
- Screenshots: `13_v4_edit_modal.png`, `14_v4_delete_dialog.png`, `15_v4_cleanup_verified.png`

- [ ] **Step 1: Click "Sửa", inspect edit modal state**
- [ ] **Step 2: Click "Xóa", open ConfirmDangerDialog and type source name**
- [ ] **Step 3: Confirm delete, verify source removed from Hub and DAGs while PostgreSQL `raw.stress_events_raw` remains intact (75 rows)**
- [ ] **Step 4: Commit Cycle 4**

---

### Task 6: Compile Walkthrough & Visual Proof Carousel
**Files:**
- Modify: `walkthrough.md`

- [ ] **Step 1: Embed all 15+ screenshots into structured markdown carousel and verification tables**
- [ ] **Step 2: Review all gates and report results to user**
