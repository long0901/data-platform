# Clean Wipe & Full End-to-End Rerun Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Completely wipe old platform data (PostgreSQL schemas `raw`, `staging`, `dwh`, `mart`, dlt state caches, and runs), re-seed mock databases, and execute the full end-to-end ingestion and downstream dbt transformation scenario from a pristine zero state.

**Architecture:** Execute clean database schema reset script on PostgreSQL `dwh`, re-seed mock database containers (`mysql_mock`, `mssql_mock`, `postgres_mock`), run all compiled dlt sources, execute dbt build across all layers, verify data row counts/aggregations, and capture browser automation visual evidence.

**Tech Stack:** PostgreSQL 18 (DWH), MySQL 8.0, MS SQL Server 2022, dlt 1.30, dbt 1.11, Airflow 3 Task SDK, Puppeteer.

## Global Constraints
- Target schemas: `raw`, `staging`, `dwh`, `mart` in PostgreSQL database `dwh`.
- Role permissions: `dlt_user` writes `raw`; `dbt_user` reads `raw` and writes `staging`/`dwh`/`mart`; `bi_user` reads `mart`.
- Mandatory browser automation verification with screenshots after UI interactions.
- All code and plan committed to branch `import-file-Hy`.

---

### Task 1: Complete Data Wipe & Clean Schema Reset

**Files:**
- Execution: PostgreSQL `dwh` database reset script
- DLT Cache: Clean `/home/airflow/.dlt/pipelines/*` and `/opt/platform/workspace/runs/*`

- [ ] **Step 1: Wipe all data in PostgreSQL DWH layers**
Drop and re-create schemas `raw`, `raw_staging`, `raw_smoke`, `staging`, `dwh`, `mart` with standard layer permissions.
```sql
DROP SCHEMA IF EXISTS raw CASCADE;
DROP SCHEMA IF EXISTS raw_staging CASCADE;
DROP SCHEMA IF EXISTS raw_smoke CASCADE;
DROP SCHEMA IF EXISTS staging CASCADE;
DROP SCHEMA IF EXISTS dwh CASCADE;
DROP SCHEMA IF EXISTS mart CASCADE;

CREATE SCHEMA raw;
CREATE SCHEMA raw_staging;
CREATE SCHEMA raw_smoke;
CREATE SCHEMA staging;
CREATE SCHEMA dwh;
CREATE SCHEMA mart;

GRANT USAGE ON SCHEMA raw, raw_staging, raw_smoke, staging, dwh, mart TO dlt_user, dbt_user, bi_user;
GRANT ALL ON SCHEMA raw, raw_staging, raw_smoke TO dlt_user;
GRANT ALL ON SCHEMA staging, dwh, mart TO dbt_user;
GRANT SELECT ON ALL TABLES IN SCHEMA mart TO bi_user;
GRANT SELECT ON ALL TABLES IN SCHEMA raw TO dbt_user;
ALTER DEFAULT PRIVILEGES FOR ROLE dlt_user IN SCHEMA raw GRANT SELECT ON TABLES TO dbt_user;
```

- [ ] **Step 2: Wipe dlt pipeline cache and previous run target folders**
Run: `docker compose exec -T airflow-scheduler rm -rf /home/airflow/.dlt/* /opt/platform/workspace/runs/*`

---

### Task 2: Reset & Re-seed Mock Data Sources

**Files:**
- MySQL: `mock_sources/init_scripts/mysql/01_init_analytics.sql`
- MSSQL: `mock_sources/init_scripts/mssql/01_init_analytics.sql`
- Postgres: `mock_sources/init_scripts/postgres/01_init_analytics.sql`

- [ ] **Step 1: Re-seed MySQL `analytics` database**
Execute init script inside `mysql_mock`. Verify 8 rows in `sales_orders`, 5 rows in `customers`.

- [ ] **Step 2: Re-seed MS SQL Server `analytics` database**
Execute init script inside `mssql_mock`. Verify 8 rows in `dbo.sales_orders`, 3 rows in `dbo.users`.

- [ ] **Step 3: Re-seed PostgreSQL source `dwh` database**
Execute init script inside `postgres_mock`. Verify 5 rows in `analytics_users`, 5 rows in `app_events`.

---

### Task 3: Execute Ingestions for All Sources (MySQL, MSSQL, PostgreSQL)

**Files:**
- MySQL: `/opt/platform/workspace/current/build/sources/mysql_sales_orders.py`
- MSSQL: `/opt/platform/workspace/current/build/sources/mssql_sales_orders.py`, `hcm_orders.py`
- Postgres: Ingest `analytics_users` from `pg_analytics`

- [ ] **Step 1: Run MySQL Source Ingestion**
Execute: `python /opt/platform/workspace/current/build/sources/mysql_sales_orders.py`
Verify: `SELECT count(*) FROM raw.mysql_sales_orders` returns 8.

- [ ] **Step 2: Run MSSQL Source Ingestion**
Execute: `python /opt/platform/workspace/current/build/sources/mssql_sales_orders.py`
Verify: `SELECT count(*) FROM raw.mssql_sales_orders` returns 8.

- [ ] **Step 3: Run MSSQL Multi-Source Entity Ingestion**
Execute: `python /opt/platform/workspace/current/build/sources/hcm_orders.py`
Verify: `SELECT count(*) FROM raw.sales_orders_shared WHERE _entity_code = 'HCM'` returns 8.

- [ ] **Step 4: Run PostgreSQL Source Ingestion**
Execute script loading `analytics_users`.
Verify: `SELECT count(*) FROM raw.analytics_users` returns 5.

---

### Task 4: Execute Full Downstream dbt Build Across All Layers

**Files:**
- Models: `stg_mysql_sales` (STAGING), `stg_mssql_sales` (STAGING), `fact_unified_sales` (DWH), `mart_regional_sales` (MART)

- [ ] **Step 1: Execute `dbt build` for All Downstream Models**
Run: `dbt build --select stg_mysql_sales+ stg_mssql_sales+`
Verify: All 4 models pass compile, create view/table, and pass tests without errors.

- [ ] **Step 2: Verify PostgreSQL Mart Data Aggregations**
Query: `SELECT region, order_count, total_revenue, avg_order_value FROM mart.mart_regional_sales ORDER BY total_revenue DESC;`
Expected: 3 regions (South, Central, North) computed accurately.

---

### Task 5: Browser Automation Verification & Visual Evidence

**Files:**
- Test Script: `scratch/verify_mock_sources_ui.mjs`
- Artifacts: Fresh UI screenshots of `/dlt` showing active connections, row counts, and run modals.

- [ ] **Step 1: Run Puppeteer Automation on `http://localhost:3010/dlt`**
Open `/dlt`, expand connection groups, verify live sync badges and metrics.

- [ ] **Step 2: Capture Visual Evidence Screenshots**
1. `fresh_clean_overview.png` (All 3 connections active with fresh status)
2. `fresh_expanded_sources.png` (Tables showing live rows and downstream dbt tags)
3. `fresh_mysql_run_modal.png` (Modal with clean lineage)

- [ ] **Step 3: Commit All Changes to Git**
Commit all clean rerun artifacts to branch `import-file-Hy`.
