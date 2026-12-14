# Unified Left Sidebar Tree Design System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Standardize the Left Sidebar / Tree Panel across all main pages (Pipelines, dbt Studio, Ingestion, Workspace, and Vectors) to strictly match the PostgreSQL reference standard (`SchemaTree.tsx`) — including uniform uppercase headers, clean neutral gray iconography with zero colored dots/flair, flat unbordered refresh buttons, and borderless `bg-primary-light text-primary rounded` selection states.

**Architecture:** Targeted CSS and JSX refactoring in 5 frontend components/pages to unify typography, iconography, spacing, and selection states with the Postgres golden standard. No changes to business logic, API queries, or route parameters.

**Tech Stack:** Next.js 16, React 19, Tailwind CSS, TypeScript, Docker Compose, Playwright/Puppeteer browser automation.

## Global Constraints
- Take `frontend/src/components/postgres/SchemaTree.tsx` as the Golden Reference.
- All category headers MUST use `text-2xs font-bold uppercase tracking-wider text-text-secondary` with bottom border separator `border-b border-border pb-2`.
- All collapsible layer/group nodes MUST use `text-xs font-semibold uppercase tracking-wider text-text-secondary` with neutral `text-text-secondary` size 14 icons.
- REMOVE all colored dots (`bg-success`, `bg-warning`) and colored group text (`text-success`, `text-warning`) in Pipelines.
- REMOVE all `border-l-2 border-primary` thick left borders on selected items across all sidebars; replace with `bg-primary-light font-semibold text-primary rounded`.
- All Refresh buttons on sidebar headers MUST be flat: `size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary` (no boxed outline).
- MANDATORY GATE (AGENTS.md): Run `npm --prefix frontend run typecheck`, rebuild `platform-web`, execute automated Playwright test capturing screenshots of all 5 sidebars into `docs/e2e-evidence/`, and commit locally to git (do NOT push).

---

### Task 1: Standardize Pipelines Sidebar (`pipelines/page.tsx`)

**Files:**
- Modify: `frontend/src/app/pipelines/page.tsx:855-945`

**Interfaces:**
- Consumes: DAG runs and pipeline statuses.
- Produces: Clean, unbordered, uppercase sidebar layout for Pipelines Studio.

- [ ] **Step 1: Inspect pipelines sidebar headers and group buttons**
Examine lines 855-940 of `frontend/src/app/pipelines/page.tsx`.
Notice:
1. Refresh button has `border border-border bg-surface shadow-2xs`.
2. `ACTIVE` group has `<span className="size-1.5 rounded-full bg-success inline-block" />` and `text-success`.
3. `PAUSED` group has `<span className="size-1.5 rounded-full bg-warning inline-block" />` and `text-warning`.
4. Pipeline items use `border-l-2 border-primary` when selected.

- [ ] **Step 2: Update refresh button to flat Postgres style**
Change refresh button class from:
```tsx
className="flex size-6 items-center justify-center rounded border border-border bg-surface p-1 text-text-secondary hover:text-text-primary hover:border-primary transition-colors cursor-pointer shadow-2xs"
```
to:
```tsx
className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
```

- [ ] **Step 3: Remove colored dots and apply uppercase neutral styling to ACTIVE and PAUSED**
Replace `ACTIVE` header content:
```tsx
<div className="flex items-center gap-1.5">
  {activeGroupExpanded || Boolean(q) ? <ChevronDown size={14} className="text-text-secondary shrink-0" /> : <ChevronRight size={14} className="text-text-secondary shrink-0" />}
  <Layers size={14} className="text-text-secondary shrink-0" aria-hidden="true" />
  <span className="truncate text-xs font-semibold uppercase tracking-wider text-text-secondary">ACTIVE</span>
</div>
```
Replace `PAUSED` header content similarly with neutral icon and `text-text-secondary`.
Replace `ADHOC & SYSTEM` header content to match the same `text-xs font-semibold uppercase tracking-wider text-text-secondary`.

- [ ] **Step 4: Update item selection state**
Replace `border-l-2 border-primary bg-primary-light font-medium text-primary` with:
```tsx
bg-primary-light font-semibold text-primary rounded
```

- [ ] **Step 5: Verify typecheck passes**
Run: `npm --prefix frontend run typecheck`
Expected: 0 errors.

---

### Task 2: Standardize dbt Studio Sidebar (`dbt/page.tsx`)

**Files:**
- Modify: `frontend/src/app/dbt/page.tsx:850-1030`

**Interfaces:**
- Consumes: dbt models, sources, seeds.
- Produces: Clean uppercase layers and borderless selection in dbt Studio sidebar.

- [ ] **Step 1: Inspect dbt sidebar header and layer nodes**
Notice:
1. Refresh button has boxed border.
2. `groupedModels.map` renders `<span>{layer}</span>` which should have `uppercase tracking-wider font-semibold text-xs text-text-secondary` and `<Layers size={14} className="text-text-secondary shrink-0" />`.
3. Selected models and sources use `border-l-2 border-primary bg-primary-light`.

- [ ] **Step 2: Update refresh button to flat style**
Change refresh button in `dbt/page.tsx` line 898 to:
```tsx
className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
```

- [ ] **Step 3: Standardize SOURCES, MODELS (STAGING, DWH, MART), and SEEDS**
Ensure layer buttons have:
```tsx
<div className="flex items-center gap-1.5">
  {isExp ? <ChevronDown size={14} className="text-text-secondary shrink-0" /> : <ChevronRight size={14} className="text-text-secondary shrink-0" />}
  <Layers size={14} className="text-text-secondary shrink-0" aria-hidden="true" />
  <span className="truncate text-xs font-semibold uppercase tracking-wider text-text-secondary">{layer}</span>
</div>
```

- [ ] **Step 4: Update selected state for models and sources**
Replace `border-l-2 border-primary bg-primary-light font-medium text-primary` with:
```tsx
bg-primary-light font-semibold text-primary rounded
```

- [ ] **Step 5: Verify typecheck passes**
Run: `npm --prefix frontend run typecheck`
Expected: 0 errors.

---

### Task 3: Standardize Ingestion Studio Sidebar (`IngestionSidebar.tsx`)

**Files:**
- Modify: `frontend/src/components/dlt/IngestionSidebar.tsx:170-270`

**Interfaces:**
- Consumes: Connection groups and ingestion sources.
- Produces: Clean uppercase connections and borderless selection in Ingestion sidebar.

- [ ] **Step 1: Inspect IngestionSidebar headers**
Notice:
1. Section title: `Database Sources` instead of uppercase category header.
2. Connection name: `font-mono font-bold text-text-primary text-xs` with green/blue Database icon.
3. Refresh button: boxed border.

- [ ] **Step 2: Standardize Section Header and Refresh button**
Update header to:
```tsx
<span className="text-2xs font-bold uppercase tracking-wider text-text-secondary">
  DATABASE SOURCES
</span>
```
Update refresh button to flat style:
```tsx
className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
```

- [ ] **Step 3: Standardize Connection Accordion Header**
Change connection group title from `font-mono font-bold text-text-primary text-xs` to:
```tsx
<div className="flex items-center gap-1.5 min-w-0">
  {isOpen ? <ChevronDown size={14} className="text-text-secondary shrink-0" /> : <ChevronRight size={14} className="text-text-secondary shrink-0" />}
  <Database size={14} className="text-text-secondary shrink-0" />
  <span className="truncate text-xs font-semibold uppercase tracking-wider text-text-secondary">
    {group.name}
  </span>
</div>
```

- [ ] **Step 4: Standardize selected source state**
Ensure active source item uses `bg-primary-light font-semibold text-primary rounded`.

- [ ] **Step 5: Verify typecheck passes**
Run: `npm --prefix frontend run typecheck`
Expected: 0 errors.

---

### Task 4: Standardize Workspace Studio & Vectors Studio Sidebars

**Files:**
- Modify: `frontend/src/app/workspace/page.tsx:470-600`
- Modify: `frontend/src/components/vectors/VectorTreeSidebar.tsx:120-145`

**Interfaces:**
- Consumes: Workspace file tree and Vector tables.
- Produces: Cohesive design system styling across Workspace and Vectors sidebars.

- [ ] **Step 1: Standardize Workspace Studio refresh button and group headers**
In `workspace/page.tsx`:
1. Change refresh button to flat `size-6 rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary`.
2. Update category headers (`PIPELINES`, `INGESTION`, `TRANSFORMATION`, `SEEDS`, `VECTORS`, `DASHBOARDS`, `CONFIG & OTHERS`) to `text-xs font-semibold uppercase tracking-wider text-text-secondary` with size 14 Chevron.

- [ ] **Step 2: Standardize Vectors Studio sidebar**
In `VectorTreeSidebar.tsx`:
1. Ensure schema header uses `text-xs font-semibold uppercase tracking-wider text-text-secondary` and size 14 Chevron.

- [ ] **Step 3: Verify typecheck passes**
Run: `npm --prefix frontend run typecheck`
Expected: 0 errors.

---

### Task 5: Build, Test & Visual Evidence Gate (AGENTS.md Mandatory Gate)

**Files:**
- Create: `scripts/e2e_verify_all_sidebars_design_system.mjs`

- [ ] **Step 1: Rebuild container platform-web**
Run: `docker compose build platform-web && docker compose up -d platform-web`
Verify container is healthy: `http://127.0.0.1:3010/` returns 200.

- [ ] **Step 2: Create multi-page visual verification script**
Write `scripts/e2e_verify_all_sidebars_design_system.mjs` to visit:
1. `http://localhost:3010/postgres` -> capture `docs/e2e-evidence/sidebar_postgres.png`
2. `http://localhost:3010/pipelines` -> capture `docs/e2e-evidence/sidebar_pipelines.png`
3. `http://localhost:3010/dbt` -> capture `docs/e2e-evidence/sidebar_dbt.png`
4. `http://localhost:3010/dlt` -> capture `docs/e2e-evidence/sidebar_dlt.png`
5. `http://localhost:3010/workspace` -> capture `docs/e2e-evidence/sidebar_workspace.png`
Assert:
- No colored dots in Pipelines group headers.
- All layer/group labels are uppercase with `text-xs font-semibold uppercase tracking-wider`.
- All selection states are clean and borderless.

- [ ] **Step 3: Execute verification script and assert all pass**
Run: `node scripts/e2e_verify_all_sidebars_design_system.mjs`
Expected: All 5 pages pass, all screenshots captured.

- [ ] **Step 4: Update walkthrough.md with side-by-side visual evidence**
Embed all 5 screenshot proofs into `walkthrough.md`.

- [ ] **Step 5: Commit changes to local git**
```bash
git add frontend/src/app/pipelines/page.tsx frontend/src/app/dbt/page.tsx frontend/src/components/dlt/IngestionSidebar.tsx frontend/src/app/workspace/page.tsx frontend/src/components/vectors/VectorTreeSidebar.tsx
git commit -m "feat(ui): unify left sidebar tree design system across all pages to match postgres standard"
```
