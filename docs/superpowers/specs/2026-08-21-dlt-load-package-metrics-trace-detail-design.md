# Design Spec: dlt Load Package Metrics & Native Trace Detail Modal

## 1. Overview & Business Goal
In dlt ingestion workflows, `pipeline.run()` returns a rich `LoadInfo` and `PipelineTrace` object containing exact row counts (from Normalize step), job files breakdown (compressed CSV/Parquet sizes, elapsed time), schema evolution hashes, and verbose execution summaries (`load_info.asstr(verbosity=2)`).

Previously, this runtime metadata was discarded upon process exit, causing the UI's **Load Packages** tab to rely solely on destination table estimates. This design captures, persists, and exposes 100% native dlt runtime telemetry through a dedicated PostgreSQL metadata store and an interactive **Load Package Details Modal** in the UI.

---

## 2. Architecture & Data Flow

```
+-------------------------------------------------------------+
| Task Execution (Airflow / Adhoc Runner)                     |
|                                                             |
|   1. res = build_resource()                                 |
|   2. pipeline = dlt.pipeline(...)                           |
|   3. load_info = pipeline.run(res, ...)                     |
|   4. trace = pipeline.last_trace                            |
|   5. _save_load_metrics(pipeline, load_info, ...)           |
|      ==> INSERT INTO raw._dlt_load_metrics (...)            |
+------------------------------+------------------------------+
                               |
                               v
+-------------------------------------------------------------+
| PostgreSQL Metadata Store (dwh.raw._dlt_load_metrics)       |
|                                                             |
|   - load_id: VARCHAR(64) PK                                 |
|   - source_name, pipeline_name, dataset_name                |
|   - status: BIGINT                                          |
|   - row_counts: JSONB (e.g. {"orders": 5})                  |
|   - jobs: JSONB (list of completed/failed job files)        |
|   - summary_text: TEXT (native dlt asstr report)            |
|   - elapsed_seconds: NUMERIC(10,3)                          |
|   - started_at, finished_at, created_at                     |
+------------------------------+------------------------------+
                               |
                               v
+-------------------------------------------------------------+
| Backend Control Plane (FastAPI: /api/ingestion/...)         |
|                                                             |
|   - GET /api/ingestion/sources/{name}/detail                |
|     Enriches each load package with row_counts, jobs,       |
|     elapsed_seconds, and summary_text from metrics store    |
+------------------------------+------------------------------+
                               |
                               v
+-------------------------------------------------------------+
| Frontend UI (/dlt/[source])                                 |
|                                                             |
|   - Load Packages Tab: shows exact Rows Ingested & Duration |
|   - Action: "View Details" button                           |
|   - LoadPackageDetailModal.tsx:                             |
|       * Tab 1: Overview & Table Rows Breakdown              |
|       * Tab 2: Job Files List (format, size, duration)      |
|       * Tab 3: Raw dlt Log Viewer (Terminal theme)          |
+-------------------------------------------------------------+
```

---

## 3. Database Schema: `raw._dlt_load_metrics`

```sql
CREATE TABLE IF NOT EXISTS raw._dlt_load_metrics (
    load_id VARCHAR(64) PRIMARY KEY,
    source_name VARCHAR(128) NOT NULL,
    pipeline_name VARCHAR(128) NOT NULL,
    dataset_name VARCHAR(64) NOT NULL,
    status BIGINT NOT NULL DEFAULT 0,
    row_counts JSONB,
    jobs JSONB,
    summary_text TEXT,
    elapsed_seconds NUMERIC(10, 3),
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index for fast lookup by source_name and creation date
CREATE INDEX IF NOT EXISTS idx_dlt_load_metrics_source_name
    ON raw._dlt_load_metrics (source_name, created_at DESC);
```

Permissions:
- `dlt_user`: `SELECT, INSERT, UPDATE` on `raw._dlt_load_metrics`
- `platform_user` / `dbt_user`: `SELECT` on `raw._dlt_load_metrics`

---

## 4. Implementation Details

### A. Compiler Helper (`backend/platform/app/compiler/dlt_compiler.py`)
Add a standard helper `_save_load_metrics(pipeline, load_info, source_name, dataset_name)` in compiled source template:
- Extracts `row_counts` from `pipeline.last_trace.last_normalize_info.row_counts` if available.
- Extracts `jobs` from `load_info.load_packages[0].jobs` (job_id, table_name, file_format, file_size, elapsed, state, failed_message).
- Extracts `summary_text` from `load_info.asstr(verbosity=2)`.
- Connects using PostgreSQL credentials and executes `INSERT INTO raw._dlt_load_metrics (...) ON CONFLICT (load_id) DO UPDATE ...`.

### B. Backend Detail API (`backend/platform/app/ingestion_status.py`)
In `api_get_source_detail(source_name)`:
- Query `raw._dlt_loads` left-joined with `raw._dlt_load_metrics` by `load_id`.
- Extract table-specific row count from `row_counts->>dest_table` or sum of non-system table rows.
- Populate `loads` array with full telemetry.

### C. Frontend Component (`frontend/src/components/ui/LoadPackageDetailModal.tsx`)
A modal featuring:
1. **Header**: Load ID, Status Badge (`Completed`/`Failed`), Start & End Time, Total Execution Time.
2. **Tab 1 - Overview & Row Counts**:
   - Total rows ingested metric card.
   - Table breakdown: Target Table name, Row count badge (`+N`), Target Schema (`raw`), Storage format (`csv.gz`/`parquet`).
3. **Tab 2 - Ingestion Job Files**:
   - Table displaying file name, table target, format, compressed size (B/KB/MB), elapsed time.
4. **Tab 3 - Native dlt Report Log**:
   - Monospace dark terminal viewer displaying `summary_text` with Copy button.

---

## 5. Verification & Testing Gate
1. **Automated Tests**:
   - `pytest backend/platform/tests/` (all tests passing).
   - Test metrics persistence when executing adhoc ingest.
2. **UI Browser Automation (Playwright/Puppeteer)**:
   - Trigger ingestion for test sources (`hn_pos_orders`, `hcm_erp_orders`).
   - Open `/dlt/hcm_erp_orders` on the **Load Packages** tab.
   - Click "View Details" to open `LoadPackageDetailModal`.
   - Verify all 3 tabs (Metrics, Job Files, Raw Log).
   - Capture screenshots and embed into walkthrough.
