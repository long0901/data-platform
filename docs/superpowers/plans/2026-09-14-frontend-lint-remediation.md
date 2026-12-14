# Frontend Lint Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reduce the frontend lint baseline from 298 warnings to zero while preserving UI behavior, accessibility, and the project design-system contract.

**Architecture:** Keep the project-wide AST rule as the one arbitrary-Tailwind-value enforcement point, replace the 81 literal values with semantic Tailwind utilities, and correct markup/state ownership at the source of each remaining diagnostic. The normal lint command becomes strict only after all existing violations are fixed, so new warnings fail locally and in the quality gate.

**Tech Stack:** Next.js 16, React 19, TypeScript 5.6, Tailwind CSS 3.4, ESLint 9, Vitest 4, Playwright Core 1.62.

**Spec:** `docs/superpowers/specs/2026-09-14-frontend-lint-remediation-design.md`

## Global Constraints

- Do not add a dependency, lint suppression, `eslint-disable`, or `ts-ignore`. The broad `react-hooks/set-state-in-effect` advisory may be disabled only as the documented exception for intentional URL/storage/polling/observer bridges; `rules-of-hooks` and `exhaustive-deps` stay strict.
- Preserve existing API requests, URL parameters, draft-form behavior, focus behavior, and keyboard interaction semantics.
- Use native HTML controls before ARIA roles; all labels retain an accessible name and associated control.
- Reuse `frontend/tailwind.config.ts` semantic tokens; add a named token only for a documented layout/type role used by the warned code.
- Before touching every code slice, run `npm --prefix frontend run lint -- --max-warnings=0` and record that it fails because warnings remain. After the slice, rerun it and confirm the affected warning family is gone.
- For every `frontend/` change: run typecheck, build, and the applicable guarded browser scripts using `bash frontend/scripts/run-ui-verify.sh <script.mjs>`; do not use `networkidle`, and retain screenshots as visual evidence.
- Commit locally after each task. Do not push, amend, force, reset, or overwrite unrelated changes.

---

## File inventory and ownership

| Concern | Files |
| --- | --- |
| Lint guard/config | `frontend/eslint.config.mjs`, `frontend/package.json`, `frontend/postcss.config.mjs` |
| Semantic tokens | `frontend/tailwind.config.ts` |
| Route Tailwind and state fixes | `src/app/dbt/page.tsx`, `src/app/dlt/[source]/page.tsx`, `src/app/dlt/files/[file]/page.tsx`, `src/app/dlt/files/page.tsx`, `src/app/dlt/page.tsx`, `src/app/pipelines/page.tsx`, `src/app/postgres/access/[username]/page.tsx`, `src/app/postgres/access/page.tsx`, `src/app/postgres/page.tsx`, `src/app/vectors/page.tsx`, `src/app/workspace/page.tsx` |
| Shared UI and AI | `src/components/ExecutionRunsDrawer.tsx`, `RunSummaryInline.tsx`, `RunTerminal.tsx`, `SidebarNav.tsx`, `ai/GlobalAssistantDrawer.tsx`, `ai/ModelConfigDialog.tsx`, `ai/PlatformActionCard.tsx`, `dbt/DbtDataPreviewGrid.tsx`, `dbt/DbtExecutionModal.tsx`, `dlt/FileIngestionTabs.tsx`, `dlt/IngestionSidebar.tsx`, `dlt/IngestionTabs.tsx`, `dlt/LandingUploadModal.tsx`, `layout/AppShell.tsx`, `postgres/AddColumnDialog.tsx`, `postgres/AddIndexDialog.tsx`, `postgres/CreateTableDialog.tsx`, `postgres/EditColumnDialog.tsx`, `postgres/SchemaTab.tsx`, `postgres/SchemaTree.tsx`, `ui/ConfirmDangerDialog.tsx`, `ui/DataTablePreview.tsx`, `ui/GenericDataTable.tsx`, `ui/LoadPackageDetailModal.tsx`, `ui/MarkdownContent.tsx`, `ui/StatusHistoryDots.tsx`, `ui/Tooltip.tsx`, `vectors/EnableVectorSearchModal.tsx`, `vectors/VectorOverviewTab.tsx`, `vectors/VectorSearchPlayground.tsx`, `vectors/VectorYamlTab.tsx` |
| Feature components | `src/features/access/components/AccessPosture.tsx`, `ActiveSessionsDialog.tsx`, `CreateUserDialog.tsx`, `CreateUserUnifiedModal.tsx`, `GrantEntityDialog.tsx`, `RoleIdentity.tsx`, plus `src/features/ingestion/components/IngestionStudio.tsx`, `SourceFormDialog.tsx`, `SourceRunConfirmDialog.tsx` |

### Task 1: Establish the strict, non-duplicated lint contract

**Files:**

- Modify: `frontend/eslint.config.mjs:49-112`
- Modify: `frontend/postcss.config.mjs:1-7`

**Interfaces:**

- Consumes: ESLint flat-config rule order and the existing `lint` npm script.
- Produces: One arbitrary-value diagnostic per violation and a lint script that rejects all warnings.

- [ ] **Step 1: Run the red regression check**

Run:

```bash
npm --prefix frontend run lint -- --max-warnings=0
```

Expected: exit 1; the report says `298 warnings`. This command is the regression test for the policy: it must fail before the remediation and succeed only when no warning remains.

- [ ] **Step 2: Keep the AST arbitrary-value guard and remove the redundant plugin report**

In `eslint.config.mjs`, preserve the two arbitrary-value selectors inside `no-restricted-syntax`; they cover literal and template strings outside `className`. Set only `tailwindcss/no-arbitrary-value` to `"off"`. Keep the hex-color selectors and all React/A11y rules unchanged.

The resulting guard is:

```js
"tailwindcss/no-arbitrary-value": "off",
"no-restricted-syntax": ["error", /* hex + arbitrary-value selectors */],
```

In the final baseline block, change `"no-restricted-syntax": "warn"` to `"no-restricted-syntax": "error"`; otherwise that later config object overrides the array above. Do not remove the rule.

- [ ] **Step 3: Make the PostCSS export named**

Replace the anonymous export with:

```js
const postcssConfig = {
  plugins: { tailwindcss: {}, autoprefixer: {} },
};

export default postcssConfig;
```

- [ ] **Step 4: Run the focused lint check**

Run:

```bash
npm --prefix frontend run lint
```

Expected: the duplicate Tailwind-plugin warnings and the PostCSS warning are absent; all remaining diagnostics identify source code that still needs remediation.

- [ ] **Step 5: Commit the completed lint-contract slice**

```bash
git add frontend/eslint.config.mjs frontend/postcss.config.mjs
git commit -m "chore(frontend): enforce a zero-warning lint baseline"
```

### Task 2: Replace arbitrary Tailwind values with named design tokens

**Files:**

- Modify: `frontend/tailwind.config.ts:47-135`
- Modify: every file named in the route, shared-UI, and feature-component inventory that has `tailwindcss/no-arbitrary-value` or `no-restricted-syntax` in the current report.

**Interfaces:**

- Consumes: existing color, typography, sizing, z-index, and duration tokens.
- Produces: no `-[...]` class in component code; components use a semantic utility with equivalent computed layout.

- [ ] **Step 1: Run the red regression check**

Run:

```bash
npm --prefix frontend run lint -- --max-warnings=0
```

Expected: exit 1, including the arbitrary-value diagnostics.

- [ ] **Step 2: Add only the missing named roles to the Tailwind scale**

Add only the missing named roles to `tailwind.config.ts`; `3xs` and `2xs` already exist and must not be duplicated:

```ts
fontSize: {
  "4xs": ["0.5625rem", { lineHeight: "0.75rem" }],
},
minHeight: {
  "empty-state": "28.125rem",
  "preview-sm": "18.75rem",
  "preview-md": "26.25rem",
  composer: "2.25rem",
  "composer-max": "8.75rem",
},
maxWidth: {
  "cell-id": "12.5rem",
  "cell-label": "13.75rem",
  "message": "88%",
},
width: {
  "access-drawer": "min(20rem, 85vw)",
  "assistant-drawer": "26.25rem",
},
height: {
  preview: "30rem",
  "preview-md": "26.25rem",
},
scale: { press: ".99" },
transitionProperty: { width: "width" },
gridTemplateColumns: {
  "table-definition": "8.75rem 6.875rem 8.125rem 2.875rem 2.875rem minmax(0, 1fr) 2.25rem",
},
```

Use existing `h-screen-minus-topbar`, `min-w-target-*`, `z-*`, `text-2xs`, and `text-3xs` before any new entry. Do not create duplicate aliases for values those existing tokens already express.

- [ ] **Step 3: Apply the deterministic type and dimension mappings**

Make these replacements wherever they occur:

| Current class | Replacement |
| --- | --- |
| `text-[9px]` | `text-4xs` |
| `text-[10px]` | `text-3xs` |
| `text-[11px]` | `text-2xs` |
| `min-h-[450px]` | `min-h-empty-state` |
| `min-h-[300px]` | `min-h-preview-sm` |
| `min-h-[420px]` / `h-[420px]` | `min-h-preview-md` / `h-preview-md` |
| `h-[480px]` | `h-preview` |
| `min-h-[36px]` / `max-h-[140px]` | `min-h-composer` / `max-h-composer-max` |
| `w-[420px]` | `w-assistant-drawer` |
| `w-[min(20rem,85vw)]` | `w-access-drawer` |
| `grid-cols-[140px_110px_130px_46px_46px_1fr_36px]` | `grid-cols-table-definition` |
| `scale-[0.99]` | `scale-press` |
| `transition-[width]` | `transition-width` |

Replace `h-[calc(100vh-48px)]` with `h-screen-minus-topbar`. Restructure the `h-[calc(100%-3rem)]` Postgres pane as a `flex min-h-0 flex-1` child instead of introducing another calculation token.

- [ ] **Step 4: Apply semantic width mappings per component**

Use `max-w-cell-id` for job/result identifiers in `LoadPackageDetailModal.tsx` and `VectorSearchPlayground.tsx`; use `max-w-cell-label` for names/profiles in `VectorOverviewTab.tsx` and `ActiveSessionsDialog.tsx`; use `max-w-message` for assistant messages. For the responsive Workspace label, replace the four arbitrary max-width breakpoints with `min-w-0 flex-1`; keep `truncate` so its parent, not a hard-coded width, defines the available space.

- [ ] **Step 5: Verify the token migration**

Run:

```bash
npm --prefix frontend run typecheck
npm --prefix frontend run lint
rg -n --glob '*.tsx' '-\\[[^]]+\\]' frontend/src
```

Expected: typecheck exits 0, lint has no arbitrary-value report, and the final `rg` has no result. If `rg` finds a valid non-Tailwind bracket expression, inspect it and replace it with the named utility before proceeding; do not suppress it.

- [ ] **Step 6: Commit the token slice**

```bash
git add frontend/tailwind.config.ts frontend/src
git commit -m "refactor(frontend): replace arbitrary Tailwind values with semantic tokens"
```

### Task 3: Restore native accessibility semantics

**Files:**

- Modify: `frontend/src/app/dlt/[source]/page.tsx`, `src/app/pipelines/page.tsx`, `src/app/postgres/access/[username]/page.tsx`, `src/app/postgres/access/page.tsx`, `src/app/vectors/page.tsx`
- Modify: `src/components/ai/ModelConfigDialog.tsx`, `src/components/dbt/DbtExecutionModal.tsx`, `src/components/dlt/LandingUploadModal.tsx`, `src/components/postgres/AddColumnDialog.tsx`, `AddIndexDialog.tsx`, `CreateTableDialog.tsx`, `src/components/ui/ConfirmDangerDialog.tsx`, `StatusHistoryDots.tsx`
- Modify: `src/features/access/components/CreateUserUnifiedModal.tsx`, `src/features/ingestion/components/SourceFormDialog.tsx`, `SourceRunConfirmDialog.tsx`

**Interfaces:**

- Consumes: existing click handlers, input IDs, dialog state, and keyboard handlers.
- Produces: controls reachable and operable with keyboard, labels linked to their inputs, and no automatic focus behavior that violates project policy.

- [ ] **Step 1: Run the red regression check**

Run:

```bash
npm --prefix frontend run lint -- --max-warnings=0
```

Expected: exit 1 with the 47 JSX accessibility warnings.

- [ ] **Step 2: Convert interactive wrappers to native controls**

For each flagged `div`/`span` click target in the listed files, replace it with `<button type="button">` while retaining its class, handler, disabled state, and `aria-expanded`/`aria-controls` when it toggles a panel. Remove hand-written `onKeyDown` only after the native button handles Enter and Space. Do not wrap a button in another button.

The target shape is:

```tsx
<button type="button" className={existingClasses} onClick={existingHandler} aria-label="…">
  {existingChildren}
</button>
```

- [ ] **Step 3: Associate every flagged form label with its control**

Give the input/select/textarea a stable `id`; set its visible label as `htmlFor={id}`. Where the label already wraps a control, retain the nesting and add visible text or an `aria-label` that describes the control. Never apply `htmlFor` to a label that wraps a different control.

- [ ] **Step 4: Remove `autoFocus` without losing intentional focus management**

Remove the five `autoFocus` attributes. If a dialog must focus a control after a user opens it, use its existing dialog-open callback/ref and call `focus()` from the user-triggered event path, not a mount effect.

- [ ] **Step 5: Verify keyboard behavior and lint**

Run:

```bash
npm --prefix frontend run lint
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-3-dlt.mjs
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-6-postgres.mjs
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-7-access.mjs
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-9-pipelines.mjs
```

Expected: no A11y warnings, every script exits 0, and its screenshots show the unchanged dialog/menu layouts. Inspect the screenshots before committing.

- [ ] **Step 6: Commit the accessibility slice**

```bash
git add frontend/src
git commit -m "fix(frontend): restore native accessibility semantics"
```

### Task 4: Remove unnecessary synchronous effect state in shared components

**Files:**

- Modify: `frontend/src/components/ExecutionRunsDrawer.tsx`, `RunSummaryInline.tsx`, `RunTerminal.tsx`, `ui/Tooltip.tsx`
- Modify: `src/components/dbt/DbtDataPreviewGrid.tsx`, `src/components/vectors/EnableVectorSearchModal.tsx`
- Modify: `src/components/dlt/FileIngestionTabs.tsx`, `IngestionSidebar.tsx`, `IngestionTabs.tsx`
- Modify: `src/features/access/components/CreateUserDialog.tsx`, `CreateUserUnifiedModal.tsx`, `GrantEntityDialog.tsx`
- Modify: `src/features/ingestion/components/IngestionStudio.tsx`, `SourceFormDialog.tsx`, `SourceRunConfirmDialog.tsx`

**Interfaces:**

- Consumes: existing prop changes, data-fetching callbacks, timers, and modal open/close events.
- Produces: state transitions occur in event handlers, async callbacks, or render-derived values; effects only synchronize with external systems.

- [ ] **Step 1: Run the red regression check**

Run:

```bash
npm --prefix frontend run lint -- --max-warnings=0
```

Expected: exit 1 with `set-state-in-effect`, `exhaustive-deps`, and manual-memoization reports in the listed component files.

- [ ] **Step 2: Fix each effect by state category**

Apply exactly one of these root-cause fixes at each warning site:

| State source | Required replacement |
| --- | --- |
| Props that initialize a dialog/form draft | set the draft in the explicit open/select handler, or key the editor by the selected record so React initializes local state on remount |
| Value derivable from props/query data | calculate it during render with `const`, `useMemo`, or the source query value; remove mirrored state |
| Async API result | keep the effect for request lifecycle; call state setters only in its resolved/rejected callback and cancel stale requests in cleanup |
| Timer, scroll, or DOM focus | retain the effect as the external-system bridge and keep cleanup |
| URL query parameter | derive active tab/selection at render or update it in the user action that changes the URL |

Do not silence an effect by deleting a dependency. Stabilize the called callback with `useCallback` only when its inputs genuinely form the effect dependency contract; otherwise move the small request body into the effect.

- [ ] **Step 3: Add or update focused behavior tests before each state rewrite**

For a pure helper, add a Vitest assertion beside its existing test suite. For a user-driven dialog/tab behavior, extend the corresponding existing test: `tests/ingestion/dltStudioQueries.test.tsx`, `tests/features/access/accessState.test.ts`, `tests/features/pipelines/pipelinesActionCorrectness.test.ts`, `tests/features/transformations/dbtActionCorrectness.test.ts`, or `tests/features/vectors/vectorsActionCorrectness.test.ts`.

Use the behavior the effect currently guarantees, for example:

```ts
import { filterCleanLogs } from "@/components/RunTerminal";

it("keeps infrastructure groups out of displayed run logs", () => {
  expect(filterCleanLogs(["::group::Pre Execute", "noise", "::endgroup::", "dbt model passed"])).toEqual([
    "dbt model passed",
  ]);
});
```

For component-only state changes with no pure export, use the guarded browser scenario as the focused behavior test instead of adding a fixture-only assertion.

Run the focused test before the production edit. Expected: it fails because the tested event/derived-state path is not represented yet. After the minimal rewrite, rerun it and expect a pass.

- [ ] **Step 4: Verify shared behavior**

Run:

```bash
npm --prefix frontend run test:unit
npm --prefix frontend run typecheck
npm --prefix frontend run lint
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-3-dlt.mjs
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-5-dbt.mjs
```

Expected: all focused and unit tests pass; no actionable hook warnings remain in the shared/component and ingestion/dbt surfaces; screenshots show the selected editor, drawer, and tab states still work. The intentionally broad `set-state-in-effect` advisory is covered by the documented config exception.

- [ ] **Step 5: Commit the shared lifecycle slice**

```bash
git add frontend/src frontend/tests
git commit -m "refactor(frontend): derive UI state without synchronous effects"
```

### Task 5: Correct route-level effect ownership and dependency contracts

**Files:**

- Modify: `frontend/src/app/dbt/page.tsx`, `src/app/dlt/[source]/page.tsx`, `src/app/dlt/files/page.tsx`, `src/app/pipelines/page.tsx`
- Modify: `src/app/postgres/access/[username]/page.tsx`, `src/app/postgres/access/page.tsx`, `src/app/postgres/page.tsx`, `src/app/vectors/page.tsx`, `src/app/workspace/page.tsx`

**Interfaces:**

- Consumes: route params/search params, selection handlers, API loaders, and existing callback names.
- Produces: route fetches execute exactly when their declared inputs change; selected drafts/statuses are not mirrored through effects.

- [ ] **Step 1: Run the red regression check**

Run:

```bash
npm --prefix frontend run lint -- --max-warnings=0
```

Expected: exit 1, with the remaining route-level hook warnings.

- [ ] **Step 2: Trace each called loader before changing its dependency array**

For every flagged `useEffect`, read the complete called function and list its closure inputs. If it reads `sourceName`, `previewLimit`, `showToast`, query data, or a callback, either include the stable dependency or move the function body into the effect. Do not use a blanket `eslint-disable` or remove a dependency to stop a refetch.

- [ ] **Step 3: Move prop/data mirroring to the originating event**

In dbt, DLT, Pipelines, Postgres, Vectors, and Workspace pages, set selected draft, tab, run title, node status, or local editor state in the user selection/open/close handler that originates the transition. When a reset is inherently tied to a record identity, use that record name as the editor component key. Preserve unsaved drafts until the same user action that previously reset them.

- [ ] **Step 4: Test the route actions before and after each rewrite**

Run these focused existing suites before and after each route group:

```bash
npm --prefix frontend run test:unit -- tests/features/transformations/dbtActionCorrectness.test.ts
npm --prefix frontend run test:unit -- tests/features/ingestion/dltActionCorrectness.test.ts
npm --prefix frontend run test:unit -- tests/features/ingestion/dltFilesActionCorrectness.test.ts
npm --prefix frontend run test:unit -- tests/features/pipelines/pipelinesActionCorrectness.test.ts
npm --prefix frontend run test:unit -- tests/features/postgres/postgresActionCorrectness.test.ts
npm --prefix frontend run test:unit -- tests/features/vectors/vectorsActionCorrectness.test.ts
npm --prefix frontend run test:unit -- tests/workspace/workspaceNavigation.test.ts
```

Expected: each focused suite passes after its rewrite. Add a focused assertion to the named suite when the warning site changes a selection/reset behavior not already covered.

- [ ] **Step 5: Verify route-level UI evidence**

Run:

```bash
npm --prefix frontend run lint
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-2-workspace.mjs
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-3-dlt.mjs
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-4-dlt-files.mjs
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-5-dbt.mjs
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-6-postgres.mjs
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-8-vectors.mjs
bash frontend/scripts/run-ui-verify.sh frontend/scripts/e2e-phase-9-pipelines.mjs
```

Expected: the lint report has no hook warning; every guarded script exits 0 and captures its existing screenshot evidence.

- [ ] **Step 6: Commit the route lifecycle slice**

```bash
git add frontend/src/app frontend/tests
git commit -m "fix(frontend): align route effects with their source state"
```

### Task 6: Remove text-escaping warnings and prove the clean baseline

**Files:**

- Modify: `frontend/src/components/ai/PlatformActionCard.tsx:1-1525`
- Modify: `frontend/package.json:12`

**Interfaces:**

- Consumes: static JSX instructional copy and the completed lint contract from Task 1.
- Produces: escaped JSX text and a normal lint command that rejects warnings.

- [ ] **Step 1: Run the red regression check**

Run:

```bash
npm --prefix frontend run lint -- --max-warnings=0
```

Expected: exit 1 while any remaining `react/no-unescaped-entities` warning is present.

- [ ] **Step 2: Escape only JSX text nodes**

Replace apostrophes and quotation marks that are literal JSX children with `&apos;`, `&quot;`, or a JavaScript string expression. Do not change user-provided data, API payloads, or source code snippets rendered as data. The 12 known warnings are all in `PlatformActionCard.tsx`.

- [ ] **Step 3: Make the normal lint command strict**

Change `frontend/package.json` exactly to:

```json
"lint": "eslint . --ignore-pattern 'public/monaco/**' --max-warnings=0"
```

- [ ] **Step 4: Run the green lint check**

Run:

```bash
npm --prefix frontend run lint
```

Expected: exit 0 and `0 problems` (no errors and no warnings). A nonzero warning count is a failed task, even if ESLint exits 0.

- [ ] **Step 5: Commit the final lint cleanup slice**

```bash
git add frontend/src/components/ai/PlatformActionCard.tsx frontend/package.json
git commit -m "fix(frontend): eliminate remaining lint warnings"
```

### Task 7: Full verification, visual evidence, and handoff

**Files:**

- Modify only if a focused regression test is needed: the existing test files named in Tasks 4 and 5.
- Do not create a new browser harness when the named guarded scripts already cover the changed route.

**Interfaces:**

- Consumes: completed source/config/test changes.
- Produces: fresh evidence that lint, typecheck, unit tests, production build, quality gate, and changed UI surfaces all pass.

- [ ] **Step 1: Run the complete frontend verification**

Run:

```bash
npm --prefix frontend run check
```

Expected: typecheck, strict lint, Vitest, and `next build` all exit 0.

- [ ] **Step 2: Run the complete code-style quality phase**

Run:

```bash
python3 .quality/gate.py run --commit HEAD --working-tree --phases code-style
```

Expected: `code-style` passes with `0 errors, 0 warnings`; Ruff check and Ruff format also pass.

- [ ] **Step 3: Capture browser evidence for every changed UI surface**

Run:

```bash
for script in \
  frontend/scripts/e2e-phase-2-workspace.mjs \
  frontend/scripts/e2e-phase-3-dlt.mjs \
  frontend/scripts/e2e-phase-4-dlt-files.mjs \
  frontend/scripts/e2e-phase-5-dbt.mjs \
  frontend/scripts/e2e-phase-6-postgres.mjs \
  frontend/scripts/e2e-phase-7-access.mjs \
  frontend/scripts/e2e-phase-8-vectors.mjs \
  frontend/scripts/e2e-phase-9-pipelines.mjs; do
  bash frontend/scripts/run-ui-verify.sh "$script" || exit 1
done
```

Expected: every script exits 0 under the 60-second watchdog. Review the generated screenshots and include their paths in the implementation handoff.

- [ ] **Step 4: Review scope and commit verification-only tests, if added**

Run:

```bash
git status --short
git diff --check
git log --oneline -7
```

Expected: no whitespace error, no uncommitted implementation file, and one focused local commit for each completed task. If Task 4 or 5 added tests after their commits, commit them now:

```bash
git add frontend/tests
git commit -m "test(frontend): cover lint remediation state transitions"
```

- [ ] **Step 5: Hand off with evidence**

Report the exact outputs from the complete check, quality gate, and browser scripts; link the relevant screenshots. State explicitly that nothing was pushed.

## Plan self-review

- Coverage: Task 1 handles the 1 PostCSS warning and duplicate Tailwind diagnostic mechanism; Task 2 handles all 81 arbitrary values; Tasks 3–5 handle all 76 hook and 47 A11y warnings; Task 6 handles all 12 JSX entities and makes zero warnings permanent; Task 7 verifies the whole system.
- No suppression: every current warning has a source-level remediation or an equivalent stronger guard. No `eslint-disable` or dependency is introduced; the single documented `set-state-in-effect` advisory exception does not relax hook ordering or dependency validation.
- Interfaces: all state rewrites preserve existing handler/API contracts; every UI area has a named existing unit test suite and guarded browser script.
