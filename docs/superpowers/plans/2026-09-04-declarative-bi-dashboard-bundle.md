# Declarative BI Dashboard & Bundle Taxonomy Reorganization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement `kind: bi_dashboard` in the Archetype platform schema, compiler, and apply engine, and reorganize `examples/retail_analytics_bundle` into `ingestion/`, `transformation/`, `pipelines/`, and `dashboards/`.

**Architecture:** 
- Extend `schema.py` and `validator.py` with `BiDashboardSpec` and semantic checks.
- Add `bi_compiler.py` to resolve `{{ ref(...) }}` and compile dashboards.
- Hook into `apply_engine.py` to provision Metabase upon apply.
- Reorganize `examples/retail_analytics_bundle/` to the modern 4-tier taxonomy (`ingestion/`, `transformation/`, `pipelines/`, `dashboards/`) while maintaining backward compatibility with legacy paths.

**Tech Stack:** Python 3.12, Pydantic v2, FastAPI, pytest, Metabase REST API.

## Global Constraints
- Trả lời bằng tiếng Việt.
- Tên hàm/model/table giữ tiếng Anh (`snake_case`).
- Commit local sau mỗi phần quan trọng hoàn thành, KHÔNG push.
- Bắt buộc chạy kiểm thử xác thực (pytest) trước khi kết thúc.

---

### Task 1: Extend Bundle Schema with `BiDashboardSpec` and Dual-Path Compatibility

**Files:**
- Modify: `backend/platform/app/bundle/schema.py`
- Modify: `backend/platform/app/bundle/workspace_edit.py`
- Modify: `backend/platform/app/bundle/dag_edit.py`
- Test: `backend/platform/tests/test_bundle_schema.py`

**Interfaces:**
- Produces: `BiDashboardSpec`, `DashboardTabSpec`, `DashboardCardSpec`, `CuratedModelSpec`, `DashboardFilterSpec`, and `ResourceDoc.kind = "bi_dashboard"`.
- Supports: Folder paths `ingestion/` as alias for `sources/`, `pipelines/` as alias for `dags/`.

- [ ] **Step 1: Write the failing unit test for `bi_dashboard` parsing and path aliases**
  Add test case in `tests/test_bundle_schema.py` parsing `kind: bi_dashboard`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `./backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_schema.py -k test_bi_dashboard`
- [ ] **Step 3: Implement `BiDashboardSpec` in `schema.py` and path aliases in `workspace_edit.py`/`dag_edit.py`**
- [ ] **Step 4: Run test to verify it passes**
  Run: `./backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_schema.py`
- [ ] **Step 5: Commit changes to git**
  ```bash
  git add backend/platform/app/bundle/schema.py backend/platform/app/bundle/workspace_edit.py backend/platform/app/bundle/dag_edit.py backend/platform/tests/test_bundle_schema.py
  git commit -m "feat(schema): add bi_dashboard resource spec and support modern bundle folder aliases"
  ```

---

### Task 2: Implement Semantic Validator for `bi_dashboard`

**Files:**
- Modify: `backend/platform/app/bundle/validator.py`
- Test: `backend/platform/tests/test_bundle_validator.py`

**Interfaces:**
- Consumes: `WorkspaceDoc` containing `bi_dashboard` resources.
- Produces: Semantic errors if `ref` does not exist in `dbt_model`, or if duplicate card names exist.

- [ ] **Step 1: Write failing test in `test_bundle_validator.py`**
  Assert error when `bi_dashboard` references non-existent model `{{ ref('missing_model') }}`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `./backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_validator.py -k test_bi_dashboard`
- [ ] **Step 3: Implement validation logic in `validator.py`**
- [ ] **Step 4: Run test to verify it passes**
  Run: `./backend/platform/.venv/bin/pytest backend/platform/tests/test_bundle_validator.py`
- [ ] **Step 5: Commit changes to git**
  ```bash
  git add backend/platform/app/bundle/validator.py backend/platform/tests/test_bundle_validator.py
  git commit -m "feat(validator): add semantic validation for bi_dashboard and ref resolution"
  ```

---

### Task 3: Implement BI Compiler & Apply Engine Integration

**Files:**
- Create: `backend/platform/app/compiler/bi_compiler.py`
- Modify: `backend/platform/app/compiler/__init__.py`
- Modify: `backend/platform/app/apply_engine.py`
- Test: `backend/platform/tests/test_compilers.py`

**Interfaces:**
- Consumes: `bi_dashboard` resources.
- Produces: Compiled BI artifacts in `build/bi/dashboards/<name>.json`, triggers Metabase sync in `apply_plan`.

- [ ] **Step 1: Implement `compile_bi_dashboard` in `app/compiler/bi_compiler.py`**
  Resolves `{{ ref('model') }}` to `mart.<model>` and validates card positions.
- [ ] **Step 2: Connect `compile_bi_dashboard` to `compile_workspace` in `app/compiler/__init__.py`**
- [ ] **Step 3: Integrate BI synchronization in `apply_engine.py`**
- [ ] **Step 4: Run compiler tests to verify pass**
  Run: `./backend/platform/.venv/bin/pytest backend/platform/tests/test_compilers.py`
- [ ] **Step 5: Commit changes to git**
  ```bash
  git add backend/platform/app/compiler/bi_compiler.py backend/platform/app/compiler/__init__.py backend/platform/app/apply_engine.py backend/platform/tests/test_compilers.py
  git commit -m "feat(compiler): compile bi_dashboard with model ref resolution and apply hook"
  ```

---

### Task 4: Reorganize `examples/retail_analytics_bundle` & Add Declarative Dashboard

**Files:**
- Rename: `examples/retail_analytics_bundle/sources/` $\to$ `ingestion/`
- Rename: `examples/retail_analytics_bundle/models/` $\to$ `transformation/`
- Rename: `examples/retail_analytics_bundle/dags/` $\to$ `pipelines/`
- Create: `examples/retail_analytics_bundle/dashboards/retail_executive_studio.yaml`

**Interfaces:**
- Produces: Complete modern declarative retail analytics bundle.

- [ ] **Step 1: Git mv folders to new taxonomy**
  ```bash
  git mv examples/retail_analytics_bundle/sources examples/retail_analytics_bundle/ingestion
  git mv examples/retail_analytics_bundle/models examples/retail_analytics_bundle/transformation
  git mv examples/retail_analytics_bundle/dags examples/retail_analytics_bundle/pipelines
  ```
- [ ] **Step 2: Create `examples/retail_analytics_bundle/dashboards/retail_executive_studio.yaml`**
  Populate with 3 tabs, 18 cards, 4 curated models, and 4 filters.
- [ ] **Step 3: Run full regression test suite**
  Run: `./backend/platform/.venv/bin/pytest backend/platform/tests/`
- [ ] **Step 4: Commit reorganized bundle to git**
  ```bash
  git add examples/retail_analytics_bundle/
  git commit -m "feat(bundle): reorganize retail_analytics_bundle into ingestion, transformation, pipelines, dashboards"
  ```
