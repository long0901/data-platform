# Design Spec: Vector Search Master-Detail Page & Shared Layout Primitives

- **Date:** 2026-08-28
- **Topic:** Vector Search Redesign (Master-Detail Layout matching dbt Models) & Shared Layout Components
- **Status:** Approved by User

---

## 1. Goal Description
Redesign `/vectors` (Vector Search) from a single vertical page into a clean, modern **Master-Detail Layout** identical in structure and elegance to `/dbt` (dbt Models) and `/postgres` (Postgres Studio). Extract and establish shared layout primitives across the frontend application.

---

## 2. Architecture & Layout Specification

### A. Layout Breakdown (`/vectors`)

```
┌─────────────────────────┬─────────────────────────────────────────────────────────────┐
│  VECTOR TABLES (Trái)   │  CHI TIẾT & QUERY PLAYGROUND (Phải)                         │
├─────────────────────────┼─────────────────────────────────────────────────────────────┤
│ 🔍 Search vector tables │  📌 raw.test11 (ai.vector 384d)   [Sync] [Configure Profile]│
│                         ├─────────────────────────────────────────────────────────────┤
│ 📁 raw                  │  🔎 Query: [ "Tìm kiếm khách hàng có doanh thu cao..." ]    │
│   • test11       (384d) │     Metric: Cosine | Top-K: 5  ─── [ Search Vectors ]       │
│   • products_vec (1536d)├─────────────────────────────────────────────────────────────┤
│ 📁 mart                 │  📊 TOP K RESULTS (Top 5 kết quả tương đồng nhất)           │
│   • customer_rag (768d) │     1. Score: 0.942 | Name: Tran Van A | City: HCM          │
│                         │     2. Score: 0.881 | Name: Le Thi B   | City: Da Nang      │
│                         ├─────────────────────────────────────────────────────────────┤
│                         │  [ Overview ]  [ Sync History ]  [ Schema ]  [ Profile YAML]│
│                         │  ─────────────────────────────────────────────────────────  │
│                         │  • Coverage: 100% (6/6 rows)                                │
│                         │  • Embedding Model: all-MiniLM-L6-v2 (384d)                 │
│                         │  • Index: HNSW (ai.vector_cosine_ops) - Valid               │
└─────────────────────────┴─────────────────────────────────────────────────────────────┘
```

1. **Left Sidebar (Master List)**:
   - Width: 280px–320px with right border `border-r border-border`.
   - Header: Title `Vector Tables` with total count badge and `+ Enable Vector` button.
   - Search Filter: Instant input to filter relations by name or schema.
   - Grouping: Collapsible accordion tree grouped by Schema (`raw`, `staging`, `dwh`, `mart`, `ai`).
   - Items: Relation name, vector dimension badge (e.g. `384d`), sync status dot (green for synced, amber for pending/syncing).

2. **Right Area Upper (Query & Search Playground)**:
   - Resource Header: Selected relation identifier (`schema.table.column`), dimension badge, index badge, action buttons (`Sync Embeddings`, `Configure Profile`, `View in Postgres`).
   - Query Playground Form:
     - Search text input with quick sample query chips.
     - Distance Metric selector (`Cosine (<=>)`, `Euclidean L2 (<->)`, `Inner Product (<#>)`).
     - Top K selector (3, 5, 10, 20).
     - Search button with loading spinner.
   - Results Display:
     - Similarity score percentage, rank badge, matched content fields highlighted, raw vector preview tooltip.

3. **Right Area Lower (Detail Tabs)**:
   - **Tab 1: Overview & Coverage**:
     - Vector profile metadata (Model name, dimensions, provider).
     - Health & coverage bar (`100% coverage - 6/6 rows embedded`).
     - Primary key and content columns list.
   - **Tab 2: Sync History / Logs**:
     - List of sync executions with timestamps, duration, upserted, skipped, failed counts.
   - **Tab 3: Schema & Index**:
     - Table columns and auto-detected PostgreSQL `HNSW` / `IVFFLAT` index definition.
   - **Tab 4: Profile YAML**:
     - Declarative YAML configuration viewer / editor using LazyMonaco editor.

---

## 3. Shared Reusable Components (`frontend/src/components/layout/`)

1. **`MasterDetailLayout.tsx`**:
   - Standard 2-column flex layout container with independent scrollbars for sidebar and main view.
2. **`ResourceDetailHeader.tsx`**:
   - Reusable header with icon, title, breadcrumbs, status badges, and action button bar.
3. **`ResourceTabs.tsx`**:
   - Reusable styled tab bar with active underline indicator.

---

## 4. Verification Plan
- Automated browser testing using Playwright CDP script.
- Validate:
  1. Selecting vector relation from left sidebar updates URL and detail view.
  2. Running a query returns top-k similarity matches.
  3. Switching between Overview, Sync History, Schema, and Profile YAML tabs.
  4. Visual aesthetics match platform flat design tokens.
