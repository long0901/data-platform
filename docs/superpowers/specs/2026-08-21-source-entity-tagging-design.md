# Design Document: Source Entity Tagging & Shared Destination Intelligence

**Date:** 2026-08-21  
**Status:** Approved by User  
**Target:** Frontend (`frontend/src/components/ui/SourceFormModal.tsx`) & Backend (`backend/platform/app/bundle/schema.py`, `backend/platform/app/compiler/dlt_compiler.py`, `backend/platform/app/bundle/validator.py`)

---

## 1. Objectives & Architectural Principles

1. **Unified Single-Source Mental Model**:
   - Every ingestion source is a First-Class Single Source (SQL Database or Filesystem Landing).
   - Eliminate separate Multi-Entity modes, complex tabs, and restrictive group forms.
2. **Entity as an Optional Capability**:
   - Every source can declare optional `entity_code` (e.g. `HN`, `HCM`, `DN`) and `entity_column` (default: `_entity_code`).
   - If `entity_code` is provided:
     - `dlt` compiler injects `_entity_code` via `.add_map()`.
     - In `merge` write disposition, `_entity_code` is automatically appended to the composite primary key `[pk, entity_column]`.
   - If `entity_code` is empty:
     - Normal ingestion execution without column injection or schema alteration.
3. **Live Shared Destination Detection & Warning**:
   - When configuring `Destination Table` (e.g. `raw.orders`), the UI proactively detects if other workspace sources target the same destination table.
   - If shared, an informative warning banner displays existing sources and their entity codes, recommending entity tagging without blocking the user.
4. **Independent Execution & Isolation**:
   - Each source compiles to its own independent `.py` script and Airflow task (`dlt__<name>`).
   - Each task has independent logging, retries, and failure isolation.

---

## 2. Component Design & Changes

### 2.1 Backend Bundle Schema (`backend/platform/app/bundle/schema.py`)
- In `SourceSpec`:
  - `entity_code: Optional[str] = None`
  - `entity_column: Optional[str] = "_entity_code"`
  - Keep `entities: Optional[list[EntitySpec]] = None` for backward compatibility with existing multi-entity YAMLs if any.

### 2.2 Backend dlt Compiler (`backend/platform/app/compiler/dlt_compiler.py`)
- In `_compile_sql`:
  - If `spec.entity_code`:
    - Generate resource with `_tag_entity(item, spec.entity_code, entity_col)`.
    - Automatically append `entity_col` to `primary_key` when `write_disposition == "merge"`.
  - If not `spec.entity_code`:
    - Clean single-resource generation with standard `primary_key`.

### 2.3 Backend Validator (`backend/platform/app/bundle/validator.py`)
- When validating workspace:
  - If multiple sources share the same `dest_table` with `write_disposition == "merge"`:
    - If any source lacks `entity_code`, emit a helpful warning (not an error) advising that duplicate keys might overwrite each other unless distinguished by an entity code.

### 2.4 Frontend Form Modal (`frontend/src/components/ui/SourceFormModal.tsx`)
- Single clean form for SQL Database:
  - Connection Name (Registry dropdown)
  - Source Table Name
  - Source Schema (optional)
  - Incremental Column (optional)
- Destination Configuration:
  - Destination Schema: `raw`
  - Destination Table Name (Input with real-time detection)
  - **Shared Destination Warning Banner** (appears if `destTable` is targeted by another source):
    - Lists conflicting sources and their `entity_code`.
    - Suggests setting an Entity Code.
  - Write Disposition: `merge`, `append`, `replace`
  - Primary Key: Column(s) input.
  - **Entity Tagging (Optional)** collapsible / field section:
    - `Entity Code`: Text input (e.g. `HN`, `HCM`, `STORE_01`).
    - `Entity Column Name`: Text input (default `_entity_code`, advanced toggle/input).
    - Helper note: *"Helps distinguish records when multiple sources share the same destination table."*

---

## 3. Verification Plan

1. **Automated Unit Tests**:
   - Verify `_compile_sql` with `entity_code` injects tag and composite PK.
   - Verify `_compile_sql` without `entity_code` remains clean without injected tag.
   - Verify all 374 existing tests pass.
2. **Frontend Build & Browser Automation**:
   - Test Single Source creation without entity code.
   - Test Source creation with `entity_code: "HN"` and `dest_table: "orders"`.
   - Test Creating a 2nd source with `dest_table: "orders"` and verify the live Shared Destination Warning banner appears.
   - Capture screenshot evidence.
