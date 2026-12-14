# Workspace Calm Control Plane Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor Workspace into a focused, accessible control plane that makes bundle review and apply state unambiguous without adding new product surface.

**Architecture:** Keep `/workspace` as the orchestration boundary for queries, URL navigation, dirty-draft protection and mutations. Extract presentational, controlled UI units for the navigator, overview and plan review; add pure model helpers for visible navigation groups and concise bundle summaries. No backend API contract changes are needed.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS, TanStack Query, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-09-09-workspace-calm-control-plane-design.md`

## Global Constraints

- Preserve `POST /api/plan -> POST /api/apply -> POST /api/rollback/{apply_id}` semantics and existing URL navigation contract.
- Do not add dashboard analytics, new wizard steps, API fields, dependencies or browser animation.
- Keep `Seeds` and `Data files` distinct; runtime `data/**` files must never appear as config.
- Product copy on this page is English technical UI; do not introduce mixed Vietnamese/English copy.
- Apply action appears only after a valid plan exists; label it `Apply <n> changes`, never expose a plan id in the CTA.
- Groups with no matching files are not rendered. Search may narrow the visible group set but does not mutate the source tree.
- Upload and icon-only controls must remain keyboard-accessible and have programmatic names.
- Preserve dirty editor confirmation, apply/rollback confirmations, E2E isolation guard and screenshot evidence.
- Commit each completed task locally; never push.

---

## File Structure

- Create `frontend/src/features/workspace/model/workspacePresentation.ts`: pure group ordering, visible-group filtering, summary item construction and action count calculation.
- Create `frontend/src/features/workspace/components/WorkspaceNavigator.tsx`: controlled bundle tree/search UI.
- Create `frontend/src/features/workspace/components/WorkspaceOverview.tsx`: compact summary and ZIP selection/review entry point.
- Create `frontend/src/features/workspace/components/WorkspacePlanReview.tsx`: errors, warnings, unified change review and apply CTA.
- Modify `frontend/src/app/workspace/page.tsx`: retain data/mutation orchestration; compose extracted units; simplify header/editor sizing/copy.
- Modify `frontend/tests/workspace/workspaceFileGrouping.test.ts`: cover visible navigation group and summary models.
- Modify `frontend/e2e/workspace.user-journey.spec.ts`: assert progressive actions, absence of empty groups, accessible upload and revised labels.

## Task 1: Create pure presentation model

**Files:**
- Create: `frontend/src/features/workspace/model/workspacePresentation.ts`
- Modify: `frontend/tests/workspace/workspaceFileGrouping.test.ts`

**Interfaces:**
- Consumes: `WorkspaceFileGroups` from `workspaceFileGrouping.ts`, `WorkspaceTreeResponse` from `workspaceTypes.ts`.
- Produces: `WORKSPACE_GROUP_DEFINITIONS`, `getVisibleWorkspaceGroups(groups)`, `getWorkspaceSummaryItems(stats)`, `getPlanChangeCount(summary)` for components in Tasks 2–4.

- [ ] **Step 1: Write failing model tests**

```ts
import {
  getVisibleWorkspaceGroups,
  getWorkspaceSummaryItems,
} from "@/features/workspace/model/workspacePresentation";

it("keeps only non-empty navigator groups in stable product order", () => {
  const groups = groupWorkspaceFiles([
    { path: "data/example.csv", name: "example", size: 1, extension: "csv", kind: "data_file" },
    { path: "seeds/regions.csv", name: "regions", size: 1, extension: "csv", kind: "dbt_seed" },
  ], "");

  expect(getVisibleWorkspaceGroups(groups).map((group) => group.key))
    .toEqual(["seeds", "dataFiles"]);
});

it("builds a compact summary without zero-value resource types", () => {
  expect(getWorkspaceSummaryItems({
    dags: 0, sources: 3, models: 12, seeds: 0, data_files: 1,
    vectors: 0, dashboards: 0, other: 2, total_files: 18, total_bytes: 20,
  })).toEqual([
    { key: "sources", label: "3 sources" },
    { key: "models", label: "12 models" },
    { key: "dataFiles", label: "1 data file" },
  ]);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd frontend && npx vitest run tests/workspace/workspaceFileGrouping.test.ts`

Expected: FAIL because `workspacePresentation` does not exist.

- [ ] **Step 3: Implement the minimal presentation model**

```ts
export const WORKSPACE_GROUP_DEFINITIONS = [
  { key: "pipelines", label: "Pipelines" },
  { key: "ingestion", label: "Ingestion" },
  { key: "transformation", label: "Transformation" },
  { key: "seeds", label: "Seeds" },
  { key: "dataFiles", label: "Data files" },
  { key: "vectors", label: "Vector profiles" },
  { key: "dashboards", label: "Dashboards" },
  { key: "other", label: "Other resources" },
] as const;

export function getVisibleWorkspaceGroups(groups: WorkspaceFileGroups) {
  return WORKSPACE_GROUP_DEFINITIONS.filter(({ key }) => groups[key].length > 0)
    .map((definition) => ({ ...definition, files: groups[definition.key] }));
}
```

Implement `getWorkspaceSummaryItems` with source/model/seed/data-file/DAG/vector/dashboard mappings, omitting values of zero and excluding `other`; implement `getPlanChangeCount` as `insert + update + orphan/delete` with `0` fallback.

- [ ] **Step 4: Run the model tests**

Run: `cd frontend && npx vitest run tests/workspace/workspaceFileGrouping.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit the model boundary**

```bash
git add frontend/src/features/workspace/model/workspacePresentation.ts frontend/tests/workspace/workspaceFileGrouping.test.ts
git commit -m "refactor(workspace): model navigator presentation"
```

## Task 2: Extract the accessible bundle navigator

**Files:**
- Create: `frontend/src/features/workspace/components/WorkspaceNavigator.tsx`
- Modify: `frontend/src/app/workspace/page.tsx:14-780`
- Test: `frontend/e2e/workspace.user-journey.spec.ts`

**Interfaces:**
- Consumes: `getVisibleWorkspaceGroups`, `WorkspaceFileItem`, `expandedGroups`, `selectedFilePath`, `onNavigate`, `onToggleGroup`.
- Produces: semantic `nav` labelled `Bundle files`, a search input and file/group buttons used by Task 5 E2E assertions; on narrow viewports, the same navigator is rendered through the shared `Drawer` with a labelled open/close trigger.

- [ ] **Step 1: Add the failing E2E assertion for empty groups and accessible refresh**

```ts
await expect(page.getByRole("navigation", { name: "Bundle files" })).toBeVisible();
await expect(page.getByRole("button", { name: "Refresh bundle files" })).toBeVisible();
await expect(page.getByRole("button", { name: /VECTOR PROFILES/i })).toHaveCount(0);
await expect(page.getByRole("button", { name: /DASHBOARDS/i })).toHaveCount(0);
```

- [ ] **Step 2: Run the focused E2E test to verify it fails**

Run: `cd frontend && npm run test:e2e:workspace -- --grep "plans and applies"`

Expected: FAIL because the current navigator renders empty groups and refresh has no accessible name.

- [ ] **Step 3: Implement `WorkspaceNavigator`**

```tsx
export function WorkspaceNavigator({
  groups, query, onQueryChange, selectedFilePath, activeTab,
  expandedGroups, onToggleGroup, onOpenOverview, onOpenFile, onRefresh, isRefreshing,
}: WorkspaceNavigatorProps) {
  const visibleGroups = getVisibleWorkspaceGroups(groups);
  return (
    <aside className="..." aria-label="Workspace bundle navigator">
      <input aria-label="Search files in bundle" value={query} onChange={(event) => onQueryChange(event.target.value)} />
      <nav aria-label="Bundle files">
        <button type="button" onClick={onOpenOverview}>Workspace overview</button>
        {visibleGroups.map((group) => <WorkspaceNavigatorGroup key={group.key} {...group} />)}
      </nav>
      <button type="button" aria-label="Refresh bundle files" onClick={onRefresh}>
        <RefreshCw aria-hidden="true" />
      </button>
    </aside>
  );
}
```

Use the existing selected-file styles, `getFileIcon`, persisted `expandedGroups`, and `requestNavigation`. Render group labels in sentence case while retaining the count badge. Do not render fake empty-state rows inside absent groups. Add `isMobileNavigatorOpen`, `onOpenMobileNavigator` and `onCloseMobileNavigator` controlled props; use `frontend/src/shared/ui/Drawer.tsx` for the mobile presentation, and close it after opening a file or overview.

- [ ] **Step 4: Replace the repeated eight group JSX blocks in `page.tsx`**

Keep `groupWorkspaceFiles`, search state, refetch logic and dirty navigation guard in the page. Pass callbacks and current state into `WorkspaceNavigator`; delete `renderWorkspaceFileList` and the inline sidebar JSX once the extracted component owns them.

- [ ] **Step 5: Run focused unit and E2E tests**

Run: `cd frontend && npx vitest run tests/workspace/workspaceFileGrouping.test.ts && npm run test:e2e:workspace -- --grep "plans and applies"`

Expected: PASS with a browser screenshot showing only non-empty fixture groups.

- [ ] **Step 6: Commit navigator extraction**

```bash
git add frontend/src/features/workspace/components/WorkspaceNavigator.tsx frontend/src/app/workspace/page.tsx frontend/e2e/workspace.user-journey.spec.ts
git commit -m "refactor(workspace): simplify bundle navigator"
```

## Task 3: Replace dashboard cards with a progressive overview

**Files:**
- Create: `frontend/src/features/workspace/components/WorkspaceOverview.tsx`
- Modify: `frontend/src/app/workspace/page.tsx:930-1150`
- Modify: `frontend/e2e/workspace.user-journey.spec.ts`

**Interfaces:**
- Consumes: `WorkspaceTreeResponse["stats"]`, `File | null`, `isDragging`, `planning`, `onFileSelect`, drag callbacks and `onReviewChanges`.
- Produces: summary strip and a semantic upload control; it never renders an Apply button.

- [ ] **Step 1: Add failing E2E assertions for progressive action hierarchy**

```ts
await expect(page.getByText("Ingestion Sources", { exact: true })).toHaveCount(0);
await expect(page.getByText("3 sources")).toBeVisible();
await expect(page.getByRole("button", { name: "Apply plan" })).toHaveCount(0);
await expect(page.getByRole("button", { name: "Review changes" })).toBeDisabled();

await page.getByLabel("Upload workspace bundle").setInputFiles(fixture);
await expect(page.getByRole("button", { name: "Review changes" })).toBeEnabled();
```

- [ ] **Step 2: Run the E2E test to verify it fails**

Run: `cd frontend && npm run test:e2e:workspace -- --grep "plans and applies"`

Expected: FAIL because the current screen has six cards, `Generate Plan`, and a disabled Apply action.

- [ ] **Step 3: Implement `WorkspaceOverview`**

```tsx
export function WorkspaceOverview({ stats, uploadFile, planning, onFileChange, onReviewChanges }: WorkspaceOverviewProps) {
  const summaryItems = getWorkspaceSummaryItems(stats);
  return (
    <section aria-labelledby="workspace-overview-heading" className="space-y-5">
      <p aria-label="Bundle summary">{summaryItems.map((item) => item.label).join(" · ") || "Empty bundle"}</p>
      <label className="..." htmlFor="workspace-bundle-upload">
        <span>Upload workspace bundle</span>
        <input id="workspace-bundle-upload" aria-label="Upload workspace bundle" type="file" accept=".zip" onChange={onFileChange} />
      </label>
      <Button variant="primary" disabled={!uploadFile || planning} onClick={onReviewChanges}>
        {planning ? "Reviewing changes…" : "Review changes"}
      </Button>
    </section>
  );
}
```

Retain drag/drop as an enhancement on the label surface and route dropped files through the same `onFileChange(file)` callback. Preserve the current 50MB help text, Clear file action and plan token invalidation. Do not render plan/apply UI here.

- [ ] **Step 4: Integrate overview in `page.tsx`**

Replace the six-card/upload/action-bar block with `WorkspaceOverview`. Keep `doPlan`, upload error handling and plan state in the page; rename user-facing copy from `Generate Plan` to `Review changes`.

- [ ] **Step 5: Run focused verification**

Run: `cd frontend && npx vitest run tests/workspace/workspaceFileGrouping.test.ts && npm run test:e2e:workspace -- --grep "plans and applies"`

Expected: PASS; no Apply CTA appears until plan response succeeds.

- [ ] **Step 6: Commit overview refactor**

```bash
git add frontend/src/features/workspace/components/WorkspaceOverview.tsx frontend/src/app/workspace/page.tsx frontend/e2e/workspace.user-journey.spec.ts
git commit -m "refactor(workspace): make plan review progressive"
```

## Task 4: Create a unified plan review and apply surface

**Files:**
- Create: `frontend/src/features/workspace/components/WorkspacePlanReview.tsx`
- Modify: `frontend/src/app/workspace/page.tsx:1080-1250`
- Modify: `frontend/e2e/workspace.user-journey.spec.ts`

**Interfaces:**
- Consumes: `PlanResult`, `diffFilter`, `onDiffFilterChange`, `onApply`, `applying` and `getPlanChangeCount`.
- Produces: `Review changes` region with validation feedback, resource/runtime changes and exactly one enabled apply CTA only when `plan_id` exists and validation errors are absent.

- [ ] **Step 1: Change the E2E contract to production vocabulary**

```ts
await expect(page.getByRole("region", { name: "Review changes" })).toBeVisible();
await expect(page.getByText("Plan Changes Breakdown (Zipper Diff)")).toHaveCount(0);
await expect(page.getByText("Runtime file changes (1)")).toBeVisible();
await expect(page.getByRole("button", { name: /Apply \d+ changes/ })).toBeEnabled();
await expect(page.getByRole("button", { name: /Confirm & Apply \(plan_/ })).toHaveCount(0);
```

- [ ] **Step 2: Run the focused E2E test to verify it fails**

Run: `cd frontend && npm run test:e2e:workspace -- --grep "plans and applies"`

Expected: FAIL because the old heading and plan-id CTA remain.

- [ ] **Step 3: Implement `WorkspacePlanReview`**

```tsx
export function WorkspacePlanReview({ plan, diffFilter, onDiffFilterChange, onApply, applying }: WorkspacePlanReviewProps) {
  const changeCount = getPlanChangeCount(plan.summary);
  const hasErrors = (plan.errors?.length ?? 0) > 0;
  return (
    <section aria-label="Review changes" className="...">
      <header>
        <h2>Review changes</h2>
        <button type="button" aria-label="Copy plan ID" onClick={() => navigator.clipboard.writeText(plan.plan_id)}>{plan.plan_id}</button>
      </header>
      {plan.errors?.length ? <ul aria-label="Plan errors">{plan.errors.map((error) => <li key={error}>{error}</li>)}</ul> : null}
      {plan.warnings?.length ? <ul aria-label="Plan warnings">{plan.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul> : null}
      <div aria-label="Resource changes">{plan.details.filter((detail) => diffFilter === "ALL" || detail.action === diffFilter).map((detail) => <div key={`${detail.kind}:${detail.name}`}>{detail.kind} {detail.name} {detail.action}</div>)}</div>
      {plan.file_changes?.length ? <div aria-label="Runtime file changes">{plan.file_changes.map((change) => <div key={`${change.action}:${change.path}`}>{change.action} {change.path} ({change.kind})</div>)}</div> : null}
      <Button variant="primary" disabled={!plan.plan_id || hasErrors || applying} onClick={onApply}>
        {applying ? "Applying changes…" : `Apply ${changeCount} changes`}
      </Button>
    </section>
  );
}
```

Keep the existing filters and visual action colors. Place runtime files in the same review section after resource changes with its own subheading; do not create a second card. Keep validation errors above the changes and prevent apply whenever `errors.length > 0`.

- [ ] **Step 4: Integrate the component and preserve confirmation dialog**

Render `WorkspacePlanReview` only when `planResult` exists. Its `onApply` sets `applyConfirmOpen(true)`; keep the existing confirm dialog and `doApply` mutation unchanged. Use `Apply <n> changes` as the trigger and `Confirm & apply` as the confirmation button copy.

- [ ] **Step 5: Run the plan/apply E2E test**

Run: `cd frontend && npm run test:e2e:workspace -- --grep "plans and applies"`

Expected: PASS with resource diff, runtime file change, confirmation and apply success visible.

- [ ] **Step 6: Commit plan review extraction**

```bash
git add frontend/src/features/workspace/components/WorkspacePlanReview.tsx frontend/src/app/workspace/page.tsx frontend/e2e/workspace.user-journey.spec.ts
git commit -m "refactor(workspace): clarify plan review and apply"
```

## Task 5: Stabilize shell, editor and history presentation

**Files:**
- Modify: `frontend/src/app/workspace/page.tsx:430-1450`
- Modify: `frontend/e2e/workspace.user-journey.spec.ts`

**Interfaces:**
- Consumes: extracted components from Tasks 2–4 and existing URL/dirty draft/history handlers.
- Produces: stable `Workspace Studio` context, responsive editor surface and accessible actions without behavioral API changes.

- [ ] **Step 1: Add E2E assertions for persistent context and revised editor copy**

```ts
await expect(page.getByRole("heading", { name: "Workspace Studio" })).toBeVisible();
await page.getByRole("button", { name: "system.yaml" }).click();
await expect(page.getByRole("heading", { name: "Workspace Studio" })).toBeVisible();
await expect(page.getByRole("button", { name: "Review & apply changes" })).toBeDisabled();
await expect(page.getByRole("button", { name: "Refresh bundle files" })).toBeVisible();
```

- [ ] **Step 2: Run editor and history E2E tests to verify they fail**

Run: `cd frontend && npm run test:e2e:workspace -- --grep "preserves|saves a file|searches history"`

Expected: FAIL because the heading changes to filename and the editor action still says `Save & Plan Apply`.

- [ ] **Step 3: Implement shell/editor refinements**

```tsx
<h1 className="...">Workspace Studio</h1>
{selectedFilePath && <p className="font-mono text-xs">bundle / {selectedFilePath}</p>}

<div className="min-h-[22rem] h-[calc(100dvh-18rem)] max-h-[52rem] ...">
  <LazyMonaco height="100%" ... />
</div>

<Button variant="primary" disabled={!isFileDirty || isSavingFile} onClick={handleSaveFile}>
  {isSavingFile ? "Reviewing changes…" : "Review & apply changes"}
</Button>
```

Make the existing demo indication a compact `Demo environment` badge near the header rather than a full-width banner. Keep History & rollback copy and behaviors; change tab label to `History & rollback`. On narrow screens, make the main panel padding responsive and expose the navigator through the existing shared `Drawer` component. Add a `Bundle files` trigger in the Workspace header; close the drawer after opening a file or overview. Do not add a second global navigation system.

- [ ] **Step 4: Run full Workspace browser journey**

Run: `cd frontend && npm run test:e2e:workspace`

Expected: all five serial scenarios PASS, including dirty-draft guard, saved file plan/apply, history rollback and invalid upload.

- [ ] **Step 5: Commit shell refinements**

```bash
git add frontend/src/app/workspace/page.tsx frontend/e2e/workspace.user-journey.spec.ts
git commit -m "refactor(workspace): polish control plane shell"
```

## Task 6: Full production verification and visual evidence

**Files:**
- Artifact: `artifacts/e2e/workspace/<timestamp>/`

**Interfaces:**
- Consumes: all UI units from Tasks 1–5 and `scripts/run-workspace-e2e.sh` isolation guard.
- Produces: fresh verification output and screenshots; no production workspace mutation.

- [ ] **Step 1: Run static frontend gate**

Run: `cd frontend && npm run check && npm run build`

Expected: typecheck/build pass; lint returns zero errors. Record pre-existing warnings separately if any remain.

- [ ] **Step 2: Run backend workspace contract gate**

Run: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests/test_workspace_e2e_harness.py backend/platform/tests/test_api.py -k 'workspace_tree or harness' -q`

Expected: all selected tests PASS.

- [ ] **Step 3: Run isolated browser gate and inspect screenshots**

Run: `cd frontend && npm run test:e2e:workspace`

Expected: 5 Playwright tests PASS. Inspect the resulting plan-review, applied-file and history-rollback screenshots with `view_image`; verify no empty group, no six-card dashboard, correct CTA labels, visible keyboard-focus capable controls and readable narrow layout screenshot if the suite includes it.

- [ ] **Step 4: Verify production isolation**

Run: `curl -fsS http://127.0.0.1:3010/api/workspace/tree | python3 -c 'import json,sys; print(json.load(sys.stdin).get("active_apply_id"))'`

Expected: active apply id matches the harness before/after guard output; no production bundle was applied by test automation.

- [ ] **Step 5: Commit verification-only changes, if any**

```bash
git add frontend/e2e/workspace.user-journey.spec.ts
git commit -m "test(workspace): verify calm control plane journey"
```

If this task creates no tracked source/test change, do not create an empty commit.
