# Specification: DLT Source Detail Tabs Cleanup & 100% English Localization

## 1. Overview
This specification details the removal of the redundant `RAW Data Preview` tab from the Source Detail page (`/dlt/[source]`), the addition of a direct navigation action linking to Postgres Studio (`/postgres?schema=raw&table=<dest_table>`), and the comprehensive localization of all DLT ingestion pages, modals, statuses, and toast notifications into 100% English.

---

## 2. Requirements & UI/UX Adjustments

### 2.1 Tab Cleanup & Direct Navigation to Postgres Studio
- **Remove Tab**: Remove `{ id: "data", label: "RAW Data Preview" }` from the tab list on `/dlt/[source]`.
- **Streamlined `Live Run Logs` Tab**: Retain only the action header, status indicators, and the full-height `RunTerminal` stream (remove redundant table preview at the bottom).
- **Header Direct Link**:
  - Add a dedicated button `Postgres Studio ↗` in the top-right header action bar (next to `Run`, `Test Run`, `Edit Source`, `Delete Source`).
  - Make the `RAW Table: raw.<dest_table>` label in the source card a clickable badge linking directly to `/postgres?schema=raw&table=<dest_table>`.

### 2.2 100% English Localization
Translate all Vietnamese text across:
1. **`/dlt` (Ingestion Hub Page)**:
   - Tooltips, action titles, empty states, and toast messages (`Chưa có source nào...` $\rightarrow$ `No sources found in workspace`, etc.).
2. **`/dlt/[source]` (Source Detail Page)**:
   - Tab labels, descriptions, empty states, status badges, and toast messages (`Smoke Test thành công...` $\rightarrow$ `Smoke test completed successfully! Sample data loaded into raw_smoke.<table_name>`, `Nạp dữ liệu thành công...` $\rightarrow$ `Data successfully ingested into raw.<table_name>!`).
3. **`SourceFormModal.tsx`**:
   - Preflight testing summary banners (`Kiểm tra hợp lệ 100%` $\rightarrow$ `Preflight Check Passed (5/5 Checks Verified)`, `Kiểm tra cấu hình thất bại` $\rightarrow$ `Preflight Check Failed`).
   - Excel warning note, tooltips, toggle buttons (`View Detailed Logs`, `Hide Logs`, `Close Log`).

---

## 3. Component Updates

### 3.1 `frontend/src/app/dlt/[source]/page.tsx`
- Remove `data` tab from `TABS` array.
- Remove `activeTab === "data"` tab pane.
- Update header action bar with `Postgres Studio ↗` button.
- Make `RAW Table: raw.<dest_table>` badge clickable.
- Translate all strings, toasts, and descriptions to English.

### 3.2 `frontend/src/app/dlt/page.tsx`
- Translate all remaining Vietnamese strings, descriptions, and toasts to English.

### 3.3 `frontend/src/components/ui/SourceFormModal.tsx`
- Translate Preflight summary banners and helper notes to English.

---

## 4. Verification Plan
1. **Frontend Build Check**: `npm --prefix frontend run build` must compile with 0 errors.
2. **Browser Automation (Playwright CDP)**:
   - Verify `/dlt` in English.
   - Open `/dlt/mysql_sales_orders_copy`.
   - Verify 6 tabs present (no RAW Data Preview tab).
   - Verify `Postgres Studio ↗` header button works.
   - Run Smoke Test & Production Ingest, verify English toasts and terminal logs.
   - Capture visual screenshot evidence.
