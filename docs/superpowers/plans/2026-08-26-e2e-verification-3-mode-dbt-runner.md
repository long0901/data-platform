# E2E Verification Plan for 3-Mode dbt Runner (Only, All, Custom)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Execute, verify, and document real live executions of all 3 dbt execution modes (`This Model Only`, `All Project Models`, `Custom Selection`) across both `Build` and `Run Tests` through the web interface, Airflow task runner, and PostgreSQL warehouse.

**Architecture:** Automated test harness using Puppeteer to simulate real user interactions on `http://localhost:3010/dbt`, triggering the `adhoc_dbt` Airflow DAG via backend API, streaming live logs through `RunTerminal`, and validating table contents in PostgreSQL schemas `staging`, `dwh`, `mart`.

**Tech Stack:** Next.js 16, FastAPI, Airflow 3 (LocalExecutor), dbt 1.11, PostgreSQL 18, Puppeteer.

## Global Constraints
- All dbt tasks run in `airflow-scheduler` container using DAG `adhoc_dbt`.
- Response in Vietnamese, commit locally without pushing.
- Capture visual evidence (screenshots) of real execution terminals for all scenarios.

---

### Task 1: Single Model Execution (Scenario S1: Build & Scenario S2: Test)

**Files:**
- Test: `scripts/test_scenarios_single_mode.js`

**Interfaces:**
- Consumes: `POST /api/models/{name}/run` with `{ mode: "only" }`
- Produces: Airflow DAG run for single model, updated table `mart.mart_regional_sales`

- [ ] **Step 1: Write Puppeteer script for Scenario S1 (Single Build) and S2 (Single Test)**
- [ ] **Step 2: Run script and verify real execution**
- [ ] **Step 3: Capture screenshot of live RunTerminal and success state**
- [ ] **Step 4: Query PostgreSQL to verify `mart.mart_regional_sales` rows**

---

### Task 2: All Project Models Execution (Scenario S3: Build & Scenario S4: Test)

**Files:**
- Test: `scripts/test_scenarios_all_mode.js`

**Interfaces:**
- Consumes: `POST /api/models/{name}/run` with `{ mode: "all" }`
- Produces: Full workspace dbt build/test across all 4 models (`stg_mssql_sales`, `stg_mysql_sales`, `fact_unified_sales`, `mart_regional_sales`)

- [ ] **Step 1: Write Puppeteer script for Scenario S3 (All Models Build) and S4 (All Models Test)**
- [ ] **Step 2: Run script and verify DAG `adhoc_dbt` executes `dbt build` / `dbt test` without `--select`**
- [ ] **Step 3: Capture screenshot of multi-model terminal log**
- [ ] **Step 4: Verify all layer tables in Postgres (`staging`, `dwh`, `mart`)**

---

### Task 3: Custom Mode Execution (Scenario S5: Visual Checklist, S6: Upstream Helper, S7: Selector Syntax)

**Files:**
- Test: `scripts/test_scenarios_custom_mode.js`

**Interfaces:**
- Consumes: `POST /api/models/{name}/run` with `{ mode: "custom", models: [...] }` or `{ mode: "custom", select_expr: "..." }`
- Produces: Targeted model build/test runs

- [ ] **Step 1: Write Puppeteer script for S5 (Checklist `fact_unified_sales` + `stg_mysql_sales`), S6 (`+ Upstream` helper), and S7 (`+mart_regional_sales` syntax)**
- [ ] **Step 2: Run script and verify dbt CLI args received**
- [ ] **Step 3: Capture screenshot of Custom Run Terminal and selector execution**

---

### Task 4: Documentation, Visual Evidence Walkthrough & Local Commit

**Files:**
- Modify: `walkthrough.md`

- [ ] **Step 1: Aggregate all execution logs and screenshots into `walkthrough.md`**
- [ ] **Step 2: Verify git status clean and commit locally**
