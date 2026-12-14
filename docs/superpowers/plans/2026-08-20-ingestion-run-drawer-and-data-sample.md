# Ingestion Run Drawer & Data Sample Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the blocking Ingestion run modal with a slide-over `IngestionRunDrawer` featuring "Data Sample First" preview from `raw_smoke`/`raw`, inferred schema inspection, terminal logs, and non-blocking background persistence.

**Architecture:** 
- Create `frontend/src/components/IngestionRunDrawer.tsx` that unifies `RunTerminal` logs, interactive `DataTablePreview` fetching from `pgPreview("raw_smoke" | "raw", destTable)`, and column schema metadata.
- Integrate the drawer into `frontend/src/app/dlt/page.tsx`, replacing the modal and adding persistent run triggers/reopen buttons in the table.
- Verify through Playwright E2E browser automation test with screenshot artifact.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS, Lucide React, Playwright.

## Global Constraints
- Commit local changes after every task (DO NOT push remote).
- Mandatory Playwright browser testing after UI changes with visual evidence embedded in report.
- No changes to dependency pins.

---

### Task 1: Create `IngestionRunDrawer` Component

**Files:**
- Create: `frontend/src/components/IngestionRunDrawer.tsx`
- Test: `frontend/src/app/dlt/page.tsx` (integration)

**Interfaces:**
- Consumes: `pgPreview()`, `pgColumns()` from `@/lib/pgApi`, `RunTerminal` from `@/components/RunTerminal`.
- Produces: `<IngestionRunDrawer isOpen={...} onClose={...} dagId={...} runId={...} taskId={...} sourceName={...} destTable={...} isTestRun={...} />`

- [ ] **Step 1: Write `IngestionRunDrawer.tsx`**

Implement slide-over drawer with 3 tabs:
1. `Sample Data Preview` (`raw_smoke.<destTable>` or `raw.<destTable>`) with row count and column headers.
2. `Inferred Schema` displaying detected columns, data types, nullability, and primary key.
3. `Execution Logs` displaying live streaming stdout via `RunTerminal`.

Auto-switch logic: When task succeeds, automatically transition from `logs` to `preview`.

- [ ] **Step 2: Typecheck frontend**

Run: `npm --prefix frontend run typecheck`
Expected: PASS with 0 errors.

- [ ] **Step 3: Commit Task 1**

```bash
git add frontend/src/components/IngestionRunDrawer.tsx
git commit -m "feat(ui): add IngestionRunDrawer with data sample preview and schema inspection"
```

---

### Task 2: Integrate `IngestionRunDrawer` in Ingestion Hub (`/dlt`)

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx:1020-1054`

**Interfaces:**
- Consumes: `IngestionRunDrawer`.
- Produces: Non-blocking drawer on Test Run and Production Run, persistent table action to reopen active/past runs.

- [ ] **Step 1: Replace `Modal` with `IngestionRunDrawer` in `frontend/src/app/dlt/page.tsx`**

Update `run` state to include `isTestRun`, `destTable`, and replace the bottom modal with `<IngestionRunDrawer />`.

- [ ] **Step 2: Add quick "View Sample Data / Run" button in table rows**

When a source has an active run or has loaded into `raw_smoke`/`raw`, allow the user to click and open the drawer directly without triggering a new run.

- [ ] **Step 3: Typecheck and build frontend**

Run: `npm --prefix frontend run typecheck`
Expected: PASS with 0 errors.

- [ ] **Step 4: Commit Task 2**

```bash
git add frontend/src/app/dlt/page.tsx
git commit -m "feat(frontend): integrate IngestionRunDrawer into Ingestion Hub"
```

---

### Task 3: E2E Browser Testing & Evidence Capture

**Files:**
- Modify/Execute: `scripts/e2e_verify_dlt_drawer.mjs`

- [ ] **Step 1: Rebuild container and start web service**
- [ ] **Step 2: Trigger Test Run on a source via Playwright**
- [ ] **Step 3: Verify slide-over drawer opens, logs stream, and sample data table loads**
- [ ] **Step 4: Verify closing drawer and reopening works without data loss**
- [ ] **Step 5: Capture screenshot and save as visual artifact**
