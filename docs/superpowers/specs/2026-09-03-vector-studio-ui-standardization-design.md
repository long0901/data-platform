# Vector Studio UI Standardization Specification

## 1. Problem Statement
Currently, the `/vectors` (Vector Search Studio) page has a stacked 2-tier layout:
- The top half is permanently occupied by a large `SEMANTIC VECTOR QUERY PLAYGROUND` card.
- The bottom half is squeezed into a nested secondary tab component (`Overview & Coverage`, `Sync History`, `Schema & Index`, `Profile YAML`).
- Inside `Overview & Coverage`, information is further divided into multiple nested cards with duplicate action buttons (e.g., `Enable Auto-Sync` appears in both the header and the coverage card).

This design deviates significantly from standard Archetype pages like `/postgres` and `/dbt`, causing visual clutter and cognitive overload.

## 2. Design Goals & Architecture
Standardize Vector Studio to strictly adhere to Archetype's 1-tier Master-Detail design pattern:
1. **Left Master Pane**: Existing MasterTreeSidebar with categorized tables (`RAW`, `AI`, etc.) and search.
2. **Right Detail Header**:
   - Breadcrumb: `vectors / <schema> / <table>`.
   - Title: `<table>` with database icon.
   - Badges: Access method (`PGVECTOR`), dimensions (`1536 dimensions`), and `Auto-Sync Active` indicator.
   - Action Toolbar: `[View in Postgres]`, `[Sync]` (incremental), `[Edit Profile]`, `[Delete Profile]` (danger trash icon), or `[Enable Auto-Sync]` if unconfigured.
3. **Primary Tab Bar** (positioned directly beneath Header, full-width):
   - **`Search Playground`** (default): Semantic natural language query testbed.
   - **`Overview & Coverage`**: Sync coverage progress bar, embedding model architecture, and target relation mapping.
   - **`Schema & Index`**: Relation columns, data types, primary key, embedding vector column, and index status.
   - **`Sync History`**: Run telemetry history from `ai.embedding_sync_runs`.
   - **`Profile YAML`**: Declarative bundle YAML in Monaco editor with Copy button.
4. **Active Tab View**: Occupies the entire main content area without unnecessary nested cards or double scrollbars.

---

## 3. Detailed Component Specifications

### 3.1 Header & Toolbar (`frontend/src/app/vectors/page.tsx`)
- Standardized `ResourceDetailHeader` with:
  - Breadcrumbs matching `/postgres` and `/dbt`.
  - Badges for vector capabilities: `PGVECTOR`, `dim dimensions`, `Auto-Sync Active`.
  - Toolbar actions:
    - If Profile exists: `[View in Postgres]`, `[Sync]` (spinner while syncing), `[Edit Profile]`, `[Delete Profile]` (modal with 3 policies).
    - If Profile does not exist: `[View in Postgres]`, `[Enable Auto-Sync]` (opens creation wizard).

### 3.2 Primary Tabs Definition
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

### 3.3 Tab 1: `VectorSearchPlayground.tsx` (Search Playground)
- **Top Input Bar**: Full-width container with:
  - Natural language search input.
  - Metric selector dropdown (`Cosine`, `L2`, `Inner Product`).
  - Top-K selector (`5`, `10`, `20`).
  - `Search` button with loading spinner.
- **Quick Prompts**: Chips below input for instant 1-click test queries.
- **Metadata Bar**:
  - Latency in milliseconds (`Latency: 35ms`).
  - Dimensions (`1536d`).
  - Acceleration status badge:
    - If `index_accelerated === true`: Green badge `<CheckCircle2 size={12} /> HNSW Accelerated`.
    - If `index_accelerated === false`: Yellow warning badge `<AlertTriangle size={12} /> Exact Scan` with tooltip describing `index_warning`.
- **Results Area**:
  - Full-width result cards with match percentage (`92.4% Match`), primary key ID, layer badge, formatted content preview, and expandable raw attributes.
  - Empty state with clean illustration and guidance when no query has been entered.

### 3.4 Tab 2: `VectorOverviewTab.tsx` (Overview & Coverage)
- Remove nested card-in-card containers.
- **Section 1: Sync Progress & Coverage**:
  - Clean progress bar with embedded row count: `X of Y rows embedded (Z%)`.
  - Status indicator (Active / Inactive, Last sync run timestamp, status badge).
  - Clean action buttons (`[Sync Incremental]`, `[Force Full Sync]`).
- **Section 2: Technical Specifications Grid (2 columns)**:
  - Column 1: Model & Index Architecture (`Embedding Model`, `Vector Dimensions`, `Distance Metric`, `Index Acceleration`, `Index Opclass`).
  - Column 2: Target Relation Mapping (`Target Relation`, `Primary Key`, `Embedding Column`, `Content Columns`, `Content Hash Column`).

### 3.5 Tab 3: `VectorSchemaTab.tsx` (Schema & Index)
- Standardized table listing all columns of the relation:
  - Name, Type, Nullable, Default, and Tag (Primary Key, Vector Embedding, Content Text, Content Hash).
- Index details card at the bottom displaying the HNSW index name, access method, and opclass.

### 3.6 Tab 4: `VectorSyncHistoryTab.tsx` (Sync History)
- Clean table listing past sync runs:
  - Columns: Run ID, Status, Started At, Duration, Scanned, Upserted, Skipped, Failed.
  - Clean badge colors for `success`, `running`, and `failed`.

### 3.7 Tab 5: `VectorYamlTab.tsx` (Profile YAML)
- Full-height Monaco YAML editor displaying the canonical declarative bundle definition.
- Copy YAML button with confirmation toast.

---

## 4. Verification & Testing Gate
1. **TypeScript Build**: `npm --prefix frontend run build` completes with 0 errors.
2. **Playwright E2E Visual Verification**:
   - Update `frontend/scripts/verify_vector_studio.mjs` to navigate through all 5 tabs (`search`, `overview`, `schema`, `history`, `yaml`).
   - Capture clean screenshots of each tab and ensure no layout shifts or broken styles.
   - Verify that all evidence screenshots demonstrate clean 1-tier Master-Detail alignment matching `/postgres` and `/dbt`.
