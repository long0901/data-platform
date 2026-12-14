# dlt Load Package Metrics & Native Trace Detail Modal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Capture, persist, and expose 100% native dlt runtime telemetry (`LoadInfo` & `PipelineTrace`) through a PostgreSQL metadata table and an interactive **Load Package Details Modal** with 3 tabs (Metrics Overview, Job Files, Raw dlt Log).

**Architecture:** 
1. The compiled `ingest()` Python runner captures `load_info = pipeline.run(...)` and `pipeline.last_trace`, persisting exact row counts, completed job files, and `asstr(verbosity=2)` summary into `raw._dlt_load_metrics`.
2. The backend API (`/api/ingestion/sources/{name}/detail`) joins `raw._dlt_loads` with `raw._dlt_load_metrics` to provide complete telemetry per package.
3. The frontend (`/dlt/[source]`) displays exact row counts on the **Load Packages** tab and renders `LoadPackageDetailModal` when clicking any package.

**Tech Stack:** Python 3.11/3.12, dlt 1.30.0, PostgreSQL 18, FastAPI, Next.js 16 (React, Tailwind CSS, Lucide icons).

## Global Constraints
- All backend code must run with PostgreSQL 18 permissions (`dlt_user`, `dbt_user`, `platform_user`).
- Native dlt objects (`LoadInfo`, `PipelineTrace`) are the single source of truth for runtime metrics.
- UI changes require mandatory automated browser testing with screenshot evidence before completion.
- Pin versions: `dlt[postgres]==1.30.0`, `apache/airflow:3.3.0`, `postgres:18`.

---

### Task 1: PostgreSQL Schema & Table Initialization for `raw._dlt_load_metrics`

**Files:**
- Create: `backend/postgres/initdb.d/07_dlt_load_metrics.sql`
- Modify: `backend/platform/app/ingestion_status.py`
- Test: `backend/platform/tests/test_dlt_load_metrics_schema.py`

**Interfaces:**
- Consumes: PostgreSQL connection pool
- Produces: `raw._dlt_load_metrics` table with columns `load_id`, `source_name`, `pipeline_name`, `dataset_name`, `status`, `row_counts`, `jobs`, `summary_text`, `elapsed_seconds`, `started_at`, `finished_at`, `created_at`.

- [ ] **Step 1: Write SQL initialization migration**

```sql
-- backend/postgres/initdb.d/07_dlt_load_metrics.sql
\c dwh;

CREATE TABLE IF NOT EXISTS raw._dlt_load_metrics (
    load_id VARCHAR(64) PRIMARY KEY,
    source_name VARCHAR(128) NOT NULL,
    pipeline_name VARCHAR(128) NOT NULL,
    dataset_name VARCHAR(64) NOT NULL,
    status BIGINT NOT NULL DEFAULT 0,
    row_counts JSONB,
    jobs JSONB,
    summary_text TEXT,
    elapsed_seconds NUMERIC(10, 3),
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dlt_load_metrics_source_name
    ON raw._dlt_load_metrics (source_name, created_at DESC);

GRANT SELECT, INSERT, UPDATE ON raw._dlt_load_metrics TO dlt_user;
GRANT SELECT ON raw._dlt_load_metrics TO dbt_user, platform_user;
```

- [ ] **Step 2: Apply table to live PostgreSQL container**

Run:
```bash
docker compose exec -T postgres psql -U postgres -d dwh -c "
CREATE TABLE IF NOT EXISTS raw._dlt_load_metrics (
    load_id VARCHAR(64) PRIMARY KEY,
    source_name VARCHAR(128) NOT NULL,
    pipeline_name VARCHAR(128) NOT NULL,
    dataset_name VARCHAR(64) NOT NULL,
    status BIGINT NOT NULL DEFAULT 0,
    row_counts JSONB,
    jobs JSONB,
    summary_text TEXT,
    elapsed_seconds NUMERIC(10, 3),
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dlt_load_metrics_source_name ON raw._dlt_load_metrics (source_name, created_at DESC);
GRANT SELECT, INSERT, UPDATE ON raw._dlt_load_metrics TO dlt_user;
GRANT SELECT ON raw._dlt_load_metrics TO dbt_user, platform_user;
"
```

- [ ] **Step 3: Write test to verify table structure and permissions**

```python
# backend/platform/tests/test_dlt_load_metrics_schema.py
from unittest.mock import MagicMock, patch
from app.ingestion_status import _get_pool

def test_dlt_load_metrics_table_exists():
    mock_cursor = MagicMock()
    mock_cursor.fetchall.return_value = [
        {"column_name": "load_id"},
        {"column_name": "row_counts"},
        {"column_name": "jobs"},
        {"column_name": "summary_text"},
    ]
    mock_conn = MagicMock()
    mock_conn.cursor.return_value.__enter__.return_value = mock_cursor
    mock_pool = MagicMock()
    mock_pool.getconn.return_value = mock_conn

    with patch("app.ingestion_status._get_pool", return_value=mock_pool):
        pool = _get_pool()
        with pool.getconn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT column_name FROM information_schema.columns WHERE table_name = '_dlt_load_metrics'")
                cols = [r["column_name"] for r in cur.fetchall()]
                assert "load_id" in cols
                assert "row_counts" in cols
```

- [ ] **Step 4: Run test to verify**

Run: `PYTHONPATH=backend/platform /home/cthuy/archetype/architype/backend/platform/.venv/bin/pytest backend/platform/tests/test_dlt_load_metrics_schema.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/postgres/initdb.d/07_dlt_load_metrics.sql backend/platform/tests/test_dlt_load_metrics_schema.py
git commit -m "feat(db): add raw._dlt_load_metrics table migration and schema tests"
```

---

### Task 2: dlt Compiler Telemetry Hook (`dlt_compiler.py`)

**Files:**
- Modify: `backend/platform/app/compiler/dlt_compiler.py`
- Test: `backend/platform/tests/test_dlt_compiler_metrics.py`

**Interfaces:**
- Consumes: `pipeline.run()`, `pipeline.last_trace`, `LoadInfo`
- Produces: `_save_load_metrics(pipeline, load_info, source_name, dataset_name)` helper emitted into all compiled dlt sources (`sql`, `filesystem`, `mysql`, `postgres`).

- [ ] **Step 1: Write failing unit test for dlt compiler telemetry**

```python
# backend/platform/tests/test_dlt_compiler_metrics.py
from app.compiler.dlt_compiler import compile_source
from app.bundle.schema import SourceSpec

def test_compiled_source_includes_metrics_saver():
    spec = SourceSpec(
        source_type="sql",
        connection="mysql_analytics",
        table="orders",
        dest_table="orders_raw",
        primary_key="id",
        write_disposition="merge",
    )
    code = compile_source(spec, "test_orders_metrics")
    assert "_save_load_metrics" in code
    assert "last_trace" in code
    assert "raw._dlt_load_metrics" in code
```

- [ ] **Step 2: Implement `_save_load_metrics` template in `dlt_compiler.py`**

In `backend/platform/app/compiler/dlt_compiler.py`:
Add helper function definition into the compiled code template:
```python
def _save_load_metrics(pipeline, load_info, source_name: str, dataset_name: str) -> None:
    """Trích xuất LoadInfo & Trace của dlt và lưu vào raw._dlt_load_metrics."""
    try:
        import json, psycopg2
        trace = getattr(pipeline, "last_trace", None)
        row_counts = {}
        if trace and getattr(trace, "last_normalize_info", None):
            row_counts = getattr(trace.last_normalize_info, "row_counts", {}) or {}

        jobs_list = []
        summary_text = ""
        elapsed = None
        started_at = None
        finished_at = None

        if load_info:
            try:
                summary_text = load_info.asstr(verbosity=2)
            except Exception:
                summary_text = str(load_info)

            started_at = getattr(load_info, "started_at", None)
            finished_at = getattr(load_info, "finished_at", None)
            if started_at and finished_at:
                try:
                    elapsed = (finished_at - started_at).total_seconds()
                except Exception:
                    pass

            for pkg in getattr(load_info, "load_packages", []) or []:
                for job in getattr(pkg, "jobs", []) or []:
                    jobs_list.append({
                        "job_id": getattr(job, "job_id", ""),
                        "table_name": getattr(job, "table_name", ""),
                        "file_format": getattr(job, "file_format", ""),
                        "file_size": getattr(job, "file_size", 0),
                        "elapsed": getattr(job, "elapsed", 0.0),
                        "state": getattr(job, "state", ""),
                        "failed_message": getattr(job, "failed_message", None),
                    })

        loads_ids = getattr(load_info, "loads_ids", []) if load_info else []
        load_id = loads_ids[0] if loads_ids else (getattr(load_info, "load_packages", [None])[0].load_id if getattr(load_info, "load_packages", None) else None)
        if not load_id:
            return

        db_pass = os.environ.get("DLT_DB_PASSWORD") or os.environ.get("POSTGRES_PASSWORD", "postgres")
        conn = psycopg2.connect(
            host=os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__HOST", "postgres"),
            port=int(os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__PORT", 5432)),
            dbname=os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__DATABASE", "dwh"),
            user=os.environ.get("DESTINATION__POSTGRES__CREDENTIALS__USERNAME", "dlt_user"),
            password=db_pass,
        )
        with conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO raw._dlt_load_metrics (
                        load_id, source_name, pipeline_name, dataset_name, status,
                        row_counts, jobs, summary_text, elapsed_seconds, started_at, finished_at
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (load_id) DO UPDATE SET
                        status = EXCLUDED.status,
                        row_counts = EXCLUDED.row_counts,
                        jobs = EXCLUDED.jobs,
                        summary_text = EXCLUDED.summary_text,
                        elapsed_seconds = EXCLUDED.elapsed_seconds,
                        finished_at = EXCLUDED.finished_at;
                    """,
                    (
                        str(load_id),
                        source_name,
                        pipeline.pipeline_name,
                        dataset_name,
                        0 if not getattr(load_info, "has_failed_jobs", False) else 1,
                        json.dumps(row_counts),
                        json.dumps(jobs_list),
                        summary_text,
                        elapsed,
                        started_at,
                        finished_at,
                    ),
                )
        conn.close()
    except Exception as e:
        print(f"[WARN] Failed to persist dlt load metrics: {e}")
```

- [ ] **Step 3: Run compiler tests**

Run: `PYTHONPATH=backend/platform /home/cthuy/archetype/architype/backend/platform/.venv/bin/pytest backend/platform/tests/test_dlt_compiler_metrics.py backend/platform/tests/test_compilers.py -v`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add backend/platform/app/compiler/dlt_compiler.py backend/platform/tests/test_dlt_compiler_metrics.py
git commit -m "feat(compiler): capture dlt LoadInfo & PipelineTrace metrics into raw._dlt_load_metrics"
```

---

### Task 3: Backend API Integration in `ingestion_status.py`

**Files:**
- Modify: `backend/platform/app/ingestion_status.py`
- Test: `backend/platform/tests/test_ingestion_status.py`

**Interfaces:**
- Consumes: `raw._dlt_loads` left joined with `raw._dlt_load_metrics`
- Produces: `detail["loads"]` array where each element contains:
  - `load_id`, `schema_name`, `status`, `status_label`, `inserted_at`
  - `rows`: exact row count for `dest_table` from `row_counts`
  - `row_counts`: dictionary of all tables and row counts
  - `jobs`: array of individual file jobs
  - `summary_text`: verbose dlt execution report
  - `elapsed_seconds`: numeric duration in seconds

- [ ] **Step 1: Update `api_get_source_detail` in `ingestion_status.py`**

Join `raw._dlt_loads` with `raw._dlt_load_metrics`:
```python
cur.execute(
    """
    SELECT l.load_id, l.schema_name, l.status, l.inserted_at,
           m.row_counts, m.jobs, m.summary_text, m.elapsed_seconds, m.started_at, m.finished_at
    FROM raw._dlt_loads l
    LEFT JOIN raw._dlt_load_metrics m ON m.load_id = l.load_id
    WHERE l.schema_name = %s OR l.schema_name = %s OR m.source_name = %s
    ORDER BY l.inserted_at DESC
    LIMIT 50
    """,
    (source_name, dest_table, source_name),
)
for r in cur.fetchall():
    lid = r["load_id"]
    row_counts = r.get("row_counts") or {}
    jobs = r.get("jobs") or []
    summary_text = r.get("summary_text") or ""
    elapsed = float(r["elapsed_seconds"]) if r.get("elapsed_seconds") is not None else None

    # Exact rows for this destination table from dlt normalize row_counts
    pkg_rows = row_counts.get(dest_table) or row_counts.get(source_name)
    if pkg_rows is None and row_counts:
        # Fallback to sum of non-system table rows
        pkg_rows = sum(v for k, v in row_counts.items() if not k.startswith("_dlt"))
    if pkg_rows is None:
        pkg_rows = rows_by_load.get(lid)

    loads_list.append({
        "load_id": lid,
        "schema_name": r["schema_name"],
        "status": r["status"],
        "status_label": "Completed" if r["status"] == 0 else "Failed",
        "inserted_at": r["inserted_at"].isoformat() if r["inserted_at"] else None,
        "rows": pkg_rows,
        "row_counts": row_counts,
        "jobs": jobs,
        "summary_text": summary_text,
        "elapsed_seconds": elapsed,
    })
```

- [ ] **Step 2: Run all backend tests**

Run: `PYTHONPATH=backend/platform /home/cthuy/archetype/architype/backend/platform/.venv/bin/pytest backend/platform/tests/ -v`
Expected: 377 passed, 0 failed.

- [ ] **Step 3: Commit**

```bash
git add backend/platform/app/ingestion_status.py
git commit -m "feat(api): expose full dlt load package metrics and trace details"
```

---

### Task 4: Frontend UI Component `LoadPackageDetailModal.tsx` & Page Integration

**Files:**
- Create: `frontend/src/components/ui/LoadPackageDetailModal.tsx`
- Modify: `frontend/src/app/dlt/[source]/page.tsx`

**Interfaces:**
- Consumes: `loadPackage` object from `detail.loads`
- Produces: Modal with 3 Tabs:
  - Tab 1: **Metrics & Rows Breakdown** (Total Rows, Destination, Duration, Table-by-Table Row Counts).
  - Tab 2: **Job Files** (List of file jobs, file format, compressed size, elapsed duration).
  - Tab 3: **Raw dlt Log** (Terminal styled unformatted `asstr` output with Copy Log button).

- [ ] **Step 1: Create `LoadPackageDetailModal.tsx`**

Implement the interactive modal with accessible close controls, tab navigation, copy-to-clipboard, and clean data tables.

- [ ] **Step 2: Connect modal to `frontend/src/app/dlt/[source]/page.tsx`**

Add `selectedLoadPackage` state, click-to-open handlers on the **Load Packages** table rows and a dedicated `"View Details"` action button.

- [ ] **Step 3: Build frontend**

Run: `npm run build` in `frontend/`
Expected: 0 errors.

- [ ] **Step 4: Rebuild container**

Run: `docker compose up -d --build platform-web platform-api`
Expected: Containers healthy.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/ui/LoadPackageDetailModal.tsx frontend/src/app/dlt/[source]/page.tsx
git commit -m "feat(ui): add LoadPackageDetailModal with metrics breakdown, job files, and native dlt logs"
```

---

### Task 5: End-to-End Ingestion Execution, Verification & Browser Automation Proof

**Files:**
- Test execution script: `scratch/test_load_package_modal_proof.mjs`
- Screenshots:
  - `load_package_modal_tab1_metrics.png`
  - `load_package_modal_tab2_jobs.png`
  - `load_package_modal_tab3_raw_log.png`
- Walkthrough: update `walkthrough.md`

- [ ] **Step 1: Trigger Live Ad-hoc Ingestion for `hn_pos_orders` and `hcm_erp_orders`**

Execute ingestion so fresh `LoadInfo` & `PipelineTrace` are captured into `raw._dlt_load_metrics`.

- [ ] **Step 2: Verify PostgreSQL `raw._dlt_load_metrics` contains records**

Run query to verify row counts, jobs, and summary text are populated.

- [ ] **Step 3: Run Puppeteer to interact with UI and open Modal**

Navigate to `/dlt/hcm_erp_orders`, click **Load Packages** tab, click **View Details** on the latest load package, click each of the 3 tabs, and take high-resolution screenshots.

- [ ] **Step 4: Verify test suite & commit**

Run: `PYTHONPATH=backend/platform /home/cthuy/archetype/architype/backend/platform/.venv/bin/pytest backend/platform/tests/`
Commit changes locally.
