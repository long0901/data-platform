# Design Specification: Dynamic File Status & 1-to-1 File Deduplication

## 1. Problem Statement
1. **Static Ingestion Status**: The `/dlt/files` page displays static `log.status` from `.import_logs.json` (recorded as `pending` upon creation). When a pipeline run completes in Airflow/dlt (`last_run_status: "success"`), the UI status badge does not dynamically reflect the live execution result.
2. **Duplicate File Rows**: Uploading a file and subsequently configuring a source creates two separate entries in `.import_logs.json` for the same filename because backend `record_file_import_log` only matched when `source_name` was identical, instead of deduplicating strictly by unique `file_path`.

## 2. Architecture & Design

### 2.1 Backend Deduplication in `record_file_import_log` (`backend/platform/app/landing.py`)
- Match existing logs strictly by `file_path` (or `filename`):
```python
existing_idx = next(
    (
        i for i, item in enumerate(logs)
        if item.get("file_path") == log_entry["file_path"]
        or item.get("filename") == log_entry["filename"]
    ),
    -1,
)
```
- If an entry exists for that file, update it with new source configuration, destination table, entity code, and mapping, rather than appending a duplicate entry.
- Clean up existing duplicates in `.import_logs.json` so each physical file maps to exactly 1 record.

### 2.2 Dynamic Live Status Resolution on Frontend (`frontend/src/app/dlt/files/page.tsx`)
- Map `fileLogs` items with `sources` fetched from `apiGetIngestionStatus()`:
```typescript
function getEffectiveStatus(log: FileImportLogItem, sources: SourceRuntimeStatus[]): "success" | "running" | "failed" | "pending" {
  if (!log.source_name) return "pending";
  const matchedSource = sources.find((s) => s.name === log.source_name);
  if (matchedSource && matchedSource.last_run_status) {
    return matchedSource.last_run_status as any;
  }
  return (log.status as any) || "pending";
}
```
- Use `effectiveStatus` for:
  - Table Status Column badge (`StatusBadge status={effectiveStatus}`)
  - KPI StatCard `INGESTION HEALTH` calculation (`% Healthy` based on `effectiveStatus === "success"`)
  - Run trigger updates.

### 2.3 File Detail Page Status Synchronization (`frontend/src/app/dlt/files/[file]/page.tsx`)
- Similarly resolve `effectiveStatus` dynamically using `apiGetIngestionStatus()`.
- Load History tab dynamically reflects the latest run timestamp from `matchedSource.last_run_at`.

## 3. Verification Plan
- Run automated Puppeteer tests on `http://localhost:3010/dlt/files`.
- Verify no duplicate rows for `sales_orders_danang.csv`.
- Verify `sales_orders_hcm.csv` and `sales_orders_danang.csv` display `Success` badges dynamically when their dlt pipelines succeed.
- Capture visual evidence screenshot and verify.
