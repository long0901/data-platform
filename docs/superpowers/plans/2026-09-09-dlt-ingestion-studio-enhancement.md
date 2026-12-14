# Ingestion Studio (`/dlt`) Enhancement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade `http://localhost:3010/dlt` into a production-grade Ingestion Studio by fixing race conditions, linking trigger actions to live logs, adding KPI cards & downstream dbt models, connecting package detail modals, and replacing the blank empty state with a rich Catalog Dashboard.

**Architecture:** Master-detail UI pattern with Next.js 16 Client Component, TanStack React Query for data fetching, Tailwind CSS with project design tokens, Monaco editor for YAML specs, interactive SVG Lineage Graph, and Playwright CDP browser testing for mandatory UI gate verification.

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind CSS, TanStack Query, Lucide React, Airflow 3 REST API, PostgreSQL 18.

**Spec:** `docs/superpowers/plans/2026-09-09-dlt-ingestion-studio-enhancement.md`

## Global Constraints
- Answer and communicate in Vietnamese. Function, model, and table names in English (snake_case).
- Local commits after completing major parts. DO NOT push to remote.
- Mandatory Gate: Run browser testing and take screenshots for visual evidence before completion.
- Keep dependency pins intact. Do not add unnecessary packages.

---

### Task 1: Fix Data Preview Race Condition, Redundant Polling, and Trigger-to-Log Navigation

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/components/dlt/IngestionTabs.tsx`

**Interfaces:**
- `IngestionTabsProps`: Pass `selectedSource: SourceRuntimeStatus | null` so `IngestionTabs` immediately has access to `selectedSource.dest_table` without waiting for `sourceDetail`.
- `handleTriggerConfirm`: On triggering a run, set `activeTab = "execution"` and `expandedRunId = res.dag_run_id` to show live progress.

- [ ] **Step 1: Update `IngestionTabsProps` and fix `destTable` fallback in `IngestionTabs.tsx`**
  - Pass `selectedSource?: SourceRuntimeStatus | null` to `IngestionTabsProps`.
  - In `IngestionTabs.tsx`, resolve `destTable`:
    ```ts
    const destTable = selectedSource?.dest_table || sourceDetail?.source?.dest_table || sourceName;
    ```
  - In Data Preview tab, add deep link button: "Open in Postgres Studio" -> `/postgres?schema=${previewSchema}&table=${encodeURIComponent(destTable)}`.
  - In Data Preview tab, add sandbox guidance banner when `previewSchema === "raw_smoke"` and table is empty.

- [ ] **Step 2: Clean up redundant queries and fix trigger navigation in `page.tsx`**
  - Remove dead state `selectedRun` and its unused setter.
  - Remove redundant query `batchDagRunsData` (since `allDagRunsByDagId` already polls all ingestion DAGs every 8s).
  - Update `handleTriggerConfirm`: after `apiRunSource` returns `res.dag_run_id`, switch tab to `"execution"`, set `expandedRunId = res.dag_run_id`, and update the router URL.
  - Pass `selectedSource={selectedSource}` to `<IngestionTabs />`.

- [ ] **Step 3: Verify TypeScript builds without errors**
  Run: `cd frontend && npx tsc --noEmit`
  Expected: PASS with 0 errors.

- [ ] **Step 4: Commit Task 1**
  ```bash
  git add frontend/src/app/dlt/page.tsx frontend/src/components/dlt/IngestionTabs.tsx
  git commit -m "fix(dlt): resolve preview dest_table race condition and auto-expand triggered runs"
  ```

---

### Task 2: Observability & KPIs (Header Stat Cards & Downstream dbt Model Lineage)

**Files:**
- Modify: `frontend/src/components/dlt/IngestionHeader.tsx`
- Modify: `frontend/src/components/dlt/IngestionTabs.tsx`

**Interfaces:**
- `IngestionHeaderProps`: Receive `kpi?: SourceDetailResponse["kpi"]` or `sourceDetail?: SourceDetailResponse | null`.
- Layer color badge helper for dbt models (`stg_` -> amber staging, `fct_`/`dim_` -> blue dwh, `mart_` -> purple mart).

- [ ] **Step 1: Upgrade `IngestionHeader.tsx` with Deep Links & KPI Cards**
  - Make `raw.{source.dest_table}` a clickable link to `/postgres?schema=raw&table=${encodeURIComponent(source.dest_table)}`.
  - If `source.dag_id`, display a DAG badge linking to `/pipelines?dag=${encodeURIComponent(source.dag_id)}`.
  - Add compact KPI Metric Cards bar below the header title:
    - **Total Records**: `kpi?.total_rows` (formatted with commas).
    - **Table Size**: `kpi?.table_size`.
    - **Last Ingestion**: relative time from `kpi?.last_run_at`.
    - **Latest Load**: rows from `kpi?.last_load_rows` (e.g. `+1,000`).

- [ ] **Step 2: Display Downstream dbt Models in Tab 1 (Overview & Mapping)**
  - In `IngestionTabs.tsx` Tab 1, add a dedicated "Downstream dbt Transformations" card:
    - Display the count of downstream models.
    - Render interactive pills/chips for each downstream model linking to `/dbt?model=${encodeURIComponent(m)}`.
    - Color code chips according to dbt layer (Staging, DWH Core, Mart).
    - If no downstream models exist, display a clean note.

- [ ] **Step 3: Verify TypeScript builds without errors**
  Run: `cd frontend && npx tsc --noEmit`
  Expected: PASS with 0 errors.

- [ ] **Step 4: Commit Task 2**
  ```bash
  git add frontend/src/components/dlt/IngestionHeader.tsx frontend/src/components/dlt/IngestionTabs.tsx
  git commit -m "feat(dlt): add KPI stat cards, downstream dbt badges, and studio deep links"
  ```

---

### Task 3: Ingestion Packages Detail Modal Integration

**Files:**
- Modify: `frontend/src/components/dlt/IngestionTabs.tsx`

**Interfaces:**
- `LoadPackageDetailModal`: Modal accepting `loadPackage: LoadPackageItem`, `sourceName: string`, `destTable: string`, `isOpen: boolean`, `onClose: () => void`.

- [ ] **Step 1: Wire up `LoadPackageDetailModal` in Tab 5 (Ingestion Packages)**
  - Add state `selectedPackage: LoadPackageItem | null = null`.
  - Add an "Action" column in the packages table with a "View Details" button.
  - Clicking "View Details" sets `selectedPackage` and renders `LoadPackageDetailModal`.

- [ ] **Step 2: Verify TypeScript builds without errors**
  Run: `cd frontend && npx tsc --noEmit`
  Expected: PASS with 0 errors.

- [ ] **Step 3: Commit Task 3**
  ```bash
  git add frontend/src/components/dlt/IngestionTabs.tsx
  git commit -m "feat(dlt): connect LoadPackageDetailModal for detailed load inspection"
  ```

---

### Task 4: Upgrade Welcome / Catalog Dashboard (Empty State)

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`

**Interfaces:**
- When `!selectedSource`: Render a rich Catalog Dashboard Hub instead of a bare icon.
- Overview Stats: Total Sources count, Active Connections count, Total Ingested Rows count.
- Source Grid: Cards grouped by connection with 1-click selection and connection status.
- Primary CTA: "+ Create Database Source" opening `SourceFormModal`.

- [ ] **Step 1: Design and implement the Catalog Dashboard Hub**
  - Calculate summary metrics: total sources, total connections, total estimated rows across sources.
  - Render a hero header with quick stats cards.
  - Render connection group cards with list of tables, destination names, last task state badges, and 1-click select.
  - Provide a quick link to File Import (`/dlt/files`).

- [ ] **Step 2: Verify TypeScript and production build**
  Run: `cd frontend && npm run build`
  Expected: PASS with 0 build errors.

- [ ] **Step 3: Commit Task 4**
  ```bash
  git add frontend/src/app/dlt/page.tsx
  git commit -m "feat(dlt): replace blank empty state with rich catalog dashboard"
  ```

---

### Task 5: Browser CDP Testing & Visual Verification (Mandatory Gate)

**Files:**
- Test / Verify on live browser `http://localhost:3010/dlt`

- [ ] **Step 1: Test Catalog Dashboard (Empty State)**
  - Navigate to `http://localhost:3010/dlt`.
  - Verify quick stats, connection cards, "+ Create Source" button.
  - Capture screenshot `catalog_dashboard.png`.

- [ ] **Step 2: Test Source Selection & Header KPIs**
  - Click on `mysql_orders`.
  - Verify URL updates to `/dlt?source=mysql_orders&tab=overview`.
  - Verify Header KPI cards render (Total Records, Table Size, Last Ingestion).
  - Verify Lineage Graph renders and toggles.

- [ ] **Step 3: Test Tab Transitions & Bug Fixes**
  - Switch to Tab 2 (Data Preview): Verify `raw.oms_orders` loads cleanly with 0 errors.
  - Switch to Tab 1 (Overview & Mapping): Verify Downstream dbt Models chips render with links.
  - Switch to Tab 3 (Source YAML): Verify Monaco editor loads YAML.
  - Switch to Tab 4 (Execution & Logs): Verify runs and expand/collapse logs.
  - Switch to Tab 5 (Ingestion Packages): Click "View Details" to verify `LoadPackageDetailModal`.
  - Capture screenshot `source_detail_tabs.png`.

- [ ] **Step 4: Final commit & documentation**
  ```bash
  git status
  ```
