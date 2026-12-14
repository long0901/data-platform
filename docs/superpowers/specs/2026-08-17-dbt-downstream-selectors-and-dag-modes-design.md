# Design Specification: dbt Downstream Selectors, DAG Execution Modes & Impact Lineage

**Date:** 2026-08-17  
**Status:** Approved  
**Author:** Antigravity  

---

## 1. Overview & Problem Statement

Currently, Airflow DAG generation in the Archetype platform compiles every DAG with a fixed task sequence:
$$\text{dlt\_sources} \to \text{dbt\_build} \to \text{dbt\_test} \to \text{refresh\_notify}$$

When no `dbt_selector` is provided, `dbt build` defaults to **All Models** across the entire data warehouse (`staging`, `intermediate`, `dwh`, `mart`). This creates severe technical risks when multiple DAGs run concurrently or on differing schedules:
1. **Concurrent Table Lock Contention / Deadlocks:** Multiple dbt processes concurrently attempting `CREATE TABLE AS`, `INSERT/MERGE`, or swap on the same target tables.
2. **Inconsistent Data Snapshots:** Building downstream marts for un-ingested domains based on partial or stale raw data.
3. **Resource Waste & Worker Queue Saturation:** Running 50+ models when only a single CSV or table was ingested.
4. **Rigid DAG Structure:** No support for pure **Ingestion-Only** DAGs (nloading raw data quickly without dbt) or pure **Transform-Only** DAGs (orchestrating scheduled dbt builds independently of dlt).

---

## 2. Core Architecture & Execution Modes

### 2.1 Supported DAG Execution Modes

A Pipeline DAG can be configured in one of three architectural patterns:

| Execution Mode | Ingestion Tasks (`dlt_sources`) | Transformation Tasks (`dbt_selector`) | Airflow Task Chain |
| :--- | :--- | :--- | :--- |
| **Standard ELT** | $\ge 1$ dlt sources | Auto Downstream / Tag / Custom / All | `[dlt_1, dlt_2, ...] >> dbt_build >> dbt_test >> refresh_notify` |
| **Ingestion-Only** | $\ge 1$ dlt sources | `no_dbt: true` (or None) | `[dlt_1, dlt_2, ...] >> refresh_notify` |
| **Transform-Only** | $0$ sources (`[]`) | All / Tag / Custom | `dbt_build >> dbt_test >> refresh_notify` |

### 2.2 Auto Downstream Selector Calculation

When the user selects **Downstream of Selected Sources** (the default mode when $\ge 1$ dlt sources are selected):
* For each selected dlt source, retrieve its target raw table name:
  $$\text{target\_table} = \text{source.spec.dest\_table} \lor \text{source.name}$$
* Construct the dbt `--select` expression using standard dbt source node syntax:
  $$\text{dbt\_selector} = \text{"source:raw."} + \text{target\_table}_1 + \text{"+ source:raw."} + \text{target\_table}_2 + \text{"+"}$$
* Example: For sources `orders_navision` and `customers_navision`:
  ```bash
  dbt build --select "source:raw.orders_navision+ source:raw.customers_navision+"
  ```
* dbt's internal graph engine automatically traverses all downstream DAG nodes (`stg_orders`, `stg_customers`, `int_customer_orders`, `mart_monthly_sales`) while completely skipping unrelated models (`stg_ledger`, `mart_finance`).

---

## 3. Schema & Compiler Specifications

### 3.1 `DagSpec` Schema Updates
In `backend/platform/app/bundle/schema.py`:
```python
class DagSpec(BaseModel):
    dag_id: Optional[str] = None
    schedule: str
    dlt_sources: List[str] = Field(default_factory=list)
    dbt_selector: Optional[str] = None
    no_dbt: bool = False
    notify_command: Optional[str] = None
    tags: List[str] = Field(default_factory=list)
```

### 3.2 DAG Compiler Updates
In `backend/platform/app/compiler/dag_compiler.py`:
1. If `spec.no_dbt is True` (or no dbt selector and no_dbt flag set):
   ```python
   if not spec.dlt_sources:
       # Empty DAG guard
       dep_chain = "refresh_notify"
   else:
       dep_chain = f"[{', '.join(dlt_tasks)}] >> refresh_notify" if len(dlt_tasks) > 1 else f"{dlt_tasks[0]} >> refresh_notify"
   ```
   Do not generate `dbt_build` or `dbt_test` tasks.
2. If `spec.dlt_sources` is empty and `spec.no_dbt is False`:
   Generate `dbt_build >> dbt_test >> refresh_notify`.
3. If `spec.dlt_sources` is present and `spec.no_dbt is False`:
   Generate `[dlt_tasks...] >> dbt_build >> dbt_test >> refresh_notify`.

### 3.3 Validator Rules
In `backend/platform/app/bundle/validator.py`:
* If `len(dlt_sources) == 0` and `no_dbt is True`: Reject with error `"DAG must contain at least one dlt ingestion source or dbt transformation task."`
* Selector validation continues to enforce `SELECTOR_RE` whitelist: `^[a-zA-Z0-9_:+@.,\s\-\*]+$`.

---

## 4. Web UI Specifications

### 4.1 Pipeline Builder Modal (`PipelineFormModal.tsx`)

#### Transformation Mode Radio Group:
1. 🌟 **Downstream of Selected Sources (Default & Recommended)**
   - Automatically computes `source:raw.<dest_table>+` for each checked source.
   - Disabled when 0 sources are selected (with helper text: *"Select at least one Ingestion Source above"*).
   - Shows live preview count and badges of affected dbt models (from manifest lineage).
2. 🏷️ **By Domain Tag**
   - Dropdown of available dbt tags (e.g., `sales`, `finance`, `marketing`).
   - Validates that a tag is selected before proceeding.
3. 🌐 **All Models (Full Warehouse)**
   - Compiles without `--select`.
   - Displays gentle warning banner: *"Runs all models in the warehouse. Recommended for single daily batch DAGs only."*
4. ⚡ **No Transformation (Ingestion Only)**
   - Sets `no_dbt: true`.
   - Disables dbt execution for fast raw data landing.
5. 🛠️ **Custom Selector**
   - Text input for custom dbt selector expressions (e.g., `+mart_sales+`, `tag:finance,tag:sales`).

#### DAG Type Flexibility:
- Allows creating DAGs with 0 dlt sources (Transform-Only DAGs) as long as `no_dbt` is false.

### 4.2 Ingestion Hub (`dlt/page.tsx` & `dlt/[source]/page.tsx`)

- **Sources Table**: Displays an **Impacted Models** badge (e.g., `4 downstream models`) querying manifest lineage.
- **Source Detail Page**: Includes a **Downstream dbt Lineage** card listing all dependent models with clickable links to `/dbt`.

---

## 5. Testing & Verification Plan

1. **Backend Unit Tests**:
   - `test_dag_compiler_modes.py`:
     - Test Ingestion-Only DAG compilation (no dbt tasks).
     - Test Transform-Only DAG compilation (no dlt tasks).
     - Test Auto Downstream selector compilation with single and multiple sources.
   - `test_validator_dag_modes.py`:
     - Verify validator allows 0 sources when dbt is enabled, rejects 0 sources + `no_dbt: true`.
2. **Platform API Tests**:
   - Verify plan generation and diff review for Ingestion-Only and Transform-Only DAGs.
3. **Frontend TypeScript & Next.js Build**:
   - `npm --prefix frontend run build` clean build with zero type errors.
4. **E2E Browser Automation (Playwright CDP)**:
   - Create Ingestion-Only DAG -> Verify clean DAG creation.
   - Create Downstream DAG -> Verify selector and preview in diff.
   - Capture screenshot evidence for walkthrough report.
