# Database Access & Governance Hub — Design Unification v2 (Strict Webapp Alignment)

## Overview & Context

Following user feedback (*"tự chụp màng hình và review thật kĩ lại thêm lần nửa đi, cần chuẩn và khớp với webapp và test kĩ nửa"*), we captured screenshots of the canonical reference pages in Architype (`/workspace`, `/pipelines`, `/postgres`, `/dlt`) and conducted a pixel-by-pixel comparative audit against `/postgres/access`.

### Key Discrepancies Uncovered in the Audit:

1. **Page Layout & Outer Container Structure**:
   - `/workspace` and other pages use `<div className="flex flex-1 flex-col overflow-y-auto bg-bg-app p-6 space-y-4">`.
   - `/postgres/access` was using a separate isolated `<header className="border-b border-border bg-surface px-6 py-4">` (white bar) and `<main className="flex-1 p-6 bg-surface-ground">`, creating an unnatural border and split background.
   - **Fix**: Remove the disconnected header box. Adopt the canonical layout container with `bg-bg-app p-6 space-y-4` and a clean `border-b border-border pb-4` header row.

2. **Breadcrumb & Title Placement**:
   - In `/workspace`, the H1 title is on top with its mono badge, and the breadcrumb (`postgres / access`) is placed **directly underneath** the title in `mt-1 font-mono text-xs text-text-secondary`.
   - `/postgres/access` currently places the breadcrumb above the title.
   - **Fix**: Move the breadcrumb directly under the H1 title to match `/workspace`.

3. **Tabs Navigation (Clean Text, No Icons, No Count Badges)**:
   - Across the entire webapp (`Workspace Studio`, `CatalogTabs`, `Pipelines Studio`), tabs NEVER contain icons or colored count badges. They use clean, elegant text labels: `Overview & Plan`, `Preview`, `Overview`, `Schema`, `DDL`.
   - `/postgres/access` had `<Users size={16}/>`, `<Layers size={16}/>`, `<ShieldCheck size={16}/>`, `<Activity size={16}/>` and counter badges (`[7]`, `[10]`, `[1]`) cluttered inside the tabs.
   - **Fix**: Remove all icons and count numbers from `Tabs`. Use clean text labels:
     - `Users & Roles`
     - `Permissions Matrix`
     - `RLS Entity Access`
     - `Active Sessions`

4. **Table Architecture Standard ([`GenericDataTable`](file:///home/cthuy/archetype/architype/frontend/src/components/ui/GenericDataTable.tsx))**:
   - In `/pipelines` and other webapp pages, data tables use the canonical `GenericDataTable` component, which features an integrated toolbar (title on left, quick search, rows per page `Show: 50 rows`, action buttons on right), sticky headers, and a footer showing `Showing X of Y records`.
   - In `/postgres/access`, `UsersTab` had a detached action bar box floating above a separate table card.
   - **Fix**: Unify `UsersTab`, `RlsTab`, and `SessionsTab` with `GenericDataTable` (or its exact layout pattern). Integrate search, filters, limit selector, and action buttons cleanly into the table header bar.

5. **Icon Coloring & Accents**:
   - Remove any residual accent colors on icons (e.g. `text-emerald-500` on unlock icon, green text on auto-refresh toggle).
   - Use strictly neutral monochrome tones (`text-text-secondary hover:text-text-primary`) for all action icons, controls, and buttons.

---

## Proposed Changes

### Component: Database Access Page (`frontend/src/app/postgres/access/page.tsx`)

#### [MODIFY] [page.tsx](file:///home/cthuy/archetype/architype/frontend/src/app/postgres/access/page.tsx)
- Change root container to `flex flex-1 flex-col overflow-y-auto bg-bg-app p-6 space-y-4`.
- Reorganize header:
  ```tsx
  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-4">
    <div>
      <h1 className="text-xl font-bold tracking-tight text-text-primary flex items-center gap-2">
        <span>Database Access</span>
        <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-2xs text-text-secondary">
          PostgreSQL 18
        </span>
      </h1>
      <div className="mt-1 flex items-center gap-1.5 font-mono text-xs text-text-secondary">
        <span>postgres</span>
        <span>/</span>
        <span className="text-text-primary font-medium">access</span>
      </div>
    </div>
    <div className="flex items-center gap-2">
      <Button variant="secondary" size="sm" onClick={handleGlobalRefresh} className="gap-1 text-xs">
        <RefreshCw size={13} />
        <span>Refresh</span>
      </Button>
    </div>
  </div>
  ```
- Simplify `Tabs` to plain text labels (no icons, no badges):
  ```tsx
  <Tabs
    tabs={[
      { id: "users", label: "Users & Roles" },
      { id: "matrix", label: "Permissions Matrix" },
      { id: "rls", label: "RLS Entity Access" },
      { id: "sessions", label: "Active Sessions" },
    ]}
    activeTab={activeTab}
    onChange={(id) => handleTabChange(id as AccessTabKey)}
  />
  ```

---

### Component: Users & Roles Tab (`frontend/src/components/postgres/access/UsersTab.tsx`)

#### [MODIFY] [UsersTab.tsx](file:///home/cthuy/archetype/architype/frontend/src/components/postgres/access/UsersTab.tsx)
- Keep the canonical 4-stat-card grid (which matches `/workspace` exactly).
- Unify the filter bar and table into `GenericDataTable`:
  - Search input with placeholder `"Filter database roles..."`
  - Segmented role filter (`All`, `Custom`, `System`) in toolbar actions
  - `+ Create Database User` button in toolbar actions
  - Columns using `ColumnDef<PgRole>`:
    - **Role / Username**: font-mono, with neutral mono pills for `SUPERUSER` / `CREATEROLE`
    - **Type**: `System` / `User` neutral mono badge
    - **Login Status**: `StatusBadge` (`Active` vs `Locked`)
    - **Member Of**: neutral mono tags
    - **Valid Until**: formatted date or `Never`
    - **Sessions**: font-mono count
    - **Actions**: neutral ghost buttons (`Lock`/`Unlock`, `KeyRound`, `Trash2`)
  - Footer showing `Showing X of Y records`.

---

### Component: Permissions Matrix Tab (`frontend/src/components/postgres/access/MatrixTab.tsx`)

#### [MODIFY] [MatrixTab.tsx](file:///home/cthuy/archetype/architype/frontend/src/components/postgres/access/MatrixTab.tsx)
- Wrap matrix table in `GenericDataTable` card shell (`rounded-xl border border-border bg-surface shadow-xs overflow-hidden` with integrated `border-b border-border bg-surface-hover/40 px-4 py-2.5` toolbar).
- Clean neutral mono tags for all SQL permissions (`USAGE`, `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `CREATE`).
- Clean `StatusBadge status="warning" label="Write Warning"`.
- Replace bottom cards with a subtle, clean architecture legend footer integrated inside the card or formatted as neutral info items.

---

### Component: RLS Entity Access Tab (`frontend/src/components/postgres/access/RlsTab.tsx`)

#### [MODIFY] [RlsTab.tsx](file:///home/cthuy/archetype/architype/frontend/src/components/postgres/access/RlsTab.tsx)
- Use `GenericDataTable<RlsMapping>`:
  - Header toolbar with entity filter dropdown and `+ Grant Entity Access` button.
  - Quick search across username and entity name.
  - Columns: Database User, Entity Code, Entity Name, RLS Role, Status (`StatusBadge`), Granted At, Actions (`Trash2`).
  - Footer record count.
- Keep the subtle neutral explanatory note for PostgreSQL Native RLS.

---

### Component: Active Sessions Tab (`frontend/src/components/postgres/access/SessionsTab.tsx`)

#### [MODIFY] [SessionsTab.tsx](file:///home/cthuy/archetype/architype/frontend/src/components/postgres/access/SessionsTab.tsx)
- Use `GenericDataTable<ActiveSession>`:
  - Header toolbar with neutral auto-refresh toggle (3s/5s/10s/30s) and manual Refresh button.
  - Columns: PID, User, Application, Client IP, State (`StatusBadge`), Duration (neutral mono), SQL Query (snippet + modal eye), Actions (`XCircle`).
  - Neutralize all icon and button colors.

---

## Verification Plan

### Automated Build & Test
1. **Frontend Compilation**:
   ```bash
   npm --prefix frontend run build
   ```
   Must pass with zero TypeScript / Next.js errors (exit code 0).

2. **Docker Rebuild**:
   ```bash
   docker compose build platform-web && docker compose up -d --no-deps platform-web
   ```

3. **Playwright Automation & Full Screenshot Capture**:
   ```bash
   node frontend/scripts/verify_database_access_page.mjs
   ```
   Must run headless Chromium, capture all views, and verify that all tabs, dialogs, and tables function correctly.

4. **Visual Comparison & Inspection (MANDATORY GATE)**:
   - Use `view_file` on all captured screenshots.
   - Compare directly side-by-side with `compare_workspace.png` and `compare_pipelines.png` to guarantee 100% aesthetic harmony and zero gaudiness.

5. **Git Local Commit**:
   - Create clean local commit. Do NOT push.
