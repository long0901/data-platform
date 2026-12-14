# DLT Studio Performance & Control-Plane Design

## Goal

Make `/dlt` production-ready without redesigning its established UI. The studio must load and refresh ingestion state efficiently, present one consistent view of execution activity, preserve the declarative Plan → Review → Apply control plane for mutations, and use the platform AI Gateway without sending raw data or unredacted logs to an AI provider.

## Scope

This design changes the data orchestration behind the existing Database Sources studio. The sidebar, lineage, source header, tabs, and modal interaction pattern remain familiar to current users.

The work includes:

- a server-owned, aggregate ingestion activity read model;
- one frontend hook/view model replacing duplicated DAG-run assembly and polling;
- deferred loading for source-scoped expensive data;
- review-before-apply deletion and server-enforced execution throttling;
- shared source presentation formatting;
- migration of DLT AI entry points to the metadata-only AI Gateway.

The work does not introduce WebSockets, a new DLT page layout, a generic agent chat UI, or a new provider framework.

## Production Constraints

- The frontend must never fan out one request per ingestion DAG on a fixed interval.
- The activity API may return only data needed to render DLT: source identifiers, execution state, timestamps, durations, and bounded diagnostic summaries. It must not return raw table rows or source credentials.
- Every source mutation follows `plan → user review → apply`; the frontend must never call `apiApply` immediately after creating a delete plan.
- Server-side execution throttling is authoritative. Browser countdowns are display-only.
- AI receives metadata-only context. No `file_path`, raw sample rows, arbitrary catalog lookup request, or unredacted execution log may be sent to an LLM/provider.
- The existing UI remains desktop and mobile responsive, keyboard accessible, and visually consistent with the established light control-plane design.
- Existing unrelated working-tree changes are preserved.

## Current Problems

`frontend/src/app/dlt/page.tsx` independently polls status, recent runs, ad-hoc runs, and every ingestion DAG. It then calculates `sourceExecutionRuns`, `databaseIngestionRuns`, and `sourceRunsMap` from overlapping data. A real selected-source browser session made 23 API requests in 16.5 seconds; each of four pipeline DAG endpoints was requested three times.

The page also eagerly loads full lineage, original source YAML, and compiled source data. Lineage is fetched when hidden, and the source subgraph traversal repeatedly filters graph edges.

Deletion creates a declarative plan but applies it without user review. The ten-second run cooldown exists only in browser state.

The legacy DLT AI components call `/api/ai/ingestion/*` and pass raw samples, paths, or log text. The mounted platform path is `/api/ai/gateway/*`, which already provides a context broker, redaction boundary, evidence contract, and metadata profiler. DLT must become an adapter to that gateway rather than maintaining a second AI path.

## Architecture

```text
DLT Studio
  ├─ useIngestionStudioNavigation      URL-selected source/tab/run
  ├─ useIngestionActivity              one bounded activity query + refresh
  ├─ useSourceDetails                  selected-source detail, lazy per tab
  └─ useSourceActions                  run state and review-before-apply actions
                 │
                 ▼
GET /api/ingestion/activity
  ├─ sources summary
  ├─ recent ingestion runs (bounded)
  ├─ runs by source (max 8 status items/source)
  ├─ selected source execution runs (bounded)
  └─ execution policy / retry-after metadata
```

The activity endpoint is a read model. It owns server-side filtering and joins between source registry, batch DAG runs, and `adhoc_ingest` runs. It returns a stable presentation contract so the frontend does not infer source ownership from arbitrary DAG `conf` objects.

Source detail remains a separate query. Full lineage, original YAML, and compiled YAML are fetched only when their corresponding UI is visible. For lineage, the backend may return a source-scoped subgraph, or the frontend builds a memoized adjacency index once per full graph; the selected source must never trigger repeated edge scans.

## Activity API Contract

`GET /api/ingestion/activity?selected_source=<name>&recent_limit=50`

Response:

```json
{
  "sources": [{ "name": "mysql_orders", "connection": { "name": "mysql_analytics", "display_name": "MYSQL_ANALYTICS" }, "task_state": "success" }],
  "recent_runs": [{ "dag_id": "retail_ingest_oms_15m", "dag_run_id": "scheduled__...", "source_name": "mysql_orders", "state": "success", "started_at": "...", "duration_seconds": 43 }],
  "source_status_history": {
    "mysql_orders": [{ "dag_run_id": "scheduled__...", "state": "success", "started_at": "...", "duration_seconds": 43 }]
  },
  "selected_source_runs": [],
  "execution_policy": {
    "can_run": true,
    "retry_after_seconds": 0,
    "reason": null
  },
  "generated_at": "..."
}
```

Limits are hard capped server-side: `recent_runs ≤ 50`, `source_status_history[source] ≤ 8`, and `selected_source_runs ≤ 50`. The response excludes DAG configuration, source credentials, raw error logs, and data rows.

The endpoint must return only ingestion-owned runs. It resolves `adhoc_ingest` ownership server-side from trusted run metadata; unknown runs are excluded rather than assigned to an arbitrary selected source.

## Frontend Boundaries

### `useIngestionActivity`

Consumes the activity endpoint and exposes:

```ts
type IngestionActivityView = {
  connectionGroups: ConnectionGroup[];
  recentRuns: DagRunRecord[];
  sourceStatusHistory: Record<string, StatusRunItem[]>;
  selectedSourceRuns: DagRunRecord[];
  executionPolicy: { canRun: boolean; retryAfterSeconds: number; reason: string | null };
  refresh(): Promise<unknown>;
};
```

It has one React Query key based on `selectedSourceName`, uses a 15-second active-tab interval, explicit `staleTime`, and does not refetch in a hidden browser tab. It replaces all client-side run joins, deduplication, and sorting in `page.tsx`.

### `useSourceDetails`

Source detail is fetched as soon as a source is selected. Original YAML fetches only for the YAML tab. Compiled YAML fetches only for the YAML tab when the UI needs compiled content. Lineage fetches only when the lineage panel is visible. Data preview remains lazy on the Data Preview tab and retains its existing user authorization boundary.

### `sourcePresentation`

One presentation model defines connection display names and source labels. Header and Ingestion Contract both consume it, preventing `MYSQL_ANALYTICS` and `mysql_analytics` from rendering as competing identities. The header keeps resource links; the contract keeps write mode, primary key, incremental cursor, and column count. This removes semantic repetition without changing the page layout.

## Control-Plane Actions

### Run

The run endpoint enforces cooldown/queue policy and returns `retry_after_seconds` on denial. The confirmation modal remains the user confirmation boundary. The UI reads `execution_policy` for disabled state and copy; local counters do not determine permission.

### Delete

Deletion has two explicit phases:

```text
Delete source
  → POST delete-plan
  → Plan review dialog with zipper diff
  → user selects Apply
  → POST apply
```

Force apply, if retained for an active-run conflict, is shown only in the review dialog with its reason and consequence. No code path automatically applies a plan created for deletion.

## AI Gateway Integration

DLT components use `/api/ai/gateway/*` only. They do not call `/api/ai/ingestion/*`.

### Log diagnosis

The execution UI submits a bounded diagnostic event to the gateway. Server code applies the redaction filter before provider invocation. The agent receives error category, redacted log excerpt, source metadata, run state, and declared ingestion contract—never a raw log stream or credential-bearing connection string.

The response renders:

- concise explanation;
- evidence references;
- confidence and assumptions;
- limitations stating that no row-level data was accessed;
- proposed actions as reviewable suggestions only.

Diagnosis may be user-triggered after a failure; it must not silently call an external provider on every failed run.

### Profiling

For file ingestion, the platform profiler derives deterministic metadata statistics before the gateway call. The gateway receives column names, types, null/distinct ratios, candidate-key flags, date/cursor signals, and PII classifications. It never receives sample values, `file_path`, or raw rows. Applying a suggestion changes only local form state; persisting a source remains the existing declarative plan/apply flow.

## Error Handling

- Activity query error is distinct from an empty source catalog and has an in-place retry action.
- A missing selected source displays an explicit “source no longer exists” state and removes the stale URL selection only after user acknowledgement or next navigation.
- API responses expose safe action errors. Retry timing and lock reasons are user-facing; internal Airflow topology and credentials are not.
- AI provider failure returns a degraded, clearly labelled response rather than a silent mock success.

## Verification

### Backend

- Activity endpoint correctly attributes batch and ad-hoc runs to sources, excludes unknown ownership, and respects all limits.
- Activity response contains no credential, raw log, sample row, or table data fields.
- Run throttling cannot be bypassed by a second request/client.
- Delete-plan response cannot result in apply without an explicit apply request.
- Gateway redacts secrets and accepts metadata profile input only; raw row/file-path fields are rejected.

### Frontend

- Unit tests cover `sourcePresentation` and the activity view model mapping.
- React Query tests verify one activity request cycle replaces per-DAG polling.
- Existing DLT source selection, execution expansion, source detail, YAML, preview, and package flows remain intact.
- Browser test records network calls over one refresh interval and asserts no per-DAG fan-out request occurs.
- Browser test verifies delete shows diff review before apply and that server cooldown disables Run with the returned reason.
- Browser test verifies an AI diagnostic renders evidence/limitations and sends no raw data fields.
- After UI changes, build, browser interaction, and screenshots are mandatory.

## Rollout Order

1. Add and test the activity read model plus server execution policy.
2. Add frontend activity hook/presentation model and migrate DLT without visual restructuring.
3. Defer expensive source queries and optimize lineage traversal.
4. Replace delete auto-apply with review dialog.
5. Migrate DLT AI adapters to the gateway and remove legacy direct-data calls.
6. Run performance, browser, and security verification.
