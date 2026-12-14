# Design Spec: Ingestion Hub Source Actions Menu (Run + 3 Dots), Edit, and Clone

## 1. Overview & Motivation
On the Ingestion Hub page (`/dlt`), each table row currently displays three separate action buttons (`Run`, `Test Run`, `Details`), taking up significant horizontal table width while lacking common CRUD capabilities such as **Edit Source** and **Clone Source**.

This design consolidates the row actions into **Option 1**: A dedicated quick **`Run`** primary button paired with a compact **3-dots dropdown menu (`...`)** containing full lifecycle actions:
- 🚀 **Run (Production Ingest)**
- 🧪 **Test Run (Smoke)**
- 📄 **View Details**
- ✏️ **Edit Source**
- 📑 **Clone Source**
- 🗑️ **Delete Source**

Additionally, clicking on a source name or table row immediately navigates to `/dlt/[source]`.

---

## 2. UI/UX Specification

### A. Table Row Interaction
- **Clickable Row/Name**: Clicking on the source name or table row body navigates directly to `/dlt/[source]`.
- **Row Hover State**: Clean subtle hover highlighting (`hover:bg-surface-hover/80`).

### B. Actions Column Layout
```
[  Run  ] [ ⋯ ]
```
1. **`Run` Button**:
   - Primary blue button with `Play` icon.
   - Shows spinner `Starting...` during ad-hoc trigger.
   - Triggers `apiTriggerRun(source.name)` and immediately routes to `/dlt/[source]?tab=live_run&run_id=...`.
2. **`...` 3-Dots Action Dropdown Menu (`MoreVertical`)**:
   - Compact button with border/surface styling.
   - Click outside to dismiss.
   - Contains:
     1. 🧪 **Test Run (Smoke)**: Triggers `apiRunSource(source.name, { test: true })` $\to$ routes to `/dlt/[source]?tab=test_run&run_id=...`.
     2. 📄 **View Details**: Routes to `/dlt/[source]`.
     3. *Divider line*
     4. ✏️ **Edit Source**: Opens `SourceFormModal` pre-populated with existing source configuration (connection, table, dest_table, primary_key, incremental_key, write_disposition, chunk_size, etc.).
     5. 📑 **Clone Source**: Opens `SourceFormModal` pre-populated with existing source configuration, suggesting name `<source_name>_copy` for fast replication.
     6. *Divider line*
     7. 🗑️ **Delete Source** (Danger red text): Opens `ConfirmDangerDialog` to safely remove the source via `apiDeleteSourcePlan` and `apiApply`.

---

## 3. Component & State Architecture

### `frontend/src/app/dlt/page.tsx`
- **Active Menu Tracking**: `openActionMenuId: string | null` (tracked per row to ensure only one menu is open at a time).
- **Edit / Clone Modal State**:
  - `isSourceModalOpen: boolean`
  - `editingSourceData: { name: string; spec: any; pipeline?: string } | null`
  - `isCloneMode: boolean`
- **Delete Dialog State**:
  - `deletingSourceName: string | null`
- **Row Click Handler**:
  - Attached to row with event target guard (`if (e.target.closest('button, a, [role="menu"]')) return; router.push('/dlt/' + source.name)`).

---

## 4. Verification Plan
1. **Type Check**: `npm --prefix frontend run typecheck` (0 errors).
2. **Container Build & Deploy**: Rebuild `platform-web` container.
3. **Playwright E2E Test**:
   - Navigate to `/dlt`.
   - Click row to verify navigation to `/dlt/mssql_sales_orders`.
   - Open 3-dots menu on a source row, verify all 6 action items are present.
   - Test clicking `Edit Source` $\to$ verify modal opens with prefilled source specs.
   - Test clicking `Clone Source` $\to$ verify modal opens with prefilled copy data.
   - Capture screenshots for visual proof.
