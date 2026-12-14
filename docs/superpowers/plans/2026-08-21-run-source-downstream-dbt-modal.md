# Run Source Confirmation Modal with dbt Manifest-Driven Downstream Preview & Triggering Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement a Run Source Confirmation Modal on Ingestion Hub that visualizes downstream dbt models derived directly from `manifest.json` and supports production `with_dbt=true` (Ingest + Transform) vs `with_dbt=false` (Ingest Raw Only).

**Architecture:** 
- Ingestion Hub and Source Detail pages open `SourceRunConfirmModal` upon clicking **"Run"**.
- The modal reads `source.downstream_dbt` (resolved directly from dbt `manifest.json` by backend) and renders an interactive flow tree grouped by layer (`staging` $\to$ `dwh` $\to$ `mart`).
- Modal provides a default-checked checkbox `Run downstream dbt models` that triggers `apiRunSource(source.name, { test: false, with_dbt: true })` or `false`.
- Airflow `adhoc_ingest` DAG executes `dlt_ingest` then dynamically executes `dbt build --select source:raw.<dest_table>+` when `with_dbt=true`.

**Tech Stack:** Next.js 16, TypeScript, TailwindCSS (Vanilla CSS tokens), FastAPI, Airflow 3 Task SDK, dbt-core 1.11, Puppeteer CDP Automation.

## Global Constraints
- **100% Manifest-Driven**: Downstream models MUST be sourced from dbt `manifest.json` via backend `find_downstream_models_from_lineage` — NO regex or client-side graph guessing.
- **Light Mode Design System**: 100% compliant with Archetype tokens (`bg-surface`, `border-border`, `text-text-primary`, `bg-surface-subtle`).
- **MANDATORY UI GATE**: Any UI modifications must be verified with automated Puppeteer browser tests and screenshot evidence before completion.

---

### Task 1: Build `SourceRunConfirmModal.tsx` Component
**Files:**
- Create: `frontend/src/components/ui/SourceRunConfirmModal.tsx`

**Interfaces:**
- Consumes: `SourceRuntimeStatus` from `@/lib/api`.
- Produces: React Modal component rendering Source Info, Manifest-Driven Downstream dbt Tree, and `with_dbt` toggle.

- [ ] **Step 1: Create `SourceRunConfirmModal.tsx`**
  Implement modal with:
  1. Source info summary (Connection, Source Table, Destination Table, Write Disposition).
  2. Downstream dbt models tree (filtered from `source.downstream_dbt`, organized into staging $\to$ dwh $\to$ mart).
  3. `withDbt` checkbox state (default `true`) with dynamic button label: `Run Ingestion & Build` (if `true`) vs `Ingest Raw Only` (if `false`).
  4. Light Mode styling with accessible keyboard and backdrop handlers.

---

### Task 2: Wire Modal into Ingestion Hub & Source Detail Pages
**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/app/dlt/[source]/page.tsx`

**Interfaces:**
- Consumes: `SourceRunConfirmModal` from `@/components/ui/SourceRunConfirmModal`.
- Produces: Integrated run confirmation flow on both Hub table rows and Source Detail action bar.

- [ ] **Step 1: Update `frontend/src/app/dlt/page.tsx`**
  Replace immediate `handleProductionRun` with state `runningConfirmSource: SourceRuntimeStatus | null`. Wire "Run" button to open `SourceRunConfirmModal`.
- [ ] **Step 2: Update `frontend/src/app/dlt/[source]/page.tsx`**
  Wire the header "Run" button to open `SourceRunConfirmModal`.
- [ ] **Step 3: Test Next.js build**
  Run `npm run build` in `frontend/` to ensure zero type errors.

---

### Task 3: Automated Browser Verification & Visual Evidence
**Files:**
- Create: `scratch/test_run_source_modal_proof.mjs`
- Produces: High-resolution screenshot evidence.

- [ ] **Step 1: Write Puppeteer automation script**
  1. Open Ingestion Hub at `http://127.0.0.1:3010/dlt`.
  2. Click "Run" on `hn_orders` / `mysql_sales_orders` (which has downstream dbt models).
  3. Capture screenshot of `SourceRunConfirmModal` with downstream dbt models.
  4. Toggle checkbox to `false` $\to$ verify button switches to `Ingest Raw Only` and capture screenshot.
  5. Toggle checkbox to `true` $\to$ click confirm $\to$ verify redirect to Live Run tab.
- [ ] **Step 2: Execute browser test and capture visual screenshots**

---

### Task 4: Documentation & Git Commit
**Files:**
- Update: `walkthrough.md`
- Git commit on `dev` branch.

- [ ] **Step 1: Update `walkthrough.md` with visual proof**
- [ ] **Step 2: Commit all changes locally to git**
