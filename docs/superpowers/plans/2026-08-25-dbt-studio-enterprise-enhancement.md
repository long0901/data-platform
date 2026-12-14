# dbt Studio Native Enterprise Enhancement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the dbt Studio Transformation Page (`/dbt`) with 100% Native dbt Core 1.11 & Airflow 3 capabilities: Incremental Materialization (`unique_key`, `incremental_strategy`), Generic Data Tests (`not_null`, `unique`, `accepted_values`), Interactive Data Preview Grid Table, Independent `dbt test` execution, and Jinja Helper Toolbar.

**Architecture:** Mở rộng `ModelSpec` và `dbt_compiler.py` để sinh cấu hình `incremental` và `schema.yml (data_tests)`. Bổ sung API endpoints `/api/models/{name}/preview-data` và `/api/models/{name}/tests`. Nâng cấp UI Next.js 16 với 4 tab (Definition SQL, Compiled SQL, Data Preview Grid, Schema & Tests), Jinja Helper Toolbar, và nút Run Test độc lập.

**Tech Stack:** Next.js 16, TypeScript, Tailwind CSS, FastAPI, dbt-core 1.11, PostgreSQL 18, Airflow 3, Puppeteer.

## Global Constraints
- Phải dùng 100% chuẩn Native của dbt Core và dbt-postgres adapter (không dùng custom framework ngoài).
- Airflow static DAG `adhoc_dbt` hỗ trợ các actions: `"preview"` (`dbt show`), `"build"` (`dbt build`), `"test"` (`dbt test`), `"compile"` (`dbt compile`).
- Bắt buộc kiểm thử tự động Browser Automation (Puppeteer/Playwright) sau khi hoàn thiện UI và chụp ảnh màn hình làm bằng chứng trước khi nghiệm thu.

---

### Task 1: Backend ModelSpec & dbt_compiler Extension
**Files:**
- Modify: `backend/platform/app/bundle/schema.py:65-80`
- Modify: `backend/platform/app/compiler/dbt_compiler.py:12-50`
- Test: `backend/platform/tests/test_dbt_compiler.py`

- [ ] **Step 1: Write unit test for incremental configs & schema.yml tests generation**
- [ ] **Step 2: Run pytest to verify test fails**
- [ ] **Step 3: Update `ModelSpec` in `backend/platform/app/bundle/schema.py`**
- [ ] **Step 4: Update `compile_dbt_model` in `backend/platform/app/compiler/dbt_compiler.py`**
- [ ] **Step 5: Run pytest to verify all tests pass**
- [ ] **Step 6: Commit local changes**

---

### Task 2: Backend API Endpoints for Data Preview, Tests & Action Execution
**Files:**
- Modify: `backend/platform/app/api.py:1100-1270`
- Test: `backend/platform/tests/test_api_dbt_enhancements.py`

- [ ] **Step 1: Write unit test for `/api/models/{model_name}/preview-data` and `/api/models/{model_name}/tests`**
- [ ] **Step 2: Run pytest to verify tests fail**
- [ ] **Step 3: Implement `preview-data` endpoint (querying PostgreSQL DWH with limit 50)**
- [ ] **Step 4: Implement `tests` endpoint (extracting tests from manifest.json and run_results.json)**
- [ ] **Step 5: Support action `"test"` in `api_run_model`**
- [ ] **Step 6: Run pytest to verify all tests pass**
- [ ] **Step 7: Commit local changes**

---

### Task 3: Frontend ModelFormModal Upgrade (Incremental & Data Tests UI)
**Files:**
- Modify: `frontend/src/components/ui/ModelFormModal.tsx:50-250`
- Modify: `frontend/src/lib/api.ts`

- [ ] **Step 1: Update TypeScript types in `frontend/src/lib/api.ts`**
- [ ] **Step 2: Add `incremental` materialization options (`unique_key`, `incremental_strategy`, `on_schema_change`) in `ModelFormModal.tsx`**
- [ ] **Step 3: Add Data Tests configuration section (`not_null`, `unique`, `accepted_values`) in `ModelFormModal.tsx`**
- [ ] **Step 4: Verify build with `npm run build`**
- [ ] **Step 5: Commit local changes**

---

### Task 4: Frontend dbt Studio Tabs (Data Preview Grid, Tests Viewer & Jinja Toolbar)
**Files:**
- Modify: `frontend/src/app/dbt/page.tsx`
- Create: `frontend/src/components/dbt/DbtDataPreviewGrid.tsx`
- Create: `frontend/src/components/dbt/DbtModelTestsTab.tsx`
- Create: `frontend/src/components/dbt/DbtJinjaToolbar.tsx`

- [ ] **Step 1: Create `DbtDataPreviewGrid.tsx` component (column types, sort, search, row count)**
- [ ] **Step 2: Create `DbtModelTestsTab.tsx` component (tests summary, pass/fail status, error messages)**
- [ ] **Step 3: Create `DbtJinjaToolbar.tsx` component (buttons for `+ ref()`, `+ source()`, `+ is_incremental()`)**
- [ ] **Step 4: Update `frontend/src/app/dbt/page.tsx` with 4-tab layout and independent "Test" button**
- [ ] **Step 5: Verify build with `npm run build`**
- [ ] **Step 6: Commit local changes**

---

### Task 5: End-to-End Automated Browser Testing & Visual Walkthrough Proof
**Files:**
- Create: `scripts/run_dbt_studio_enhancement_scenario.js`
- Modify: `walkthrough.md`

- [ ] **Step 1: Write Puppeteer script to test Incremental model creation, Data Preview grid, Jinja toolbar, and Test execution**
- [ ] **Step 2: Run `node scripts/run_dbt_studio_enhancement_scenario.js` and capture screenshots**
- [ ] **Step 3: Update `walkthrough.md` with visual evidence carousels and test results**
- [ ] **Step 4: Commit local changes**
