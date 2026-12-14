# Implementation Plan: Fix Landing Zone Environment, Incremental Filesystem Ingestion & Strict Zero-Mock Runtime

**Branch / Context**: `main` — Phase 1 Declarative Ingestion  
**Design Spec**: `docs/superpowers/specs/2026-08-15-dlt-landing-and-strict-zero-mock-design.md`  

---

## Tasks Overview

- [ ] **Task 1**: Commit current working tree fixes (`requirements.txt`, `ingestion_status.py`, `landing.py`, `test_ingestion_status.py`).
- [ ] **Task 2**: Fix Landing Zone directory resolution (`PLATFORM_LANDING_DIR`) in `landing.py` & add unit test in `test_landing_api.py`.
- [ ] **Task 3**: Add `incremental=dlt.sources.incremental("modification_date")` to `_compile_filesystem` in `dlt_compiler.py` & update compiler tests.
- [ ] **Task 4**: Eliminate synthetic fallbacks in `ingestion_status.py`, `landing.py`, and tighten `SAFE_NAME_RE` in `workspace_edit.py`.
- [ ] **Task 5**: Update `frontend/src/app/dlt/page.tsx` with explicit `landingLoadError` handling & UI banner.
- [ ] **Task 6**: Rebuild `platform-api`, run full pytest suite (171+ tests), tsc, eslint, and execute Playwright CDP live test with CSV upload and mapping.

---

## Detailed Task Breakdown

### Task 1: Commit Working Tree Fixes
- Add and commit 4 modified files to git:
  `git add backend/dlt/requirements.txt backend/platform/app/ingestion_status.py backend/platform/app/landing.py backend/platform/tests/test_ingestion_status.py`
  `git commit -m "fix(ingestion): adapt ingestion status and landing services to ResourceDoc list"`

### Task 2: Landing Zone Environment Priority Fix
- Modify `backend/platform/app/landing.py`:
  Update `get_landing_dir()` to check `os.environ.get("PLATFORM_LANDING_DIR")` before `LANDING_DIR`.
- Update `backend/platform/tests/test_landing_api.py`:
  Add test verifying `PLATFORM_LANDING_DIR` takes precedence.

### Task 3: Filesystem Incremental Hints
- In `backend/platform/app/compiler/dlt_compiler.py`:
  Add `files.apply_hints(incremental=dlt.sources.incremental("modification_date"))` to `_compile_filesystem`.
- In `backend/platform/tests/test_dlt_compiler_3tier.py`:
  Assert `apply_hints(incremental=dlt.sources.incremental("modification_date"))` in `test_compile_filesystem_csv_and_excel`.

### Task 4: Strict Zero-Mock Backend Sanitization
- In `backend/platform/app/ingestion_status.py`:
  - `primary_key = spec.get("primary_key")`
  - `source_type = spec.get("source_type", "unknown")`
  - `connection_name`: `"landing"` only if `source_type == "filesystem"`, else `spec.get("connection") or ...`
  - `unique_dag_ids`: do not append `"daily_elt_sales"` when empty.
- In `backend/platform/app/landing.py`:
  - `file_glob = spec.get("file_glob")`
- In `backend/platform/app/bundle/workspace_edit.py`:
  - `SAFE_NAME_RE = re.compile(r"^[a-z0-9_]+$")`

### Task 5: Frontend Error Transparency
- In `frontend/src/app/dlt/page.tsx`:
  - Add `landingLoadError` state.
  - Set error on `apiListLandingFiles()` failure.
  - Render error alert in Landing Zone tab.

### Task 6: Verification & End-to-End Visual Demonstration
- Run pytest suite: `PYTHONPATH=backend/platform backend/platform/.venv/bin/pytest backend/platform/tests`
- Run frontend typecheck: `npx tsc --noEmit`
- Run frontend lint: `npx eslint . --quiet`
- Rebuild `platform-api` container: `docker compose up -d --build platform-api`
- Run Playwright CDP script with live CSV upload & landing tab capture.
