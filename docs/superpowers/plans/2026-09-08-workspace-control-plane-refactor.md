# Workspace Control Plane Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Workspace review complete for runtime inputs, keep version activation safe, and split the Workspace route into focused feature modules.

**Architecture:** Preserve the current Plan/Apply/version-store design. Extend the Plan response with deterministic runtime-file changes, validate and resolve Python source files from the active bundle, and make rollback/migration behavior use the existing deployment safety model. Move page state, types, queries and pure presentation rules into `features/workspace` while retaining the current two-tab UI.

**Tech Stack:** FastAPI/Pydantic/Pytest, Next.js 16/React 19, TanStack Query v5, Vitest, Playwright/CDP.

**Spec:** `docs/superpowers/specs/2026-09-08-workspace-control-plane-design.md`

## Global Constraints

- Keep `Plan -> Review -> Apply -> immutable version`; do not add IAM, approval systems, event stores or new state libraries.
- Preserve current Workspace tabs and visual language.
- Backend tests run in `platform-api` with `PYTHONPATH=/srv`; frontend checks run from `frontend/`.
- Every behavioral backend change follows RED → GREEN → verification.
- Any frontend change requires real browser interaction and screenshot evidence before completion.
- Commit locally after each completed major task; never push.

---

### Task 1: Represent runtime-file changes in every Plan

**Files:**
- Modify: `backend/platform/app/bundle/diff.py`
- Modify: `backend/platform/app/api.py`
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/app/workspace/page.tsx`
- Test: `backend/platform/tests/test_zipper_diff.py`
- Test: `backend/platform/tests/test_api.py`

**Interfaces:**
- Produces `runtime_file_diff(next_entries, current_entries) -> list[dict[str, str]]` with `path`, `action` (`ADD|MODIFY|DELETE`), and `kind` (`dbt_test|python_source`).
- Extends Plan response with `file_changes: list[RuntimeFileChange]` and `file_summary: {add, modify, delete}`.

- [ ] **Step 1: Write failing diff tests**

```python
def test_runtime_file_diff_reports_singular_test_addition():
    changes = runtime_file_diff(
        {"tests/assert_orders.sql": b"select 1"},
        {},
    )
    assert changes == [{"path": "tests/assert_orders.sql", "action": "ADD", "kind": "dbt_test"}]

def test_runtime_file_diff_ignores_unreferenced_files():
    assert runtime_file_diff({"notes.md": b"x"}, {}) == []
```

- [ ] **Step 2: Verify RED**

Run: `docker compose exec -T -w /srv platform-api sh -lc 'PLATFORM_API_TOKEN= PYTHONPATH=/srv pytest -q tests/test_zipper_diff.py -k runtime_file_diff'`

Expected: import failure because `runtime_file_diff` does not exist.

- [ ] **Step 3: Implement deterministic runtime-file selection and diff**

```python
def runtime_file_diff(next_entries: dict[str, bytes], current_entries: dict[str, bytes]) -> list[dict[str, str]]:
    # Include tests/*.sql and safe python code_file entries referenced by parsed sources.
    # Compare SHA-256 bytes by path; sort changes by path.
```

Use the parsed `WorkspaceDoc` to identify declared Python `code_file` paths. Do not treat arbitrary bundle files as executable.

- [ ] **Step 4: Verify GREEN**

Run the command from Step 2. Expected: PASS.

- [ ] **Step 5: Write failing API/response test**

```python
def test_plan_reports_singular_test_file_change(client):
    response = client.post("/api/plan", files={"file": ("bundle.zip", bundle_with_test, "application/zip")})
    assert response.json()["file_changes"] == [{"path": "tests/assert_orders.sql", "action": "ADD", "kind": "dbt_test"}]
```

- [ ] **Step 6: Verify RED and wire API**

Add `file_changes`/`file_summary` inside `_diff_and_save_plan_locked`; extend TypeScript `PlanResult`; render a small “Runtime files” section and include its changes in the apply-confirmation count.

Run: `docker compose exec -T -w /srv platform-api sh -lc 'PLATFORM_API_TOKEN= PYTHONPATH=/srv pytest -q tests/test_api.py -k singular_test_file_change'`

Expected before implementation: key missing; after implementation: PASS.

- [ ] **Step 7: Commit**

```bash
git add backend/platform/app/bundle/diff.py backend/platform/app/api.py backend/platform/tests/test_zipper_diff.py backend/platform/tests/test_api.py frontend/src/lib/api.ts frontend/src/app/workspace/page.tsx
git commit -m "feat(workspace): review runtime file changes in plans"
```

### Task 2: Make versioned Python sources and lifecycle safety consistent

**Files:**
- Modify: `backend/platform/app/bundle/schema.py`
- Modify: `backend/platform/app/bundle/validator.py`
- Modify: `backend/platform/app/compiler/dlt_compiler.py`
- Modify: `backend/platform/app/apply_engine.py`
- Modify: `backend/platform/app/api.py`
- Test: `backend/platform/tests/test_dlt_compiler_3tier.py`
- Test: `backend/platform/tests/test_store_apply.py`
- Test: `backend/platform/tests/test_api.py`

**Interfaces:**
- `WorkspaceDoc.load_from_entries()` records a parse error when declared Python `code_file` is absent/non-UTF-8/not `.py`.
- `rollback(apply_id, force=False)` returns `blocked` if a DAG run is active.
- `apply_plan()` runs required vector migration before `activate_version()`; migration exceptions return `invalid_bundle`.

- [ ] **Step 1: Write failing bundle and compiler tests**

```python
def test_python_source_requires_existing_utf8_python_file():
    ws = WorkspaceDoc.load_from_entries(python_source_yaml_without_code_file)
    assert any("code_file" in error for error in ws.parse_errors)

def test_compiled_python_source_reads_active_bundle():
    code = compile_dlt_source(SourceSpec(source_type="python", code_file="sources/custom/crm.py"), "crm")
    assert 'Path(workspace_dir) / "current" / "bundle"' in code
```

- [ ] **Step 2: Verify RED**

Run: `docker compose exec -T -w /srv platform-api sh -lc 'PLATFORM_API_TOKEN= PYTHONPATH=/srv pytest -q tests/test_dlt_compiler_3tier.py -k python'`

Expected: active-bundle assertion fails.

- [ ] **Step 3: Implement source contract**

Hydrate/validate Python `code_file` in `WorkspaceDoc.load_from_entries`; retain traversal checks; modify generated loader to use active bundle. Do not copy custom code into `build/`.

- [ ] **Step 4: Write rollback and migration RED tests**

```python
def test_rollback_blocked_when_active_run(monkeypatch):
    monkeypatch.setattr(apply_engine, "_guard_active_runs", lambda: (True, ["run active"]))
    assert rollback(existing_apply_id)["status"] == "blocked"

def test_apply_keeps_old_current_when_required_migration_fails(monkeypatch):
    monkeypatch.setattr(apply_engine, "apply_vector_profile_migrations", raise_database_error)
    assert apply_plan(vector_plan_id)["status"] == "failed"
    assert store.get_active_apply_id() == old_apply_id
```

- [ ] **Step 5: Verify RED, then implement lifecycle order**

Call `_guard_active_runs` inside rollback; map `blocked` to HTTP 423. Execute vector migration before `store.activate_version`; return a structured failed result on migration error. Keep embedding sync best-effort after activation.

Run: `docker compose exec -T -w /srv platform-api sh -lc 'PLATFORM_API_TOKEN= PYTHONPATH=/srv pytest -q tests/test_store_apply.py tests/test_api.py -k "rollback or migration"'`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/platform/app/bundle/schema.py backend/platform/app/bundle/validator.py backend/platform/app/compiler/dlt_compiler.py backend/platform/app/apply_engine.py backend/platform/app/api.py backend/platform/tests/test_dlt_compiler_3tier.py backend/platform/tests/test_store_apply.py backend/platform/tests/test_api.py
git commit -m "fix(workspace): align versioned sources and lifecycle safety"
```

### Task 3: Establish feature-owned Workspace state and pure contracts

**Files:**
- Create: `frontend/src/features/workspace/api/workspaceApi.ts`
- Create: `frontend/src/features/workspace/api/workspaceKeys.ts`
- Create: `frontend/src/features/workspace/model/workspaceTypes.ts`
- Create: `frontend/src/features/workspace/model/workspaceNavigation.ts`
- Create: `frontend/src/features/workspace/hooks/useWorkspaceNavigation.ts`
- Modify: `frontend/src/lib/api.ts`
- Test: `frontend/tests/workspace/workspaceNavigation.test.ts`

**Interfaces:**
- `parseWorkspaceSearch(params) -> {tab: "overview"|"history", file: string|null}`.
- `workspaceKeys.tree()`, `.file(path)`, `.history()` own React Query keys.
- `workspaceApi` owns Workspace request/response types and calls; `lib/api.ts` only keeps generic transport and compatibility re-exports during migration.

- [ ] **Step 1: Write failing pure-navigation tests**

```ts
it("falls back safely for unknown tab and decodes a selected file", () => {
  expect(parseWorkspaceSearch(new URLSearchParams("tab=invalid&file=models/orders.yaml")))
    .toEqual({ tab: "overview", file: "models/orders.yaml" });
});

it("builds a stable URL with tab and optional file", () => {
  expect(buildWorkspaceSearch({ tab: "history", file: null })).toBe("?tab=history");
});
```

- [ ] **Step 2: Verify RED**

Run: `cd frontend && npm run test:unit -- tests/workspace/workspaceNavigation.test.ts`

Expected: module-not-found failure.

- [ ] **Step 3: Implement model/API ownership and URL hook**

Create pure parser/serializer first, then a hook using `useRouter`/`useSearchParams` to write shallow URL state. Preserve default Overview behavior.

- [ ] **Step 4: Verify GREEN and architecture checks**

Run: `cd frontend && npm run test:unit -- tests/workspace/workspaceNavigation.test.ts && npm run typecheck`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/features/workspace frontend/src/lib/api.ts frontend/tests/workspace/workspaceNavigation.test.ts
git commit -m "refactor(workspace): add feature-owned navigation and api contracts"
```

### Task 4: Split the Workspace route and harden editor workflow

**Files:**
- Create: `frontend/src/features/workspace/components/WorkspaceTree.tsx`
- Create: `frontend/src/features/workspace/components/WorkspaceEditor.tsx`
- Create: `frontend/src/features/workspace/components/WorkspacePlanReview.tsx`
- Create: `frontend/src/features/workspace/components/WorkspaceHistory.tsx`
- Create: `frontend/src/features/workspace/hooks/useWorkspaceQueries.ts`
- Modify: `frontend/src/app/workspace/page.tsx`
- Test: `frontend/tests/workspace/workspaceNavigation.test.ts`

**Interfaces:**
- `WorkspaceEditor` receives `{path, content, originalContent, onChange, onCreatePlan, onRequestClose}` and never owns network state.
- `useWorkspaceQueries({selectedFilePath, historyEnabled})` enables history only for the History tab.
- The page shell owns dialogs and plan/apply mutations; feature components only emit user intent.

- [ ] **Step 1: Add the failing pure dirty-navigation test**

```ts
it("requires confirmation when leaving a dirty editor", () => {
  expect(requiresDiscardConfirmation("new", "original", "models/customers.yaml"))
    .toBe(true);
  expect(requiresDiscardConfirmation("same", "same", "models/orders.yaml"))
    .toBe(false);
});
```

- [ ] **Step 2: Verify RED and implement the pure guard**

Run: `cd frontend && npm run test:unit -- tests/workspace/workspaceNavigation.test.ts`

Expected before implementation: missing export; after implementation: PASS.

- [ ] **Step 3: Extract components without visual redesign**

Move the existing JSX into the four components. Preserve keyboard save, search/group behavior, drag/drop plan import, confirmation dialogs, and two tabs. Replace direct `setSelectedFilePath` calls with one navigation request that opens a discard confirmation when dirty.

- [ ] **Step 4: Make history lazy and state URL-backed**

Use `enabled: activeTab === "history"`; initialize/select tab and file from search params; update URL after confirmed navigation. Keep 30-second global query freshness and disabled focus refetch.

- [ ] **Step 5: Verify frontend quality gates**

Run: `cd frontend && npm run check && npm run build`

Expected: PASS.

- [ ] **Step 6: Browser QA and screenshot**

Use CDP/Playwright against `/workspace`: select a file, edit text, attempt to switch file and cancel discard, create a plan, open History, and return to Overview. Capture a screenshot showing the refactored page and Plan review file changes.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/app/workspace/page.tsx frontend/src/features/workspace frontend/tests/workspace
git commit -m "refactor(workspace): split studio and protect editor drafts"
```

### Task 5: Restore a reliable production verification gate

**Files:**
- Modify: `backend/platform/tests/test_api.py`
- Modify: `backend/platform/tests/conftest.py`
- Modify: `frontend/tests/architecture/import-boundaries.test.ts`
- Test: same files

**Interfaces:**
- API tests explicitly control `PLATFORM_API_TOKEN` instead of inheriting container configuration.
- Workspace feature import direction is tested: route may consume feature modules; feature modules must not import the route.

- [ ] **Step 1: Write a failing hermetic-token test**

```python
def test_api_client_fixture_is_open_only_when_test_requests_it(client):
    assert client.get("/api/health").status_code == 200
```

- [ ] **Step 2: Verify RED in production-like container env**

Run: `docker compose exec -T -w /srv platform-api sh -lc 'PYTHONPATH=/srv pytest -q tests/test_api.py -k plan_returns_plan_id_and_diff'`

Expected: current 401 exposes inherited-token dependency.

- [ ] **Step 3: Make test setup explicit and update stale logs expectation**

Use an autouse fixture that removes `PLATFORM_API_TOKEN` except token-specific tests; update the DAG log response assertion to include documented metadata fields.

- [ ] **Step 4: Run final verification**

Run:

```bash
docker compose exec -T -w /srv platform-api sh -lc 'PYTHONPATH=/srv pytest -q tests/test_workspace_edit_api.py tests/test_zipper_diff.py tests/test_plan_store.py tests/test_store_apply.py tests/test_api.py'
cd frontend && npm run check && npm run build && npm run test:unit
```

Expected: all selected backend and frontend checks pass.

- [ ] **Step 5: Commit**

```bash
git add backend/platform/tests/test_api.py backend/platform/tests/conftest.py frontend/tests/architecture/import-boundaries.test.ts
git commit -m "test(workspace): make production verification reproducible"
```
