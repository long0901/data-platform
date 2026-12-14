# Design Document: Ingestion Source Standardization & Dynamic Multi-Entity Support

**Date:** 2026-08-21  
**Status:** Approved by User  
**Target:** Frontend (`frontend/src/components/ui/SourceFormModal.tsx`, `frontend/src/app/dlt/page.tsx`) & Backend (`backend/platform/app/bundle/schema.py`, `backend/platform/app/compiler/dlt_compiler.py`)

---

## 1. Objectives & Scope

1. **Standardize Ingestion Source Types** to match `dlt` (Data Load Tool) core primitives:
   - **`sql` (SQL Database)**: Unified relational database ingestion (MySQL, PostgreSQL, Microsoft SQL Server, etc.) supporting both Single Connection and Multi-Entity Modes.
   - **`filesystem` (CSV / Parquet Landing)**: File ingestion from landing zone (`/opt/landing`) using dlt native readers (`read_csv_duckdb`, `read_parquet`, `read_jsonl`).
   - Remove `Custom Python` from the primary modal choices to streamline the UI.
2. **Support Dynamic Multi-Entity Configuration**:
   - Allow customizable entity tag column name (defaulting to `_legal_entity`, configurable to `_branch_code`, `_tenant_id`, `_store_id`, etc.).
   - Automatically tag streamed records via dlt `.add_map()`.
   - Support Composite Primary Keys `[pk_column, entity_column]` via dlt `.apply_hints()`.
3. **Enhance Single Connection Primary Keys**:
   - Ensure support for composite primary keys as a list (comma-separated inputs like `order_id, store_id`).
4. **Preserve Full Backward Compatibility**:
   - All existing bundle YAML sources (`mssql_sales_orders`, `mysql_sales_orders`, `student_pg`) continue to validate and run without migration.

---

## 2. Architecture & Components

### 2.1 Backend Bundle Schema (`backend/platform/app/bundle/schema.py`)
- In `SourceSpec`:
  - `source_type`: `Literal["sql", "filesystem", "database", "mysql", "postgres", "navision", "python"]` (canonical: `"sql"` and `"filesystem"`).
  - `entity_column`: `Optional[str] = "_legal_entity"` (customizable column name for tagging entity codes).
  - `entities`: `Optional[list[EntitySpec]]` (list of `{code: str, connection: str}`).
  - `primary_key`: `Optional[str | list[str]]` (supports single string or composite list of strings).

### 2.2 Backend dlt Compiler (`backend/platform/app/compiler/dlt_compiler.py`)
- In `_compile_sql(spec: SourceSpec, name: str)`:
  - If `spec.entities` is set:
    - Determine `entity_column = spec.entity_column or "_legal_entity"`.
    - Generate resource for each entity with `.add_map(lambda item: _tag_entity(item, ent.code, entity_column))`.
    - Update `_tag_entity(item, code, entity_col)` to inject `item[entity_col] = code` for dicts and `item.append_column(entity_col, ...)` for PyArrow tables.
    - Set composite primary key hints in `.apply_hints(table_name=dest_table, primary_key=pk_list, write_disposition=write_disposition)`.
  - If Single Connection:
    - Render `primary_key` as string or list of strings in `apply_hints`.

### 2.3 Frontend Modal (`frontend/src/components/ui/SourceFormModal.tsx`)
- **Top Bar**: 2 tabs:
  1. `🗄️ SQL Database` (`sourceType = "sql"`)
  2. `📁 CSV / Parquet Landing` (`sourceType = "filesystem"`)
- **Inside SQL Database Tab**:
  - Mode Switch / Checkbox: `Multi-Entity Mode (Multiple Branches/Tenants)`.
  - When unchecked (Single Connection):
    - Connection dropdown (lists all registered connections from `PLATFORM_CONNECTION_NAMES`: MySQL, Postgres, MS SQL...).
    - Primary Key field supports comma-separated list of keys for composite PKs.
  - When checked (Multi-Entity Mode):
    - Customizable **Entity Column Name** input (default `_legal_entity`).
    - Entity Branches Table with Entity Code & Connection picker.
  - Common configuration: Source Table Name, Source Schema (optional), Incremental Column (optional), Destination Table, Write Disposition (`merge`/`append`/`replace`).
- **Clone / Edit Resolution**:
  - If `initialData.spec.entities` exists $\to$ Selects `SQL Database` tab with `isMultiEntity = true`.
  - If `initialData.spec.source_type` in `["sql", "database", "mysql", "postgres", "navision"]` $\to$ Selects `SQL Database` tab with correct connection preselected.
