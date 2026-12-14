# Ingestion Hub Source Actions Menu (Run + 3 Dots), Edit, and Clone Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Option 1 on the Ingestion Hub (`/dlt`) with a dedicated quick `Run` button and a 3-dots action dropdown (`...`) supporting Test Run, Details, Edit, Clone, and Delete, plus direct row/name click navigation.

**Architecture:** Update `frontend/src/app/dlt/page.tsx` to add a compact dropdown action menu (`MoreVertical`), integrate row-level click navigation to `/dlt/[source]`, and hook up `SourceFormModal` for both Edit and Clone workflows with full Plan/Apply support.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS / Vanilla tokens, Lucide Icons, Playwright.

## Global Constraints
- Commit local changes after completing each major task (do not push to remote).
- Typecheck with `npm --prefix frontend run typecheck` (0 errors).
- Automated browser testing with Playwright and screenshot visual evidence before completion.

---

### Task 1: Action Dropdown Menu & Clickable Row Navigation in Ingestion Hub

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`

**Interfaces:**
- Consumes: `SourceRuntimeStatus`, `apiTriggerRun`, `apiRunSource`, `router.push`, `SourceFormModal`, `ConfirmDangerDialog`.
- Produces: 3-dots action menu (`MoreVertical`) with Run, Test Run, Details, Edit, Clone, Delete.

- [ ] **Step 1: Update action menu state and dropdown UI in `frontend/src/app/dlt/page.tsx`**
  - Add state `activeActionMenu: string | null` with click-outside listener.
  - Implement dropdown menu markup with 6 actions:
    1. 🚀 `Run (Production Ingest)`
    2. 🧪 `Test Run (Smoke)`
    3. 📄 `View Details`
    4. ✏️ `Edit Source`
    5. 📑 `Clone Source`
    6. 🗑️ `Delete Source`
  - Wrap table rows with navigation handler `router.push('/dlt/' + src.name)` while ignoring clicks on interactive elements.

- [ ] **Step 2: Typecheck validation**
  Run: `npm --prefix frontend run typecheck`
  Expected: 0 errors

- [ ] **Step 3: Commit**
  ```bash
  git add frontend/src/app/dlt/page.tsx
  git commit -m "feat(ui): add source actions 3-dots menu and clickable row navigation"
  ```

---

### Task 2: Implement Edit and Clone Source Handlers with Plan/Apply

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`
- Modify: `frontend/src/components/ui/SourceFormModal.tsx` (if needed for clone prefill)

**Interfaces:**
- Consumes: `apiGet<SourceDoc>("/api/workspace/sources/{name}")`, `SourceFormModalProps.initialData`.
- Produces: Seamless Edit and Clone modal flow with Plan/Apply and status refresh.

- [ ] **Step 1: Implement `handleEditSource` and `handleCloneSource` in `frontend/src/app/dlt/page.tsx`**
  - For Edit: Fetch current source spec via `apiGet` and open `SourceFormModal` with `initialData: { name: src.name, spec, pipeline: src.dag_id }`.
  - For Clone: Open `SourceFormModal` with `initialData: { name: `${src.name}_copy`, spec, pipeline: src.dag_id }` and set clone flag.
  - On success: refresh table data via `fetchAllData()` and show toast.

- [ ] **Step 2: Typecheck validation**
  Run: `npm --prefix frontend run typecheck`
  Expected: 0 errors

- [ ] **Step 3: Commit**
  ```bash
  git add frontend/src/app/dlt/page.tsx frontend/src/components/ui/SourceFormModal.tsx
  git commit -m "feat(ui): wire edit and clone source handlers to source modal"
  ```

---

### Task 3: Container Build, Automated Playwright E2E Verification & Visual Proof

**Files:**
- Create: `scripts/e2e_verify_source_actions_menu.mjs`

- [ ] **Step 1: Write Playwright E2E verification script**
  - Navigate to `/dlt`.
  - Click on 3-dots menu on a source row, verify dropdown menu items appear.
  - Take screenshot `ingestion_hub_action_dropdown.png`.
  - Click `Edit Source`, verify `SourceFormModal` opens with prefilled source data.
  - Take screenshot `ingestion_hub_edit_source_modal.png`.
  - Click `Clone Source`, verify modal opens with `<source>_copy`.
  - Take screenshot `ingestion_hub_clone_source_modal.png`.

- [ ] **Step 2: Rebuild `platform-web` container and run Playwright script**
  Run: `docker compose build platform-web && docker compose up -d platform-web && node scripts/e2e_verify_source_actions_menu.mjs`
  Expected: Code 0, screenshots generated.

- [ ] **Step 3: Commit and update walkthrough artifact**
  ```bash
  git add scripts/e2e_verify_source_actions_menu.mjs
  git commit -m "test(e2e): verify source action dropdown menu, edit, and clone modals"
  ```
