# Pipeline Detail Page (`/pipelines/[dag]`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create a dedicated Pipeline Detail page at `/pipelines/[dag]` mirroring the `/dlt/[source]` design pattern, and streamline `/pipelines` by removing inline accordion rows and adding direct detail navigation.

**Architecture:** Next.js 16 dynamic route `frontend/src/app/pipelines/[dag]/page.tsx` using `use(params)` to resolve `dag_id`. Fetches data in parallel from `/api/dags`, `apiGetDagDocs()`, and `apiGetIngestionStatus()`. Displays pipeline metadata, 4 StatCards, Composition table (linking to DLT sources), and Recent Execution Runs with inline per-model dbt results and inline `RunTerminal`. Refactor `/pipelines/page.tsx` to remove accordion expansion and navigate to detail.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, Lucide Icons, Airflow REST API / Platform REST API.

## Global Constraints

- **Language & Naming**: UI labels in English/Vietnamese as established in UI, technical names/symbols in snake_case or CamelCase.
- **Pinning & Stack**: No new dependencies, reuse existing UI components (`PageContainer`, `StatCard`, `SectionTableCard`, `StatusBadge`, `Button`, `ConfirmDangerDialog`, `PipelineFormModal`, `RunTerminal`, `useToast`, `formatDateTime`).
- **MANDATORY CDP Browser Gate**: Must perform real browser testing with screenshots before finishing any UI task.
- **Git Hygiene**: Local commits after each major task, no git push.

---

### Task 1: Create Dedicated Pipeline Detail Page (`/pipelines/[dag]/page.tsx`)

**Files:**
- Create: `frontend/src/app/pipelines/[dag]/page.tsx`

**Interfaces:**
- Consumes:
  - `apiGet<{ dags: DagRecord[] }>("/api/dags")`
  - `apiGetDagDocs(): Promise<{ dags: DagDoc[] }>`
  - `apiGetIngestionStatus(): Promise<{ sources: IngestionSourceStatus[] }>`
  - `apiGetDagRuns(dagId: string, limit?: number): Promise<{ runs: DagRunRecord[] }>`
  - `apiGetDbtResults(dagId: string, dagRunId: string): Promise<DbtNodeResult[]>`
  - `apiTriggerTestRun(dagId: string): Promise<{ success: boolean; dag_run_id: string }>`
  - `apiPauseDag(dagId: string, isPaused: boolean): Promise<unknown>`
  - `apiDeleteDagPlan(name: string): Promise<{ plan_id: string; ... }>`
  - `apiApply(planId: string, force?: boolean): Promise<unknown>`

- [ ] **Step 1: Write `frontend/src/app/pipelines/[dag]/page.tsx`**

Implement the full component with:
1. Dynamic route params handling via `use(params)` + `decodeURIComponent(resolvedParams.dag)`.
2. Parallel fetching (`Promise.allSettled`) of Airflow DAGs, declarative docs, and ingestion sources.
3. 404 Guard (`!doc && !dagRecord`) with clean not found message and back button.
4. Degradation banner if Airflow is unreachable but doc exists.
5. Breadcrumb (`← Pipelines`) and Top Action Bar (Trigger, Pause/Resume, Edit, Delete with ConfirmDangerDialog and 423 force-delete support).
6. Header Card (Network icon, dag_id, StatusBadge, workspace doc meta, schedule info, notify command).
7. 4 StatCards: `STATUS`, `SCHEDULE`, `NEXT RUN`, `SOURCES`.
8. Composition Section (`SectionTableCard`): Table of DLT sources with links to `/dlt/[source]`, destination raw table, downstream models count, and dbt selector badge.
9. Recent Execution Runs Section (`SectionTableCard`): 10 recent runs, 10s auto-polling when active/running, per-model dbt results detail toggle (`DbtRunResultsDetail`), and inline `RunTerminal` drawer with task tabs (`dlt_<source>`, `dbt_build`).

- [ ] **Step 2: Typecheck & lint validation**

Run: `cd frontend && npx tsc --noEmit && npx eslint src/app/pipelines/\\[dag\\]/page.tsx --quiet`
Expected: 0 errors.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/app/pipelines/\[dag\]/page.tsx
git commit -m "feat(pipelines): create dedicated pipeline detail page /pipelines/[dag]"
```

---

### Task 2: Streamline List Page (`frontend/src/app/pipelines/page.tsx`)

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx`

**Interfaces:**
- Updates `PipelinesPage` to remove inline expansion and accordion components, and updates Trigger flow to navigate to `/pipelines/[dag_id]`.

- [ ] **Step 1: Remove accordion and modal state from `PipelinesPage`**

1. Remove `expandedDagIds`, `toggleExpand`, `terminalModal`, `ChevronDown`, `ChevronRight`, `Terminal`, `Layers`, `RunTerminal` imports and state.
2. Remove inline components `DagRunsDetail` and `DbtRunResultsDetail` (moved to detail page).
3. Remove overlay Terminal modal JSX.

- [ ] **Step 2: Add "Detail" button and update Trigger navigation**

1. Add `<Link href={/pipelines/${encodeURIComponent(dag.dag_id)}}><Button size="sm" variant="secondary">Detail</Button></Link>` to the row actions in `DagRowGroup`.
2. Update `confirmTrigger`: after successful `apiTriggerTestRun(dagId)`, call `router.push(/pipelines/${encodeURIComponent(dagId)})`.

- [ ] **Step 3: Typecheck & lint validation**

Run: `cd frontend && npx tsc --noEmit && npx eslint src/app/pipelines/page.tsx --quiet`
Expected: 0 errors.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/app/pipelines/page.tsx
git commit -m "refactor(pipelines): streamline list page with detail link and redirect on trigger"
```

---

### Task 3: Visual Verification & End-to-End CDP Browser Testing

**Files:**
- Test / Verify: Browser automation testing across all flows.

- [ ] **Step 1: Build check**

Run: `cd frontend && npm run build`
Expected: Successful Next.js build.

- [ ] **Step 2: Browser Verification with CDP and Screenshots**

1. Navigate to `/pipelines`:
   - Verify table displays without chevrons.
   - Verify "Detail" button exists on each pipeline row.
   - Capture screenshot `pipelines_list_clean.png`.
2. Click "Detail" on a pipeline (e.g., `daily_elt_sales`):
   - Verify URL transitions to `/pipelines/daily_elt_sales`.
   - Verify Header Card, 4 StatCards, Composition table, and Recent Runs are rendered.
   - Capture screenshot `pipeline_detail_overview.png`.
3. Test Composition Link:
   - Click source link in Composition $\rightarrow$ Verify navigation to `/dlt/<source>`.
   - Return back to `/pipelines/daily_elt_sales`.
4. Test Runs and Live Terminal:
   - Click "View Logs" on a run $\rightarrow$ Verify inline `RunTerminal` opens with task tabs.
   - Click "dbt models" $\rightarrow$ Verify per-model dbt results table opens.
   - Capture screenshot `pipeline_detail_terminal_and_dbt.png`.
5. Test Trigger Redirect:
   - Return to `/pipelines`, click Trigger $\rightarrow$ Confirm dialog $\rightarrow$ Verify automatic redirect to `/pipelines/[dag_id]`.
6. Test 404 Fallback:
   - Navigate to `/pipelines/invalid_dag_test` $\rightarrow$ Verify "Pipeline DAG Not Found" block and "Back to Pipelines" button.
   - Capture screenshot `pipeline_detail_404.png`.

- [ ] **Step 3: Commit verification test artifacts**

```bash
git add docs/
git commit -m "test(pipelines): verify pipeline detail page with browser visual evidence"
```
