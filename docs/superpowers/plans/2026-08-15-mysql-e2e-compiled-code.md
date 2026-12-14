# Implementation Plan: MySQL Ingestion End-to-End & Compiled Python Code Viewer

**Branch / Context**: `main` — Phase 1 Declarative Ingestion  
**Design Spec**: `docs/superpowers/specs/2026-08-15-mysql-e2e-compiled-code-design.md`  

---

## Tasks Overview

- [ ] **Task 1**: Add `mysql-dev` service to `docker-compose.yml`, create `backend/mysql-dev/init/01_seed.sql` with 50 seed rows, and configure `platform-connections.env`.
- [ ] **Task 2**: Update source spec `sources/app_events_mysql.yaml` with `table: app_events` and apply bundle to recompile.
- [ ] **Task 3**: Implement `GET /api/workspace/sources/{name}/compiled` in `backend/platform/app/api.py` & add unit test in `test_api.py`.
- [ ] **Task 4**: Add `apiGetCompiledSource(name)` in `frontend/src/lib/api.ts` and add `Spec YAML | Python (compiled)` tab viewer in `frontend/src/app/dlt/page.tsx`.
- [ ] **Task 5**: Rebuild containers, start `mysql-dev`, and execute full-load Run 1 via Airflow (verifying 50 rows in `raw.app_events_mysql`).
- [ ] **Task 6**: Perform incremental mutation in MySQL (+5 rows, 1 update), execute Run 2, verify 55 rows and updated high-water mark, and capture CDP visual evidence.

---

## Detailed Task Breakdown

### Task 1: MySQL Dev Infrastructure & Seed Data
- Edit `docker-compose.yml`: add `mysql-dev` service with `profile: dev-sources`, port `13306:3306` (or internal on `airflow-net`).
- Create `backend/mysql-dev/init/01_seed.sql`: schema `orders_db`, table `app_events` (event_id, event_name, amount, occurred_at) + 50 initial rows.
- Ensure `platform-connections.env` contains:
  `PLATFORM_CONN_MYSQL_ORDERS=mysql+pymysql://dlt:dlt@mysql-dev:3306/orders_db`
- Ensure `platform-connections.env.example` documents this.

### Task 2: Source Spec Semantic Alignment & Recompile
- Update `sources/app_events_mysql.yaml` in the bundle:
  - `table: app_events`
  - `dest_table: app_events_mysql`
- Trigger plan & apply via workspace store to regenerate `build/sources/sales/app_events_mysql.py`.

### Task 3: Backend Compiled Code API
- In `backend/platform/app/api.py`:
  - Implement `GET /api/workspace/sources/{name}/compiled`.
  - Validate source existence, read physical `.py` file, return JSON payload.
- In `backend/platform/tests/test_api.py`:
  - Add test for `GET /api/workspace/sources/{name}/compiled` with mocked store.

### Task 4: Frontend Code Viewer Sub-tabs
- In `frontend/src/lib/api.ts`:
  - Define `CompiledSourceResponse` and `apiGetCompiledSource(name: string)`.
- In `frontend/src/app/dlt/page.tsx`:
  - Inside the expanded source runtime details card:
  - Add tabs: `Spec YAML` vs `Python (compiled)`.
  - Lazy load compiled Python on tab switch, provide Copy button, and syntax highlight.

### Task 5: Live Test Run 1 (Initial Load)
- Start `mysql-dev`: `docker compose --profile dev-sources up -d mysql-dev`.
- Rebuild `platform-api` & `platform-web`.
- Trigger DAG `daily_elt_sales` via Airflow REST API.
- Query Postgres `raw.app_events_mysql`: verify 50 rows + `_dlt_load_id`.

### Task 6: Incremental Test Run 2 & CDP Verification
- Insert 5 new records into `mysql-dev.orders_db.app_events` and update 1 row.
- Trigger DAG `daily_elt_sales` second time.
- Verify Postgres `raw.app_events_mysql` has exactly 55 rows and correct updated values.
- Verify UI StatCards and cursor advance.
- Run Playwright CDP script to capture visual evidence.
