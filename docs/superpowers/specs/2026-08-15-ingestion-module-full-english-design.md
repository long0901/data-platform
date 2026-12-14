# Design: Full English Standardization for DLT Ingestion Module & Core Modals

- **Date**: 2026-08-15
- **Status**: Approved
- **Scope**: Frontend DLT Ingestion UI (`/dlt`, `/dlt/[source]`), Modals (`SourceFormModal`, `ConfirmDangerDialog`), Status Badges, Terminal & Backend Ingestion Status API

---

## 1. Context & Purpose

The Declarative Data Platform has successfully achieved full end-to-end ELT execution across the ingestion (dlt) and transformation (dbt) layers. To align with standard international Data Engineering practices (Snowflake, Fivetran, Airbyte standards), all user interface strings, form helpers, KPI descriptions, table headers, toasts, and status badges in the Ingestion module will be converted to professional, clean English.

---

## 2. Component-by-Component English Terminology Specification

### 2.1 Ingestion Hub Page (`frontend/src/app/dlt/page.tsx`)
- **Header**:
  - Title: `Ingestion Hub (dlt)`
  - Subtitle: `Manage database and file connections (MySQL, PostgreSQL, Navision MS SQL, Landing Zone, Python) and orchestrate automated data ingestion to PostgreSQL RAW layer.`
  - Action Button: `+ Create Ingestion Source`
- **KPI Summary Cards**:
  - `TOTAL SOURCES`
  - `LAST INGESTED` (displays timestamp or `Not Run`)
  - `TOTAL RAW ROWS`
  - `LANDING FILES`
- **Tabs**:
  - Tab 1: `Ingestion Sources (Connections)` with count badge
  - Tab 2: `File Landing Zone` with count badge
- **Sources Table Toolbar & Table**:
  - Section Title: `Connected Ingestion Sources ({connectionsCount} Connections, {tablesCount} Tables)`
  - Search Placeholder: `Search sources, tables, connections, pipelines...`
  - Empty State: `No ingestion sources configured in workspace bundle. Click "+ Create Ingestion Source" to get started.`
  - Table Columns:
    - `Source & RAW Table`
    - `Pipeline`
    - `Write Disposition`
    - `Incremental Column`
    - `Airflow Task Status`
    - `RAW Rows`
    - `Last Ingested At`
    - `Actions`
  - Row Action Buttons: `Test Run` (or `Running...`), `Details`
- **Landing Zone Table**:
  - Title: `Uploaded Landing Files ({filesCount})`
  - Search Placeholder: `Search files, pipelines, formats...`
  - Empty State: `No files in Landing Zone. Drag and drop files above to begin.`
  - Table Columns: `File Name`, `Format & Size`, `Uploaded At`, `Source Mapping`, `Actions` (`Create Source`, `Delete File`)
  - Dropzone text: `Drag & drop CSV, Excel (.xlsx, .xls), or Parquet files here, or click to browse`

### 2.2 Source Detail Page (`frontend/src/app/dlt/[source]/page.tsx`)
- **Breadcrumb & Header**:
  - Breadcrumb: `← Ingestion Hub`
  - Source Title: `{name}` with type badge (`MYSQL`, `POSTGRESQL`, `NAVISION`, `FILESYSTEM`) and Airflow state badge
  - Meta Line: `Connection: {conn}` • `Pipeline: {pipeline}` • `DAG: {dag_id}` • `RAW Table: raw.{dest_table}`
  - Header Actions: `Test Run`, `Edit Source`, `Delete Source`
- **KPI Cards**:
  1. `AIRFLOW TASK STATUS` (`Success`, `Running`, `Failed`, `Paused`, `Not Run`)
  2. `TOTAL RAW ROWS`
  3. `LAST BATCH ROWS`
  4. `INCREMENTAL WATERMARK` (`No cursor recorded yet` if null)
- **Tabs**:
  1. `Load Packages`:
     - Sub-section 1: `Load Package History (_dlt_loads)` (Columns: `Load ID`, `Ingestion Timestamp`, `Rows Ingested`, `dlt Schema`, `Status`)
     - Sub-section 2: `Airflow Task Execution History (DAG Runs)` (Columns: `DAG Run ID`, `Started At`, `Duration`, `Task Status`, `Actions` -> `View Logs`)
  2. `Schema Definition`:
     - Sub-section: `Column Structure & High-Water Mark Badges` (Columns: `Column Name`, `PostgreSQL Data Type`, `Nullable`, `Key / Role Badges` -> `Primary Key`, `Incremental Watermark`, `System Column`)
     - Sub-section: `dlt Schema Version History` (Columns: `Version`, `Schema Name`, `Created At`)
  3. `RAW Data Preview`:
     - Title: `RAW Data Preview (raw.{dest_table})`
     - Subtitle: `Showing first 20 records loaded raw from source including system metadata fields.`
     - Action: `Open in Postgres Studio →`
  4. `Compiled Source Code`:
     - Sub-tabs: `Python (compiled runtime)` / `Declarative YAML Spec`
     - Header: `Python executable compiled by Declarative Platform Engine` / `Declarative Source Specification`

### 2.3 Modals & Dialogs

#### `SourceFormModal.tsx`
- Modal Title: `Create Ingestion Source` (or `Edit Ingestion Source: {name}`)
- Subtitle: `Declare ingestion connection, source tables, and high-water mark cursors.`
- Wizard Type Selection:
  - `File Landing Zone (Excel/CSV/Parquet)`
  - `MySQL / Postgres Database`
  - `Navision MS SQL 2008 (Legacy 3-Tier)`
  - `Python dlt Custom Spec`
- Form Fields:
  - `Source Identifier`: `e.g. app_events_mysql, orders_navision`
  - `Pipeline Name`: `e.g. sales, marketing`
  - `Connection Name`: Dropdown of known connections
  - `Source Table Name`: `e.g. app_events, orders`
  - `Incremental Watermark Column`: `e.g. updated_at, occurred_at (Leave empty for full load)`
  - `RAW Destination Table`: `e.g. app_events_mysql, stress_events_raw`
  - `Primary Key`: `e.g. event_id or id, _legal_entity`
  - `Write Disposition`: `merge (Upsert / Deduplicate by PK)` / `append (Append Only)` / `replace (Truncate & Replace)`
- Step 2 Plan Diff Review:
  - Title: `Workspace Plan Diff Review`
  - Action Buttons: `Back to Form`, `Confirm & Apply Plan`, `Force Apply (Override DAG Lock)`

#### `ConfirmDangerDialog.tsx`
- Dialog Title: `Delete Ingestion Source`
- Callout Message: `Are you sure you want to remove source '{name}' from the workspace bundle?`
- Safety Note: `Raw data table '{dest_table}' in PostgreSQL will be safely retained.`
- Actions: `Cancel`, `Confirm & Delete`

#### `StatusBadge.tsx` & `RunTerminal.tsx`
- Standard Status Strings:
  - `success` -> `Success` / `Completed`
  - `running` -> `Running`
  - `failed` -> `Failed`
  - `queued` -> `Queued`
  - `paused` -> `Paused`
  - `not_run` -> `Not Run`
  - `ready` -> `Ready`
  - `no_source` -> `No Source Configured`

### 2.4 Backend Status API (`backend/platform/app/ingestion_status.py`)
- `status_label` mapped to `"Completed"` (for status 0)
- `airflow_error` default to `"No active workspace bundle"`

---

## 3. Verification Plan

1. **Static Quality Gates**:
   - `npm run typecheck` (`tsc --noEmit`) -> 0 errors.
   - `npm run lint` (`eslint . --quiet`) -> 0 errors.
   - `pytest` on backend -> All pass.
2. **Visual CDP Verification**:
   - Run Playwright script to verify UI strings on `/dlt` and `/dlt/[source]`.
   - Ensure clean layout, alignment, and formatting across 1440px and 1920px viewports.
