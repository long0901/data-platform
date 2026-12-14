# Dedicated Source Detail Page (`/dlt/[source]`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a dedicated Ingestion Source detail page (`/dlt/[source]`) exposing the 5 layers produced by dlt and Airflow (`raw` table, `_dlt_loads`, `_dlt_version`, `_dlt_pipeline_state`, Airflow task runs) and streamline the `/dlt` list page.

**Architecture:** A single aggregate backend endpoint `GET /api/ingestion/sources/{name}/detail` gathers workspace spec, PostgreSQL metadata & dlt tables, and Airflow task instances in one round-trip. The frontend client component `/dlt/[source]/page.tsx` displays KPI cards and 5 specialized tabs (Lịch sử nạp, Schema, Dữ liệu, Code, Files) using existing UI kit primitives.

**Tech Stack:** FastAPI, PostgreSQL 18 (psycopg), Next.js 16 (App Router), Tailwind CSS, Lucide React, Playwright CDP.

## Global Constraints

- **Language & Conventions**: Response in Vietnamese, code symbols in English (snake_case in backend, camelCase in frontend).
- **Zero Mock**: Real PostgreSQL queries against `dwh` database (`raw.<dest>`, `raw._dlt_loads`, `raw._dlt_version`, `raw._dlt_pipeline_state`), real Airflow task instance query.
- **Graceful Empty State**: If raw table does not exist yet, return `loads: []`, `total_rows: 0`, `schema.columns: []` without throwing 500.
- **Local Commits Only**: Commit locally after each task. Do not push.

---

### Task 1: Backend Aggregate Source Detail Logic & Unit Tests

**Files:**
- Modify: `backend/platform/app/ingestion_status.py`
- Modify: `backend/platform/tests/test_ingestion_status.py`

**Interfaces:**
- Produces: `get_source_detail(name: str) -> dict[str, Any] | None`

- [ ] **Step 1: Write failing test in `test_ingestion_status.py`**

```python
def test_get_source_detail_found(monkeypatch):
    from app.ingestion_status import get_source_detail
    # Mock workspace docs, pg queries, and airflow client
    ...
```

- [ ] **Step 2: Run test to verify it fails**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_ingestion_status.py -k test_get_source_detail`
Expected: FAIL with `ImportError: cannot import name 'get_source_detail'` or `AttributeError`

- [ ] **Step 3: Implement `get_source_detail` in `backend/platform/app/ingestion_status.py`**

Implement `get_source_detail(name: str)`:
1. Lookup source by name in `store.get_workspace_docs()`. If missing, return `None`.
2. Connect to Postgres via `get_pg_connection()` and query:
   - `SELECT pg_size_pretty(pg_total_relation_size(%s))`
   - `information_schema.columns`
   - `SELECT _dlt_load_id, count(*) FROM raw.<dest> GROUP BY 1`
   - `SELECT load_id, schema_name, status, inserted_at FROM raw._dlt_loads WHERE schema_name = %s ORDER BY inserted_at DESC LIMIT 20`
   - `SELECT version, schema_name, inserted_at FROM raw._dlt_version WHERE schema_name = %s ORDER BY version DESC`
   - If filesystem source: `SELECT _file_name, count(*) FROM raw.<dest> GROUP BY 1`
3. Decode cursor via `_extract_cursor_value(pipeline, dest_table)`
4. Retrieve Airflow run and task instance info via `airflow_client.list_dag_runs` and `airflow_client.list_task_instances`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_ingestion_status.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/ingestion_status.py backend/platform/tests/test_ingestion_status.py
git commit -m "feat(backend): add get_source_detail query logic for dlt 5-tier inspection"
```

---

### Task 2: Backend Detail Endpoint & API Route Tests

**Files:**
- Modify: `backend/platform/app/api.py`
- Modify: `backend/platform/tests/test_api.py`

**Interfaces:**
- Consumes: `get_source_detail(name: str)`
- Produces: `GET /api/ingestion/sources/{name}/detail` returning 200 with detail object or 404 if source not found.

- [ ] **Step 1: Write failing test in `test_api.py`**

```python
def test_source_detail_endpoint(client, monkeypatch):
    # Test valid source returns 200, unknown source returns 404
```

- [ ] **Step 2: Run test to verify it fails**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_api.py -k test_source_detail_endpoint`
Expected: FAIL with 404 Not Found (route missing)

- [ ] **Step 3: Add route in `backend/platform/app/api.py`**

```python
@router.get("/ingestion/sources/{name}/detail")
def source_detail_endpoint(name: str):
    res = get_source_detail(name)
    if res is None:
        raise HTTPException(status_code=404, detail=f"Source '{name}' không tồn tại trong Workspace")
    return res
```

- [ ] **Step 4: Run pytest across entire backend suite**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests`
Expected: 175+ passed

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/api.py backend/platform/tests/test_api.py
git commit -m "feat(api): expose GET /api/ingestion/sources/{name}/detail endpoint"
```

---

### Task 3: Frontend API Client & TypeScript Types

**Files:**
- Modify: `frontend/src/lib/api.ts`

**Interfaces:**
- Produces:
  - `export interface SourceDetailResponse { ... }`
  - `export async function apiGetSourceDetail(name: string): Promise<SourceDetailResponse>`

- [ ] **Step 1: Add TypeScript interfaces and API function in `frontend/src/lib/api.ts`**

Add interfaces for `SourceDetailResponse`, `SourceLoadItem`, `SourceRunItem`, `SourceColumnItem`, `SourceVersionItem`, `SourceFileItem`, and `apiGetSourceDetail(name: string)`.

- [ ] **Step 2: Verify TypeScript compilation**

Run: `cd frontend && npm run typecheck`
Expected: Exit code 0

- [ ] **Step 3: Commit**

```bash
git add frontend/src/lib/api.ts
git commit -m "feat(frontend): add apiGetSourceDetail client and TypeScript types"
```

---

### Task 4: Dedicated Source Detail Page `/dlt/[source]`

**Files:**
- Create: `frontend/src/app/dlt/[source]/page.tsx`

**Interfaces:**
- Consumes: `apiGetSourceDetail`, `apiGetCompiledSource`, `apiGetPostgresDataPreview`, `apiTriggerTestRun`, `apiDeleteSourcePlan`, `apiApply`
- Renders: Dedicated detail page with header, 4 StatCards, and 5 Tabs (`Lịch sử nạp`, `Schema`, `Dữ liệu`, `Code`, `Files`).

- [ ] **Step 1: Implement `frontend/src/app/dlt/[source]/page.tsx`**

Implement page component using PageContainer, PageHeader, StatCard, SectionTableCard, StatusBadge, RunTerminal, and SourceFormModal:
1. Breadcrumbs: `dlt Sources / [name]`
2. Header actions: `Test Run`, `Sửa`, `Xóa`
3. KPI strip: 4 StatCards (Airflow Status, Total RAW Rows, Last Load Rows, Incremental Cursor)
4. Tabs:
   - `Lịch sử nạp`: Loads table + clickable Airflow Run with inline RunTerminal.
   - `Schema`: Columns table (with system badges) + Schema Evolution timeline.
   - `Dữ liệu`: 20-row data preview + "Mở trong Postgres" button.
   - `Code`: Dual view `Spec YAML` vs `Python (compiled)` with Copy button and escape hatch tip.
   - `Files`: File breakdown table (for filesystem sources).

- [ ] **Step 2: Typecheck & lint**

Run: `cd frontend && npm run typecheck && npm run lint`
Expected: Exit code 0, 0 errors

- [ ] **Step 3: Commit**

```bash
git add frontend/src/app/dlt/[source]/page.tsx
git commit -m "feat(ui): implement dedicated source detail page /dlt/[source]"
```

---

### Task 5: Streamline Ingestion Hub List Page `/dlt`

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`

**Interfaces:**
- Modifies: Replaces accordion expansion with direct `<Link href={`/dlt/${src.name}`}>` on "Chi tiết" button while keeping "Test Run" button on the list row.

- [ ] **Step 1: Simplify table rows in `frontend/src/app/dlt/page.tsx`**

Remove inner expanded panel from list table rows. Update action buttons to have `<Link href={`/dlt/${src.name}`}>Chi tiết</Link>` and `Test Run`.

- [ ] **Step 2: Typecheck & lint**

Run: `cd frontend && npm run typecheck && npm run lint`
Expected: Exit code 0, 0 errors

- [ ] **Step 3: Commit**

```bash
git add frontend/src/app/dlt/page.tsx
git commit -m "refactor(ui): streamline Ingestion Hub list page with direct navigation to /dlt/[source]"
```

---

### Task 6: Rebuild Platform Web & Live Real-User CDP Verification

**Files:**
- Test: `scratch/cdp_source_detail_journey.mjs`

- [ ] **Step 1: Rebuild and restart `platform-api` and `platform-web` containers**

Run: `docker compose up -d --build --no-deps platform-api platform-web`

- [ ] **Step 2: Write and execute Playwright CDP script**

Script steps:
1. Open `/dlt` $\rightarrow$ capture `01_list_page_streamlined.png`
2. Click "Chi tiết" on `e2e_mysql_events` $\rightarrow$ verify navigation to `/dlt/e2e_mysql_events` $\rightarrow$ capture `02_detail_kpi_loads_tab.png`
3. Click "Schema" tab $\rightarrow$ capture `03_detail_schema_tab.png`
4. Click "Dữ liệu" tab $\rightarrow$ capture `04_detail_data_preview_tab.png`
5. Click "Code" tab $\rightarrow$ capture `05_detail_code_tab.png`
6. Click "Test Run" on header $\rightarrow$ capture `06_detail_test_run_active.png`

- [ ] **Step 3: Verify all test outputs and update Walkthrough**

- [ ] **Step 4: Commit**

```bash
git commit -m "test(cdp): add real-user visual verification for source detail page"
```
