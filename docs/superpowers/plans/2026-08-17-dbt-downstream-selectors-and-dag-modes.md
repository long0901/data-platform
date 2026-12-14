# Implementation Plan: dbt Downstream Selectors, DAG Execution Modes & Impact Lineage

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable flexible Airflow DAG architectures (Standard ELT, Ingestion-Only without dbt, and Transform-Only without dlt) with smart Auto-Downstream dbt selector generation (`source:raw.<dest_table>+`) and live lineage impact previews on the web UI.

**Architecture:** 
- Extend `DagSpec` with `no_dbt: bool = False` and update `dag_compiler.py` to support Ingestion-Only task chains (`[dlt_tasks] >> refresh_notify`) and Transform-Only chains (`dbt_build >> dbt_test >> refresh_notify`).
- Enhance `validator.py` to allow 0 dlt sources for Transform-Only DAGs while enforcing that at least one task (ingestion or transformation) exists.
- In `PipelineFormModal.tsx`, offer 5 transform modes: **Downstream of Selected Sources (Default)**, **By Domain Tag**, **All Models**, **No Transformation (Ingestion-Only)**, and **Custom Selector**.
- Expose downstream dbt model badges on `/dlt` and `/dlt/[source]` querying manifest lineage.

**Tech Stack:** Python 3.11+, FastAPI, Pydantic v2, pytest, Next.js 16, TypeScript, Tailwind CSS, Playwright CDP.

## Global Constraints
- Executor strictly `CeleryExecutor` with tasks running in `airflow-worker`.
- PostgreSQL 18 with 2 databases (`dwh`, `airflow`).
- Pin versions: `postgres:18`, `valkey:8.1.9`, `apache/airflow:3.3.0`, `dlt[postgres]==1.29.1`, `dbt-core==1.11.12`, `dbt-postgres==1.11.0`.
- 100% English UI text.
- Mandatory browser test gate with screenshot evidence on any UI change.
- Commit locally after completing each task; do not push.

---

### Task 1: Schema & Validator Updates (`no_dbt` and flexible DAG modes)

**Files:**
- Modify: `backend/platform/app/bundle/schema.py`
- Modify: `backend/platform/app/bundle/validator.py`
- Test: `backend/platform/tests/test_bundle_schema.py`

**Interfaces:**
- `DagSpec`: `no_dbt: bool = False`, `dlt_sources: List[str] = Field(default_factory=list)`, `dbt_selector: Optional[str] = None`
- `validator.py`: `validate_bundle_dag_nodes(bundle)` allows `len(dlt_sources) == 0` when `no_dbt is False`; rejects when `len(dlt_sources) == 0` and `no_dbt is True`.

- [ ] **Step 1: Write the failing test**
In `backend/platform/tests/test_bundle_schema.py`, add tests for `DagSpec(schedule="@daily", no_dbt=True)` and validation of empty sources vs `no_dbt`.

- [ ] **Step 2: Run test to verify it fails**
Run: `PYTHONPATH=backend/platform pytest backend/platform/tests/test_bundle_schema.py -k test_dag_spec_no_dbt`
Expected: FAIL

- [ ] **Step 3: Implement `no_dbt` in `schema.py` and update `validator.py`**
In `schema.py`, add `no_dbt: bool = False` to `DagSpec`.
In `validator.py`, update DAG validation:
```python
if not spec.dlt_sources and spec.no_dbt:
    errors.append("DAG must contain at least one dlt ingestion source or dbt transformation task.")
```

- [ ] **Step 4: Run test to verify it passes**
Run: `PYTHONPATH=backend/platform pytest backend/platform/tests/test_bundle_schema.py`
Expected: PASS

- [ ] **Step 5: Commit**
```bash
git add backend/platform/app/bundle/schema.py backend/platform/app/bundle/validator.py backend/platform/tests/test_bundle_schema.py
git commit -m "feat(bundle): add no_dbt field to DagSpec and allow transform-only dags in validator"
```

---

### Task 2: DAG Compiler Execution Modes (Ingestion-Only, Transform-Only, Downstream Selector)

**Files:**
- Modify: `backend/platform/app/compiler/dag_compiler.py`
- Modify: `backend/platform/tests/test_compilers.py`

**Interfaces:**
- `compile_dag(spec: DagSpec, default_dag_id: str) -> str`:
  - When `spec.no_dbt is True`: Generates DAG without `dbt_build` and `dbt_test`. `dep_chain` is `[dlt_tasks] >> refresh_notify`.
  - When `len(spec.dlt_sources) == 0` and `not spec.no_dbt`: Generates DAG with `dbt_build >> dbt_test >> refresh_notify`.
  - When `len(spec.dlt_sources) > 0` and `not spec.no_dbt`: Generates DAG with `[dlt_tasks] >> dbt_build >> dbt_test >> refresh_notify`.

- [ ] **Step 1: Write the failing tests**
In `backend/platform/tests/test_compilers.py`, add `test_compile_dag_ingestion_only` and `test_compile_dag_transform_only`.

- [ ] **Step 2: Run test to verify it fails**
Run: `PYTHONPATH=backend/platform pytest backend/platform/tests/test_compilers.py -k "ingestion_only or transform_only"`
Expected: FAIL

- [ ] **Step 3: Implement compiler branching in `dag_compiler.py`**
Update `dag_compiler.py` to conditionally generate dbt BashOperators and format `dep_chain` accordingly.

- [ ] **Step 4: Run test to verify it passes**
Run: `PYTHONPATH=backend/platform pytest backend/platform/tests/test_compilers.py`
Expected: PASS

- [ ] **Step 5: Commit**
```bash
git add backend/platform/app/compiler/dag_compiler.py backend/platform/tests/test_compilers.py
git commit -m "feat(compiler): support Ingestion-Only and Transform-Only DAG compilation"
```

---

### Task 3: Backend Downstream Lineage API & Ingestion Status Integration

**Files:**
- Modify: `backend/platform/app/ingestion_status.py`
- Modify: `backend/platform/app/api.py`
- Test: `backend/platform/tests/test_ingestion_status.py`

**Interfaces:**
- Ingestion status endpoint `/api/ingestion/status` returns `downstream_models: List[str]` and `downstream_selector: str` for each source calculated from `raw.<dest_table>` in dbt manifest.

- [ ] **Step 1: Write the failing test**
In `backend/platform/tests/test_ingestion_status.py`, assert that each source item includes `dest_table` and downstream model mapping.

- [ ] **Step 2: Run test to verify it fails**
Run: `PYTHONPATH=backend/platform pytest backend/platform/tests/test_ingestion_status.py`

- [ ] **Step 3: Implement lineage resolution in `ingestion_status.py`**
Parse `manifest.json` node dependencies to find models depending on `source.raw.<dest_table>`.

- [ ] **Step 4: Run test to verify it passes**
Run: `PYTHONPATH=backend/platform pytest backend/platform/tests/test_ingestion_status.py`
Expected: PASS

- [ ] **Step 5: Commit**
```bash
git add backend/platform/app/ingestion_status.py backend/platform/app/api.py backend/platform/tests/test_ingestion_status.py
git commit -m "feat(api): include downstream dbt model lineage in ingestion status"
```

---

### Task 4: Frontend Pipeline Builder Modal (`PipelineFormModal.tsx`)

**Files:**
- Modify: `frontend/src/components/ui/PipelineFormModal.tsx`
- Modify: `frontend/src/app/pipelines/page.tsx`

**Interfaces:**
- `PipelineFormModal`:
  - Mode radio options: `downstream` (default if sources selected), `tag`, `all`, `ingestion_only`, `custom`.
  - Automatically calculates selector `source:raw.<dest_table>+ ...` when in `downstream` mode.
  - Allows 0 dlt sources when transform mode is active (Transform-Only DAG).
  - Validates tag selection before review step.

- [ ] **Step 1: Update `PipelineFormModal.tsx` with 5 Transform Modes**
Add `TransformMode = "downstream" | "tag" | "all" | "ingestion_only" | "custom"`. Compute selector and `no_dbt` flag appropriately.

- [ ] **Step 2: Test frontend build**
Run: `npm --prefix frontend run build`
Expected: PASS with 0 type errors.

- [ ] **Step 3: Commit**
```bash
git add frontend/src/components/ui/PipelineFormModal.tsx frontend/src/app/pipelines/page.tsx
git commit -m "feat(ui): add 5 transform modes including Auto-Downstream and Ingestion-Only to Pipeline Builder"
```

---

### Task 5: Frontend Ingestion Hub & Source Details Lineage Badges

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/app/dlt/[source]/page.tsx`

**Interfaces:**
- `/dlt`: Shows downstream model badge for each source (e.g. `3 models`).
- `/dlt/[source]`: Shows Downstream dbt Lineage card listing dependent models.

- [ ] **Step 1: Update `dlt/page.tsx` and `dlt/[source]/page.tsx`**
Display downstream model badges and links to `/dbt`.

- [ ] **Step 2: Test frontend build**
Run: `npm --prefix frontend run build`
Expected: PASS with 0 type errors.

- [ ] **Step 3: Commit**
```bash
git add frontend/src/app/dlt/page.tsx frontend/src/app/dlt/[source]/page.tsx
git commit -m "feat(ui): display downstream dbt model impact badges in Ingestion Hub and Source details"
```

---

### Task 6: Rebuild Containers, E2E Playwright Browser Verification & Walkthrough

**Files:**
- Create/Modify: `scripts/e2e_verify_dag_modes.mjs`
- Modify: `walkthrough.md`

- [ ] **Step 1: Rebuild and restart platform containers**
Run: `docker compose build platform-api platform-web && docker compose up -d --no-deps platform-api platform-web`

- [ ] **Step 2: Run Playwright E2E Browser Test**
Run: `node scripts/e2e_verify_dag_modes.mjs`
Capture screenshots:
  - `dag_modal_downstream_mode.png`
  - `dag_modal_ingestion_only_mode.png`
  - `dlt_downstream_impact_evidence.png`

- [ ] **Step 3: Update `walkthrough.md` with visual evidence**
Include screenshot evidence and verification summaries.

- [ ] **Step 4: Commit**
```bash
git add scripts/e2e_verify_dag_modes.mjs walkthrough.md
git commit -m "test(e2e): verify DAG execution modes and capture visual screenshots"
```
