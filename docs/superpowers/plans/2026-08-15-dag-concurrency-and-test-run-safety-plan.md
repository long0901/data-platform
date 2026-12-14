# DAG Concurrency Control & Test Run Safety Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement a 3-layer defense-in-depth concurrency control mechanism across Airflow Scheduler (`max_active_runs=1`, `dagrun_timeout=2h`), Platform API (`409 Conflict` on concurrent test-run triggers), and Web UI (disabled buttons + live active polling + 409 toast) to eliminate race conditions during ingestion.

**Architecture:** 
1. **Scheduler Layer**: Compiled Airflow DAGs enforce `max_active_runs=1` and `dagrun_timeout=timedelta(hours=2)`.
2. **API Layer**: `POST /api/trigger/test-run` verifies `count_active_runs(dag_id) == 0` before submitting new DAG runs, returning `409 Conflict` otherwise.
3. **UI Layer**: Ingestion Hub (`/dlt`) and Source Detail (`/dlt/[source]`) disable Test Run buttons when a run is active, poll `/api/ingestion/status` while runs are in progress, and surface clear toasts on 409 responses.

**Tech Stack:** Python 3.11, FastAPI, Apache Airflow 3.3.0, Next.js 16, React 19, TypeScript, Playwright CDP.

## Global Constraints
- All backend test commands run in Docker container or appropriate python environment.
- Responses and comments in Vietnamese per `AGENTS.md`; code symbols in snake_case English.
- Local commits only (no git push).
- Real user simulation via CDP for Web UI testing with visual screenshot proof.

---

### Task 1: Scheduler Layer Guard (`max_active_runs=1` & `dagrun_timeout=2h`)

**Files:**
- Modify: `backend/platform/app/compiler/dag_compiler.py:60-67`
- Test: `backend/platform/tests/test_compilers.py`

**Interfaces:**
- Produces: Compiled DAG python code containing `max_active_runs=1` and `dagrun_timeout=timedelta(hours=2)` in `with DAG(...)`.

- [ ] **Step 1: Write the failing test**

Add test assertion in `backend/platform/tests/test_compilers.py`:
```python
def test_compiled_dag_enforces_max_active_runs_and_timeout():
    from app.compiler.dag_compiler import compile_dag
    from app.bundle.schema import DagSpec, ModelSpec, SourceSpec
    spec = DagSpec(
        dag_id="daily_elt_sales",
        schedule="@daily",
        catchup=False,
        dlt_sources=[SourceSpec(name="app_events", pipeline="sales", dest_table="app_events_raw")],
        dbt_models=[ModelSpec(name="stg_app_events", pipeline="sales", schema_layer="staging", sql="select 1")],
    )
    dag_code = compile_dag("sales", spec)
    assert "max_active_runs=1" in dag_code
    assert "dagrun_timeout=timedelta(hours=2)" in dag_code
    assert "from datetime import datetime, timezone, timedelta" in dag_code
```

- [ ] **Step 2: Run test to verify it fails**

Run: `docker compose exec -e PLATFORM_API_TOKEN="" -e PYTHONPATH=/srv platform-api pytest tests/test_compilers.py -k test_compiled_dag_enforces_max_active_runs_and_timeout -v`
Expected: FAIL with `AssertionError: assert 'max_active_runs=1' in dag_code`.

- [ ] **Step 3: Update `dag_compiler.py`**

Modify `backend/platform/app/compiler/dag_compiler.py`:
```python
from datetime import datetime, timezone, timedelta
```
and update DAG template block:
```python
with DAG(
    dag_id={dag_id!r},
    schedule={spec.schedule!r},
    start_date=datetime(2026, 1, 1, tzinfo=timezone.utc),
    catchup={spec.catchup},
    max_active_runs=1,
    dagrun_timeout=timedelta(hours=2),
    default_args=DEFAULT_ARGS,
    tags=["phase1", "elt", "platform", {pipeline!r}],
) as dag:
```

- [ ] **Step 4: Run test to verify it passes**

Run: `docker compose exec -e PLATFORM_API_TOKEN="" -e PYTHONPATH=/srv platform-api pytest tests/test_compilers.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/compiler/dag_compiler.py backend/platform/tests/test_compilers.py
git commit -m "feat(compiler): enforce max_active_runs=1 and dagrun_timeout in compiled DAGs"
```

---

### Task 2: Platform API Guard (`409 Conflict` on Concurrent Test Run)

**Files:**
- Modify: `backend/platform/app/api.py:397-410`
- Test: `backend/platform/tests/test_api.py`

**Interfaces:**
- Consumes: `count_active_runs(dag_id)` from `app.airflow_client`.
- Produces: `POST /api/trigger/test-run` returns `409 Conflict` when active runs $> 0$.

- [ ] **Step 1: Write the failing test**

Add tests in `backend/platform/tests/test_api.py`:
```python
def test_trigger_test_run_returns_409_when_run_active(monkeypatch):
    import app.airflow_client as airflow_client
    monkeypatch.setattr(airflow_client, "count_active_runs", lambda dag_id: 1)
    r = client.post("/api/trigger/test-run", json={"dag_id": "daily_elt_sales"})
    assert r.status_code == 409
    assert "already has a run in progress" in r.json()["detail"]

def test_trigger_test_run_success_when_no_active_run(monkeypatch):
    import app.airflow_client as airflow_client
    monkeypatch.setattr(airflow_client, "count_active_runs", lambda dag_id: 0)
    monkeypatch.setattr(airflow_client, "trigger_dag_run", lambda dag_id, conf: "manual__123")
    r = client.post("/api/trigger/test-run", json={"dag_id": "daily_elt_sales"})
    assert r.status_code == 200
    assert r.json()["dag_run_id"] == "manual__123"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `docker compose exec -e PLATFORM_API_TOKEN="" -e PYTHONPATH=/srv platform-api pytest tests/test_api.py -k test_trigger_test_run_returns_409_when_run_active -v`
Expected: FAIL with `assert 200 == 409` or `assert 401 == 409`.

- [ ] **Step 3: Update `api.py`**

In `backend/platform/app/api.py`, update `trigger_test_run`:
```python
@router.post("/trigger/test-run")
def trigger_test_run(body: TestRunBody):
    from app.airflow_client import trigger_dag_run, count_active_runs
    dag_ids = store.get_active_dag_ids()
    dag_id = body.dag_id or (dag_ids[0] if dag_ids else None)
    if not dag_id:
        raise HTTPException(status_code=404, detail="No compiled DAG found — Apply bundle first")
    
    try:
        if count_active_runs(dag_id) > 0:
            raise HTTPException(
                status_code=409,
                detail=f"DAG '{dag_id}' already has a run in progress",
            )
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e

    try:
        dag_run_id = trigger_dag_run(dag_id, conf={"test": "true"})
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e
    return {"dag_id": dag_id, "dag_run_id": dag_run_id}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `docker compose exec -e PLATFORM_API_TOKEN="" -e PYTHONPATH=/srv platform-api pytest tests/test_api.py -k test_trigger_test_run -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/api.py backend/platform/tests/test_api.py
git commit -m "feat(api): reject overlapping test runs with 409 Conflict"
```

---

### Task 3: UI Layer Guard & Live Active Polling

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/app/dlt/[source]/page.tsx`

**Interfaces:**
- Disables Test Run button when `task_state` or `dag_status` $\in$ `{"running", "queued", "up_for_retry"}`.
- Activates ~10s polling of `/api/ingestion/status` while any run is active.
- Handles 409 response by displaying warning toast `"A run is already in progress"`.

- [ ] **Step 1: Update Ingestion Hub (`frontend/src/app/dlt/page.tsx`)**
  - Disable button when `src.task_state === "running" || src.task_state === "queued" || src.task_state === "up_for_retry" || triggeringSourceName === src.name`.
  - Display `Running...` when active.
  - In `handleTestRun`, catch 409 errors and trigger `showToast("A run is already in progress", "error")`.
  - Add `useEffect` polling `/api/ingestion/status` every 10s if any source is in running/queued state.

- [ ] **Step 2: Update Source Detail (`frontend/src/app/dlt/[source]/page.tsx`)**
  - Disable button when `isTriggering || detail?.task_status?.state === "running" || detail?.task_status?.state === "queued"`.
  - Display `Running...` with spinner.
  - In `handleTestRun`, catch 409 and show toast.
  - Add auto-polling every 10s while task is running to refresh load packages, KPIs, and RAW preview on completion.

- [ ] **Step 3: Run frontend typecheck & lint**

Run: `cd frontend && npm run typecheck && npm run lint`
Expected: 0 errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/app/dlt/page.tsx frontend/src/app/dlt/[source]/page.tsx
git commit -m "feat(ui): add UI guards, auto-polling on active runs, and 409 toast handling"
```

---

### Task 4: Bundle Re-apply, Concurrency Verification & Visual Proof

**Files:**
- Test Script: `scratch/cdp_concurrency_verification.mjs`

- [ ] **Step 1: Rebuild containers & Re-apply Workspace Bundle**
  - Rebuild `platform-api` & `platform-web`.
  - Call `POST /api/bundle/export` -> `POST /api/bundle/plan` -> `POST /api/bundle/apply/{plan_id}` to recompile the active DAG with `max_active_runs=1`.
  - Query Airflow REST API to confirm `daily_elt_sales` has `max_active_runs: 1`.

- [ ] **Step 2: Write & Run CDP Concurrency Verification Script**
  - Automate clicking Test Run in Web UI.
  - Verify that the button immediately enters disabled/running state.
  - Attempt concurrent trigger via `curl -X POST http://localhost:8010/api/trigger/test-run` and verify `409 Conflict`.
  - Verify toast in UI.
  - Wait for DAG run completion and verify auto-refresh of table rows and stats.
  - Capture screenshots (`01_concurrency_running_disabled.png`, `02_concurrency_409_toast.png`, `03_concurrency_run_completed.png`).

- [ ] **Step 3: Commit and update Walkthrough**

```bash
git add scratch/cdp_concurrency_verification.mjs
git commit -m "test(e2e): add CDP concurrency verification suite and visual proof"
```
