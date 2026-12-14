# Downstream-Only Pipeline Modal & Page Improvements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Simplify PipelineFormModal to Downstream-only mode, fix Critical/High bugs (400 on no_dbt, empty downstream models, connection leak, delete flow with 423 force delete), remove all legacy pipeline remnants, and provide rich runs visibility with live logs and dbt per-model status on `/pipelines`.

**Architecture:**
- **Frontend**: `PipelineFormModal.tsx` generates `dbt_selector: source:raw.<dest_table>+` directly from selected sources without offering alternative modes. `pipelines/page.tsx` handles fallback `dag_id`, degraded mode warnings, orphan model coverage alerts, safe delete with 423 force-delete fallback, and expandable runs visibility with `RunTerminal` & dbt results table.
- **Backend**: `store.py` & `dbt_manifest_lineage.py` extract downstream models from `current/build/dbt/lineage.json`. `ingestion_status.py` ensures proper connection release via `try ... finally: pool.putconn(conn)`. `api.py` exposes `/api/dags/{dag_id}/runs` and removes deprecated `pipeline` fields.

**Tech Stack:** Next.js 16 / React 19, FastAPI / Python 3.12, PostgreSQL 18, Apache Airflow 3.3.0 REST API, Playwright CDP.

## Global Constraints
- Trả lời bằng **tiếng Việt**. Tên hàm/model/table giữ tiếng Anh (`snake_case` / `camelCase`).
- Commit local sau mỗi task hoàn thành, **KHÔNG push**.
- Bắt buộc kiểm thử Web UI & bằng chứng trực quan (Playwright E2E screenshots) sau khi hoàn tất thay đổi frontend.

---

### Task 1: Downstream-Only PipelineFormModal & Backend Payload Test

**Files:**
- Modify: `frontend/src/components/ui/PipelineFormModal.tsx`
- Test: `backend/platform/tests/test_api.py`

**Interfaces:**
- Consumes: `sources: PipelineSourceOption[]`
- Produces: Payload `{ dag_id, schedule, dlt_sources, dbt_selector, notify_command? }` sent to `POST /api/workspace/dags`.

- [ ] **Step 1: Write backend test for downstream modal payload in `test_api.py`**
```python
def test_create_dag_downstream_payload(client, monkeypatch):
    import app.store as store
    # Verify POST /api/workspace/dags accepts exact payload from downstream modal
    payload = {
        "name": "finance_daily_elt",
        "spec": {
            "dag_id": "finance_daily_elt",
            "schedule": "@daily",
            "dlt_sources": ["app_events_mysql"],
            "dbt_selector": "source:raw.app_events_mysql+",
            "notify_command": "echo 'done'"
        }
    }
    r = client.post("/api/workspace/dags", json=payload)
    assert r.status_code == 200
    res = r.json()
    assert res["status"] in ("ready", "no_changes")
```

- [ ] **Step 2: Run pytest to verify backend test**
Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_api.py::test_create_dag_downstream_payload -v`
Expected: PASS

- [ ] **Step 3: Refactor `PipelineFormModal.tsx` to Downstream-only**
- Remove `type TransformMode`, `transformMode`, `transformTag`, `customSelector` states and all radio buttons/inputs.
- Keep Name, Schedule, Sources checkboxes, Auto Downstream preview badges, Legacy DAG config notice, and Notify Command.
- Enforce validation: require $\ge 1$ source.
- Preserve `dag_id` on edit: `(initialSpec.dag_id as string) || initialData?.name || name.trim()`.

- [ ] **Step 4: Verify typecheck & build**
Run: `npm --prefix frontend run build`
Expected: Compiled successfully with 0 errors.

- [ ] **Step 5: Commit Task 1**
```bash
git add frontend/src/components/ui/PipelineFormModal.tsx backend/platform/tests/test_api.py
git commit -m "feat(pipelines): simplify PipelineFormModal to Downstream-only mode and add payload test"
```

---

### Task 2: Page `/pipelines` Enhancements (Fallback `dag_id`, Degraded Mode, Safe Delete & Coverage Warning)

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx`
- Modify: `frontend/src/lib/api.ts`

**Interfaces:**
- Consumes: `/api/workspace/lineage`, `/api/dags`, `apiGetDagDocs`, `apiGetIngestionStatus`
- Produces: Robust pipelines page UI with error resilience and safety dialogs.

- [ ] **Step 1: Update `pipelines/page.tsx`**
- Fix fallback `dagId = (doc.spec?.dag_id as string) || doc.name`.
- Remove `apiGetModelDocs()` call and `availableTags` state.
- Add degraded mode warning banner if `docsRes` or `sourcesRes` fails.
- Ensure `pendingParse` is only computed when `dags !== null`.
- Update delete flow:
  - Add `expectedInput={deleteConfirm ?? undefined}` in `ConfirmDangerDialog`.
  - Catch `ApiError.status === 423` (DAG locked / active) and prompt second confirmation for Force Delete (`apiApply(plan_id, true)`).
  - Show error toast if `plan_id` is null or apply fails.
- Add coverage check: Fetch `/api/workspace/lineage`, compute reachable models from `raw.*` nodes, and show info banner if orphan models exist.

- [ ] **Step 2: Verify typecheck & build**
Run: `npm --prefix frontend run build`
Expected: Compiled successfully with 0 errors.

- [ ] **Step 3: Commit Task 2**
```bash
git add frontend/src/app/pipelines/page.tsx
git commit -m "fix(pipelines): update fallback dag_id, degraded mode handling, safe delete with 423 force and coverage banner"
```

---

### Task 3: Extract `downstream_models` from `lineage.json`

**Files:**
- Modify: `backend/platform/app/store.py`
- Modify: `backend/platform/app/compiler/dbt_manifest_lineage.py`
- Modify: `backend/platform/app/ingestion_status.py`
- Modify: `backend/platform/tests/test_dbt_manifest_lineage.py`

**Interfaces:**
- Consumes: `current/build/dbt/lineage.json`
- Produces: `find_downstream_models_from_lineage(dest_table: str, lineage: dict | None) -> list[str]`

- [ ] **Step 1: Write test for `find_downstream_models_from_lineage`**
```python
def test_find_downstream_models_from_lineage_graph():
    from app.compiler.dbt_manifest_lineage import find_downstream_models_from_lineage
    lineage = {
        "origin": "manifest",
        "nodes": [
            {"id": "raw.orders", "name": "orders", "type": "source"},
            {"id": "stg_orders", "name": "stg_orders", "type": "model"},
            {"id": "mart_orders", "name": "mart_orders", "type": "model"},
        ],
        "edges": [
            {"source": "raw.orders", "target": "stg_orders"},
            {"source": "stg_orders", "target": "mart_orders"},
        ]
    }
    models = find_downstream_models_from_lineage("orders", lineage)
    assert set(models) == {"stg_orders", "mart_orders"}
```

- [ ] **Step 2: Implement `get_current_dbt_lineage()` and update `ingestion_status.py`**
- `store.py`: `get_current_dbt_lineage()` reads `current/build/dbt/lineage.json`.
- `dbt_manifest_lineage.py`: `find_downstream_models_from_lineage` performs BFS.
- `ingestion_status.py`: uses `get_current_dbt_lineage()` and `find_downstream_models_from_lineage`.

- [ ] **Step 3: Run pytest to verify**
Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_dbt_manifest_lineage.py backend/platform/tests/test_ingestion_status.py`
Expected: PASS

- [ ] **Step 4: Commit Task 3**
```bash
git add backend/platform/app/store.py backend/platform/app/compiler/dbt_manifest_lineage.py backend/platform/app/ingestion_status.py backend/platform/tests/test_dbt_manifest_lineage.py
git commit -m "fix(lineage): extract downstream models from dbt lineage.json"
```

---

### Task 4: Fix Database Connection Leak in `ingestion_status.py`

**Files:**
- Modify: `backend/platform/app/ingestion_status.py`
- Test: `backend/platform/tests/test_ingestion_status_leak.py`

**Interfaces:**
- Consumes: `_get_pool()`
- Produces: Guaranteed connection release via `try ... finally: pool.putconn(conn)`.

- [ ] **Step 1: Write test for pool connection release**
- Execute 25 consecutive queries to `get_ingestion_runtime_status()` ensuring pool doesn't exhaust.

- [ ] **Step 2: Implement `try ... finally` wrapping `pool.getconn()`**
- Wrap both `_query_pg_raw_metadata` and `get_source_detail` in `ingestion_status.py`.

- [ ] **Step 3: Run pytest to verify**
Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_ingestion_status_leak.py`
Expected: PASS

- [ ] **Step 4: Commit Task 4**
```bash
git add backend/platform/app/ingestion_status.py backend/platform/tests/test_ingestion_status_leak.py
git commit -m "fix(ingestion_status): ensure database connections are always returned to pool"
```

---

### Task 5: Clean Up Pipeline Concept Remnants & Legacy Comments

**Files:**
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/app/pipelines/page.tsx`
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`
- Modify: `backend/platform/app/api.py`
- Modify: `backend/platform/app/bundle/dag_edit.py`

- [ ] **Step 1: Remove deprecated pipeline fields**
- Remove `pipeline?` from frontend `api.ts` interfaces (`SourceRuntimeStatus`, `PipelineSourceOption`, etc.).
- Remove `SourceUpsertBody.pipeline` and `DagUpsertBody.pipeline` from `api.py`.
- Remove `Pipeline` column from `SourceFormModal.tsx` diff table.
- Replace `SAFE_NAME_RE` with `NAME_RE` in `dag_edit.py`.

- [ ] **Step 2: Run tests & frontend build**
Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests`
Run: `npm --prefix frontend run build`
Expected: PASS

- [ ] **Step 3: Commit Task 5**
```bash
git add frontend/src/lib/api.ts frontend/src/app/pipelines/page.tsx frontend/src/components/ui/SourceFormModal.tsx backend/platform/app/api.py backend/platform/app/bundle/dag_edit.py
git commit -m "chore: remove pipeline concept remnants from api interfaces and clean comments"
```

---

### Task 6: Runs Visibility, Live Log & dbt Results (Phase C)

**Files:**
- Modify: `backend/platform/app/api.py`
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/app/pipelines/page.tsx`

**Interfaces:**
- Consumes: `GET /api/dags/{dag_id}/runs`, `GET /api/dag-run/{dag_id}/{dag_run_id}/dbt-results`
- Produces: Expandable DAG row with recent runs, `RunTerminal` live log modal, per-model results table, auto-open and 10s polling.

- [ ] **Step 1: Expose `/api/dags/{dag_id}/runs` endpoint**
```python
@router.get("/dags/{dag_id}/runs")
def dag_runs(dag_id: str, limit: int = 5):
    from app.airflow_client import list_dag_runs
    _require_valid_active_dag_id(dag_id)
    try:
        return {"dag_runs": list_dag_runs(dag_id, limit=limit)}
    except requests.exceptions.RequestException as e:
        raise _map_airflow_error(e) from e
```

- [ ] **Step 2: Integrate `DagRunsDetail`, `RunTerminal` and `DbtRunResultsDetail` in `pipelines/page.tsx`**
- Toggle expand row on DAG table.
- List last 5 execution runs with status badges and timestamps.
- Action buttons: "Logs" (opens `RunTerminal` modal with task selector tabs) and "dbt Results" (toggles per-model table).
- Auto-open on successful trigger; auto-poll runs every 10s if active runs exist.

- [ ] **Step 3: Verify build**
Run: `npm --prefix frontend run build`
Expected: Compiled successfully with 0 errors.

- [ ] **Step 4: Commit Task 6**
```bash
git add backend/platform/app/api.py frontend/src/lib/api.ts frontend/src/app/pipelines/page.tsx
git commit -m "feat(pipelines): add expandable row with recent runs, live logs and dbt per-model results"
```

---

### Task 7: Minor Docs & Selector Whitelist Error Message

**Files:**
- Modify: `backend/platform/app/bundle/validator.py`
- Modify: `PLAN.md`
- Modify: `AGENTS.md`

- [ ] **Step 1: Update validator error message & docs**
- `validator.py:172`: add `\s` in error message string `[A-Za-z0-9_:+.,*@\\s-]`.
- `PLAN.md`: document Downstream-only UI decision.
- `AGENTS.md`: update dlt version pin to 1.30.0 if applicable.

- [ ] **Step 2: Commit Task 7**
```bash
git add backend/platform/app/bundle/validator.py PLAN.md AGENTS.md
git commit -m "docs: document downstream-only decision, update selector error message and version pins"
```

---

### Task 8: Verification & Visual Evidence (Playwright E2E Testing)

**Files:**
- Modify: `scripts/e2e_pipelines_test.mjs`
- Create/Update: `walkthrough.md`

- [ ] **Step 1: Run full pytest test suite**
Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests`
Expected: 250+ passed, 0 failed.

- [ ] **Step 2: Rebuild docker containers**
Run: `docker compose up -d --build platform-api platform-web`
Expected: Containers healthy.

- [ ] **Step 3: Run Playwright browser automation**
Run: `node scripts/e2e_pipelines_test.mjs`
Expected: E2E test runs through all user interactions (expand runs, open live logs, view dbt results, open create modal, preview plan diff) and captures screenshots.

- [ ] **Step 4: Update `walkthrough.md` with visual screenshots**
- Embed captured screenshots into `walkthrough.md`.

- [ ] **Step 5: Final commit**
```bash
git add scripts/e2e_pipelines_test.mjs
git commit -m "test(e2e): update pipelines browser automation test script"
```
