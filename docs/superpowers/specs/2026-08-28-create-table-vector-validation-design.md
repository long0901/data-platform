# Design Specification: Strict Vector Table Validation & Inline Error Highlighting

**Date:** 2026-08-28  
**Status:** Approved  
**Scope:** `frontend/src/components/postgres/CreateTableDialog.tsx`

---

## 1. Goal
Ensure high data quality for semantic search and AI cataloging by enforcing that any table containing at least one `vector` column must have explicit descriptions (`COMMENT ON TABLE` and `COMMENT ON COLUMN`) for the table and all its columns.

---

## 2. Validation & UX Rules (Approach 1)

1. **Vector Detection**:
   - Condition: `const hasVector = columns.some((col) => col.data_type === "vector");`

2. **Visual Indicators**:
   - When `hasVector` is `true`:
     - Table description label displays: `Table description * (Required for vector tables)`
     - Column Description header displays: `COLUMN DESCRIPTION (COMMENT) *`
     - Helpful guidance hint in red/amber explaining why descriptions are required for semantic indexing.

3. **Validation on Submit (`Create Table` Click)**:
   - If `hasVector` is `true`:
     - Verify `tableDescription.trim()` is not empty.
     - Verify every column in `columns` has `col.description.trim()` not empty.
     - If any description is missing:
       - Stop submission immediately (do not call backend).
       - Compile a list of missing items (e.g. `Table description`, `column 'title'`, `column 'veccc'`).
       - Set inline error message: `"Vector tables require semantic descriptions for the table and all columns. Missing: [missing_list]"`
       - Highlight the empty input fields with a red border (`border-danger focus:ring-danger`).

4. **No Auto-fill**:
   - Descriptions are left completely to the user to input accurately, ensuring maximum semantic relevance.

---

## 3. Verification Plan
- Unit/E2E test with Playwright:
  1. Open Create Table dialog in schema `raw`.
  2. Enter table name `vec_strict_test`.
  3. Add column with data type `vector`.
  4. Leave descriptions blank and click "Create Table" $\to$ Verify submission is blocked and specific missing fields are highlighted in red.
  5. Fill in all descriptions and click "Create Table" $\to$ Verify table is created and comments are stored in PostgreSQL catalog.
