# End-to-End Scenario: dlt Ingest & Downstream dbt Build Verification Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Execute and visually prove the complete end-to-end scenario where running a dlt source with `with_dbt=true` ingests raw data and automatically triggers downstream dbt models (`raw` $\to$ `staging` $\to$ `dwh` $\to$ `mart`), followed by proving `with_dbt=false` (Ingest Raw Only) updates raw data while cleanly skipping downstream transformations.

**Architecture:**
- **Source Database**: MySQL `analytics.sales_orders` (5 initial orders).
- **PostgreSQL DWH Layers**:
  - `raw.mysql_sales_orders` (Ingested by dlt)
  - `staging.stg_mysql_sales` (Transformed by dbt)
  - `dwh.fact_unified_sales` (Joined/Unified by dbt)
  - `mart.mart_regional_sales` (Aggregated by dbt)
- **Airflow Orchestrator**: `adhoc_ingest` DAG (`dlt_ingest >> dbt_transform`).
- **Control Plane**: Ingestion Hub Modal with real-time browser execution and visual proof.

## Global Constraints
- **Manifest-Driven Execution**: Downstream selection must strictly use dbt selector `source:raw.<dest_table>+`.
- **Database Integrity**: PostgreSQL queries must verify row counts and layer transformations at each step.
- **MANDATORY BROWSER PROOFS**: Every stage must produce crisp screenshot evidence.

---

### Task 1: Environment Baseline Reset & Seeding
**Files:**
- Create: `scratch/seed_dbt_scenario_data.py`

- [ ] **Step 1: Write seed and reset script**
  1. Reset MySQL `analytics.sales_orders` with 5 seed rows.
  2. Clean PostgreSQL schemas `raw.mysql_sales_orders`, `staging.stg_mysql_sales`, `dwh.fact_unified_sales`, `mart.mart_regional_sales`.
  3. Clear dlt local pipeline cache.
- [ ] **Step 2: Execute reset and verify baseline counts**

---

### Task 2: Scenario Run 1 — Full Ingestion + Downstream dbt Build (`with_dbt=true`)
**Files:**
- Create: `scratch/test_scenario_dbt_e2e_proof.mjs`

- [ ] **Step 1: Trigger Run 1 from Ingestion Hub Modal**
  1. Open Ingestion Hub `/dlt`.
  2. Click "Run" on `mysql_sales_orders`.
  3. Verify `SourceRunConfirmModal` shows downstream models (`stg_mysql_sales` $\to$ `fact_unified_sales` $\to$ `mart_regional_sales`).
  4. Ensure `with_dbt` is checked $\to$ Click `[▶ Run Ingestion & Build]`.
- [ ] **Step 2: Wait for Airflow `adhoc_ingest` execution and verify tasks**
  - Verify Task 1 `dlt_ingest`: Success.
  - Verify Task 2 `dbt_transform`: Success (`dbt build --select source:raw.mysql_sales_orders+`).
- [ ] **Step 3: Query and verify data in all 4 PostgreSQL layers**
  - `raw.mysql_sales_orders`: 5 rows.
  - `staging.stg_mysql_sales`: 5 rows.
  - `dwh.fact_unified_sales`: 5 rows.
  - `mart.mart_regional_sales`: Aggregated revenue/orders calculated.
- [ ] **Step 4: Capture browser screenshots (Modal, Live Run Logs, Postgres Explorer / Mart data)**

---

### Task 3: Scenario Run 2 — Ingest Raw Only Mode (`with_dbt=false`)
**Files:**
- Modify: `scratch/test_scenario_dbt_e2e_proof.mjs`

- [ ] **Step 1: Insert 2 new rows into MySQL `analytics.sales_orders` (total 7 rows)**
- [ ] **Step 2: Trigger Run 2 from Ingestion Hub Modal with `with_dbt=false`**
  1. Open modal for `mysql_sales_orders`.
  2. Uncheck `Run downstream dbt models` $\to$ Click `[▶ Ingest Raw Only]`.
- [ ] **Step 3: Verify Airflow task states and PostgreSQL data**
  - Task 1 `dlt_ingest`: Success.
  - Task 2 `dbt_transform`: Skipped / Not executed.
  - `raw.mysql_sales_orders`: Incremented to 7 rows.
  - `staging.stg_mysql_sales` & `mart.mart_regional_sales`: Still at 5 rows (Proving dbt transform was cleanly bypassed).
- [ ] **Step 4: Capture browser screenshots (Modal Ingest Only, Live Run with Skipped transform, Postgres Explorer)**

---

### Task 4: Documentation & Final Verification
**Files:**
- Update: `walkthrough.md`
- Git commit on `dev` branch.

- [ ] **Step 1: Update `walkthrough.md` with scenario execution tables and embedded proof screenshots**
- [ ] **Step 2: Commit all changes locally to git**
