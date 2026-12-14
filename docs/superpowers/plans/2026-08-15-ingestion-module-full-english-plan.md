# Full English Standardization for Ingestion Module Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convert all UI labels, form fields, table columns, empty states, toasts, modals, and backend status labels in the Ingestion module (`/dlt`, `/dlt/[source]`, `SourceFormModal.tsx`, `ConfirmDangerDialog.tsx`, `RunTerminal.tsx`, `StatusBadge.tsx`, `ingestion_status.py`) to professional Data Engineering standard English.

**Architecture:** 
- Frontend React components replace hardcoded Vietnamese strings with industry-standard English terminology.
- Backend ingestion service updates status labels to clean English (`Completed`, `Running`, `Failed`, `No active workspace bundle`).
- Typescript quality gates and unit tests are validated.
- Playwright CDP test re-verifies the English UI with screenshots.

**Tech Stack:** Next.js 14, React 18, TypeScript, Tailwind CSS, FastAPI, Playwright CDP.

## Global Constraints

- Response in Vietnamese, English code symbols in snake_case.
- Local commits only, NO git push.
- Real user simulation via Playwright CDP for web UI verification.

---

### Task 1: Backend Ingestion Status Service Translation

**Files:**
- Modify: `backend/platform/app/ingestion_status.py`
- Modify: `backend/platform/tests/test_ingestion_status.py`

**Interfaces:**
- `status_label`: `"Completed"` (for dlt status 0)
- `airflow_error`: `"No active workspace bundle"`

- [ ] **Step 1: Update unit test expectations for English labels in `test_ingestion_status.py`**
- [ ] **Step 2: Run test to verify failure**
- [ ] **Step 3: Update `backend/platform/app/ingestion_status.py` with English status labels**
- [ ] **Step 4: Run test to verify pass**
- [ ] **Step 5: Commit**

```bash
git add backend/platform/app/ingestion_status.py backend/platform/tests/test_ingestion_status.py
git commit -m "feat(ingestion): standardize backend status labels to english"
```

---

### Task 2: Frontend Modals & Shared UI Translation (`SourceFormModal`, `ConfirmDangerDialog`, `RunTerminal`, `StatusBadge`)

**Files:**
- Modify: `frontend/src/components/ui/SourceFormModal.tsx`
- Modify: `frontend/src/components/ui/ConfirmDangerDialog.tsx`
- Modify: `frontend/src/components/RunTerminal.tsx`
- Modify: `frontend/src/components/ui/StatusBadge.tsx`

- [ ] **Step 1: Translate `SourceFormModal.tsx` form titles, helper texts, placeholders, wizard tabs, plan diff view, and action buttons to English**
- [ ] **Step 2: Translate `ConfirmDangerDialog.tsx` danger callouts and buttons to English**
- [ ] **Step 3: Translate `RunTerminal.tsx` execution status and headers to English**
- [ ] **Step 4: Run `npm run typecheck` and `npm run lint` on frontend**
- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ui/SourceFormModal.tsx frontend/src/components/ui/ConfirmDangerDialog.tsx frontend/src/components/RunTerminal.tsx frontend/src/components/ui/StatusBadge.tsx
git commit -m "feat(ui): convert ingestion modals and terminal components to full english"
```

---

### Task 3: Ingestion Hub & Source Detail Pages Translation (`/dlt`, `/dlt/[source]`)

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/app/dlt/[source]/page.tsx`

- [ ] **Step 1: Translate `/dlt/page.tsx` (Ingestion Hub) headers, KPI cards, table toolbars, search placeholders, table columns, empty states, and toast notifications to English**
- [ ] **Step 2: Translate `/dlt/[source]/page.tsx` (Source Detail) breadcrumbs, meta headers, 4 KPI cards, 4 tabs (Load Packages, Schema Definition, RAW Data Preview, Compiled Source Code), subheadings, badges, and empty states to English**
- [ ] **Step 3: Run `npm run typecheck` and `npm run lint` on frontend**
- [ ] **Step 4: Commit**

```bash
git add frontend/src/app/dlt/page.tsx frontend/src/app/dlt/[source]/page.tsx
git commit -m "feat(ui): convert ingestion hub and source detail pages to full english"
```

---

### Task 4: Visual CDP Verification & Screenshot Proof

**Files:**
- Modify: `scratch/cdp_multi_round_stress_test.mjs`
- Capture: Screenshots verifying English UI on `/dlt` and `/dlt/[source]`

- [ ] **Step 1: Execute Playwright script to verify and capture English UI**
- [ ] **Step 2: Update `walkthrough.md` with visual evidence**
- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/plans/ docs/superpowers/specs/
git commit -m "test: verify full english ingestion module with cdp visual evidence"
```
