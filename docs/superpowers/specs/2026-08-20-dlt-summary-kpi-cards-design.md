# Design Spec: Revamp Ingestion Hub Top Summary KPI Cards

**Date:** 2026-08-20  
**Status:** Approved by User  
**Target Areas:** `frontend/src/app/dlt/page.tsx`, `backend/platform/app/ingestion_status.py`

---

## 1. Context & Motivation

On the Ingestion Hub (`/dlt`), the existing 4 top StatCards presented ambiguous and incomplete operational signals:
1. `TOTAL SOURCES` displayed a bare count `2`, causing ambiguity between top-level database connections (`mssql_analytics`, `mysql_analytics`) and ingestion tables (`mssql_sales_orders`, `mysql_sales_orders`).
2. `LAST INGESTED` showed `"Not Run"` despite successful table loads (`8/20/2026, 12:18:43 PM`) because the backend `summary.last_run_at` only read Airflow task instance end dates rather than also accounting for PostgreSQL `raw._dlt_loads` from ad-hoc runs.
3. Lack of a dedicated **Operational Health & Sync Status metric** (`SYNC HEALTH`), which is vital for data engineers to immediately spot failed or actively running ingestion streams.
4. `LANDING FILES` was displayed prominently as a generic number without indicating staging context or relationship with the rest of the ELT platform.

---

## 2. Proposed Architecture & KPI StatCards Specification

The top summary row on `/dlt` will be restructured into 4 distinct, highly actionable operational cards:

```mermaid
graph LR
    subgraph TopSummaryCards["Ingestion Hub Summary KPI Strip"]
        C1["Card 1: SOURCE CONNECTIONS<br/>• Count unique connections<br/>• e.g. 2 Connections"]
        C2["Card 2: INGESTION TABLES<br/>• Count total raw sources<br/>• e.g. 2 Tables"]
        C3["Card 3: SYNC HEALTH<br/>• Evaluates Latest Run Status<br/>• 100% Healthy / Syncing / X Failed"]
        C4["Card 4: LANDING STAGING<br/>• Files in Landing Buffer<br/>• e.g. 6 Files"]
    end
```

### Card 1: `SOURCE CONNECTIONS`
- **Title**: `SOURCE CONNECTIONS`
- **Value**: `${connectionGroups.length} Connection(s)` (e.g. `2 Connections`)
- **Icon**: `Database`
- **Variant**: `total`
- **Logic**: Aggregates distinct connection names from configured sources (`src.connection.name`).

### Card 2: `INGESTION TABLES`
- **Title**: `INGESTION TABLES`
- **Value**: `${sources.length} Table(s)` (e.g. `2 Tables`)
- **Icon**: `Layers`
- **Variant**: `total`
- **Logic**: Aggregates total declared dlt ingestion sources nạp vào schema `raw`.

### Card 3: `SYNC HEALTH`
- **Title**: `SYNC HEALTH`
- **Icon & Variant**:
  - **Failed**: If $\ge 1$ source has `task_state === 'failed'` or `last_load.status != 0` $\to$ Value: `${failedCount} Failed`, Variant: `error`, Icon: `AlertCircle`.
  - **Running/Queued**: If $\ge 1$ source has `task_state in ('running', 'queued', 'up_for_reschedule')` $\to$ Value: `${runningCount} Running`, Variant: `warning`, Icon: `Clock`.
  - **Healthy/Success**: If all sources are in terminal success/ready state and at least one has run $\to$ Value: `100% Healthy`, Variant: `active`, Icon: `CheckCircle2`.
  - **Initial/Idle**: If no sources have run yet $\to$ Value: `Ready`, Variant: `total`, Icon: `Activity`.

### Card 4: `LANDING STAGING`
- **Title**: `LANDING STAGING`
- **Value**: `${landingFiles.length} File(s)` (e.g. `6 Files`)
- **Icon**: `FileSpreadsheet`
- **Variant**: `landingFiles.length > 0 ? "warning" : "total"`
- **Logic**: Reads current files available in the File Landing Zone staging buffer.

---

## 3. Backend Ingestion Status Enhancement

In `backend/platform/app/ingestion_status.py`:
- Enhance `summary.last_run_at` computation to incorporate both Airflow task instance completion timestamps (`task_end`) and PostgreSQL `raw._dlt_loads` timestamps (`matched_load["inserted_at"]`).
- This guarantees any API consumers of `/api/ingestion/status` receive accurate and unified last execution timestamps.

---

## 4. Verification Plan

1. **Backend Unit Tests**: Run `pytest backend/platform/tests/test_ingestion_status.py` to ensure summary response contract remains backward compatible and accurate.
2. **Frontend Production Build**: Run `npm run build` inside `frontend/` to ensure 0 TypeScript or lint errors.
3. **E2E Browser Validation (Playwright / CDP)**:
   - Load `http://localhost:3000/dlt`.
   - Verify that 4 cards render properly: `SOURCE CONNECTIONS` (`2`), `INGESTION TABLES` (`2`), `SYNC HEALTH` (`100% Healthy`), `LANDING STAGING` (`6 Files`).
   - Capture full visual screenshot and embed in final report.
