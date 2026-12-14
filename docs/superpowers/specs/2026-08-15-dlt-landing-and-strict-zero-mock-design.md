# Design Spec: Fix Landing Zone Environment, Incremental Filesystem Ingestion & Strict Zero-Mock Runtime

**Date**: 2026-08-15  
**Status**: APPROVED  

---

## 1. Problem Statement & Root Cause

1. **Tab Landing Zone 500 Error**:
   - `backend/platform/app/landing.py:get_landing_dir()` reads `os.environ.get("LANDING_DIR")`.
   - In `docker-compose.yml`, `platform-api` receives `PLATFORM_LANDING_DIR: /opt/landing` (mounted to volume `landing_data`), while `LANDING_DIR: /opt/landing` is only passed to `airflow-worker`.
   - As a result, `platform-api` falls back to `get_settings().workspace_dir.parent / "landing"`, which attempts to write to `/opt/platform/landing`, raising `PermissionError` (500 Internal Server Error) on all `/api/landing/*` endpoints.
   - On the frontend (`dlt/page.tsx`), the promise caught errors silently (`.catch(() => {})`), disguising the 500 error as `"0 Files"`.

2. **Uncommitted Working Tree Fixes**:
   - The working tree contains fixes for `ingestion_status.py`, `landing.py`, `test_ingestion_status.py`, and `requirements.txt` which adapt the internal API to `list[ResourceDoc]` from `store.get_workspace_docs()`.
   - These 4 files must be committed to ensure reproducible builds from git.

3. **Incremental Filesystem Ingestion (Plan A3)**:
   - `_compile_filesystem` uses native `dlt.sources.filesystem`, but currently lacks `files.apply_hints(incremental=dlt.sources.incremental("modification_date"))`.
   - Without incremental hints, every DAG run re-reads all files matching the glob pattern, leading to duplicate rows on `append` write disposition or unnecessary disk I/O on `merge`.

4. **Implicit Synthetic Fallbacks in `ingestion_status.py` & `landing.py`**:
   - `spec.get("primary_key", "id")` synthesized a primary key even when none was declared.
   - `source_type or "navision"` guessed source type as `"navision"`.
   - `connection_name ... or "landing"` labeled database sources as `"landing"` if connection was missing.
   - `unique_dag_ids.add("daily_elt_sales")` fabricated a DAG ID when no DAG was defined.
   - `file_glob or "*.csv"` defaulted glob patterns to `*.csv`.
   - `SAFE_NAME_RE` in `workspace_edit.py` allowed uppercase and hyphens, diverging from `validator.py` (`^[a-z0-9_]+$`).

---

## 2. Technical Architecture & Modifications

### 2.1. Landing Directory Resolution (`landing.py`)
Update `get_landing_dir()`:
```python
def get_landing_dir() -> Path:
    landing_path = (
        os.environ.get("PLATFORM_LANDING_DIR")
        or os.environ.get("LANDING_DIR")
        or str(Path(get_settings().workspace_dir).parent / "landing")
    )
    p = Path(landing_path)
    p.mkdir(parents=True, exist_ok=True)
    return p
```

### 2.2. Filesystem Incremental Hints (`dlt_compiler.py`)
In `_compile_filesystem`:
```python
@dlt.source(name={name!r})
def file_source():
    base_dir = os.environ.get("LANDING_DIR", "/opt/landing")
    files = filesystem(
        bucket_url=base_dir,
        file_glob={file_glob!r},
    )
    files.apply_hints(incremental=dlt.sources.incremental("modification_date"))
    ...
```

### 2.3. Strict Zero-Mock Backend Sanitization (`ingestion_status.py`, `landing.py`, `workspace_edit.py`)
- **`primary_key`**: `primary_key = spec.get("primary_key")` (returns `None` if undeclared; UI renders `" — "`).
- **`source_type`**: `source_type = spec.get("source_type", "unknown")`.
- **`connection_name`**:
  ```python
  if source_type == "filesystem":
      connection_name = "landing"
  else:
      connection_name = spec.get("connection") or (entities[0].get("connection") if (entities and isinstance(entities, list) and len(entities) > 0) else None)
  ```
- **`unique_dag_ids`**: Only query DAG IDs that exist in the workspace bundle.
- **`landing.py`**: `file_glob = spec.get("file_glob")` without `or "*.csv"`.
- **`workspace_edit.py`**: `SAFE_NAME_RE = re.compile(r"^[a-z0-9_]+$")`.

### 2.4. Frontend Error Transparency (`dlt/page.tsx`)
- Add `landingLoadError: string | null` state.
- When `apiListLandingFiles()` fails, capture and display the error message in the Landing Zone tab with a "Thử lại" retry button.

---

## 3. Verification Plan

1. **Unit & Regression Testing**:
   - `pytest backend/platform/tests`: verify all tests pass (171 tests).
   - Add new test in `test_landing_api.py` asserting `PLATFORM_LANDING_DIR` environment variable priority.
   - Add assertion in `test_dlt_compiler_3tier.py` verifying `apply_hints(incremental=dlt.sources.incremental("modification_date"))`.
2. **Frontend Typecheck & Linting**:
   - `npx tsc --noEmit` $\rightarrow$ 0 errors.
   - `npx eslint . --quiet` $\rightarrow$ 0 errors.
3. **Container Rebuild & Live CDP Verification**:
   - Rebuild `platform-api` container.
   - Test live `GET /api/landing/files` and `POST /api/landing/upload` with a CSV file.
   - Verify `01_dlt_connection_grouped_hub.png` and `04_dlt_landing_zone_mapping.png` via Playwright CDP.
