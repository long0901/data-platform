# DLT Studio & Main Panels Responsive Layout Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate horizontal scrolling and resolve element overflow (such as the action toolbar / Delete button being pushed off-screen) across various screen resolutions (from 1200px laptop screens to ultra-wide displays) in DLT Ingestion Studio and related studio main panels.

**Architecture:** 
1. Constrain right studio panels with `min-w-0 overflow-x-hidden` so flexbox children cannot inflate the parent viewport width.
2. Refactor `IngestionHeader` layout from rigid `md:flex-row` side-by-side to adaptive `flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between`, allowing Title, Metadata, and Action Toolbar buttons to wrap gracefully without clipping.
3. Ensure Action Toolbar has `flex-wrap gap-2` so that all 5 buttons (`Hide Lineage`, `Test Mock`, `Live Run`, `Edit`, `Delete`) remain 100% visible and accessible on any screen width without horizontal scrollbars.

**Tech Stack:** Next.js 16, React 19, TailwindCSS, Lucide React, Playwright E2E.

**Spec:** N/A (UI Bugfix & Responsive Enhancement).

## Global Constraints
- Must NOT alter functional button callbacks, IDs, or test locators.
- Action buttons must remain easily tappable and accessible (`min-h-target-sm`).
- No horizontal scrollbars (`overflow-x`) on the main application layout under any standard desktop/laptop viewport (1200x800, 1366x768, 1440x900, 1920x1080).
- Must verify via automated Playwright multi-viewport testing using `frontend/scripts/run-ui-verify.sh`.

---

### Task 1: Fix Flexbox Min-Width & Prevent Horizontal Scrolling on Studio Main Containers

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx:461`
- Modify: `frontend/src/app/dlt/files/page.tsx:774`
- Modify: `frontend/src/app/pipelines/page.tsx:1254`
- Modify: `frontend/src/app/dbt/page.tsx:1077`

**Interfaces:**
- Consumes: Tailwind flexbox utilities (`min-w-0`, `overflow-x-hidden`, `overflow-y-auto`).
- Produces: Contained, fluid main layout that respects available width after dual sidebars.

- [ ] **Step 1: Update `<main>` in `frontend/src/app/dlt/page.tsx`**
Add `min-w-0 overflow-x-hidden` to line 461:
```tsx
<main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-6">
```

- [ ] **Step 2: Update `<main>` in `frontend/src/app/dlt/files/page.tsx`**
Add `min-w-0 overflow-x-hidden` to line 774:
```tsx
<main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-6">
```

- [ ] **Step 3: Update `<main>` in `frontend/src/app/pipelines/page.tsx` and `dbt/page.tsx`**
Add `min-w-0 overflow-x-hidden` to prevent horizontal page overflow.

---

### Task 2: Make `IngestionHeader` Responsive & Wrap Gracefully

**Files:**
- Modify: `frontend/src/components/dlt/IngestionHeader.tsx:104-165`

**Interfaces:**
- Consumes: `source`, `badge`, `onToggleLineage`, `onTestRun`, `onTriggerRun`, `onEdit`, `onDelete`.
- Produces: Fluid header that stacks or wraps on screens $< 1280px$ where dual sidebars leave $< 800px$ container width.

- [ ] **Step 1: Refactor outer header row in `IngestionHeader.tsx`**
Change line 105 from `md:flex-row md:items-center md:justify-between` to:
```tsx
<div className="flex flex-col gap-3.5 xl:flex-row xl:items-start xl:justify-between">
```

- [ ] **Step 2: Ensure Action Toolbar wraps without pushing Delete off-screen**
Change line 154 from:
```tsx
<div className="flex items-center gap-2 shrink-0">
```
To:
```tsx
<div className="flex flex-wrap items-center gap-2">
```

- [ ] **Step 3: Ensure metadata links wrap cleanly**
Ensure `gap-x-4 gap-y-1.5 flex-wrap` is present on the Target Table / Source Table / Pipeline links line.

---

### Task 3: Multi-Viewport Playwright Verification & Visual Evidence

**Files:**
- Create: `scratch/verify_responsive_dlt_layout.mjs`
- Test: Multi-viewport verification at 1200x800, 1366x768, 1440x900 with both expanded & collapsed sidebars.

- [ ] **Step 1: Write multi-viewport verification script**
Check for:
1. `document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth + 1` (zero horizontal overflow).
2. Delete button bounding rect right $\le$ viewport width - 16px.
3. Screenshots captured for visual evidence.

- [ ] **Step 2: Run verification through `run-ui-verify.sh`**
```bash
bash frontend/scripts/run-ui-verify.sh scratch/verify_responsive_dlt_layout.mjs
```

- [ ] **Step 3: Commit changes locally**
```bash
git add frontend/src/components/dlt/IngestionHeader.tsx frontend/src/app/dlt/page.tsx frontend/src/app/dlt/files/page.tsx frontend/src/app/pipelines/page.tsx frontend/src/app/dbt/page.tsx docs/superpowers/plans/2026-09-09-dlt-responsive-layout-fix.md
git commit -m "fix(ui): eliminate horizontal scroll and fix action toolbar overflow on dlt studio"
```
