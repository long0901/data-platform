# Design Spec: Source Detail Test Run & Live Run Tabs (Option 1)

**Date:** 2026-08-20  
**Status:** Approved by User (Option 1 Selected)  
**Target Files:** `frontend/src/app/dlt/[source]/page.tsx`, `frontend/src/app/dlt/page.tsx`

---

## 1. Goal

Enhance the Ingestion Source Detail page (`/dlt/[source]`) with 2 dedicated tabs for **Test Run (Smoke)** and **Live Run Logs**, and update Ingestion Hub (`/dlt`) so that clicking `Test Run` or `Run` immediately routes the user to the corresponding tab on the Source Detail page with full-page visibility.

---

## 2. Tab Architecture on `/dlt/[source]/page.tsx`

The Source Detail page will feature **7 distinct tabs**:

```
[ 🧪 Test Run (Smoke) ] [ 🚀 Live Run Logs ] [ 📦 Load Packages ] [ 🏛️ Column Structure ] [ 🧬 Schema Evolution ] [ 📊 RAW Data Preview ] [ 📝 Compiled Source Code ]
```

### Tab 1: `test_run` — Test Run (Smoke Sandbox)
- **Top Actions**:
  - `Test Run` Button (triggers single-source smoke test into `raw_smoke.<dest_table>`).
  - Status Badge (`Running`, `Completed`, `Failed`, `Ready`).
- **Content Flow**:
  - **While Running**: Displays live streaming stdout in `RunTerminal` (`adhoc_ingest` / `dlt_ingest`).
  - **On Completion (Success)**: Automatically loads and renders `DataTablePreview` querying `pgPreview("raw_smoke", destTable, 50)` with column types, filter search, limit selector, and a collapsible toggle to inspect execution logs.
  - **On Failure**: Keeps `RunTerminal` visible with an error banner for immediate debugging.
  - **Initial / Empty state**: Helpful explanation card with a quick `Run Test Now` action.

### Tab 2: `live_run` — Live Run Logs (Production Ingest)
- **Top Actions**:
  - `Run Production` Button (triggers adhoc production ingestion into `raw.<dest_table>`).
  - Status Badge & DAG run metadata.
- **Content Flow**:
  - Live terminal streaming from `RunTerminal`.
  - Airflow task execution state, start time, end time, and direct link to Pipelines.

### Existing Tabs 3-7 (Preserved intact):
- **Tab 3 (`loads`)**: `Load Packages` (`_dlt_loads` table).
- **Tab 4 (`columns`)**: `Column Structure` (PostgreSQL catalog columns & types).
- **Tab 5 (`evolution`)**: `Schema Evolution` (`_dlt_version` changes).
- **Tab 6 (`data`)**: `RAW Data Preview` (`raw.<dest_table>` preview).
- **Tab 7 (`code`)**: `Compiled Source Code` (YAML Spec & Python code).

---

## 3. Hub Navigation Routing (`/dlt`)

In `frontend/src/app/dlt/page.tsx`:
1. **Click `Test Run`**:
   - Triggers `apiRunSource(src.name, { test: true })`.
   - Navigates via `router.push('/dlt/' + encodeURIComponent(src.name) + '?tab=test_run&run_id=' + res.dag_run_id)`.
2. **Click `Run`**:
   - Triggers `apiTriggerRun(src.name)`.
   - Navigates via `router.push('/dlt/' + encodeURIComponent(src.name) + '?tab=live_run&run_id=' + res.dag_run_id)`.
3. **Click `Details`**:
   - Navigates to `/dlt/` + encodeURIComponent(src.name).

---

## 4. Verification Plan

1. **Unit & Typecheck**: `npm --prefix frontend run typecheck` (0 errors).
2. **Playwright E2E Test**:
   - Click `Test Run` on `/dlt` $\to$ verify navigation to `/dlt/mssql_sales_orders?tab=test_run`.
   - Verify `Test Run` tab streams logs, succeeds, and auto-loads `raw_smoke.mssql_sales_orders` data preview.
   - Click `Live Run Logs` tab $\to$ verify terminal and production run trigger.
   - Click `Load Packages`, `Column Structure`, `RAW Data Preview` $\to$ verify all existing tabs remain fully functional.
   - Capture screenshots for visual report.
