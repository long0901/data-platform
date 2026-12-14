# Design Spec: 3-Layer DAG Concurrency Control & Test Run Safety

## 1. Problem Statement & Motivation

During Phase 1 operations, multiple concurrent DAG runs (triggered by overlapping manual "Test Run" clicks, or a manual trigger colliding with the `@daily` schedule) create significant race conditions:
1. **Staging Table Clashing**: Two concurrent `dlt` extraction tasks for the same source simultaneously write to `raw_staging.<table_name>`, resulting in duplicate rows during the subsequent `merge` disposition into `raw.<table_name>`.
2. **State/Cursor Corruption**: Parallel worker tasks read and write to the same `dlt` pipeline state directory, risking incremental watermark / cursor overwrite or rollback.
3. **Cross-Table Inconsistency**: Downstream `dbt build` for Run A may execute on partial updates from Run B (where Table X is merged but Table Y is still pending), leading to inconsistent analytical models.
4. **Zombie Run Accumulation**: Stuck or hanging runs can block scheduler slots indefinitely if not bounded by a backstop timeout.

To solve this completely, we implement a **3-Layer Defense-in-Depth Concurrency Control** system spanning the Airflow Scheduler, Platform API, and Web UI.

---

## 2. Architecture & 3-Layer Defense

```mermaid
flowchart TD
    User["User in Web UI (/dlt or /dlt/[source])"]
    
    subgraph Layer3["Layer 3: Web UI Guard"]
        UI_Check{"Is run active?\n(state in {running, queued})"}
        UI_Disable["Disable 'Test Run' Button\nShow 'Run in progress...' + Spinner"]
        UI_Poll["Auto-poll /api/ingestion/status every ~10s\nStops on terminal state (success/failed)"]
        UI_Toast["Catch 409 -> Toast: 'A run is already in progress'"]
    end
    
    subgraph Layer2["Layer 2: Platform API Guard"]
        API_Route["POST /api/trigger/test-run"]
        API_Check{"count_active_runs(dag_id) > 0?"}
        API_409["Raise 409 Conflict\n'DAG {dag_id} already has a run in progress'"]
        API_Trigger["trigger_dag_run(dag_id)"]
    end
    
    subgraph Layer1["Layer 1: Airflow Scheduler Hard Guard"]
        DAG_Config["DAG(max_active_runs=1, dagrun_timeout=timedelta(hours=2))"]
        Queue_Hold["Hold 2nd run in 'queued' state until 1st run terminates"]
        Timeout_Fail["Fail run automatically if duration > 2 hours"]
    end

    User --> UI_Check
    UI_Check -- "Yes" --> UI_Disable
    UI_Check -- "No" --> API_Route
    API_Route --> API_Check
    API_Check -- "Active runs > 0" --> API_409 --> UI_Toast
    API_Check -- "Active runs == 0" --> API_Trigger --> DAG_Config
    API_Trigger --> UI_Poll
    DAG_Config --> Queue_Hold
    DAG_Config --> Timeout_Fail
```

---

## 3. Layer Specifications

### Layer 1: Scheduler Hard Guard (`dag_compiler.py`)
- **File**: `backend/platform/app/compiler/dag_compiler.py`
- **Configuration**:
  ```python
  from datetime import datetime, timezone, timedelta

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
- **Rationale**:
  - `max_active_runs=1`: Airflow scheduler strictly prevents simultaneous execution of more than 1 DAG run per DAG. A second run triggered (manual or scheduled) remains queued.
  - `dagrun_timeout=timedelta(hours=2)`: Backstop protecting against indefinite zombie runs.
  - Required imports: Ensure `timedelta` is imported alongside `datetime, timezone`.

### Layer 2: API Rejection Guard (`api.py`)
- **File**: `backend/platform/app/api.py`
- **Endpoint**: `POST /api/trigger/test-run`
- **Implementation**:
  ```python
  from app.airflow_client import trigger_dag_run, count_active_runs

  @router.post("/trigger/test-run")
  def trigger_test_run(body: TestRunBody):
      dag_ids = store.get_active_dag_ids()
      dag_id = body.dag_id or (dag_ids[0] if dag_ids else None)
      if not dag_id:
          raise HTTPException(status_code=404, detail="No compiled DAGs found — Apply bundle first")
      
      # Layer 2 Guard: Reject if a run is already active
      try:
          if count_active_runs(dag_id) > 0:
              raise HTTPException(
                  status_code=409, 
                  detail=f"DAG '{dag_id}' already has a run in progress"
              )
      except requests.exceptions.RequestException as e:
          raise _map_airflow_error(e) from e

      try:
          dag_run_id = trigger_dag_run(dag_id, conf={"test": "true"})
      except requests.exceptions.RequestException as e:
          raise _map_airflow_error(e) from e
      return {"dag_id": dag_id, "dag_run_id": dag_run_id}
  ```

### Layer 3: UI Reactive State & Polling Guard
- **Files**:
  - `frontend/src/app/dlt/page.tsx` (Ingestion Hub)
  - `frontend/src/app/dlt/[source]/page.tsx` (Source Detail)
- **Behaviors**:
  1. **Visual State**: When `task_state` or `dag_run.state` $\in$ `{"running", "queued", "up_for_retry"}`:
     - The `Test Run` button is disabled.
     - The button label displays `Running...` / `Run in progress...` with a spinning loader.
  2. **Optimistic Locking**: Clicking `Test Run` immediately disables the button and marks the local source state as running.
  3. **Auto-Polling on Active Runs**: When any source has an active run, a background polling timer (`setInterval(10000)`) polls `/api/ingestion/status` and refreshes table counts without requiring manual page reload. Polling ceases when all sources reach terminal states (`success`, `failed`, `None`).
  4. **409 Toast Handling**: In case of race conditions, 409 responses from the API display a warning toast: `"A run is already in progress"`.

---

## 4. Testing & Verification Plan

1. **Unit & Compiler Tests**:
   - `test_compilers.py`: Verify that compiled DAG text contains `max_active_runs=1` and `dagrun_timeout=timedelta(hours=2)`.
   - `test_api.py`: Verify that `POST /api/trigger/test-run` returns `409 Conflict` when `count_active_runs > 0`, and `200 OK` when `count_active_runs == 0`.
2. **Bundle Re-apply**:
   - Execute workspace bundle re-apply via Platform API to compile the new DAG with `max_active_runs=1`.
   - Verify DAG metadata via Airflow REST API (`GET /api/v1/dags/daily_elt_sales` -> `max_active_runs: 1`).
3. **CDP Simulation & Visual Verification**:
   - Trigger Test Run from Web UI.
   - Confirm button disables and displays loading state.
   - Fire a secondary trigger attempt and verify 409 rejection / toast.
   - Wait for completion and verify auto-refresh of row counts.
   - Capture screenshot evidence.
