# Vector Studio UI Standardization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Standardize the Vector Search Studio (`/vectors`) UI layout to match Archetype's 1-tier Master-Detail design pattern (`/postgres`, `/dbt`), eliminating the stacked 2-tier clutter and moving the Search Playground into a dedicated full-width tab.

**Architecture:** Replace the stacked playground + nested tabs layout with a single top Header, a primary horizontal Tab Bar (`Search Playground`, `Overview & Coverage`, `Schema & Index`, `Sync History`, `Profile YAML`), and a full-size active tab container without nested cards.

**Tech Stack:** Next.js 16 (React 19), Tailwind CSS, Lucide Icons, TanStack Query, Playwright-core for E2E visual verification.

## Global Constraints
- Must follow Archetype's existing styling tokens (`bg-bg-app`, `bg-surface`, `border-border`, `text-text-primary`, `text-text-secondary`, `font-mono`).
- Reply to user in Vietnamese; keep function/symbol names in English (`snake_case`).
- Local git commits only; do NOT push remote.
- Mandatory Playwright visual verification gate with screenshots before completion.

---

### Task 1: Standardize Tab Definitions & 1-Tier Layout in `frontend/src/app/vectors/page.tsx`

**Files:**
- Modify: `frontend/src/app/vectors/page.tsx`

**Interfaces:**
- Consumes: `ResourceDetailHeader`, `ResourceTabs`, `VectorSearchPlayground`, `VectorOverviewTab`, `VectorSchemaTab`, `VectorSyncHistoryTab`, `VectorYamlTab`.
- Produces: 1-tier layout with `activeTab` switching between `search`, `overview`, `schema`, `history`, `yaml`.

- [ ] **Step 1: Update Tab Key and tabs list**
Update `VectorTabKey` to include `"search"`:
```typescript
type VectorTabKey = "search" | "overview" | "schema" | "history" | "yaml";

const DETAIL_TABS: TabItem<VectorTabKey>[] = [
  { key: "search", label: "Search Playground", icon: Sparkles },
  { key: "overview", label: "Overview & Coverage", icon: Activity },
  { key: "schema", label: "Schema & Index", icon: Table2 },
  { key: "history", label: "Sync History", icon: History },
  { key: "yaml", label: "Profile YAML", icon: FileCode },
];
```

- [ ] **Step 2: Set default activeTab to "search"**
```typescript
const [activeTab, setActiveTab] = useState<VectorTabKey>(() => {
  const urlTab = searchParams.get("tab") as VectorTabKey | null;
  if (urlTab && ["search", "overview", "schema", "history", "yaml"].includes(urlTab)) {
    return urlTab;
  }
  return "search";
});
```

- [ ] **Step 3: Refactor Right Content Area to single 1-tier container**
Remove the permanent top `VectorSearchPlayground` card. Render `ResourceTabs` right below `ResourceDetailHeader`, followed by the active tab:
```tsx
<div className="flex flex-col gap-4">
  <ResourceDetailHeader ... />
  <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-2xs">
    <ResourceTabs tabs={DETAIL_TABS} activeTab={activeTab} onTabChange={handleTabChange} />
    <div className="p-6">
      {activeTab === "search" && (
        <VectorSearchPlayground ... />
      )}
      {activeTab === "overview" && (
        <VectorOverviewTab ... />
      )}
      {activeTab === "schema" && (
        <VectorSchemaTab ... />
      )}
      {activeTab === "history" && (
        <VectorSyncHistoryTab ... />
      )}
      {activeTab === "yaml" && (
        <VectorYamlTab ... />
      )}
    </div>
  </div>
</div>
```

- [ ] **Step 4: Verify Next.js build**
Run: `npm --prefix frontend run build`
Expected: Exited with code 0

- [ ] **Step 5: Commit changes**
```bash
git add frontend/src/app/vectors/page.tsx
git commit -m "feat(vectors): refactor page layout to 1-tier Master-Detail tabs"
```

---

### Task 2: Polish `VectorSearchPlayground.tsx` as Full-Tab View

**Files:**
- Modify: `frontend/src/components/vectors/VectorSearchPlayground.tsx`

**Interfaces:**
- Consumes: `activeRelation`, `searchPrompt`, `distanceMetric`, `topK`, `isSearching`, `searchResults`, `searchMeta`, `contentColumns`.
- Produces: Clean, unboxed full-width playground view without nested border cards.

- [ ] **Step 1: Simplify container styling**
Remove redundant outer border and rounded container since it now renders inside the tab content card:
Change root wrapper from:
```tsx
<div className="space-y-4 rounded-xl border border-border bg-surface p-5 shadow-2xs">
```
To:
```tsx
<div className="space-y-5">
```

- [ ] **Step 2: Streamline query input and prompt chips**
Ensure the search input, metric selector, top-k dropdown, and Search button are aligned on a clean toolbar, with quick prompt chips below.

- [ ] **Step 3: Enhance results card styling**
Ensure result items display full width with clean typography, similarity score badge, and clean content presentation.

- [ ] **Step 4: Verify Next.js build**
Run: `npm --prefix frontend run build`
Expected: Exited with code 0

- [ ] **Step 5: Commit changes**
```bash
git add frontend/src/components/vectors/VectorSearchPlayground.tsx
git commit -m "style(vectors): streamline VectorSearchPlayground as full-tab view"
```

---

### Task 3: Streamline `VectorOverviewTab.tsx` (Remove Nested Card Clutter)

**Files:**
- Modify: `frontend/src/components/vectors/VectorOverviewTab.tsx`

**Interfaces:**
- Consumes: `activeRelation`, `matchingProfile`, `profileStatus`, `isSyncing`, `onSync`, `onOpenWizard`.
- Produces: Clean 2-section overview without nested redundant cards or buttons.

- [ ] **Step 1: Clean Coverage Progress Section**
Render a unified coverage card:
- Progress bar displaying `X of Y rows embedded (Z%)`.
- Sync status badge (`Auto-Sync Active` or `Unconfigured`).
- Action buttons: `[Sync Incremental]`, `[Force Full Sync]` (or `[Enable Auto-Sync]` only if profile is not yet configured).

- [ ] **Step 2: Clean 2-column specs table**
Replace raw text cards with clean definition lists or key-value tables for Architecture specs (Model, Dimensions, Metric, Index Acceleration) and Relation Mapping (Relation, PK, Embedding Column, Content Columns, Content Hash Column).

- [ ] **Step 3: Verify Next.js build**
Run: `npm --prefix frontend run build`
Expected: Exited with code 0

- [ ] **Step 4: Commit changes**
```bash
git add frontend/src/components/vectors/VectorOverviewTab.tsx
git commit -m "style(vectors): eliminate nested cards and clean overview layout"
```

---

### Task 4: Polish `VectorSchemaTab.tsx` and `VectorSyncHistoryTab.tsx`

**Files:**
- Modify: `frontend/src/components/vectors/VectorSchemaTab.tsx`
- Modify: `frontend/src/components/vectors/VectorSyncHistoryTab.tsx`

**Interfaces:**
- Consumes: `activeRelation`, `matchingProfile`.
- Produces: Clean schema column role badges and formatted sync telemetry table.

- [ ] **Step 1: Update Schema Tab columns**
Add role badges:
- Primary key column: `<span className="badge-primary">PK</span>`
- Embedding column: `<span className="badge-success">VECTOR</span>`
- Content hash column: `<span className="badge-secondary">HASH</span>`
- Content columns: `<span className="badge-info">CONTENT</span>`

- [ ] **Step 2: Polish Sync History Tab**
Ensure table headers, status badges (`success`, `running`, `failed`), and metrics are cleanly styled matching `/pipelines` run history table.

- [ ] **Step 3: Verify Next.js build**
Run: `npm --prefix frontend run build`
Expected: Exited with code 0

- [ ] **Step 4: Commit changes**
```bash
git add frontend/src/components/vectors/VectorSchemaTab.tsx frontend/src/components/vectors/VectorSyncHistoryTab.tsx
git commit -m "style(vectors): refine schema column roles and sync history table"
```

---

### Task 5: Playwright Visual E2E Verification & Screenshot Capture (MANDATORY GATE)

**Files:**
- Modify: `frontend/scripts/verify_vector_studio.mjs`

**Interfaces:**
- Consumes: Next.js running on port 3000, Platform API on port 8010.
- Produces: 5 clean tab screenshots + modal screenshots saved to `docs/e2e-evidence/` and artifact directory.

- [ ] **Step 1: Update Playwright script to capture all 5 tabs**
```javascript
// Tab 1: Search Playground (default)
await saveScreenshot(page, "01_tab_search_playground.png");

// Tab 2: Overview & Coverage
await page.locator("button:has-text('Overview & Coverage')").click();
await saveScreenshot(page, "02_tab_overview_coverage.png");

// Tab 3: Schema & Index
await page.locator("button:has-text('Schema & Index')").click();
await saveScreenshot(page, "03_tab_schema_index.png");

// Tab 4: Sync History
await page.locator("button:has-text('Sync History')").click();
await saveScreenshot(page, "04_tab_sync_history.png");

// Tab 5: Profile YAML
await page.locator("button:has-text('Profile YAML')").click();
await saveScreenshot(page, "05_tab_profile_yaml.png");
```

- [ ] **Step 2: Start server and run Playwright script**
Run: `node frontend/scripts/verify_vector_studio.mjs`
Expected: Exit code 0, all screenshots captured.

- [ ] **Step 3: Review screenshots and update Walkthrough**
Inspect screenshots to verify clean 1-tier alignment matching `/postgres` and `/dbt`.

- [ ] **Step 4: Commit visual evidence**
```bash
git add frontend/scripts/verify_vector_studio.mjs docs/e2e-evidence/
git commit -m "test(e2e): complete Playwright visual verification for standardized 1-tier Vector Studio"
```
