# Design: Clean Bundle, DLT Cursor Decoding Fix & Git Hygiene

- **Date**: 2026-08-15
- **Status**: Approved
- **Scope**: Platform Ingestion & Pipeline Robustness

---

## 1. Problem Statement

1. **Dead Sources in Workspace Bundle**:
   - `orders_navision`, `customers_navision` (missing mock env `PLATFORM_CONN_NAVISION_PROD`) and `inventory_mysql` (table `inventory` does not exist in MySQL) cause Celery worker tasks to fail and retry 3 times with a 5-minute interval ($15$ minutes per task).
   - This blocks the DAG execution queue, prevents `dbt_build` and downstream tasks from running, and leaves DAG runs in a hanging/failed state.

2. **DLT State Cursor Decoding Bug in `ingestion_status.py`**:
   - The DLT pipeline state in PostgreSQL table `raw._dlt_pipeline_state` stores the JSON state blob compressed with `zlib` and encoded in `base64`.
   - Furthermore, DLT prefixes datetime watermark values with unicode character `\uf027` (DLT type indicator).
   - `ingestion_status.py` only attempts `json.loads(s)` on the string, causing a silent exception on base64 data, resulting in the UI persistently showing "Chưa có cursor" even when valid incremental cursors exist.

3. **Git Hygiene**:
   - Temporary test scripts in `scratch/` were committed by `git add -A`. `scratch/` must be added to `.gitignore` and untracked from Git.

---

## 2. Proposed Architecture & Fixes

### 2.1 Workspace Bundle Cleanup
- Remove obsolete source definitions from the active workspace bundle:
  - Remove `sources/orders_navision.yaml`
  - Remove `sources/customers_navision.yaml`
  - Remove `sources/inventory_mysql.yaml`
- Update DAG `daily_elt_sales` to orchestrate only valid working sources (`dlt_app_events_mysql`, `dlt_e2e_mysql_events`).
- Compile and apply the new clean bundle version. Airflow DAGs will now complete end-to-end (dlt $\rightarrow$ dbt $\rightarrow$ notify) in seconds with 0 task errors.

### 2.2 Robust DLT State Decompression & Cursor Extraction
In `backend/platform/app/ingestion_status.py`:
- Add a helper function:
  ```python
  def _parse_dlt_state_blob(s: Any) -> Any:
      if not isinstance(s, str):
          return s
      try:
          return json.loads(s)
      except Exception:
          try:
              raw_bytes = base64.b64decode(s)
              decompressed = zlib.decompress(raw_bytes)
              return json.loads(decompressed)
          except Exception:
              return s
  ```
- Use `_parse_dlt_state_blob` in both:
  1. `_query_pg_raw_metadata()` (ingestion hub summary)
  2. `get_source_detail()` (single source detail page)
- In `_extract_cursor_value()`, strip the DLT unicode indicator `\uf027` if present:
  ```python
  if isinstance(val, str):
      val = val.lstrip("\uf027")
  ```

### 2.3 Git Hygiene
- Add `scratch/` to `.gitignore`.
- Run `git rm -r --cached scratch/` to remove scratch scripts from the git index.

---

## 3. Verification & Quality Assurance Plan

1. **Unit & Static Testing**:
   - Add unit tests in `test_ingestion_status.py` verifying decoding of base64+zlib state payloads and extraction of `occurred_at` cursor values.
   - Run `npm run typecheck` and `npm run lint` on the frontend.
   - Run `pytest` on backend services.

2. **Multi-Round E2E Stress Verification (4 Cycles & 15 Screenshots)**:
   - **Cycle 1 (Create & Full Load 55 rows)**: Verify source creation, DAG execution, and 55 rows loaded.
   - **Cycle 2 (Incremental Sync +20 rows $\rightarrow$ 75 rows)**: Verify watermark recognition and increment to 75 rows.
   - **Cycle 3 (5-Tab Deep Inspection)**: Verify detail page `/dlt/e2e_stress_mysql`:
     - **Verify KPI "Con trỏ Incremental" shows live timestamp `2026-08-16 11:10:00`** instead of "Chưa có cursor".
     - Verify load history (+55, +20), schema tab, live data preview, and compiled code tab.
   - **Cycle 4 (Lifecycle Edit & Safe Delete)**: Verify source deletion, workspace DAG recompilation, and complete data retention of 75 rows in PostgreSQL.
