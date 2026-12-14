# Mock Sources End-to-End Testing Scenarios Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Execute and verify 6 comprehensive end-to-end ingestion and transformation test scenarios across all 3 mock database sources (MySQL, MS SQL Server, PostgreSQL) to guarantee production readiness.

**Architecture:** Utilize the isolated `mock_sources` containers on network `archetype-dp_airflow-net`, execute real `dlt` ingestion pipelines via Airflow task runtime, verify row counts/schemas in PostgreSQL `raw` layer, execute downstream `dbt build`, and capture UI evidence via browser automation.

**Tech Stack:** Docker Compose, MySQL 8.0, MS SQL Server 2022, PostgreSQL 16/18, dlt 1.30, dbt 1.11, Airflow 3 Task SDK, Puppeteer / Browser Automation.

## Global Constraints
- All database credentials must come strictly from `platform-connections.env` (Secret-by-Reference).
- Ingestion must target schemas `raw` (production) or `raw_smoke` (test run).
- Mandatory UI verification with screenshots after web interactions.
- Git commits on branch `import-file-Hy`.

---

### Task 1: MySQL Ingestion E2E Scenario (`mysql_analytics` $\to$ `raw.mysql_sales_orders`)

**Files:**
- Test script: `scratch/test_scenario1_mysql.py`
- Verify DB: PostgreSQL `raw.mysql_sales_orders`

- [ ] **Step 1: Write MySQL Ingestion Execution Script**
```python
import os, dlt
from dlt.sources.sql_database import sql_database

def run_mysql_ingest():
    conn_url = os.environ['PLATFORM_CONN_MYSQL_ANALYTICS']
    source = sql_database(
        credentials=conn_url,
        table_names=['sales_orders'],
        schema='analytics'
    )
    pipeline = dlt.pipeline(
        pipeline_name='test_mysql_pipeline',
        destination='postgres',
        dataset_name='raw'
    )
    info = pipeline.run(source.with_resources('sales_orders'), write_disposition='merge', primary_key='order_id')
    return info
```

- [ ] **Step 2: Execute Ingestion via Airflow Scheduler Runtime**
Run: `docker compose exec -T airflow-scheduler python /opt/platform/scratch/test_scenario1_mysql.py`
Expected: Status SUCCESS, 8 rows loaded.

- [ ] **Step 3: Verify PostgreSQL RAW Schema and Row Count**
Run: `docker compose exec -T postgres psql -U postgres -d dwh -c "SELECT order_id, customer_name, amount, status, branch_id FROM raw.sales_orders LIMIT 5;"`
Expected: 8 rows returned matching MySQL sample data.

---

### Task 2: MS SQL Server Ingestion E2E Scenario (`mssql_analytics` $\to$ `raw.mssql_sales_orders`)

**Files:**
- Test script: `scratch/test_scenario2_mssql.py`
- Verify DB: PostgreSQL `raw.mssql_sales_orders`

- [ ] **Step 1: Write MSSQL Ingestion Execution Script**
```python
import os, dlt
from dlt.sources.sql_database import sql_database

def run_mssql_ingest():
    conn_url = os.environ['PLATFORM_CONN_MSSQL_ANALYTICS']
    source = sql_database(
        credentials=conn_url,
        table_names=['sales_orders'],
        schema='dbo'
    )
    pipeline = dlt.pipeline(
        pipeline_name='test_mssql_pipeline',
        destination='postgres',
        dataset_name='raw'
    )
    info = pipeline.run(source.with_resources('sales_orders'), write_disposition='merge', primary_key='order_id')
    return info
```

- [ ] **Step 2: Execute Ingestion via Airflow Scheduler Runtime**
Run: `docker compose exec -T airflow-scheduler python /opt/platform/scratch/test_scenario2_mssql.py`
Expected: Status SUCCESS, 8 rows loaded.

- [ ] **Step 3: Verify PostgreSQL RAW Schema and Row Count**
Run: `docker compose exec -T postgres psql -U postgres -d dwh -c "SELECT order_id, customer_name, amount, region FROM raw.sales_orders LIMIT 5;"`
Expected: 8 rows returned from MSSQL source.

---

### Task 3: PostgreSQL Source Ingestion E2E Scenario (`pg_analytics` $\to$ `raw.analytics_users`)

**Files:**
- Test script: `scratch/test_scenario3_postgres.py`
- Verify DB: PostgreSQL `raw.analytics_users`

- [ ] **Step 1: Write Postgres-to-Postgres Ingestion Execution Script**
```python
import os, dlt
from dlt.sources.sql_database import sql_database

def run_pg_ingest():
    conn_url = os.environ['PLATFORM_CONN_PG_ANALYTICS']
    source = sql_database(
        credentials=conn_url,
        table_names=['analytics_users', 'app_events'],
        schema='public'
    )
    pipeline = dlt.pipeline(
        pipeline_name='test_pg_pipeline',
        destination='postgres',
        dataset_name='raw'
    )
    info = pipeline.run(source, write_disposition='replace')
    return info
```

- [ ] **Step 2: Execute Ingestion via Airflow Scheduler Runtime**
Run: `docker compose exec -T airflow-scheduler python /opt/platform/scratch/test_scenario3_postgres.py`
Expected: Status SUCCESS, 5 users + 5 events loaded.

- [ ] **Step 3: Verify PostgreSQL RAW Schema and Row Count**
Run: `docker compose exec -T postgres psql -U postgres -d dwh -c "SELECT id, username, email, role FROM raw.analytics_users;"`
Expected: 5 rows returned matching postgres_mock sample data.

---

### Task 4: Incremental & Entity Tagging Ingestion Verification

**Files:**
- Test script: `scratch/test_scenario4_entity.py`
- Verify DB: PostgreSQL `raw.sales_orders`

- [ ] **Step 1: Write Entity Tagging & Incremental Ingestion Test**
Ingest `hcm_orders` with Entity Code `HCM` and `branch_id` tagging.
Verify `_entity_code` column is populated and composite PK `(order_id, _entity_code)` deduplicates correctly.

- [ ] **Step 2: Verify PostgreSQL Data Integrity**
Run: `docker compose exec -T postgres psql -U postgres -d dwh -c "SELECT order_id, customer_name, amount, _entity_code FROM raw.sales_orders WHERE _entity_code = 'HCM';"`
Expected: 3 HCM records correctly tagged.

---

### Task 5: End-to-End Downstream Transformation (`dlt` $\to$ `dbt build`)

**Files:**
- Test execution: `dbt build` on downstream models
- Verify DB: PostgreSQL `staging`, `dwh`, `mart`

- [ ] **Step 1: Trigger dbt Build on Ingested Sources**
Run: `docker compose exec -T airflow-scheduler dbt build --select source:raw.sales_orders+ --profiles-dir /opt/dbt`
Expected: `stg_sales`, `fact_unified_sales`, `mart_regional_sales` compile, build, and pass all data tests.

- [ ] **Step 2: Verify Mart Output in PostgreSQL**
Run: `docker compose exec -T postgres psql -U postgres -d dwh -c "SELECT * FROM mart.mart_regional_sales LIMIT 10;"`
Expected: Aggregated reporting metrics successfully calculated from mock source data.

---

### Task 6: Web UI Live Verification & Visual Evidence Gate

**Files:**
- Test script: `scratch/verify_mock_sources_ui.mjs`
- Artifacts: Screenshots of `/dlt` showing active connections, healthy statuses, and Run modals.

- [ ] **Step 1: Run Automated Browser Verification on `http://localhost:3010/dlt`**
Navigate to `/dlt`, expand all 3 connection groups (`mysql_analytics`, `mssql_analytics`, `pg_analytics`), verify badges and counts.

- [ ] **Step 2: Capture Visual Evidence Screenshots**
Capture:
1. `e2e_mock_sources_overview.png` (Overview with 3 active connections)
2. `e2e_mysql_expanded.png` (MySQL sources with live row counts)
3. `e2e_mssql_expanded.png` (MSSQL sources with live row counts)
4. `e2e_pg_expanded.png` (PostgreSQL sources with live row counts)

- [ ] **Step 3: Update Walkthrough & Commit to Git**
Commit all scenario artifacts to local Git branch `import-file-Hy`.
