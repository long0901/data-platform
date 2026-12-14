# Implementation Plan: Source Detail Test Run & Live Run Tabs (Option 1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement 2 dedicated tabs (`Test Run (Smoke)` and `Live Run Logs`) on the Source Detail page (`/dlt/[source]`), and update Ingestion Hub (`/dlt`) so that clicking `Test Run` or `Run` immediately routes to the Source Detail page with the active tab and live terminal/data preview.

**Architecture:**
- `frontend/src/app/dlt/[source]/page.tsx`: Add tabs `test_run` and `live_run` alongside existing 5 tabs. Read `tab` and `run_id` from `useSearchParams()`.
  - In `test_run`: Display `RunTerminal` while executing, and `DataTablePreview` querying `raw_smoke.<dest_table>` on completion.
  - In `live_run`: Display `RunTerminal` for production ingest into `raw.<dest_table>`.
- `frontend/src/app/dlt/page.tsx`: Trigger run and `router.push('/dlt/[source]?tab=test_run|live_run&run_id=...')`.
- E2E Playwright verification with screenshot artifacts.

---

### Task 1: Enhance Source Detail Page (`frontend/src/app/dlt/[source]/page.tsx`)

**Files:**
- Modify: `frontend/src/app/dlt/[source]/page.tsx`

**Interfaces:**
- Consumes: `useSearchParams()`, `apiRunSource()`, `apiTriggerRun()`, `pgPreview("raw_smoke", ...)`, `RunTerminal`, `DataTablePreview`.
- Produces: 7 tabs (`Test Run (Smoke)`, `Live Run Logs`, `Load Packages`, `Column Structure`, `Schema Evolution`, `RAW Data Preview`, `Compiled Source Code`).

- [ ] **Step 1: Update tab definitions and URL query parameter parsing**
- [ ] **Step 2: Implement Tab 1 (`Test Run (Smoke)`) with live logs and `raw_smoke` Data Preview**
- [ ] **Step 3: Implement Tab 2 (`Live Run Logs`) with production run trigger and logs**
- [ ] **Step 4: Typecheck frontend (`npm --prefix frontend run typecheck`)**
- [ ] **Step 5: Commit Task 1**

```bash
git add frontend/src/app/dlt/[source]/page.tsx
git commit -m "feat(ui): add Test Run and Live Run tabs to Source Detail page"
```

---

### Task 2: Update Ingestion Hub Route Navigation (`frontend/src/app/dlt/page.tsx`)

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx`

- [ ] **Step 1: Update `handleTestRun` to navigate to `/dlt/[source]?tab=test_run&run_id=${res.dag_run_id}`**
- [ ] **Step 2: Update `handleProductionRun` to navigate to `/dlt/[source]?tab=live_run&run_id=${res.dag_run_id}`**
- [ ] **Step 3: Typecheck frontend (`npm --prefix frontend run typecheck`)**
- [ ] **Step 4: Commit Task 2**

```bash
git add frontend/src/app/dlt/page.tsx
git commit -m "feat(frontend): navigate to source detail tab on Test Run and Run"
```

---

### Task 3: Build & E2E Browser Testing

**Files:**
- Modify/Execute: `scripts/e2e_verify_source_detail_tabs.mjs`

- [ ] **Step 1: Rebuild container `platform-web`**
- [ ] **Step 2: Run Playwright test script to verify:**
  - Click `Test Run` on Hub $\to$ routes to `/dlt/mssql_sales_orders?tab=test_run`
  - Live logs stream $\to$ Task completes $\to$ `raw_smoke.mssql_sales_orders` data preview table loads
  - Switch to `Live Run Logs` tab $\to$ click `Run Production`
  - Switch between `Load Packages`, `Column Structure`, `RAW Data Preview`
- [ ] **Step 3: Capture screenshots and generate walkthrough artifact**
