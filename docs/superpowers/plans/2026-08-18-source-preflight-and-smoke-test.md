# Source Preflight Check & Smoke Test Run Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement a 2-tier testing mechanism for data ingestion sources: (Tier A) Preflight configuration checking before Apply (zero data loaded, validates connection, table, incremental column, primary key) and (Tier B) Smoke Test Run after Apply (loads $\le 100$ sample rows to isolated `raw_smoke` schema and skips dbt models).

**Architecture:** 
- Tier A uses a static DAG `backend/airflow/dags/preflight_check.py` running on `airflow-worker` (where database drivers and `PLATFORM_CONN_*` exist), triggered via `POST /api/trigger/preflight` and displayed in `SourceFormModal.tsx`.
- Tier B updates `dlt_compiler.py` and `dag_compiler.py` to support `test_mode: bool = False` (which adds `.add_limit(100)`, sets `dataset_name="raw_smoke"`, sets `pipeline_name=f"{name}__smoke"`, and skips dbt build/test via Jinja templating in DAG).

**Tech Stack:** FastAPI, Pydantic, Python 3.11, Apache Airflow 3.3.0, dlt 1.30.0, SQLAlchemy, Next.js 14, React, Playwright.

## Global Constraints
- Commit local after each task; DO NOT push.
- Keep model, table, and function names in English (`snake_case`).
- Ensure all host bindings use `127.0.0.1`.
- Mandatory browser automation verification and screenshot evidence after UI changes.

---

### Task 1: Tier B Compiler Support for Test Mode (`dlt_compiler.py` & `dag_compiler.py`)

**Files:**
- Modify: `backend/platform/app/compiler/dlt_compiler.py`
- Modify: `backend/platform/app/compiler/dag_compiler.py`
- Test: `backend/platform/tests/test_compilers.py`
- Test: `backend/platform/tests/test_dlt_compiler_3tier.py`

- [ ] **Step 1: Write failing compiler unit tests**
Add test in `backend/platform/tests/test_compilers.py` verifying that:
- Generated dlt source code has `def ingest(test_mode: bool = False) -> None:` and contains `__smoke`, `.add_limit(100)`, and `"raw_smoke"` when `test_mode` is True.
- Generated DAG contains `test_mode = bool((context["dag_run"].conf or {}).get("test"))` in `make_dlt_callable`, and `dbt_build`/`dbt_test` use Jinja `{% if dag_run.conf.get("test") %}echo "[smoke] skip dbt"{% else %}`.

- [ ] **Step 2: Run pytest to verify tests fail**
Run: `backend/platform/.venv/bin/pytest backend/platform/tests/test_compilers.py -k test_mode`

- [ ] **Step 3: Update `dlt_compiler.py` to generate `ingest(test_mode: bool = False)`**
Update all 4 compiler variants (`_compile_sql`, `_compile_multi_entity`, `_compile_filesystem`, `_compile_python`):
```python
def ingest(test_mode: bool = False) -> None:
    res = build_resource()
    if test_mode:
        res.add_limit(100)
    pipeline = dlt.pipeline(
        pipeline_name=f"{pipeline_name}__smoke" if test_mode else {pipeline_name!r},
        destination="postgres",
        dataset_name="raw_smoke" if test_mode else "raw",
    )
    pipeline.run(res)
```

- [ ] **Step 4: Update `dag_compiler.py` to pass `test_mode` and conditionally skip dbt**
```python
def make_dlt_callable(source: str):
    def callable_func(**context) -> None:
        import sys
        root = str(BUILD_DIR)
        if root not in sys.path:
            sys.path.insert(0, root)
        mod = __import__(f"sources.{source}", fromlist=[source])
        conf = (context.get("dag_run") and context["dag_run"].conf) or {}
        test_mode = bool(conf.get("test"))
        mod.ingest(test_mode=test_mode)
    return callable_func
```
And wrap `dbt_build` and `dbt_test` commands with Jinja template check.

- [ ] **Step 5: Run pytest to verify compiler tests pass**
Run: `backend/platform/.venv/bin/pytest backend/platform/tests/test_compilers.py backend/platform/tests/test_dlt_compiler_3tier.py`

- [ ] **Step 6: Commit Task 1**
```bash
git add backend/platform/app/compiler/ backend/platform/tests/
git commit -m "feat(compiler): add test_mode smoke test support to dlt and dag compilers"
```

---

### Task 2: Tier B Backend & Frontend Polish for Test Run

**Files:**
- Modify: `backend/platform/app/api.py`
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/app/dlt/[source]/page.tsx`

- [ ] **Step 1: Verify `POST /api/trigger/test-run` passes `conf={"test": true}`**
Ensure `trigger_dag_run(dag_id, conf={"test": True})` is sent.

- [ ] **Step 2: Update "Test Run" button in frontend with tooltip & disable state**
In `frontend/src/app/dlt/page.tsx` and `frontend/src/app/dlt/[source]/page.tsx`:
- Show tooltip: *"Nạp thử ~100 dòng vào schema raw_smoke, bỏ qua dbt — không ảnh hưởng dữ liệu production"*.
- Disable button with tooltip *"Cần gán Source vào một Pipeline (DAG) trước khi Test Run"* if `source.dag_assignment` is null or empty.

- [ ] **Step 3: Commit Task 2**
```bash
git add backend/platform/app/api.py frontend/src/app/dlt/
git commit -m "feat(ui): add smoke test run tooltip and dag validation"
```

---

### Task 3: Tier A Static Preflight DAG (`backend/airflow/dags/preflight_check.py`)

**Files:**
- Create: `backend/airflow/dags/preflight_check.py`

- [ ] **Step 1: Write `backend/airflow/dags/preflight_check.py`**
Implement static DAG with 5 checks:
1. Connect (`SELECT 1`)
2. Table existence (`sqlalchemy.inspect(engine).has_table(table, schema=source_schema)`)
3. Incremental column existence & data type check
4. Primary key column existence
5. Sample preview (`SELECT * FROM table LIMIT 5`)
Raise exception on any failure with clear log formatting.

- [ ] **Step 2: Test parsing of `preflight_check.py` in worker**
Run: `docker compose exec -T airflow-worker python3 /opt/airflow/dags/preflight_check.py`

- [ ] **Step 3: Commit Task 3**
```bash
git add backend/airflow/dags/preflight_check.py
git commit -m "feat(airflow): add static preflight_check DAG for zero-data source validation"
```

---

### Task 4: Tier A Backend API (`POST /api/trigger/preflight`)

**Files:**
- Modify: `backend/platform/app/api.py`
- Test: `backend/platform/tests/test_api.py`

- [ ] **Step 1: Write failing unit test for `/api/trigger/preflight` in `test_api.py`**
- Test with unknown connection (returns 404).
- Test with malicious table name (returns 400).
- Test happy path mocking `airflow_client.trigger_dag_run`.

- [ ] **Step 2: Implement `PreflightBody` and `POST /api/trigger/preflight` in `api.py`**
Validate connection against `get_settings().known_connections()`, regex check identifiers, and trigger DAG `preflight_check`.

- [ ] **Step 3: Run pytest to verify API tests pass**
Run: `backend/platform/.venv/bin/pytest backend/platform/tests/test_api.py -k preflight`

- [ ] **Step 4: Commit Task 4**
```bash
git add backend/platform/app/api.py backend/platform/tests/test_api.py
git commit -m "feat(api): add POST /api/trigger/preflight endpoint"
```

---

### Task 5: Tier A Frontend "Test Source" in `SourceFormModal.tsx`

**Files:**
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`

- [ ] **Step 1: Add `apiTriggerPreflight` in `frontend/src/lib/api.ts`**
- [ ] **Step 2: Add "Test Source" button and inline log terminal in `SourceFormModal.tsx`**
Render inline terminal with live log polling for task `preflight` upon triggering.

- [ ] **Step 3: Commit Task 5**
```bash
git add frontend/src/lib/api.ts frontend/src/components/ui/SourceFormModal.tsx
git commit -m "feat(ui): add Test Source preflight button and terminal in SourceFormModal"
```

---

### Task 6: E2E Verification & Visual Evidence (Playwright)

**Files:**
- Modify: `walkthrough.md`

- [ ] **Step 1: Run full pytest suite across platform backend**
- [ ] **Step 2: Run Playwright CDP browser test for preflight & smoke test**
- [ ] **Step 3: Capture screenshots and update `walkthrough.md`**
- [ ] **Step 4: Commit all final artifacts**
