# DLT Studio Performance & Control-Plane Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Make /dlt efficient and production-safe while preserving its UI: replace per-DAG polling with an aggregate activity model, enforce server run policy, require review before source deletion, and use the metadata-only AI Gateway.

**Architecture:** A backend activity read model owns trusted run attribution, bounded response shaping, and execution policy. React Query consumes it through a single ingestion hook; the page only composes the UI. Delete uses the existing Plan/Apply engine with an intervening diff review. DLT AI adapters call the central gateway only.

**Tech Stack:** FastAPI, Pydantic, Airflow client, React 19, Next.js 16, TanStack Query, TypeScript, Vitest, pytest, Playwright.

**Spec:** docs/superpowers/specs/2026-09-09-dlt-performance-control-plane-design.md

## Global Constraints

- Retain the established DLT sidebar, lineage, source header, tabs, and modal UI. No WebSockets or page redesign.
- The browser must not poll one Airflow endpoint per ingestion DAG.
- Activity response contains bounded runtime metadata only: no credentials, raw rows, full log bodies, or arbitrary DAG configuration.
- Every source mutation is plan → review → apply; code may never auto-apply a delete plan.
- Server policy is authoritative for Run. Client countdown is visual only.
- AI only uses /api/ai/gateway/*. Provider input cannot contain raw rows, file paths, or unredacted credentials/logs.
- Preserve unrelated working-tree changes, keep pinned versions, commit each task locally, never push.
- Any frontend change requires build, real browser interaction, and screenshot evidence.

---

## File Structure

| File | Responsibility |
|---|---|
| backend/platform/app/ingestion_activity.py | Activity DTOs, trusted run attribution, bounded aggregation, execution policy. |
| backend/platform/app/api.py | Activity endpoint and policy enforcement before Airflow trigger. |
| backend/platform/tests/test_ingestion_activity.py | Attribution, limits, no-leak and policy tests. |
| frontend/src/features/ingestion/api/ingestionActivityApi.ts | Typed aggregate activity client. |
| frontend/src/features/ingestion/model/sourcePresentation.ts | Connection display formatting and pure activity mapping. |
| frontend/src/features/ingestion/hooks/useIngestionActivity.ts | One visibility-aware React Query activity hook. |
| frontend/src/features/ingestion/components/SourceDeletePlanReviewDialog.tsx | Delete-plan zipper diff and explicit apply. |
| frontend/src/features/ingestion/api/aiGatewayApi.ts | Typed metadata-only DLT AI adapters. |
| frontend/src/app/dlt/page.tsx | Page composition migration and lazy selected-source queries. |
| frontend/e2e/dlt-control-plane.spec.ts | Network, safety, review-flow and visual proof. |

## Task 1: Backend aggregate activity read model

**Files:**

- Create: backend/platform/app/ingestion_activity.py
- Modify: backend/platform/app/api.py
- Create: backend/platform/tests/test_ingestion_activity.py

**Interfaces:**

- Consumes: get_ingestion_runtime_status() and airflow_client.list_recent_dag_runs(limit).
- Produces: build_ingestion_activity(selected_source, recent_limit) and GET /api/ingestion/activity.

- [ ] **Step 1: Write failing tests**

~~~python
def test_activity_attributes_only_trusted_ingestion_runs(monkeypatch):
    monkeypatch.setattr(activity, "get_ingestion_runtime_status", lambda: {"sources": [source("orders", "retail_orders")]})
    monkeypatch.setattr(activity, "list_recent_dag_runs", lambda limit: [
        run("retail_orders", "batch-1"),
        run("adhoc_ingest", "adhoc-1", {"source": "orders"}),
        run("unrelated_dag", "ignore-1"),
        run("adhoc_ingest", "unknown-1", {"source": "unknown"}),
    ])

    payload = activity.build_ingestion_activity("orders", 50).model_dump()

    assert [item["dag_run_id"] for item in payload["recent_runs"]] == ["batch-1", "adhoc-1"]
    assert [item["dag_run_id"] for item in payload["selected_source_runs"]] == ["batch-1", "adhoc-1"]


def test_activity_enforces_bounds_and_has_no_sensitive_fields(monkeypatch):
    monkeypatch.setattr(activity, "get_ingestion_runtime_status", lambda: {"sources": [source("orders", "retail_orders")]})
    monkeypatch.setattr(activity, "list_recent_dag_runs", lambda limit: [run("retail_orders", str(i)) for i in range(100)])

    payload = activity.build_ingestion_activity("orders", 999).model_dump()

    assert len(payload["recent_runs"]) == 50
    assert len(payload["source_status_history"]["orders"]) == 8
    assert "password" not in str(payload).lower()
    assert "log_text" not in str(payload).lower()
~~~

- [ ] **Step 2: Run test to verify it fails**

Run: cd backend/platform && pytest tests/test_ingestion_activity.py -q

Expected: FAIL because the activity module and endpoint are absent.

- [ ] **Step 3: Implement normalized activity contract**

~~~python
MAX_RECENT_RUNS = 50
MAX_SOURCE_HISTORY = 8

class ActivityRun(BaseModel):
    dag_id: str
    dag_run_id: str
    source_name: str
    state: str
    started_at: str | None = None
    duration_seconds: float | None = None

def resolve_run_source(run: dict[str, Any], sources_by_name: dict[str, dict[str, Any]]) -> str | None:
    if run.get("dag_id") == "adhoc_ingest":
        name = str((run.get("conf") or {}).get("source") or "")
        return name if name in sources_by_name else None
    return next((name for name, source in sources_by_name.items() if run.get("dag_id") == source.get("dag_id")), None)
~~~

Call list_recent_dag_runs(50) once, normalize/sort once, exclude unresolved runs, and derive recent runs, per-source history, and selected-source runs from this normalized list. Clamp recent_limit to 1 through 50 and provide server-generated connection display names.

Add endpoint:

~~~python
@router.get("/ingestion/activity")
def ingestion_activity(selected_source: str | None = None, recent_limit: int = 50):
    return build_ingestion_activity(selected_source, recent_limit).model_dump()
~~~

- [ ] **Step 4: Run focused tests**

Run: cd backend/platform && pytest tests/test_ingestion_activity.py -q

Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add backend/platform/app/ingestion_activity.py backend/platform/app/api.py backend/platform/tests/test_ingestion_activity.py
git commit -m "feat(ingestion): add bounded activity read model"
~~~

## Task 2: Server-owned execution policy

**Files:**

- Modify: backend/platform/app/ingestion_activity.py
- Modify: backend/platform/app/api.py
- Modify: backend/platform/tests/test_ingestion_activity.py

**Interfaces:**

- Consumes: Task 1 activity response.
- Produces: get_execution_policy(source_name) and HTTP 429 responses containing retry_after_seconds.

- [ ] **Step 1: Write failing policy tests**

~~~python
def test_execution_policy_blocks_queued_source(monkeypatch):
    monkeypatch.setattr(activity, "build_ingestion_activity", lambda *args: response_with_run("orders", "queued"))

    policy = activity.get_execution_policy("orders")

    assert policy.can_run is False
    assert policy.retry_after_seconds == 15
    assert policy.reason == "A run for this source is already queued or running."


def test_run_endpoint_does_not_trigger_when_policy_denies(monkeypatch, client):
    monkeypatch.setattr(api_module, "get_execution_policy", lambda name: ExecutionPolicy(False, 15, "A run for this source is already queued or running."))
    monkeypatch.setattr("app.airflow_client.trigger_dag_run", lambda *args, **kwargs: pytest.fail("trigger must not run"))

    response = client.post("/api/sources/orders/run", json={"test": False, "with_dbt": False})

    assert response.status_code == 429
    assert response.json()["detail"]["retry_after_seconds"] == 15
~~~

- [ ] **Step 2: Run test to verify it fails**

Run: cd backend/platform && pytest tests/test_ingestion_activity.py -q -k "policy or trigger"

Expected: FAIL because policy is absent.

- [ ] **Step 3: Implement policy before Airflow trigger**

~~~python
class ExecutionPolicy(BaseModel):
    can_run: bool
    retry_after_seconds: int
    reason: str | None = None

def get_execution_policy(source_name: str) -> ExecutionPolicy:
    response = build_ingestion_activity(source_name, 50)
    active = next((run for run in response.selected_source_runs if run.state.lower() in {"queued", "running"}), None)
    if active:
        return ExecutionPolicy(False, 15, "A run for this source is already queued or running.")
    return ExecutionPolicy(True, 0, None)
~~~

At the start of run_source(), call policy and raise HTTPException with status 429 and detail containing message and retry_after_seconds before Airflow can be triggered.

- [ ] **Step 4: Run focused tests**

Run: cd backend/platform && pytest tests/test_ingestion_activity.py -q -k "policy or trigger"

Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add backend/platform/app/ingestion_activity.py backend/platform/app/api.py backend/platform/tests/test_ingestion_activity.py
git commit -m "feat(ingestion): enforce source run policy server-side"
~~~

## Task 3: Typed frontend activity hook and presentation model

**Files:**

- Create: frontend/src/features/ingestion/api/ingestionActivityApi.ts
- Create: frontend/src/features/ingestion/model/sourcePresentation.ts
- Create: frontend/src/features/ingestion/hooks/useIngestionActivity.ts
- Create: frontend/tests/ingestion/sourcePresentation.test.ts
- Create: frontend/tests/ingestion/useIngestionActivity.test.tsx

**Interfaces:**

- Consumes: Task 1 HTTP response and current SourceRuntimeStatus, DagRunRecord, StatusRunItem.
- Produces: getIngestionActivity(), formatConnectionName(), toIngestionActivityView(), useIngestionActivity().

- [ ] **Step 1: Write failing pure-model tests**

~~~ts
it("uses one connection display name everywhere", () => {
  expect(formatConnectionName({ name: "mysql_analytics", display_name: "MYSQL_ANALYTICS" })).toBe("MYSQL_ANALYTICS");
});

it("maps only server-attributed run collections", () => {
  const view = toIngestionActivityView(activityFixture("mysql_orders"));
  expect(view.selectedSourceRuns.map((run) => run.dag_run_id)).toEqual(["run-2", "run-1"]);
  expect(view.sourceStatusHistory.mysql_orders).toHaveLength(2);
});
~~~

- [ ] **Step 2: Run test to verify it fails**

Run: cd frontend && npx vitest run tests/ingestion/sourcePresentation.test.ts

Expected: FAIL because the presentation module is absent.

- [ ] **Step 3: Implement typed API and pure mapper**

~~~ts
export type ExecutionPolicy = {
  can_run: boolean;
  retry_after_seconds: number;
  reason: string | null;
};

export type IngestionActivityResponse = {
  sources: SourceRuntimeStatus[];
  recent_runs: DagRunRecord[];
  source_status_history: Record<string, StatusRunItem[]>;
  selected_source_runs: DagRunRecord[];
  execution_policy: ExecutionPolicy;
  generated_at: string;
};
~~~

The API function builds the activity URL with URLSearchParams. sourcePresentation may group sources and format labels, but cannot inspect DagRunRecord.conf, sort raw runs, or infer source ownership.

- [ ] **Step 4: Implement one visibility-aware query hook**

~~~ts
export function useIngestionActivity(selectedSourceName: string | null) {
  return useQuery({
    queryKey: ["ingestion", "activity", selectedSourceName],
    queryFn: ({ signal }) => getIngestionActivity(selectedSourceName, signal),
    staleTime: 10_000,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  });
}
~~~

Mock getIngestionActivity in the hook test and assert one endpoint call per refresh cycle; assert apiGetDagRuns is never imported or called.

- [ ] **Step 5: Run frontend tests**

Run: cd frontend && npx vitest run tests/ingestion/sourcePresentation.test.ts tests/ingestion/useIngestionActivity.test.tsx

Expected: PASS.

- [ ] **Step 6: Commit**

~~~bash
git add frontend/src/features/ingestion/api/ingestionActivityApi.ts frontend/src/features/ingestion/model/sourcePresentation.ts frontend/src/features/ingestion/hooks/useIngestionActivity.ts frontend/tests/ingestion/sourcePresentation.test.ts frontend/tests/ingestion/useIngestionActivity.test.tsx
git commit -m "feat(ingestion): add shared activity view model"
~~~

## Task 4: Migrate DLT composition and defer expensive reads

**Files:**

- Modify: frontend/src/app/dlt/page.tsx
- Modify: frontend/src/components/dlt/IngestionHeader.tsx
- Modify: frontend/src/components/dlt/IngestionTabs.tsx
- Create: frontend/tests/ingestion/dltStudioQueries.test.tsx

**Interfaces:**

- Consumes: Task 3 hook/view model and ExecutionPolicy.
- Produces: one activity query; lineage and YAML queries gated by visible UI state.

- [ ] **Step 1: Write failing query-behavior tests**

~~~ts
it("does not request lineage while hidden", async () => {
  render(<IngestionStudioInner />);
  await waitFor(() => expect(getIngestionActivity).toHaveBeenCalledTimes(1));
  expect(apiGet).not.toHaveBeenCalledWith("/api/workspace/lineage", expect.anything());
});

it("loads source YAML only after Source YAML opens", async () => {
  renderSelectedSource("mysql_orders");
  expect(apiGetWorkspaceFile).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("tab", { name: "Source YAML" }));
  await waitFor(() => expect(apiGetWorkspaceFile).toHaveBeenCalled());
});
~~~

- [ ] **Step 2: Run test to verify it fails**

Run: cd frontend && npx vitest run tests/ingestion/dltStudioQueries.test.tsx

Expected: FAIL because page eagerly fetches lineage/YAML and polls per-DAG runs.

- [ ] **Step 3: Replace duplicate activity calculations**

Remove recentRunsData, adhocRunsData, allDagRunsByDagId, uniqueIngestionDagIds, sourceExecutionRuns, databaseIngestionRuns, and sourceRunsMap from page.tsx. Use useIngestionActivity(selectedSource?.name ?? null) for sidebar, selected execution runs, refresh and server policy.

- [ ] **Step 4: Gate query loading and optimize lineage traversal**

Use enabled Boolean(selectedSource && showLineage) for lineage and enabled Boolean(selectedSource && activeTab === "yaml") for original/compiled YAML. Build a Map of outgoing lineage edges once per payload, then traverse adjacency lists rather than filter the full edge list inside the queue loop. Preserve graph layout and controls.

Use formatConnectionName() in header and contract. Keep header resource links; contract retains write mode, key, cursor, and column count.

- [ ] **Step 5: Add reliable empty/error states**

Activity query error renders retry, not “Select a source.” A successful activity response without the URL-selected source renders “Source no longer exists” with a return-to-catalog action; do not silently erase the URL.

- [ ] **Step 6: Verify and commit**

Run: cd frontend && npx vitest run tests/ingestion/dltStudioQueries.test.tsx tests/ingestion/sourcePresentation.test.ts && npm run typecheck && npx eslint src/app/dlt/page.tsx src/components/dlt/IngestionHeader.tsx src/components/dlt/IngestionTabs.tsx

Expected: tests/typecheck pass, ESLint zero errors.

~~~bash
git add frontend/src/app/dlt/page.tsx frontend/src/components/dlt/IngestionHeader.tsx frontend/src/components/dlt/IngestionTabs.tsx frontend/tests/ingestion/dltStudioQueries.test.tsx
git commit -m "refactor(ingestion): use aggregate activity in dlt studio"
~~~

## Task 5: Review delete plan before apply

**Files:**

- Create: frontend/src/features/ingestion/components/SourceDeletePlanReviewDialog.tsx
- Modify: frontend/src/app/dlt/page.tsx
- Create: frontend/tests/ingestion/SourceDeletePlanReviewDialog.test.tsx

**Interfaces:**

- Consumes: PlanResult, apiDeleteSourcePlan(name), apiApply(planId, force).
- Produces: SourceDeletePlanReviewDialog with plan, onApply, onClose.

- [ ] **Step 1: Write failing dialog test**

~~~tsx
it("does not apply a delete plan before explicit approval", async () => {
  const onApply = vi.fn();
  render(<SourceDeletePlanReviewDialog plan={deletePlan} onApply={onApply} onClose={vi.fn()} />);

  expect(screen.getByText("Review deletion changes")).toBeVisible();
  expect(onApply).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole("button", { name: "Apply deletion" }));
  expect(onApply).toHaveBeenCalledWith(false);
});
~~~

- [ ] **Step 2: Run test to verify it fails**

Run: cd frontend && npx vitest run tests/ingestion/SourceDeletePlanReviewDialog.test.tsx

Expected: FAIL because deletion auto-applies.

- [ ] **Step 3: Implement review and page wiring**

The dialog renders PlanResult warnings, summary, and details rows. Primary action is disabled without an error-free plan, then opens ConfirmDangerDialog titled “Apply source deletion?”. Page state changes from forceDeletePlanId to deletePlan. handleConfirmDelete only creates/stores plan. handleApplyDelete(force) is the sole apiApply caller. A 423 opens a separate force confirmation with lock consequence.

- [ ] **Step 4: Verify and commit**

Run: cd frontend && npx vitest run tests/ingestion/SourceDeletePlanReviewDialog.test.tsx && npm run typecheck

Expected: PASS.

~~~bash
git add frontend/src/features/ingestion/components/SourceDeletePlanReviewDialog.tsx frontend/src/app/dlt/page.tsx frontend/tests/ingestion/SourceDeletePlanReviewDialog.test.tsx
git commit -m "fix(ingestion): require review before source deletion"
~~~

## Task 6: Migrate DLT AI adapters to metadata-only gateway

**Files:**

- Create: frontend/src/features/ingestion/api/aiGatewayApi.ts
- Modify: frontend/src/components/RunSummaryInline.tsx
- Modify: frontend/src/components/dlt/LogDiagnosticianBox.tsx
- Modify: frontend/src/components/dlt/SmartProfileCard.tsx
- Modify: frontend/src/components/dlt/FileIngestionTabs.tsx
- Modify: backend/platform/app/ai/gateway_router.py
- Modify: backend/platform/app/ai/profiler.py
- Create: backend/platform/tests/test_ai_gateway_ingestion.py
- Create: frontend/tests/ingestion/aiGatewayApi.test.ts

**Interfaces:**

- Consumes: AIPlatformResponse, MetadataProfileSummary, RedactionFilter.
- Produces: diagnoseIngestionFailure(), profileIngestionMetadata(), user-triggered diagnosis, metadata-only profiling.

- [ ] **Step 1: Write failing backend safety tests**

~~~python
def test_gateway_bounds_and_redacts_diagnosis(monkeypatch, client):
    captured = {}
    monkeypatch.setattr(gateway, "call_provider", lambda prompt: captured.setdefault("prompt", prompt) or "ok")

    response = client.post("/api/ai/gateway/diagnose", json={
        "domain": "ingestion", "entity_id": "mysql_orders",
        "log_text": "postgres://user:secret@db:5432/dwh\\n" + "x" * 5000,
    })

    assert response.status_code == 200
    assert "secret" not in captured["prompt"]
    assert len(captured["prompt"]) <= 2400
    assert response.json()["data_access"]["raw_rows_read"] is False


def test_profile_rejects_raw_rows_and_file_path(client):
    response = client.post("/api/ai/gateway/profile-stats", json={
        "schema_name": "raw", "table_name": "orders", "total_rows": 10,
        "column_stats": [{"name": "order_id", "distinct_count": 10}],
        "sample_rows": [{"order_id": "secret"}], "file_path": "/tmp/orders.csv",
    })
    assert response.status_code == 422
~~~

- [ ] **Step 2: Run tests to verify they fail**

Run: cd backend/platform && pytest tests/test_ai_gateway_ingestion.py -q

Expected: FAIL because request models accept unknown fields and diagnosis is unbounded.

- [ ] **Step 3: Harden gateway and profiler**

Use ConfigDict(extra="forbid") on gateway profile and diagnose request models. Set diagnosis log text maximum to 2000; sanitize then retain only final 2000 characters before provider invocation. Remove sample_values inspection from PlatformDataProfiler; it uses field names, types, aggregate counts and trusted PII flags only.

- [ ] **Step 4: Implement adapters and UI behavior**

~~~ts
export const diagnoseIngestionFailure = (entityId: string, logText: string) =>
  apiPost<AIPlatformResponse>("/api/ai/gateway/diagnose", {
    domain: "ingestion",
    entity_id: entityId,
    log_text: logText.slice(-2000),
  });
~~~

LogDiagnosticianBox renders evidence, assumptions, limitations and confidence. Remove its useEffect auto-call; diagnosis starts only after “Diagnose failure.” SmartProfileCard accepts schemaName, tableName, totalRows and columnStats only; remove filePath and sampleRows. FileIngestionTabs passes metadata statistics only.

- [ ] **Step 5: Write/run frontend adapter test**

~~~ts
it("never sends raw samples or file paths", async () => {
  await profileIngestionMetadata({ schemaName: "raw", tableName: "orders", totalRows: 10, columnStats: [{ name: "order_id", distinct_count: 10 }] });
  expect(apiPost).toHaveBeenCalledWith("/api/ai/gateway/profile-stats", expect.not.objectContaining({
    file_path: expect.anything(), sample_rows: expect.anything(),
  }));
});
~~~

Run: cd frontend && npx vitest run tests/ingestion/aiGatewayApi.test.ts && cd ../backend/platform && pytest tests/test_ai_gateway_ingestion.py -q

Expected: PASS.

- [ ] **Step 6: Commit**

~~~bash
git add frontend/src/features/ingestion/api/aiGatewayApi.ts frontend/src/components/RunSummaryInline.tsx frontend/src/components/dlt/LogDiagnosticianBox.tsx frontend/src/components/dlt/SmartProfileCard.tsx frontend/src/components/dlt/FileIngestionTabs.tsx frontend/tests/ingestion/aiGatewayApi.test.ts backend/platform/app/ai/gateway_router.py backend/platform/app/ai/profiler.py backend/platform/tests/test_ai_gateway_ingestion.py
git commit -m "refactor(ai): route ingestion assistance through gateway"
~~~

## Task 7: Full verification and browser evidence

**Files:**

- Create: frontend/e2e/dlt-control-plane.spec.ts

**Interfaces:**

- Consumes: Tasks 1 through 6.
- Produces: browser proof of aggregate polling, delete review, server policy, and metadata-only AI.

- [ ] **Step 1: Write failing E2E coverage**

~~~ts
test("does not fan out DAG-run requests from DLT", async ({ page }) => {
  const dagRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/dags\/[^/]+\/runs/.test(new URL(request.url()).pathname)) dagRequests.push(request.url());
  });

  await page.goto("/dlt?source=mysql_orders&tab=overview");
  await expect(page.getByRole("heading", { name: "mysql_orders" })).toBeVisible();
  await page.waitForTimeout(16_000);

  expect(dagRequests).toEqual([]);
});
~~~

- [ ] **Step 2: Add remaining scenarios**

Add delete-plan review test: Delete → Delete source → dialog “Review deletion changes” → button “Apply deletion” visible. Add a 429 fixture case asserting Live Run disabled with server reason. Add failed-run diagnosis case asserting evidence and “zero raw table data accessed”; inspect request JSON and assert absent sample_rows and file_path. Save dlt-aggregate-activity.png, dlt-delete-plan-review.png, dlt-run-policy.png, dlt-ai-diagnosis.png.

- [ ] **Step 3: Run E2E to verify behavior**

Run: cd frontend && npx playwright test e2e/dlt-control-plane.spec.ts --reporter=line

Expected: PASS after Tasks 1 through 6; each scenario saves its screenshot.

- [ ] **Step 4: Run complete verification**

~~~bash
cd backend/platform && pytest tests/test_ingestion_activity.py tests/test_ai_gateway_ingestion.py -q
cd frontend && npm run typecheck && npx vitest run tests/ingestion && npm run build
WORKSPACE_E2E_WEB_URL=http://127.0.0.1:3110 npx playwright test e2e/dlt-control-plane.spec.ts --reporter=line
git diff --check
~~~

Expected: all pass; screenshots show unchanged layout, no clipped controls, and no raw data in AI output.

- [ ] **Step 5: Commit**

~~~bash
git add frontend/e2e/dlt-control-plane.spec.ts
git commit -m "test(ingestion): verify control-plane performance flows"
~~~

## Plan Self-Review

- Spec coverage: Tasks 1–2 implement activity and authoritative policy; 3–4 remove duplicated polling and eager reads; 5 restores review-before-apply; 6 migrates AI to gateway; 7 verifies performance, safety, browser behavior and screenshots.
- Placeholder scan: no TBD/TODO or unspecified validation work remains.
- Type consistency: ExecutionPolicy serializes snake_case in IngestionActivityResponse, and Task 3 is the only frontend mapping boundary. AI adapters use AIPlatformResponse and MetadataProfileSummary consistently.
