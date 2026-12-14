# Vector Search Master-Detail Page & Shared Layout Primitives Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Re-architect `/vectors` (Vector Search) into a Master-Detail Layout identical in quality and layout to `/dbt` and `/postgres`, while establishing shared reusable layout primitives for the platform.

**Architecture:** Split the Vector Search UI into a Left Tree Sidebar for browsing vector-enabled tables and a Right Detail Panel containing a top Query Playground + Results section, and a bottom 4-tab panel (Overview, Sync History, Schema, and YAML Spec).

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS (Platform Design Tokens), Lucide React, TanStack Query v5, Monaco Editor.

## Global Constraints
- All responses in Vietnamese (`AGENTS.md`).
- Local commits only, **KHÔNG push**.
- Mandatory Playwright CDP browser testing + screenshot visual evidence before completion.
- Zero placeholder code; flat, neutral, professional platform design system.

---

### Task 1: Create Shared Layout Primitives
**Files:**
- Create: `frontend/src/components/layout/MasterDetailLayout.tsx`
- Create: `frontend/src/components/layout/ResourceDetailHeader.tsx`
- Create: `frontend/src/components/layout/ResourceTabs.tsx`

- [ ] **Step 1: Implement `MasterDetailLayout.tsx`**
  Two-column container with left sidebar (resizable/fixed, border-r, independent scroll) and right main scrollable view.
- [ ] **Step 2: Implement `ResourceDetailHeader.tsx`**
  Unified title, icon, breadcrumb, badges, and action button bar.
- [ ] **Step 3: Implement `ResourceTabs.tsx`**
  Clean, flat underline-tab strip with badge counts.
- [ ] **Step 4: Commit Task 1**

---

### Task 2: Build Vector Left Tree Sidebar Component
**Files:**
- Create: `frontend/src/components/vectors/VectorTreeSidebar.tsx`

- [ ] **Step 1: Implement `VectorTreeSidebar.tsx`**
  - Search filter box at top.
  - Grouping by schema (`raw`, `staging`, `dwh`, `mart`).
  - Active selection state, dimension pill badge, and sync status indicator.
  - `+ New Profile` action button in header.
- [ ] **Step 2: Commit Task 2**

---

### Task 3: Build Vector Search Playground & Top Results Panel
**Files:**
- Create: `frontend/src/components/vectors/VectorSearchPlayground.tsx`

- [ ] **Step 1: Implement `VectorSearchPlayground.tsx`**
  - Search input box with prompt chips.
  - Controls: Metric select (`Cosine`, `L2`, `Inner Product`), Top-K select, Search button.
  - Similarity score cards, highlighted text fields, vector preview tooltip.
- [ ] **Step 2: Commit Task 3**

---

### Task 4: Build Vector Detail Tabs (Overview, History, Schema, YAML)
**Files:**
- Create: `frontend/src/components/vectors/VectorOverviewTab.tsx`
- Create: `frontend/src/components/vectors/VectorSyncHistoryTab.tsx`
- Create: `frontend/src/components/vectors/VectorSchemaTab.tsx`
- Create: `frontend/src/components/vectors/VectorYamlTab.tsx`

- [ ] **Step 1: Implement `VectorOverviewTab.tsx`** (Coverage progress bar, model info, embedding column stats).
- [ ] **Step 2: Implement `VectorSyncHistoryTab.tsx`** (List of past sync executions, logs, upsert stats).
- [ ] **Step 3: Implement `VectorSchemaTab.tsx`** (Columns table and HNSW index definition).
- [ ] **Step 4: Implement `VectorYamlTab.tsx`** (Declarative vector profile YAML with LazyMonaco).
- [ ] **Step 5: Commit Task 4**

---

### Task 5: Assemble Redesigned `/vectors` Page
**Files:**
- Modify: `frontend/src/app/vectors/page.tsx`

- [ ] **Step 1: Update `page.tsx`**
  Integrate `MasterDetailLayout`, `VectorTreeSidebar`, `VectorSearchPlayground`, and the 4 Detail Tabs.
- [ ] **Step 2: Commit Task 5**

---

### Task 6: Build, Test with Playwright, and Verify Visual Evidence
**Files:**
- Create: `scripts/test_vector_master_detail.mjs`

- [ ] **Step 1: Rebuild `platform-web` container**
  `docker compose up -d platform-web --build`
- [ ] **Step 2: Run Playwright test script**
  Test navigation, search query execution, tab switching, and take screenshots.
- [ ] **Step 3: Verify screenshots and update walkthrough**
- [ ] **Step 4: Commit Task 6**
