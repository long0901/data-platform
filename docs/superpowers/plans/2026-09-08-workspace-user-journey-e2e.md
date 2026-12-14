# Workspace User-Journey E2E Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phân loại `data/` đúng nghĩa trong Workspace và chứng minh control-plane Workspace bằng browser E2E cô lập.

**Architecture:** Backend `/api/workspace/tree` là nguồn taxonomy duy nhất; frontend chỉ render theo `kind`. Compose E2E riêng chạy API/Web trên port và volume riêng, còn Playwright thao tác toàn bộ journey qua UI để active workspace tại `workspace/` không bị động tới.

**Tech Stack:** FastAPI/Pydantic, Next.js 16/React 19, TanStack Query, Vitest, Playwright Chromium, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-09-08-workspace-user-journey-e2e-design.md`

## Global Constraints

- Giữ version production đã pin; không thêm runtime dependency cho app.
- `data/**` là asset filesystem ingestion/demo; chỉ `seeds/**` hoặc `kind: dbt_seed` là dbt seed.
- E2E không dùng port `3010`/`8010`, không mount hay xóa `./workspace`, không gọi demo seeder hay trigger DAG.
- Browser thao tác hover/click/type có delay; assert URL/a11y/state và lưu screenshot/trace ở `artifacts/e2e/workspace/`, là path gitignored.
- Mỗi task TDD, commit local, không push.

---

## File structure

- Modify `backend/platform/app/api.py`: `data_file` và `stats.data_files`.
- Modify `backend/platform/tests/test_api.py`: API taxonomy contract.
- Create `frontend/src/features/workspace/model/workspaceFileGrouping.ts`: grouping pure function.
- Modify `frontend/src/features/workspace/model/workspaceTypes.ts`, `frontend/src/app/workspace/page.tsx`: Data files type, stats và accordion.
- Create `frontend/tests/workspace/workspaceFileGrouping.test.ts`.
- Create `docker-compose.workspace-e2e.yml`, `scripts/run-workspace-e2e.sh`: isolated stack/lifecycle.
- Create `frontend/playwright.workspace.config.ts`, `frontend/e2e/workspace.fixture.zip.ts`, `frontend/e2e/workspace.user-journey.spec.ts`.
- Modify `frontend/package.json`, `frontend/package-lock.json`, `.gitignore`.

### Task 1: Tree taxonomy cho Data files

**Files:**
- Modify: `backend/platform/app/api.py:271-337`
- Modify: `backend/platform/tests/test_api.py`

**Interfaces:**
- Produces `WorkspaceTreeResponse.stats.data_files: int`.
- Produces `kind: "data_file"` only when a bundle path begins `data/`.

- [ ] **Step 1: Write the failing API contract test**

```python
def test_workspace_tree_classifies_data_assets_separately(tmp_path, monkeypatch):
    _activate_entries({
        "system.yaml": b"kind: system\nversion: 1\nmetadata: {name: ws}\nspec: {}\n",
        "data/example.csv": b"id,name\n1,one\n",
        "seeds/regions.csv": b"code,name\nVN,Vietnam\n",
    }, tmp_path, monkeypatch)

    body = client.get("/api/workspace/tree").json()
    kinds = {item["path"]: item["kind"] for item in body["files"]}
    assert kinds["data/example.csv"] == "data_file"
    assert kinds["seeds/regions.csv"] == "dbt_seed"
    assert body["stats"]["data_files"] == 1
```

- [ ] **Step 2: Run test to verify it fails**

Run: `docker compose exec -T -w /srv platform-api sh -lc 'PYTHONPATH=/srv pytest -q tests/test_api.py::test_workspace_tree_classifies_data_assets_separately'`

Expected: FAIL because `data/example.csv` is `other` and `data_files` is absent.

- [ ] **Step 3: Write minimal implementation**

```python
stats = {"dags": 0, "sources": 0, "models": 0, "seeds": 0,
         "data_files": 0, "vectors": 0, "dashboards": 0, "other": 0,
         "total_files": 0, "total_bytes": 0}

elif rel_path.startswith("data/"):
    kind = "data_file"

elif kind == "data_file":
    stats["data_files"] += 1
```

Add `data_files: 0` to the empty response. Keep `seeds/` behavior and compiler unchanged.

- [ ] **Step 4: Run backend regression**

Run: `docker compose exec -T -w /srv platform-api sh -lc 'PYTHONPATH=/srv pytest -q tests/test_api.py -k "workspace_tree or plan_reports_singular_test_file_change"'`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/api.py backend/platform/tests/test_api.py
git commit -m "feat(workspace): classify data assets separately"
```

### Task 2: Frontend grouping and presentation

**Files:**
- Create: `frontend/src/features/workspace/model/workspaceFileGrouping.ts`
- Modify: `frontend/src/features/workspace/model/workspaceTypes.ts`
- Modify: `frontend/src/app/workspace/page.tsx:145-158,280-315,670-780`
- Create: `frontend/tests/workspace/workspaceFileGrouping.test.ts`

**Interfaces:**
- Consumes `WorkspaceFileItem[]` and query string.
- Produces `WorkspaceFileGroups` where `dataFiles`, `seeds`, and `other` are mutually exclusive.

- [ ] **Step 1: Write the failing grouping test**

```ts
import { describe, expect, it } from "vitest";
import { groupWorkspaceFiles } from "@/features/workspace/model/workspaceFileGrouping";

it("separates data assets from dbt seeds and config files", () => {
  const groups = groupWorkspaceFiles([
    { path: "data/example.csv", name: "example", size: 1, extension: "csv", kind: "data_file" },
    { path: "seeds/regions.csv", name: "regions", size: 1, extension: "csv", kind: "dbt_seed" },
    { path: "system.yaml", name: "system", size: 1, extension: "yaml", kind: "other" },
  ], "");
  expect(groups.dataFiles.map((file) => file.path)).toEqual(["data/example.csv"]);
  expect(groups.seeds.map((file) => file.path)).toEqual(["seeds/regions.csv"]);
  expect(groups.other.map((file) => file.path)).toEqual(["system.yaml"]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:unit -- workspaceFileGrouping.test.ts`

Expected: FAIL with module-not-found.

- [ ] **Step 3: Write minimal implementation**

```ts
export type WorkspaceFileGroups = {
  pipelines: WorkspaceFileItem[]; ingestion: WorkspaceFileItem[];
  transformation: WorkspaceFileItem[]; seeds: WorkspaceFileItem[];
  dataFiles: WorkspaceFileItem[]; vectors: WorkspaceFileItem[];
  dashboards: WorkspaceFileItem[]; other: WorkspaceFileItem[];
};

export function groupWorkspaceFiles(files: WorkspaceFileItem[], query: string): WorkspaceFileGroups {
  const filtered = query.trim() ? files.filter(/* match path/name */) : files;
  return { /* data_file/data paths only in dataFiles; exclude them from other */ };
}
```

Extend `WorkspaceFileKind` with `data_file`, add `data_files?: number`, add `dataFiles` to expanded defaults, and render `DATA FILES` after `SEEDS` by reusing `renderWorkspaceFileList`. Rename the fallback group to `CONFIG & OTHER FILES`.

- [ ] **Step 4: Run frontend verification**

Run: `npm run check && npm run build`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/app/workspace/page.tsx frontend/src/features/workspace/model frontend/tests/workspace/workspaceFileGrouping.test.ts
git commit -m "feat(workspace): show data files separately from seeds"
```

### Task 3: Isolated Workspace E2E runtime

**Files:**
- Create: `docker-compose.workspace-e2e.yml`
- Create: `scripts/run-workspace-e2e.sh`
- Modify: `frontend/package.json`, `.gitignore`

**Interfaces:**
- `npm run test:e2e:workspace` starts and stops isolated stack.
- E2E web is `http://127.0.0.1:3110`; E2E API is `http://127.0.0.1:8110`.

- [ ] **Step 1: Write failing harness command**

```json
{ "scripts": { "test:e2e:workspace": "bash ../scripts/run-workspace-e2e.sh" } }
```

Run: `npm run test:e2e:workspace`

Expected: FAIL because the harness is absent.

- [ ] **Step 2: Create isolated Compose services**

```yaml
services:
  platform-api-e2e:
    image: archetype/platform-api:0.2.0
    environment:
      PLATFORM_WORKSPACE_DIR: /opt/platform/workspace-e2e
      PLATFORM_API_TOKEN: workspace-e2e-token
      PLATFORM_DBT_PARSE: "off"
    volumes:
      - workspace_e2e_state:/opt/platform/workspace-e2e
    ports: ["127.0.0.1:8110:8000"]
  platform-web-e2e:
    image: archetype/platform-web:0.2.0
    environment:
      PLATFORM_API_URL: http://platform-api-e2e:8000
      PLATFORM_API_TOKEN: workspace-e2e-token
    ports: ["127.0.0.1:3110:3000"]
volumes:
  workspace_e2e_state: {}
```

Use a distinct Compose project name. Do not use `extends: platform-api`, because that would inherit the production workspace bind mount. Add only dependencies truly required by Apply guard; a stub must return only the read-only active-run responses needed by the API and must never trigger a DAG.

- [ ] **Step 3: Implement cleanup-safe harness**

```bash
#!/usr/bin/env bash
set -euo pipefail
project=archetype-workspace-e2e
compose=(docker compose -p "$project" -f docker-compose.workspace-e2e.yml)
cleanup() { "${compose[@]}" down --volumes --remove-orphans; }
trap cleanup EXIT INT TERM
"${compose[@]}" up -d --build
# poll :8110 /api/health with workspace-e2e-token for at most 90 seconds
(cd frontend && npx playwright test -c playwright.workspace.config.ts)
```

On timeout print `"${compose[@]}" logs --no-color`. Before browser start, require health success at `:8110`; never send an E2E request to `:8010` or `:3010`. Ignore `/artifacts/e2e/`.

- [ ] **Step 4: Run harness smoke**

Run: `npm run test:e2e:workspace`

Expected: Compose reaches Playwright discovery and uses only E2E ports.

- [ ] **Step 5: Commit**

```bash
git add docker-compose.workspace-e2e.yml scripts/run-workspace-e2e.sh frontend/package.json .gitignore
git commit -m "test(workspace): add isolated browser e2e harness"
```

### Task 4: Fixture and browser user journey

**Files:**
- Create: `frontend/playwright.workspace.config.ts`
- Create: `frontend/e2e/workspace.fixture.zip.ts`
- Create: `frontend/e2e/workspace.user-journey.spec.ts`
- Modify: `frontend/package.json`, `frontend/package-lock.json`

**Interfaces:**
- `createWorkspaceFixtureZip(): Promise<Buffer>` returns valid ZIP.
- Five Playwright cases run at E2E web host and emit screenshot/trace.

- [ ] **Step 1: Write failing Plan/Apply scenario**

```ts
test("plans and applies a fixture bundle without touching production ports", async ({ page }) => {
  await page.goto("http://127.0.0.1:3110/workspace");
  await page.getByText("Upload Workspace Bundle (.zip)").setInputFiles({
    name: "workspace-e2e.zip", mimeType: "application/zip", buffer: await createWorkspaceFixtureZip(),
  });
  await page.getByRole("button", { name: "Generate Plan" }).click();
  await expect(page.getByRole("button", { name: "Apply Plan" })).toBeEnabled();
  await page.getByRole("button", { name: "Apply Plan" }).click();
  await expect(page.getByText("DATA FILES")).toBeVisible();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:e2e:workspace -- --grep "plans and applies"`

Expected: FAIL because config/fixture/test are absent.

- [ ] **Step 3: Implement fixture and five scenarios**

Fixture includes `system.yaml`, `data/example.csv`, `seeds/regions.yaml`, `seeds/regions.csv`, one source, model and dag. The seed YAML is:

```yaml
kind: dbt_seed
version: 1
metadata: { name: regions }
spec: { schema_name: dwh, csv_file: seeds/regions.csv }
```

Implement exact scenario names:

```ts
test("plans and applies a fixture bundle without touching production ports", ...)
test("preserves or discards a dirty editor draft by explicit choice", ...)
test("saves a file through Plan and returns to a clean editor", ...)
test("searches history and rolls back the newest apply", ...)
test("rejects invalid upload and keeps Apply disabled without a valid plan", ...)
```

Use `page.mouse.move`, hover, and delayed `keyboard.type`. Assert URL query, tab `aria-selected`, dirty dialog, plan confirmation, history apply ID and rollback marker. Configure `trace: "on-first-retry"` and screenshot after every successful mutation.

- [ ] **Step 4: Run full browser journey**

Run: `npm run test:e2e:workspace`

Expected: five scenarios PASS; artifacts exist below `artifacts/e2e/workspace/`; Compose project has no containers after command exits.

- [ ] **Step 5: Commit**

```bash
git add frontend/playwright.workspace.config.ts frontend/e2e frontend/package.json frontend/package-lock.json
git commit -m "test(workspace): cover isolated user journey in browser"
```

### Task 5: Final production-oriented verification

**Files:**
- Modify only files proved necessary by a failed verification; otherwise no source changes.

- [ ] **Step 1: Run targeted backend contracts**

Run: `docker compose exec -T -w /srv platform-api sh -lc 'PYTHONPATH=/srv pytest -q tests/test_api.py -k "workspace_tree or plan_reports_singular_test_file_change" tests/test_zipper_diff.py tests/test_store_apply.py'`

Expected: PASS.

- [ ] **Step 2: Run frontend production checks**

Run: `cd frontend && npm run check && npm run build`

Expected: PASS.

- [ ] **Step 3: Run isolated browser E2E and inspect artifacts**

Run: `cd frontend && npm run test:e2e:workspace`

Expected: PASS; inspect a History/rollback screenshot and a dirty-draft screenshot with image viewer.

- [ ] **Step 4: Verify non-interference**

```bash
before=$(curl -fsS http://127.0.0.1:3010/api/workspace/tree | sed -n 's/.*"active_apply_id":"\([^"]*\)".*/\1/p')
cd frontend && npm run test:e2e:workspace
after=$(curl -fsS http://127.0.0.1:3010/api/workspace/tree | sed -n 's/.*"active_apply_id":"\([^"]*\)".*/\1/p')
test "$before" = "$after"
git status --short
```

Expected: production active apply ID unchanged and no tracked runtime state created.

- [ ] **Step 5: Commit only verification correction if one exists**

```bash
git add <explicitly-reviewed-files>
git commit -m "test(workspace): verify isolated production journey"
```

Do not create an empty commit.

## Plan self-review

- Spec coverage: Tasks 1–2 implement taxonomy; Task 3 isolates lifecycle; Task 4 covers all browser actions; Task 5 proves contracts, build, artifacts and non-interference.
- Placeholder scan: all implementation actions, test commands, types and scenario names are explicit.
- Type consistency: backend emits `data_file`/`data_files`; frontend consumes those exact names; E2E uses host `3110` supplied by harness.

