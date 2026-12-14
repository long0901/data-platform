# Design Spec: Run Source Confirmation Modal with dbt Manifest-Driven Downstream Preview & Triggering

## 1. Overview & Core Philosophy
In a modern data platform, responsibilities are cleanly decoupled:
- **dlt Engine**: Ingests raw data from external sources into `raw.<table>`.
- **dbt Engine**: Acts as the single source of truth for transformation dependencies via its `manifest.json` graph.
- **Airflow Scheduler**: Orchestrates the execution sequence.
- **Control Plane UI**: Provides interactive preview and controls without hardcoding dependency graphs.

When running an Ingestion Source:
- **`Run Source` (Production Default)**: `dlt ingest` $\to$ on success $\to$ `dbt build --select source:raw.<dest_table>+`.
- **`Ingest Only` (Diagnostic / Backfill)**: `dlt ingest` only (`with_dbt=false`).
- **`Smoke Test` (Sandbox Isolation)**: Ingests 100 rows into `raw_smoke` with isolated temporary state directory.

---

## 2. Manifest-Driven Lineage Resolution (Strict Requirement)
All downstream model resolution MUST be read from dbt's `manifest.json` (via `extract_dbt_lineage` and `find_downstream_models_from_lineage`):
1. Ingestion source writes to destination table `dest_table` in schema `raw` (e.g. `raw.sales_orders_shared`).
2. Backend inspects active `lineage.json` (compiled from dbt `manifest.json`).
3. Adjacency graph walks BFS from `raw.<dest_table>` to discover all downstream models (`staging` $\to$ `dwh` $\to$ `mart`).
4. UI renders the exact list/tree returned by the manifest, without any client-side regex or hardcoded assumptions.

---

## 3. UI Component Design: `SourceRunConfirmModal.tsx`

### Location: `frontend/src/components/ui/SourceRunConfirmModal.tsx`

### Visual Structure (100% Light Mode):
```text
┌────────────────────────────────────────────────────────────────────────┐
│ Run Ingestion Source: hn_pos_orders                           [✕]      │
├────────────────────────────────────────────────────────────────────────┤
│ 📦 Source Information                                                  │
│ Connection: mysql_analytics | Source: hn_orders | Dest: raw.raw_orders │
├────────────────────────────────────────────────────────────────────────┤
│ 🔗 Downstream dbt Models (Sourced from dbt manifest)                   │
│                                                                        │
│  [raw.raw_orders]                                                      │
│        │                                                               │
│        ├──► [stg_mysql_sales] (STAGING)                                │
│        │          │                                                    │
│        │          └──► [fact_unified_sales] (DWH)                      │
│        │                     │                                         │
│        │                     └──► [mart_regional_sales] (MART)         │
│                                                                        │
│  (If no downstream models: "No downstream dbt models reference this     │
│   table. Only raw data ingestion will be performed.")                  │
├────────────────────────────────────────────────────────────────────────┤
│ [✓] Run downstream dbt transformations (Recommended)                   │
│     Executes: dbt build --select source:raw.raw_orders+                │
├────────────────────────────────────────────────────────────────────────┤
│                                  [Cancel]  [▶ Run Ingestion & Build]   │
└────────────────────────────────────────────────────────────────────────┘
```

### Component States & Behavior:
- **`withDbt` Checkbox**:
  - Checked by default (`true`). Primary button label: `Run Ingestion & Build`.
  - When unchecked (`false`): Primary button label dynamically changes to `Ingest Raw Only`, and helper caption explains that only raw data will be updated.
- **Trigger Handler**:
  - Calls `apiRunSource(source.name, { test: false, with_dbt: withDbt })`.
  - Closes modal, presents informational toast with action details.
  - Redirects to `/dlt/<sourceName>?tab=live_run&run_id=<dag_run_id>`.

---

## 4. Backend & Airflow Execution Verification

### `adhoc_ingest` DAG Execution Flow:
1. `dlt_ingest`:
   - Runs `sources.<source_name>.ingest(test_mode=False)`.
   - Records runtime telemetry into `raw._dlt_load_metrics`.
2. `dbt_transform`:
   - Checks `conf.with_dbt`. If `False`, marks task as `skipped`.
   - If `True`, resolves `selector = f"source:raw.{dest_table_of(name, spec)}+"` and executes `dbt build --select <selector>` using active build directory and logs target results.

---

## 5. Verification & Testing Plan
1. **Unit Tests**:
   - Verify `apiRunSource` payload with `with_dbt=true` and `with_dbt=false`.
   - Verify `adhoc_ingest_dbt_callable` accurately selects downstream models from `manifest.json`.
2. **Automated Browser Automation (Playwright/CDP)**:
   - Click "Run" on Ingestion Hub $\to$ verify `SourceRunConfirmModal` opens.
   - Verify downstream dbt model badges match `manifest.json` (`stg_mysql_sales` $\to$ `fact_unified_sales` $\to$ `mart_regional_sales`).
   - Toggle checkbox $\to$ verify label changes to `Ingest Raw Only`.
   - Trigger run $\to$ verify navigation to Live Run tab and execution of both tasks.
