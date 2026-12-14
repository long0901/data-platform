# Ingestion Hub Summary KPI Cards Revamp Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Revamp the top 4 KPI StatCards on the Ingestion Hub (`/dlt`) into clear, hierarchical, operational metrics (`SOURCE CONNECTIONS`, `INGESTION TABLES`, `SYNC HEALTH`, `LANDING STAGING`), and enhance backend runtime status timestamp calculation.

**Architecture:** 
- Backend `app/ingestion_status.py` aggregates timestamps from both Airflow task instances and `raw._dlt_loads` to provide a robust `summary.last_run_at`.
- Frontend `/dlt/page.tsx` replaces the ambiguous `TOTAL SOURCES`, `LAST INGESTED`, `TOTAL RAW ROWS`, `LANDING FILES` strip with dedicated hierarchical cards showing connection counts, ingestion table counts, dynamic `SYNC HEALTH` evaluated from latest runs, and landing staging files.
- Automated browser E2E test captures visual proof.

**Tech Stack:** FastAPI, Pytest, Next.js 16, TypeScript, Lucide React, Playwright browser test.

## Global Constraints
- Commit local changes after every task (DO NOT push remote).
- Follow strict AGENTS.md rules: Always run browser automation after UI changes and capture screenshot evidence.
- No changes to dependency pins.

---

### Task 1: Backend `summary.last_run_at` Timestamp Enhancement

**Files:**
- Modify: `backend/platform/app/ingestion_status.py:280-370`
- Test: `backend/platform/tests/test_ingestion_status.py`

**Interfaces:**
- Consumes: `raw._dlt_loads`, Airflow task instance cache.
- Produces: `summary.last_run_at` in `/api/ingestion/status` response.

- [ ] **Step 1: Write the failing test for `summary.last_run_at` from `_dlt_loads`**

Modify `backend/platform/tests/test_ingestion_status.py`:
```python
def test_ingestion_status_summary_last_run_at_from_dlt_loads(client):
    headers = {"X-API-Token": "test-token"}
    with patch("app.ingestion_status._query_pg_raw_metadata") as mock_meta, \
         patch("app.airflow_client.list_dag_runs", return_value=[]), \
         patch("app.store.get_workspace_docs") as mock_docs:
        from app.bundle.schema import SourceSpec, ResourceDoc, Metadata
        mock_docs.return_value = [
            ResourceDoc(
                kind="dlt_source",
                metadata=Metadata(name="test_src"),
                spec=SourceSpec(source_type="mysql", table="test_table", connection="conn1")
            )
        ]
        mock_meta.return_value = {
            "loads_by_schema": {
                "test_src": {"load_id": "1", "status": 0, "inserted_at": "2026-08-20T12:18:43"}
            },
            "state_by_pipeline": {},
            "table_stats": {"test_table": {"exists": True, "row_count": 10}}
        }
        res = client.get("/api/ingestion/status", headers=headers)
        assert res.status_code == 200
        data = res.json()
        assert data["summary"]["last_run_at"] == "2026-08-20T12:18:43"
```

- [ ] **Step 2: Run test to verify it fails**

Run: `docker compose exec -T airflow-scheduler pytest /opt/platform/tests/test_ingestion_status.py -k test_ingestion_status_summary_last_run_at_from_dlt_loads -v`
Expected: FAIL (or assert `last_run_at is None`)

- [ ] **Step 3: Implement `last_run_timestamps` enhancement in `ingestion_status.py`**

In `backend/platform/app/ingestion_status.py`:
```python
        # Collect timestamps from matched_load if available
        if matched_load and matched_load.get("inserted_at"):
            last_run_timestamps.append(matched_load["inserted_at"])
```

- [ ] **Step 4: Run test to verify it passes**

Run: `docker compose exec -T airflow-scheduler pytest /opt/platform/tests/test_ingestion_status.py -v`
Expected: PASS

- [ ] **Step 5: Commit backend changes**

```bash
git add backend/platform/app/ingestion_status.py backend/platform/tests/test_ingestion_status.py
git commit -m "fix(backend): aggregate dlt load timestamps into ingestion summary last_run_at"
```

---

### Task 2: Frontend `/dlt` Top KPI Summary Cards Refactor

**Files:**
- Modify: `frontend/src/app/dlt/page.tsx:415-450`

**Interfaces:**
- Consumes: `connectionGroups`, `statusData.sources`, `landingFiles`.
- Produces: 4 updated `StatCard` elements (`SOURCE CONNECTIONS`, `INGESTION TABLES`, `SYNC HEALTH`, `LANDING STAGING`).

- [ ] **Step 1: Update StatCard calculations and render elements in `frontend/src/app/dlt/page.tsx`**

Compute dynamic sync health state:
```tsx
  // Dynamic Sync Health calculation
  const syncHealth = useMemo(() => {
    if (!statusData?.sources || statusData.sources.length === 0) {
      return { label: "Ready", variant: "total" as const, icon: Database };
    }
    const failed = statusData.sources.filter(
      (s) => s.task_state === "failed" || (s.last_load && s.last_load.status !== 0)
    );
    const running = statusData.sources.filter(
      (s) => s.task_state === "running" || s.task_state === "queued" || s.task_state === "up_for_reschedule"
    );
    const hasSuccess = statusData.sources.some(
      (s) => s.task_state === "success" || (s.last_load && s.last_load.status === 0)
    );

    if (failed.length > 0) {
      return { label: `${failed.length} Failed`, variant: "error" as const, icon: AlertCircle };
    }
    if (running.length > 0) {
      return { label: `${running.length} Running`, variant: "warning" as const, icon: Clock };
    }
    if (hasSuccess) {
      return { label: "100% Healthy", variant: "active" as const, icon: CheckCircle2 };
    }
    return { label: "Ready", variant: "total" as const, icon: Database };
  }, [statusData?.sources]);
```

Render the 4 StatCards:
```tsx
      {/* KPI STAT CARDS */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="SOURCE CONNECTIONS"
          value={loading ? "..." : `${connectionGroups.length} ${connectionGroups.length === 1 ? "Connection" : "Connections"}`}
          icon={Database}
        />
        <StatCard
          title="INGESTION TABLES"
          value={loading ? "..." : `${statusData?.sources.length || 0} ${statusData?.sources.length === 1 ? "Table" : "Tables"}`}
          icon={Layers}
        />
        <StatCard
          title="SYNC HEALTH"
          value={loading ? "..." : syncHealth.label}
          icon={syncHealth.icon}
          variant={syncHealth.variant}
        />
        <StatCard
          title="LANDING STAGING"
          value={loading ? "..." : `${landingFiles.length} ${landingFiles.length === 1 ? "File" : "Files"}`}
          icon={FileSpreadsheet}
          variant={landingFiles.length > 0 ? "warning" : "total"}
        />
      </div>
```

- [ ] **Step 2: Build frontend to verify zero TypeScript errors**

Run: `npm --prefix frontend run build`
Expected: Build succeeds with exit code 0.

- [ ] **Step 3: Commit frontend changes**

```bash
git add frontend/src/app/dlt/page.tsx
git commit -m "feat(frontend): revamp Ingestion Hub top KPI summary cards"
```

---

### Task 3: Visual E2E Browser Testing & Evidence Capture

**Files:**
- Create/Execute test script with Playwright or browser agent.
- Capture screenshot at `/dlt`.

- [ ] **Step 1: Run browser automation to navigate to `http://localhost:3000/dlt`**
- [ ] **Step 2: Verify all 4 StatCards render correctly with labels: `SOURCE CONNECTIONS`, `INGESTION TABLES`, `SYNC HEALTH`, `LANDING STAGING`**
- [ ] **Step 3: Capture screenshot and save as visual artifact in report**
- [ ] **Step 4: Commit test artifacts if any**
