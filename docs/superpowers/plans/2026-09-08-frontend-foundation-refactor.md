# Frontend Foundation Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish the shared frontend foundation described in the approved design spec without changing page behavior, then leave the repository ready for feature-by-feature migration.

**Architecture:** Keep `app/` as route boundaries, introduce `features/` for domain ownership, and introduce `shared/` for transport, configuration, pure utilities, and domain-agnostic UI. Migrate incrementally with compatibility re-exports where needed so existing routes continue to compile between tasks.

**Tech Stack:** Next.js 16, React 19, TypeScript strict mode, TanStack Query 5, Tailwind CSS 3, Vitest, React Testing Library, Playwright scripts already present in `frontend/scripts/`.

**Spec:** `docs/superpowers/specs/2026-09-08-frontend-foundation-refactor-design.md`

## Global Constraints

- Preserve current user-visible behavior and backend endpoint paths during Phase 0.
- Do not modify the pre-existing user change in `frontend/next-env.d.ts`.
- Use semantic design tokens; do not add hex colors or arbitrary Tailwind values to TSX.
- Shared modules may not import from `features/` or domain-specific component folders.
- All new behavior follows red-green-refactor; configuration-only changes are the exception.
- Run `npm run typecheck`, `npm run lint`, `npm run test:unit`, and `npm run build` when the task requires it.
- Commit each completed task locally; do not amend and do not push.

## File map

Create these foundation areas:

- `frontend/src/shared/api/`: transport client and normalized API errors.
- `frontend/src/shared/config/`: query client and runtime/external URL configuration.
- `frontend/src/shared/lib/`: query-key helpers, keyboard shortcuts, persistence helpers.
- `frontend/src/shared/ui/`: generic async/dialog/data primitives.
- `frontend/src/features/*/`: feature-owned API/types/query keys during migration.
- `frontend/tests/`: Vitest unit tests for pure foundation behavior.

Keep the existing `frontend/src/lib/api.ts` and domain folders temporarily as compatibility surfaces until their consumers are migrated.

### Task 1: Add the frontend test and check harness

**Files:**
- Modify: `frontend/package.json:5-14`
- Modify: `frontend/package-lock.json` through `npm install --save-dev`
- Create: `frontend/vitest.config.ts`
- Create: `frontend/tests/smoke.test.ts`

**Interfaces:**
- Produces `npm run test:unit` for Vitest and `npm run check` for typecheck + lint + unit tests.
- Produces a Node test environment for pure TypeScript modules; DOM-specific tests may opt into `jsdom` later.

- [ ] **Step 1: Add the failing harness test**

Create `frontend/tests/smoke.test.ts`:

```ts
import { describe, expect, it } from "vitest";

describe("frontend test harness", () => {
  it("executes TypeScript tests", () => {
    expect(true).toBe(true);
  });
});
```

- [ ] **Step 2: Verify the test command fails because the runner is absent**

Run from `frontend/`:

```bash
npm run test:unit
```

Expected: failure because `test:unit` and/or Vitest are not configured yet.

- [ ] **Step 3: Add Vitest and scripts**

Add the pinned dev dependency through npm, then add:

```json
"test:unit": "vitest run",
"check": "npm run typecheck && npm run lint && npm run test:unit"
```

Create `frontend/vitest.config.ts` with the existing `@/*` alias resolved to `src/*`, a Node environment, and test inclusion limited to `tests/**/*.test.ts` and `src/**/*.test.ts`.

- [ ] **Step 4: Run the harness and inspect the result**

Run:

```bash
npm run test:unit
```

Expected: one passing test and zero failures.

- [ ] **Step 5: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/vitest.config.ts frontend/tests/smoke.test.ts
git commit -m "test(frontend): add unit test and check harness"
```

The Docker build gate remains in Task 7 so intermediate commits continue to build while the existing lint debt is being removed.

### Task 2: Build the shared API client and error contract

**Files:**
- Create: `frontend/src/shared/api/errors.ts`
- Create: `frontend/src/shared/api/client.ts`
- Create: `frontend/tests/shared/api/errors.test.ts`
- Create: `frontend/tests/shared/api/client.test.ts`
- Modify: `frontend/src/lib/api.ts:1-65` to delegate or re-export the shared client without changing existing exported function names
- Modify: `frontend/src/lib/pgApi.ts:1-68` to remove its duplicate response handler

**Interfaces:**
- Consumes browser `fetch`, `Response`, `FormData`, and optional `AbortSignal`.
- Produces `ApiError`, `RequestOptions`, and `apiClient.get/post/patch/delete/upload`.
- Existing `apiGet`, `apiPost`, `apiPatch`, and `apiDelete` remain source-compatible during migration.

- [ ] **Step 1: Write failing error normalization tests**

Test these exact behaviors in `errors.test.ts`:

```ts
it("uses JSON detail as the user-facing error message", async () => {
  const error = await toApiError(new Response(JSON.stringify({ detail: "Denied" }), { status: 403 }));
  expect(error.status).toBe(403);
  expect(error.message).toBe("Denied");
});

it("falls back to status text when the response is not JSON", async () => {
  const error = await toApiError(new Response("upstream unreachable", { status: 502 }));
  expect(error.status).toBe(502);
  expect(error.message).toBe("upstream unreachable");
});
```

- [ ] **Step 2: Run the focused tests and verify they fail**

```bash
npm run test:unit -- tests/shared/api/errors.test.ts
```

Expected: failure because `toApiError` and the new error contract do not exist.

- [ ] **Step 3: Implement the error contract**

Implement `ApiError` with readonly `status`, optional `code`, optional `details`, and `toApiError(response)` that supports JSON `{ detail, message, code, errors }`, plain text, empty bodies, and unknown JSON shapes without throwing a secondary parsing error.

- [ ] **Step 4: Write failing transport tests**

Test that `apiClient`:

```ts
it("serializes JSON request bodies and returns typed JSON", async () => {
  const requests: Request[] = [];
  const client = createApiClient(async (input, init) => {
    requests.push(new Request(input, init));
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  await expect(client.post("/api/example", { value: 1 })).resolves.toEqual({ ok: true });
  expect(await requests[0].text()).toBe(JSON.stringify({ value: 1 }));
  expect(requests[0].headers.get("content-type")).toContain("application/json");
});

it("preserves abort signals and converts non-2xx responses to ApiError", async () => {
  const controller = new AbortController();
  const client = createApiClient(async (_input, init) => {
    expect(init?.signal).toBe(controller.signal);
    return new Response(JSON.stringify({ message: "Failed" }), { status: 500 });
  });

  await expect(client.get("/api/example", { signal: controller.signal })).rejects.toMatchObject({
    status: 500,
    message: "Failed",
  });
});
```

- [ ] **Step 5: Run transport tests to verify the expected failures**

```bash
npm run test:unit -- tests/shared/api/client.test.ts
```

Expected: failure because `createApiClient` and transport methods do not exist.

- [ ] **Step 6: Implement the minimal client and compatibility delegation**

Implement one internal request function that handles JSON, `FormData`, abort signals, and `204 No Content`. Export the default browser client and a factory for unit tests. Update legacy helpers to call this client; do not migrate every endpoint in this task.

- [ ] **Step 7: Run focused and type tests**

```bash
npm run test:unit -- tests/shared/api
npm run typecheck
```

Expected: all focused tests pass and TypeScript exits 0.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/shared/api frontend/src/lib/api.ts frontend/src/lib/pgApi.ts frontend/tests/shared/api
git commit -m "refactor(frontend): centralize api transport and errors"
```

### Task 3: Add runtime configuration and query-key factories

**Files:**
- Create: `frontend/src/shared/config/runtime.ts`
- Create: `frontend/src/shared/config/query-client.ts`
- Create: `frontend/src/shared/lib/query-keys.ts`
- Create: `frontend/tests/shared/config/runtime.test.ts`
- Create: `frontend/tests/shared/lib/query-keys.test.ts`
- Modify: `frontend/src/app/providers.tsx:9-21`
- Modify: `frontend/src/components/AppShell.tsx` or its current path `frontend/src/components/layout/AppShell.tsx:42-79` to consume runtime external URLs
- Modify: `frontend/src/components/dlt/IngestionSidebar.tsx:362-367` to consume the same Airflow URL

**Interfaces:**
- `getRuntimeConfig()` returns normalized external URLs with no `localhost` fallback for production links unless explicitly in development.
- `queryKeys` exposes stable factories for ingestion, transformations, pipelines, database, vectors, and workspace.
- `createQueryClient()` owns default stale time, retry, focus behavior, and query cache defaults.

- [ ] **Step 1: Write failing runtime and key tests**

Test URL normalization with an injected environment object and exact key output:

```ts
it("normalizes configured external service URLs", () => {
  expect(getRuntimeConfig({ NEXT_PUBLIC_AIRFLOW_UI_URL: "https://airflow.example/" }).airflowUrl)
    .toBe("https://airflow.example");
});

it("keeps feature query keys stable", () => {
  expect(queryKeys.ingestion.source("orders")).toEqual(["ingestion", "source", "orders"]);
  expect(queryKeys.database.preview("raw", "orders", 50))
    .toEqual(["database", "preview", "raw", "orders", 50]);
});
```

- [ ] **Step 2: Run focused tests and verify failure**

```bash
npm run test:unit -- tests/shared/config/runtime.test.ts tests/shared/lib/query-keys.test.ts
```

Expected: failure because the config and key factories do not exist.

- [ ] **Step 3: Implement runtime config, key factories, and query client factory**

Use one `normalizeUrl` helper. Keep API proxy configuration server-side; only browser-safe external UI URLs use `NEXT_PUBLIC_*`. Replace hard-coded Airflow links with `runtimeConfig.airflowUrl`.

- [ ] **Step 4: Wire Providers to the query-client factory**

Keep the current provider order and behavior while moving construction out of `providers.tsx`.

- [ ] **Step 5: Run tests, typecheck, and grep for production hard-coded service links**

```bash
npm run test:unit -- tests/shared/config tests/shared/lib
npm run typecheck
rg -n 'localhost:(3020|3030|8080)|127\.0\.0\.1:8080' frontend/src
```

Expected: no hard-coded service URLs in application components; test and typecheck pass.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/shared/config frontend/src/shared/lib/query-keys.ts frontend/src/app/providers.tsx frontend/src/components/layout/AppShell.tsx frontend/src/components/dlt/IngestionSidebar.tsx frontend/tests/shared/config frontend/tests/shared/lib
git commit -m "refactor(frontend): centralize runtime config and query keys"
```

### Task 4: Create domain-agnostic async, dialog, drawer, and persistence primitives

**Files:**
- Create: `frontend/src/shared/ui/AsyncState.tsx`
- Create: `frontend/src/shared/ui/Dialog.tsx`
- Create: `frontend/src/shared/ui/Drawer.tsx`
- Create: `frontend/src/shared/ui/EmptyState.tsx`
- Create: `frontend/src/shared/lib/useKeyboardShortcut.ts`
- Create: `frontend/src/shared/lib/usePersistentState.ts`
- Create: `frontend/tests/shared/lib/usePersistentState.test.ts`
- Modify: `frontend/src/components/ui/Modal.tsx:12-44` to re-export/adapt the accessible dialog primitive
- Modify: `frontend/src/components/ui/Toast.tsx:36-53` to add semantic live-region behavior and persistent error dismissal

**Interfaces:**
- `Dialog` exposes `open`, `onClose`, `title`, `description`, `children`, and `initialFocusRef`.
- `Drawer` exposes the same lifecycle contract with placement and size props.
- `AsyncState` distinguishes `loading`, `error`, `empty`, and `success`.
- `useKeyboardShortcut` accepts a key/chord and handler, ignoring text inputs by default.
- `usePersistentState<T>` accepts a storage key, initial value, and optional serializer.

- [ ] **Step 1: Write failing persistence and pure keyboard tests**

Test that storage reads/writes are isolated behind the hook helper and unavailable storage falls back to the initial value. Add a pure `shouldIgnoreShortcutTarget` test for input, textarea, contenteditable, and ordinary buttons.

- [ ] **Step 2: Run focused tests and verify failure**

```bash
npm run test:unit -- tests/shared/lib
```

Expected: failure because the helpers do not exist.

- [ ] **Step 3: Implement the helpers**

Keep browser access inside effects/callbacks; never access `window` or `localStorage` during server render. Make cleanup deterministic for event listeners.

- [ ] **Step 4: Implement accessible dialog/drawer primitives**

Use `role="dialog"`, `aria-modal="true"`, generated `aria-labelledby`, Escape handling, focus restoration, and a focus trap. Do not close on overlay click when the caller marks the form dirty.

- [ ] **Step 5: Implement `AsyncState` and `EmptyState`**

Use semantic status text and an explicit retry action. Do not treat a rejected query as an empty result.

- [ ] **Step 6: Run focused tests, typecheck, and the existing browser smoke for the shell**

```bash
npm run test:unit -- tests/shared/lib
npm run typecheck
node scripts/verify_app_shell_header.mjs
```

- [ ] **Step 7: Commit**

```bash
git add frontend/src/shared/ui frontend/src/shared/lib frontend/src/components/ui/Modal.tsx frontend/src/components/ui/Toast.tsx frontend/tests/shared/lib
git commit -m "refactor(frontend): add accessible shared interaction primitives"
```

### Task 5: Establish feature folders and move domain components safely

**Files:**
- Create: `frontend/src/features/ingestion/components/SourceFormDialog.tsx`
- Create: `frontend/src/features/transformations/components/ModelFormDialog.tsx`
- Create: `frontend/src/features/pipelines/components/PipelineFormDialog.tsx`
- Create: `frontend/src/features/workspace/components/SeedFormDialog.tsx`
- Create: `frontend/src/features/ingestion/components/SourceRunConfirmDialog.tsx`
- Create: `frontend/src/features/workspace/components/FilePreviewDialog.tsx`
- Modify: existing domain-specific components under `frontend/src/components/ui/` into thin compatibility re-exports
- Create: `frontend/tests/architecture/import-boundaries.test.ts`

**Interfaces:**
- Existing consumers continue importing their old paths during this task.
- New feature paths become canonical and may import `shared/ui`, feature APIs, and feature types.
- `shared/ui` must not import any of the moved modules.

- [ ] **Step 1: Write the failing import-boundary test**

Scan TypeScript imports and fail if a file under `src/shared/ui` imports from `components/postgres`, `components/dlt`, `components/dbt`, `components/vectors`, or `features/`.

- [ ] **Step 2: Run the architecture test and verify the current violation**

```bash
npm run test:unit -- tests/architecture/import-boundaries.test.ts
```

Expected: failure identifying `DataTablePreview.tsx` importing `VectorCell`.

- [ ] **Step 3: Move domain components and add compatibility exports**

Move implementation files to their owning feature directories. Each old file may contain only:

```ts
export { SourceFormDialog as SourceFormModal } from "@/features/ingestion/components/SourceFormDialog";
```

Preserve public props until the owning page migration.

- [ ] **Step 4: Remove feature imports from generic table code**

Change table preview props to accept an optional `renderCell` callback or cell renderer map. Move vector-specific rendering to the vector/Postgres feature caller.

- [ ] **Step 5: Run architecture test and typecheck**

```bash
npm run test:unit -- tests/architecture/import-boundaries.test.ts
npm run typecheck
```

- [ ] **Step 6: Commit**

```bash
git add frontend/src/features frontend/src/components/ui frontend/src/components/postgres/VectorCell.tsx frontend/tests/architecture
git commit -m "refactor(frontend): establish feature ownership boundaries"
```

### Task 6: Migrate format, shortcut, and state conventions into shared utilities

**Files:**
- Modify: `frontend/src/lib/format.ts` or move to `frontend/src/shared/lib/format.ts`
- Modify: `frontend/src/app/pipelines/page.tsx:1175-1177`
- Modify: `frontend/src/components/dlt/IngestionSidebar.tsx:397-399`
- Modify: other direct `toLocaleString`/date formatting call sites listed by `rg`
- Modify: `frontend/src/app/pipelines/page.tsx` and `frontend/src/app/dbt/page.tsx` to use the shortcut hook for local shortcuts
- Create: `frontend/tests/shared/lib/format.test.ts`

**Interfaces:**
- `formatNumber`, `formatBytes`, `formatDate`, `formatDateTime`, and `formatRelativeTime` remain stable exports.
- Relative time output remains the current English output during Phase 0 to avoid copy behavior changes.

- [ ] **Step 1: Add failing format edge-case tests**

Cover invalid dates, zero bytes, negative/large numbers, and relative timestamps at 59 seconds, 60 seconds, 1 hour, and 1 day.

- [ ] **Step 2: Run focused tests and verify failure for uncovered behavior**

```bash
npm run test:unit -- tests/shared/lib/format.test.ts
```

- [ ] **Step 3: Implement only the missing pure utility behavior**

Do not change display locale in this task. Replace page-local formatting with shared exports after tests are green.

- [ ] **Step 4: Replace duplicated keyboard listeners with the shared hook**

Preserve existing shortcuts and input/contenteditable guards.

- [ ] **Step 5: Run tests, typecheck, and grep for remaining direct formatting**

```bash
npm run test:unit -- tests/shared/lib
npm run typecheck
rg -n 'toLocale(Date|String)|Math\.floor\(.*diff' frontend/src/app frontend/src/components
```

- [ ] **Step 6: Commit**

```bash
git add frontend/src/shared/lib frontend/src/lib/format.ts frontend/src/app frontend/src/components frontend/tests/shared/lib/format.test.ts
git commit -m "refactor(frontend): centralize formatting and shortcuts"
```

### Task 7: Make lint and production build enforce the foundation

**Files:**
- Modify: `frontend/eslint.config.mjs`
- Modify: `frontend/package.json`
- Modify: `frontend/Dockerfile` build stage
- Modify: affected TSX files reported by lint, starting with `frontend/src/lib/context/SidebarContext.tsx`, `frontend/src/app/dbt/page.tsx`, and invalid Tailwind usages
- Create: `frontend/tests/architecture/no-hardcoded-service-url.test.ts`

**Interfaces:**
- `npm run check` is the required pre-build gate.
- The Docker build executes `npm run check` before `npm run build`.
- No hard-coded Metabase/Grafana/Airflow URL remains in application source.

- [ ] **Step 1: Add the failing hard-coded URL test**

Scan `src` and fail on `localhost:3020`, `localhost:3030`, `localhost:8080`, and `127.0.0.1:8080` except approved test fixtures.

- [ ] **Step 2: Run the architecture test and confirm the current failure**

```bash
npm run test:unit -- tests/architecture/no-hardcoded-service-url.test.ts
```

- [ ] **Step 3: Fix lint errors by category**

First remove React set-state-in-effect errors using derived state or event-driven updates. Then replace invalid Tailwind class names with registered tokens/classes. Do not mass-run `eslint --fix` across the repository because it can create unrelated class-order churn.

- [ ] **Step 4: Run the complete check**

```bash
npm run check
```

Expected: TypeScript, ESLint, and unit tests all exit 0. Any remaining warning must be explicitly documented before commit.

- [ ] **Step 5: Run the production build**

```bash
npm run build
```

Expected: optimized Next.js build exits 0 after the check gate.

- [ ] **Step 6: Commit**

```bash
git add frontend/eslint.config.mjs frontend/package.json frontend/Dockerfile frontend/src frontend/tests/architecture
git commit -m "chore(frontend): enforce foundation quality gates"
```

## Final Phase 0 verification

- [ ] Run `git diff --check`.
- [ ] Run `npm run check` from `frontend/`.
- [ ] Run `npm run build` from `frontend/`.
- [ ] Run `node scripts/verify_app_shell_header.mjs` against the running app.
- [ ] Run `node scripts/verify_sidebar_standardization.mjs` against the running app.
- [ ] Confirm `frontend/next-env.d.ts` remains the user’s pre-existing modification and is not included in any Phase 0 commit.
- [ ] Review `git log` and `git status --short`.
