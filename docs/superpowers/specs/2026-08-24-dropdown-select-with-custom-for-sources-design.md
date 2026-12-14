# Design Specification: SelectWithCustom Dropdown for Destination Tables & Columns

## 1. Problem Statement
In `SourceFormModal.tsx` (used for both Database Ingestion Sources and Import File Ingestion), fields such as `Destination Table`, `Incremental Column`, and `Primary Key` (when table columns are not yet indexed) were rendered as plain text `<Input />` fields rather than offering dropdown selections with existing tables and columns alongside custom typing capability.

## 2. Solution & Architectural Design

### 2.1 Destination Table Dropdown with Custom Input (`SelectWithCustom`)
- Aggregates existing PostgreSQL `raw` schema tables from `pgListTables("raw")` and configured workspace destination tables.
- Deduplicates and formats table options:
  - e.g. `{ label: "raw.sales_orders (Existing Table)", value: "sales_orders" }`
- Allows instant one-click selection of an existing destination table (facilitating multi-source ingestion into shared tables like `raw.sales_orders`), while providing `Custom Table Name…` for typing new table names.

### 2.2 Primary Key & Incremental Column Auto-Suggestions
- Aggregates all available column names from:
  1. `sourceColumns` (inspected from uploaded CSV/Parquet/JSONL or database table reflection)
  2. `rawTableColumns` (fetched from PostgreSQL `raw.<dest_table>`)
  3. Default composite PK options (`id, _legal_entity`, `id, branch_id`)
- `Primary Key`: Rendered as `SelectWithCustom` with column options and custom typing for composite keys.
- `Incremental Column`: Rendered as `SelectWithCustom` with auto-detected date/time/numeric cursor columns and custom typing.
- `Entity Column`: Provides presets (`branch_id`, `_entity_code`, `legal_entity`, `store_id`) with custom typing.

### 2.3 Universal Support for Database Sources & Import Files
- Applied across both Database Sources (`/dlt` modal) and Import File Ingestion (`/dlt/files` modal).

## 3. Verification Plan
- Run automated browser tests on both `/dlt` (Database Sources) and `/dlt/files` (Import File).
- Verify dropdown opens with existing RAW tables and columns.
- Verify custom typing mode works seamlessly when selecting `Custom…`.
- Capture visual evidence screenshots.
