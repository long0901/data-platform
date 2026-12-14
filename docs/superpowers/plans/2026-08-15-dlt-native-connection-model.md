# dlt Native Postgres & Connection-Model Ingestion Hub (Zero Mock) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade dlt to 1.30.0 with native Postgres pipeline support, fix critical multi-entity incremental state collision bug, implement a unified 3-layer runtime status endpoint (`GET /api/ingestion/status`), and revamp the Frontend Ingestion Hub (`/dlt`) into a true connection-first, zero-mock interface.

**Architecture:** 
- Worker runtime compiles dlt pipelines with isolated resource naming (`.with_name(f"{table}__{code}")`) and incremental file streaming (`dlt.sources.filesystem` + `modification_date`).
- FastAPI control plane introduces `app/ingestion_status.py` querying Airflow REST API, Postgres `raw._dlt_loads` + `raw._dlt_pipeline_state`, and catalog stats into a single source of truth.
- Next.js frontend groups sources by Connection, displaying live execution badges, actual raw table row counts, high-water marks, and dynamic connection selection from the registry.

**Tech Stack:** `dlt 1.30.0`, `PostgreSQL 18`, `Airflow 3.3.0 REST API v2`, `FastAPI`, `Next.js 14`, `Tailwind CSS`, `Playwright CDP`.

## Global Constraints

- **Single Docker Compose Stack**: All services run in the established Compose topology; no external Lakehouse / MinIO / Spark / Polars.
- **Airflow CeleryExecutor**: Heavy data jobs execute solely on `airflow-worker`; control plane does not run data pipelines.
- **Postgres Roles**: `dlt_user` writes to `raw`; `dbt_user` reads `raw` and queries `raw._dlt_loads` / `raw._dlt_pipeline_state`; `bi_user` reads `mart`.
- **Zero Mock Policy**: Remove all fake constants (`DEFAULT_NAVISION_ENTITIES`, fake `15` counts, fallback `dbo.` prefixes). Missing data must show `—` or `Chưa chạy`.

---

## Task 1: Runtime dlt Upgrade & Multi-Entity State Isolation (A1 + A2)

**Files:**
- Modify: `backend/dlt/requirements.txt`
- Modify: `Dockerfile`
- Modify: `docker-compose.yml`
- Modify: `backend/platform/app/compiler/dlt_compiler.py:36-84`
- Test: `backend/platform/tests/test_dlt_compiler_3tier.py`

**Interfaces:**
- Produces: Compiled multi-entity dlt source code where each entity has `sql_table(...).with_name(f"{table}__{code}")` and `.apply_hints(table_name=dest_table, ...)`.

- [ ] **Step 1: Write failing test in `test_dlt_compiler_3tier.py` for multi-entity resource naming**
- [ ] **Step 2: Run pytest to verify failure**
- [ ] **Step 3: Update `_compile_sql` in `backend/platform/app/compiler/dlt_compiler.py`**
- [ ] **Step 4: Update `requirements.txt`, `Dockerfile`, and `docker-compose.yml`**
- [ ] **Step 5: Run pytest to verify pass and commit**

---

## Task 2: Workspace CRUD Root DAG Sync Bugfix (B5)

**Files:**
- Modify: `backend/platform/app/bundle/workspace_edit.py`
- Test: `backend/platform/tests/test_workspace_edit_api.py`

**Interfaces:**
- Produces: Helper `_iter_dag_entries(entries)` handling both root `dag.yaml` and `pipelines/*/dag.yaml` for upsert and delete operations.

- [ ] **Step 1: Write failing test in `test_workspace_edit_api.py` for deleting source from root `dag.yaml`**
- [ ] **Step 2: Run pytest to verify failure**
- [ ] **Step 3: Implement `_iter_dag_entries` and refactor `upsert_source_to_bundle` / `delete_source_from_bundle`**
- [ ] **Step 4: Run pytest to verify pass and commit**

---

## Task 3: Backend Runtime Status Service (B1 - B4)

**Files:**
- Modify: `backend/platform/app/airflow_client.py`
- Create: `backend/platform/app/ingestion_status.py`
- Modify: `backend/platform/app/api.py`
- Modify: `backend/platform/app/landing.py`
- Test: `backend/platform/tests/test_ingestion_status.py`

**Interfaces:**
- Produces: `GET /api/ingestion/status` returning `{ sources: [{ name, connection, pipeline, task_state, last_run, last_load: { load_id, inserted_at, status }, incremental_cursor, raw_table: { exists, row_count }, dag: { is_paused } }] }`.

- [ ] **Step 1: Add Airflow client methods `list_dag_runs`, `list_task_instances`, `get_dag_info`**
- [ ] **Step 2: Implement `app/ingestion_status.py` with Postgres metadata join and resilient error handling**
- [ ] **Step 3: Register `GET /api/ingestion/status` in `app/api.py` and update `landing.py` `matched_source` calculation**
- [ ] **Step 4: Write unit test suite `test_ingestion_status.py` with mock Airflow & PG pool**
- [ ] **Step 5: Run pytest to verify all tests pass and commit**

---

## Task 4: Frontend Connection-Model Ingestion Hub & Zero Mock (C)

**Files:**
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`

**Interfaces:**
- Consumes: `GET /api/ingestion/status`, `GET /api/workspace/sources`, `GET /api/connections`.
- Produces: Connection-grouped Ingestion Hub with live badges, actual row counts, high-water marks, and dynamic connection registry selection.

- [ ] **Step 1: Update `frontend/src/lib/api.ts` with Ingestion Status types and fetcher**
- [ ] **Step 2: Refactor `SourceFormModal.tsx` to load connection options from `GET /api/connections`**
- [ ] **Step 3: Refactor `frontend/src/app/dlt/page.tsx` into Connection Accordion Groups with live status badges**
- [ ] **Step 4: Remove all hardcoded constants, mock chips, and dummy fallback specs**
- [ ] **Step 5: Run `npm run typecheck` and `npm run lint` to verify 0 errors and commit**

---

## Task 5: Filesystem Compiler Modernization & Configuration Docs (A3 + A4)

**Files:**
- Modify: `backend/platform/app/compiler/dlt_compiler.py:125-191`
- Modify: `platform-connections.env.example`
- Modify: `docs/CONFIG.md`
- Test: `backend/platform/tests/test_dlt_compiler_3tier.py`

**Interfaces:**
- Produces: Modernized filesystem compiler using `dlt.sources.filesystem` and `dlt.sources.incremental("modification_date")`.

- [ ] **Step 1: Write golden test for filesystem compiler incremental template**
- [ ] **Step 2: Implement `_compile_filesystem` in `dlt_compiler.py`**
- [ ] **Step 3: Update `platform-connections.env.example` and `docs/CONFIG.md`**
- [ ] **Step 4: Run pytest to verify pass and commit**

---

## Task 6: Integration, Container Rebuild & CDP E2E Verification (D)

**Files:**
- Create/Modify: `scratch/cdp_connection_hub_test.mjs`

- [ ] **Step 1: Rebuild all Docker containers (`platform-api`, `platform-web`, `airflow-worker`)**
- [ ] **Step 2: Run complete pytest suite (all tests passing)**
- [ ] **Step 3: Execute Playwright CDP simulation to test Connection-grouped UI, source creation, Test Run, and live row counts**
- [ ] **Step 4: Capture screenshots and update `walkthrough.md`**
