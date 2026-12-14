# Design Spec: Ingestion Run Drawer & Test Run Data Sample Preview

**Date:** 2026-08-20  
**Status:** Approved by User  
**Target Areas:** `frontend/src/components/ExecutionRunsDrawer.tsx`, `frontend/src/app/dlt/page.tsx`, `frontend/src/app/dlt/[source]/page.tsx`

---

## 1. Context & Motivation

When executing **Test Run** or **Production Run** on Ingestion Hub (`/dlt`):
1. **Flaw 1 (Modal Blocking & Ephemeral state)**: A blocking modal opens over the screen. Closing the modal causes the user to lose track of the execution, with no easy way to reopen logs or view results.
2. **Flaw 2 (CLI Logs vs Data Sample)**: Test Run (`adhoc_ingest` with `test=true`) extracts ~100 sample rows into PostgreSQL `raw_smoke.<table_name>`. Showing only raw Python CLI stdout in a black terminal fails the user's primary goal: *inspecting the sampled data structure, column types, and data quality*.

---

## 2. Architecture & UX Specification

```mermaid
graph TD
    Trigger["Click Test Run / Run on Source"] --> StartRun["Trigger adhoc_ingest (Airflow)"]
    StartRun --> OpenDrawer["Open Slide-Over Drawer (Non-blocking)"]
    
    subgraph Drawer["Slide-Over Ingestion Run Drawer"]
        direction TB
        Tabs["Drawer Navigation Tabs"]
        Tab1["📊 Tab: Sample Data Preview (Auto-loads from raw_smoke / raw)"]
        Tab2["📋 Tab: Inferred Schema & Columns"]
        Tab3["📟 Tab: Execution Logs (RunTerminal)"]
        
        Tabs --> Tab1
        Tabs --> Tab2
        Tabs --> Tab3
    end
    
    OpenDrawer --> Drawer
    Drawer -->|Close Drawer| KeepRunning["Runs in background + Table row shows '🔵 Running' button to reopen anytime"]
```

### A. Non-Blocking Slide-Over Drawer
- Replace center-screen `Modal` with a right-hand **Slide-Over Drawer**.
- Closing the drawer does not abort or hide the execution:
  - The source row in the Ingestion Table displays a live status indicator (e.g. `🔵 Syncing (12s)` / `🟢 Success [View Sample Data]`).
  - Clicking this button re-opens the Drawer instantly.

### B. "Data Sample First" for Test Run
- When **Test Run** is initiated:
  - The drawer starts in **Logs** mode while the worker initializes.
  - As soon as the task reaches `success`, the drawer **automatically loads & switches to "Sample Data Preview"** via `pgPreview("raw_smoke", targetTable, 50)`.
  - If the run fails (`failed`), the drawer stays on **Logs** so the user can immediately see the traceback and debug.

### C. Drawer Tabs Structure
1. **`Sample Data Preview`** (or `RAW Data Preview` for production runs):
   - Interactive table showing 50 sampled rows from `raw_smoke.<table_name>` or `raw.<table_name>`.
   - Displays row count, column names, column data types.
   - Includes a quick Refresh button and limit selector (25, 50, 100 rows).
2. **`Inferred Schema`**:
   - Lists all detected columns, data types, nullability, Primary Key (`primary_key`), and Incremental Cursor (`incremental_key`).
3. **`Execution Logs`**:
   - Live streaming worker logs from `RunTerminal` (`/api/airflow/dags/{dag_id}/runs/{dag_run_id}/tasks/{task_id}/logs`).

---

## 3. Implementation Plan Breakdown

1. **Drawer Component Enhancement (`frontend/src/components/ExecutionRunsDrawer.tsx` or `IngestionRunDrawer.tsx`)**:
   - Support `previewSchema` (e.g. `raw_smoke` vs `raw`), `tableName`, `sourceName`, `isTestRun`.
   - Query `pgPreview(previewSchema, tableName, 50)` on completion.
   - Render `DataTablePreview` with clear tabs: `Data Preview`, `Inferred Schema`, `Terminal Logs`.
2. **Ingestion Hub (`frontend/src/app/dlt/page.tsx`) Integration**:
   - Replace blocking `Modal` with the enhanced Drawer.
   - Add persistent state tracker and action buttons on table rows to reopen drawer anytime.
3. **Automated E2E Browser Testing**:
   - Trigger a Test Run, verify drawer opens, verify logs stream, verify sample data preview loads on success, verify closing and reopening drawer works seamlessly.
