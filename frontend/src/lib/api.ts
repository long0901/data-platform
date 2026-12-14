import { apiClient, parseApiResponse } from "@/shared/api/client";
export { ApiError } from "@/shared/api/errors";

async function handle<T>(res: Response): Promise<T> {
  return parseApiResponse<T>(res);
}

export async function apiGet<T>(url: string, signal?: AbortSignal): Promise<T> {
  return apiClient.get<T>(url, { signal });
}

export async function apiPost<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return apiClient.post<unknown, T>(url, body, { signal });
}

export async function apiPut<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return apiClient.put<unknown, T>(url, body, { signal });
}

export async function apiPatch<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return apiClient.patch<unknown, T>(url, body, { signal });
}

export async function apiDelete<T>(url: string, signal?: AbortSignal): Promise<T> {
  return apiClient.delete<T>(url, { signal });
}

export async function apiPlan(file: File) {
  const fd = new FormData();
  fd.append("file", file);
  return handle<any>(await fetch("/api/plan", { method: "POST", body: fd }));
}

export async function apiApply(planId: string, force = false) {
  return handle<{
    status: string;
    apply_id?: string;
    errors?: string[];
    warnings?: string[];
    affected_files?: string[];
  }>(
    await fetch("/api/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan_id: planId, force }),
    })
  );
}

export const apiRollback = (id: string) =>
  fetch(`/api/rollback/${id}`, { method: "POST" }).then((r) => handle<any>(r));

export const apiTriggerDagRun = (dagId = "daily_elt", test = false) =>
  fetch("/api/trigger/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dag_id: dagId ?? null, test }),
  }).then((r) => handle<{ message: string; dag_id: string; dag_run_id: string }>(r));

export const apiTriggerTestRun = (dagId = "daily_elt") => apiTriggerDagRun(dagId, false);

export interface PreflightRequest {
  connection: string;
  table: string;
  source_schema?: string | null;
  incremental_key?: string | null;
  primary_key?: string | string[] | null;
}

export const apiTriggerPreflight = (body: PreflightRequest) =>
  fetch("/api/trigger/preflight", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => handle<{ dag_id: string; dag_run_id: string }>(r));

export const apiPauseDag = (dagId: string, isPaused: boolean) =>
  fetch(`/api/dags/${dagId}/pause?is_paused=${isPaused}`, { method: "POST" }).then((r) => handle<any>(r));

export const apiStopDagRun = (dagId: string, runId: string) =>
  fetch(`/api/dags/${encodeURIComponent(dagId)}/runs/${encodeURIComponent(runId)}/stop`, {
    method: "POST",
  }).then((r) => handle<{ dag_id: string; dag_run_id: string; state: string; message: string }>(r));

export const apiDeleteAirflowDag = (dagId: string) =>
  fetch(`/api/dags/${encodeURIComponent(dagId)}`, { method: "DELETE" }).then((r) => handle<any>(r));

export const apiRunLogs = (dagId: string, runId: string, taskId?: string, offset: number = 0) =>
  apiGet<{
    lines: string[];
    next_offset: number;
    state: string;
    task_id?: string;
    tasks?: string[];
    error_summary?: string | null;
    success_summary?: string | null;
  }>(
    `/api/dag-run/${encodeURIComponent(dagId)}/${encodeURIComponent(runId)}/logs?${taskId ? `task_id=${encodeURIComponent(taskId)}&` : ""}offset=${offset}`
  );

export const apiGetDagRunTasks = (dagId: string, runId: string) =>
  apiGet<{ tasks: string[] }>(
    `/api/dags/${encodeURIComponent(dagId)}/runs/${encodeURIComponent(runId)}/tasks`
  );

export const apiListConnections = () =>
  apiGet<{ connections: string[] }>("/api/connections");

export interface LandingFileInfo {
  filename: string;
  path: string;
  size_bytes: number;
  size_formatted: string;
  format: string;
  mtime: string;
  status: "matched" | "pending" | "processed" | string;
  matched_source?: string | null;
  dest_table?: string | null;
}

export async function apiUploadLandingFile(file: File, sourceName?: string) {
  const fd = new FormData();
  fd.append("file", file);
  if (sourceName) {
    fd.append("source", sourceName);
  }
  return handle<{ success: boolean; file: LandingFileInfo }>(
    await fetch("/api/landing/upload", { method: "POST", body: fd })
  );
}

export interface TriggerRunResponse {
  dag_id: string;
  dag_run_id: string;
  state: string;
  triggered_by: string;
  downstream_models: string[];
  skip_dbt: boolean;
}

export const apiTriggerRun = (sourceName: string) =>
  apiPost<TriggerRunResponse>("/api/trigger/run", { source: sourceName });

// --- Chạy độc lập: KHÔNG yêu cầu source/model thuộc pipeline nào ---
//
// Khác apiTriggerTestRun (trigger CẢ DAG với conf.test) ở ba điểm: chạy đúng một source,
// không cần nó được gán vào DAG, và dùng DAG adhoc_ingest có khoá riêng nên không đụng
// max_active_runs=1 của pipeline batch đang chạy.
export interface AdhocRunResponse {
  dag_id: string;
  dag_run_id: string;
  task_id: string;
}

export const apiRunSource = (
  sourceName: string,
  opts: { test?: boolean; with_dbt?: boolean } = {},
) =>
  apiPost<AdhocRunResponse & { test: boolean; with_dbt: boolean }>(
    `/api/sources/${encodeURIComponent(sourceName)}/run`,
    { test: opts.test ?? true, with_dbt: opts.with_dbt ?? false },
  );

// "preview" = dbt show --limit 5: chạy SELECT thật nhưng KHÔNG materialize gì.
// "build" ghi vào schema thật -> phải hỏi xác nhận trước khi gọi.
// "test" chạy riêng dbt test -> kiểm tra chất lượng dữ liệu.
export type ModelRunAction = "preview" | "compile" | "build" | "test" | "run";
export type ModelRunMode = "only" | "all" | "custom";

export interface ModelRunOptions {
  mode?: ModelRunMode;
  selectExpr?: string;
  models?: string[];
}

export const apiRunModel = (
  modelName: string,
  action: ModelRunAction = "preview",
  options?: ModelRunOptions,
) =>
  apiPost<AdhocRunResponse & { action: ModelRunAction; mode?: string; select?: string }>(
    `/api/models/${encodeURIComponent(modelName)}/run`,
    {
      action,
      mode: options?.mode || "only",
      select_expr: options?.selectExpr,
      models: options?.models,
    },
  );

export interface ModelPreviewDataResponse {
  model_name: string;
  layer: string;
  table_type?: string;
  has_data: boolean;
  columns: { name: string; type: string }[];
  rows: Record<string, any>[];
  total_rows: number;
  message?: string | null;
}

export const apiGetModelPreviewData = (modelName: string, limit = 50) =>
  apiGet<ModelPreviewDataResponse>(`/api/workspace/models/${encodeURIComponent(modelName)}/preview-data?limit=${limit}`);

export interface ModelTestItem {
  name: string;
  column: string;
  test_type: string;
  config?: any;
  status: "pass" | "fail" | "warn" | "error" | "configured";
  execution_time?: number;
  message?: string;
}

export interface ModelTestsResponse {
  model_name: string;
  tests: ModelTestItem[];
  summary: {
    total: number;
    passed: number;
    failed: number;
  };
}

export const apiGetModelTests = (modelName: string) =>
  apiGet<ModelTestsResponse>(`/api/workspace/models/${encodeURIComponent(modelName)}/tests`);

export const apiListLandingFiles = () =>
  apiGet<{ files: LandingFileInfo[] }>("/api/landing/files");

export interface FileColumnInfo {
  name: string;
  type: string;
}

export interface InspectUploadResponse {
  success: boolean;
  file: LandingFileInfo;
  format: string;
  columns: FileColumnInfo[];
  sample_rows: Record<string, any>[];
  total_preview_rows: number;
}

export async function apiInspectUploadLandingFile(file: File, sourceName?: string) {
  const fd = new FormData();
  fd.append("file", file);
  if (sourceName) {
    fd.append("source", sourceName);
  }
  return handle<InspectUploadResponse>(
    await fetch("/api/landing/inspect-upload", { method: "POST", body: fd })
  );
}

export const apiGetLandingFilePreview = (filePath: string) =>
  apiGet<InspectUploadResponse>(`/api/landing/preview/${encodeURIComponent(filePath)}`);

export interface FileImportLogItem {
  id: string;
  filename: string;
  file_path?: string;
  format: string;
  size_bytes: number;
  size_formatted: string;
  uploaded_at: string;
  /** Thời điểm thực sự trigger import (chỉ có giá trị với import records) */
  imported_at?: string | null;
  /** "import" = triggered trực tiếp, "upload" = chỉ upload chờ */
  record_type?: "import" | "upload" | string;
  source_name?: string | null;
  dest_table?: string | null;
  write_disposition: "merge" | "append" | "replace" | string;
  primary_key?: string | string[] | null;
  columns_map?: Record<string, string> | null;
  entity_code?: string | null;
  entity_column?: string | null;
  status: "pending" | "running" | "success" | "failed" | string;
  rows_loaded?: number | null;
  last_run_at?: string | null;
}

export const apiGetFileImportLogs = () =>
  apiGet<{ logs: FileImportLogItem[] }>("/api/landing/logs");

export const apiRecordFileImportLog = (payload: Partial<FileImportLogItem>) =>
  apiPost<{ success: boolean; log: FileImportLogItem }>("/api/landing/logs", payload);

export interface DirectFileImportPayload {
  file_path: string;
  dest_table: string;
  write_disposition?: string;
  primary_key?: string | string[] | null;
  columns_map?: Record<string, string> | null;
  entity_code?: string | null;
  entity_column?: string | null;
  with_dbt?: boolean;
  test?: boolean;
}

export const apiDirectFileImport = (payload: DirectFileImportPayload) =>
  apiPost<TriggerRunResponse>("/api/landing/import-direct", payload);

export const apiDeleteLandingFile = (filePath: string) =>
  fetch(`/api/landing/files/${encodeURIComponent(filePath)}`, {
    method: "DELETE",
  }).then((r) => handle<{ success: boolean }>(r));

export interface PlanDiffItem {
  key?: string;
  kind: string;
  name: string;
  action: "INSERT" | "UPDATE" | "NO-CHANGE" | "ORPHAN" | "insert" | "update" | "delete" | "no_change" | string;
  reason?: string;
  diff_text?: string;
}

export interface PlanResult {
  plan_id: string | null;
  errors: string[];
  warnings?: string[];
  summary: {
    insert?: number;
    update?: number;
    delete?: number;
    no_change?: number;
    unchanged?: number;
    orphan?: number;
  };
  details: PlanDiffItem[];
  file_changes?: Array<{
    path: string;
    action: "ADD" | "MODIFY" | "DELETE";
    kind: "dbt_test" | "python_source";
  }>;
  file_summary?: {
    add: number;
    modify: number;
    delete: number;
  };
}

export async function apiCreateSourcePlan(payload: {
  name: string;
  spec: Record<string, unknown>;
}) {
  return handle<PlanResult>(
    await fetch("/api/workspace/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
  );
}

export async function apiDeleteSourcePlan(name: string) {
  return handle<PlanResult>(
    await fetch(`/api/workspace/sources/${encodeURIComponent(name)}`, {
      method: "DELETE",
    })
  );
}

// --- Pipeline Builder (DAG CRUD qua plan/apply flow, giống source CRUD) ---

export interface DagRecord {
  dag_id: string;
  is_paused: boolean;
  timetable_description?: string | null;
  timetable_summary?: string | null;
  next_dagrun_run_after?: string | null;
}

export interface DagDoc {
  name: string;
  spec: Record<string, unknown>;
  path: string;
}

export const apiGetDagDocs = (signal?: AbortSignal) =>
  apiGet<{ dags: DagDoc[] }>("/api/workspace/dags/detail", signal);

export const apiGetModelDocs = (signal?: AbortSignal) =>
  apiGet<{ models: { name: string; layer?: string; spec: Record<string, unknown>; path: string }[] }>(
    "/api/workspace/models", signal);

export async function apiUpsertDagPlan(payload: {
  name: string;
  spec: Record<string, unknown>;
}) {
  return handle<PlanResult>(
    await fetch("/api/workspace/dags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
  );
}

export interface ModelSummaryItem {
  name: string;
  layer: string | null;
  path: string;
  tags: string[];
  materialized: string;
  has_sql: boolean;
}

export interface ModelDetailItem {
  name: string;
  layer: string | null;
  path: string;
  spec: {
    sql?: string;
    sql_file?: string;
    materialized?: string;
    layer?: string;
    tags?: string[];
    tests?: Record<string, string[]>;
    [key: string]: unknown;
  };
}

export const apiGetModels = () =>
  apiGet<{ models: ModelSummaryItem[] }>("/api/workspace/models");

export const apiGetModelDetail = (name: string, signal?: AbortSignal) =>
  apiGet<ModelDetailItem>(`/api/workspace/models/${encodeURIComponent(name)}`, signal);

export const apiGetModelCompiled = (name: string, signal?: AbortSignal) =>
  apiGet<{ name: string; layer: string; compiled_sql: string }>(
    `/api/workspace/models/${encodeURIComponent(name)}/compiled`, signal);

export async function apiUpsertModelPlan(payload: {
  name: string;
  spec: Record<string, unknown>;
}) {
  return handle<PlanResult>(
    await fetch("/api/workspace/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
  );
}

export async function apiDeleteModelPlan(name: string) {
  return handle<PlanResult>(
    await fetch(`/api/workspace/models/${encodeURIComponent(name)}`, {
      method: "DELETE",
    })
  );
}

export interface ModelExecutionMeta {
  model_name: string;
  status: "success" | "error" | "skipped" | null;
  execution_time: number | null;
  generated_at: string | null;
  message: string | null;
  dag_id: string | null;
  run_id: string | null;
}

export const apiGetModelExecutionMeta = (name: string, signal?: AbortSignal) =>
  apiGet<ModelExecutionMeta>(`/api/workspace/models/${encodeURIComponent(name)}/execution-meta`, signal);

export interface SeedSummaryItem {
  name: string;
  schema: string;
  path: string;
  row_count: number;
  columns: string[];
  has_csv: boolean;
}

export interface SeedDetailItem {
  name: string;
  schema: string;
  path: string;
  spec: {
    schema_name?: string;
    csv_content?: string;
    csv_file?: string;
    columns?: Record<string, any>;
    tests?: Record<string, any>;
    [key: string]: unknown;
  };
}

export const apiGetSeeds = () =>
  apiGet<{ seeds: SeedSummaryItem[] }>("/api/workspace/seeds");

export const apiGetSeedDetail = (name: string, signal?: AbortSignal) =>
  apiGet<SeedDetailItem>(`/api/workspace/seeds/${encodeURIComponent(name)}`, signal);

export const apiGetSeedPreviewData = (name: string, limit = 50) =>
  apiGet<{
    columns: string[];
    rows: Record<string, any>[];
    total_rows: number;
    schema: string;
    table: string;
    has_data?: boolean;
    is_raw_csv_preview?: boolean;
  }>(`/api/workspace/seeds/${encodeURIComponent(name)}/preview-data?limit=${limit}`);

export async function apiUpsertSeedPlan(payload: {
  name: string;
  spec: Record<string, unknown>;
}) {
  return handle<PlanResult>(
    await fetch("/api/workspace/seeds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
  );
}

export async function apiDeleteSeedPlan(name: string) {
  return handle<PlanResult>(
    await fetch(`/api/workspace/seeds/${encodeURIComponent(name)}`, {
      method: "DELETE",
    })
  );
}

export const apiRunSeed = (name: string) =>
  apiPost<AdhocRunResponse & { action: string; select: string }>(
    `/api/seeds/${encodeURIComponent(name)}/run`,
    {}
  );

export interface DbtNodeResult {
  node: string;
  resource_type: string;
  status: string;
  execution_time: number;
  message: string;
}

export interface DagRunRecord {
  dag_run_id: string;
  dag_id?: string;
  state: "queued" | "running" | "success" | "failed" | string;
  start_date?: string | null;
  end_date?: string | null;
  logical_date?: string | null;
  duration?: number | null;
  run_type?: string | null;
}

export const apiGetDagRuns = (dagId: string, limit = 5) =>
  apiGet<{ dag_runs: DagRunRecord[] }>(
    `/api/dags/${encodeURIComponent(dagId)}/runs?limit=${limit}`
  );

export const apiGetRecentDagRuns = (limit = 50) =>
  apiGet<{ dag_runs: DagRunRecord[] }>(`/api/runs/recent?limit=${limit}`);

export const apiGetDbtResults = (dagId: string, runId: string, taskId = "dbt_build") =>
  apiGet<{ results: DbtNodeResult[] | null; error: string | null }>(
    `/api/dag-run/${encodeURIComponent(dagId)}/${encodeURIComponent(runId)}/dbt-results?task_id=${encodeURIComponent(taskId)}`);

export async function apiDeleteDagPlan(name: string) {
  return handle<PlanResult>(
    await fetch(`/api/workspace/dags/${encodeURIComponent(name)}`, {
      method: "DELETE",
    })
  );
}

export interface SourceRuntimeStatus {
  name: string;
  dag_id?: string | null;
  source_type: string;
  connection: {
    name: string;
    type: string;
    is_multi_entity: boolean;
    entities?: Array<{ code: string; connection: string }> | null;
  };
  table: string;
  dest_table: string;
  primary_key: string | string[];
  incremental_key?: string | null;
  write_disposition: "merge" | "append" | "replace";
  downstream_models?: string[];
  downstream_selector?: string;
  task_state: "success" | "running" | "failed" | "queued" | "paused" | "not_run" | "unassigned" | "unknown" | "skipped" | "up_for_reschedule" | "upstream_failed" | (string & {});
  task_details?: {
    task_id: string;
    start_date?: string | null;
    end_date?: string | null;
    duration?: number | null;
  } | null;
  dag_run?: {
    dag_run_id?: string | null;
    state?: string | null;
    start_date?: string | null;
    is_paused: boolean;
  } | null;
  last_load?: {
    load_id: string;
    status: number;
    inserted_at?: string | null;
  } | null;
  incremental_cursor?: any;
  raw_table: {
    exists: boolean;
    row_count: number;
  };
  spec: Record<string, any>;
}

export interface IngestionStatusResponse {
  sources: SourceRuntimeStatus[];
  summary: {
    total_sources: number;
    active_sources: number;
    total_rows_raw: number;
    last_run_at?: string | null;
  };
  airflow_connected: boolean;
  airflow_error?: string | null;
}

export const apiGetIngestionStatus = (signal?: AbortSignal) =>
  apiGet<IngestionStatusResponse>("/api/ingestion/status", signal);

export interface CompiledSourceResponse {
  name: string;
  path: string;
  code: string;
}

export const apiGetCompiledSource = (name: string, signal?: AbortSignal) =>
  apiGet<CompiledSourceResponse>(`/api/workspace/sources/${encodeURIComponent(name)}/compiled`, signal);

export interface SourceLoadItem {
  load_id: string;
  schema_name: string;
  status: number;
  status_label: string;
  inserted_at: string | null;
  rows: number;
}

export interface SourceRunItem {
  dag_run_id: string;
  state: string | null;
  start_date: string | null;
  duration: number | null;
  task_state: string;
}

export interface SourceColumnItem {
  name: string;
  data_type: string;
  is_nullable: string;
  is_system: boolean;
}

export interface SourceVersionItem {
  version: number;
  schema_name: string;
  inserted_at: string | null;
}

export interface SourceFileItem {
  _file_name: string;
  rows: number;
}

export interface SourceDetailResponse {
  source: {
    name: string;
    dag_id?: string | null;
    source_type: string;
    connection: {
      name: string;
      type: string;
      is_multi_entity: boolean;
      entities?: Array<{ code: string; connection: string }> | string[] | null;
    };
    table: string;
    dest_table: string;
    primary_key?: string | null;
    incremental_key?: string | null;
    write_disposition: string;
    downstream_models?: string[];
    downstream_selector?: string;
    spec: Record<string, any>;
  };
  kpi: {
    task_state: string;
    last_run_at: string | null;
    total_rows: number;
    last_load_rows: number;
    cursor: string | null;
    table_size: string;
  };
  loads: SourceLoadItem[];
  runs: SourceRunItem[];
  schema: {
    columns: SourceColumnItem[];
    versions: SourceVersionItem[];
  };
  files: SourceFileItem[];
}

export const apiGetSourceDetail = (name: string, signal?: AbortSignal) =>
  apiGet<SourceDetailResponse>(`/api/ingestion/sources/${encodeURIComponent(name)}/detail`, signal);

export interface WorkspaceFileItem {
  path: string;
  name: string;
  size: number;
  extension: string;
  kind: "dag" | "dlt_source" | "dbt_model" | "dbt_seed" | "vector_profile" | "bi_dashboard" | "other";
}

export interface WorkspaceTreeResponse {
  active_apply_id?: string | null;
  files: WorkspaceFileItem[];
  stats: {
    dags: number;
    sources: number;
    models: number;
    seeds: number;
    vectors?: number;
    dashboards?: number;
    other: number;
    total_files: number;
    total_bytes: number;
  };
}

export interface WorkspaceFileDetailResponse {
  path: string;
  content: string;
  size: number;
  extension: string;
}

export const apiGetWorkspaceTree = (signal?: AbortSignal) =>
  apiGet<WorkspaceTreeResponse>("/api/workspace/tree", signal);

export const apiGetWorkspaceFile = (path: string, signal?: AbortSignal) =>
  apiGet<WorkspaceFileDetailResponse>(`/api/workspace/file?path=${encodeURIComponent(path)}`, signal);

export const apiSaveWorkspaceFilePlan = (path: string, content: string) =>
  apiPost<PlanResult>("/api/workspace/file/save-plan", { path, content });

// --- Vector Search & Collections API (pgvector) ---
export interface VectorCollection {
  id: string;
  slug: string;
  display_name: string;
  description: string;
  relation_schema: string;
  relation_name: string;
  embedding_column: string;
  id_column: string;
  content_column: string;
  metadata_columns: string[];
  embedding_provider: string;
  embedding_model: string;
  dimensions: number;
  distance_metric: "cosine" | "l2" | "inner_product";
  index_name?: string | null;
  rls_mode: "inherit_relation" | "metadata_admin_only";
  is_enabled: boolean;
  vector_count?: number;
  last_synced_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface VectorSearchResultItem {
  record_id: string;
  score: number | null; // Cosine similarity 0.0 .. 1.0; not applicable for L2/IP
  distance: number;
  content: string;
  metadata: Record<string, unknown>;
  source_relation: string;
}

export interface VectorSearchResponse {
  collection_slug: string;
  query: string;
  top_k: number;
  embedding_model: string;
  dimensions: number;
  metric: string;
  execution_time_ms: number;
  index_accelerated?: boolean;
  index_warning?: string | null;
  results: VectorSearchResultItem[];
  total_matches: number;
}

export interface VectorSyncRun {
  id: number;
  collection_slug: string;
  status: "running" | "success" | "failed";
  started_at: string;
  finished_at?: string | null;
  scanned_count: number;
  upserted_count: number;
  skipped_count: number;
  failed_count: number;
  error_message?: string | null;
  sync_run_id?: string | null;
}

export const apiListVectorCollections = (signal?: AbortSignal) =>
  apiGet<{ items: VectorCollection[]; total: number }>("/api/vectors/collections", signal);

export const apiGetVectorCollection = (slug: string, signal?: AbortSignal) =>
  apiGet<VectorCollection>(`/api/vectors/collections/${encodeURIComponent(slug)}`, signal);

export const apiSearchVectors = (payload: {
  collection_slug: string;
  query: string;
  top_k?: number;
  user_id?: string;
}) => apiPost<VectorSearchResponse>("/api/vectors/search", payload);

export const apiSearchVectorRelation = (payload: {
  relation_schema: string;
  relation_name: string;
  embedding_column: string;
  id_column: string;
  content_columns: string[];
  query: string;
  top_k?: number;
  distance_metric: "cosine" | "l2" | "inner_product";
}) => apiPost<VectorSearchResponse>("/api/vectors/search-relation", payload);

export const apiGetVectorSyncRuns = (slug: string, limit = 30, signal?: AbortSignal) =>
  apiGet<{ items: VectorSyncRun[]; total: number }>(
    `/api/vectors/collections/${encodeURIComponent(slug)}/sync-runs?limit=${limit}`,
    signal
  );

export const apiTriggerVectorSync = (collection_slug = "schema-metadata") =>
  apiPost<{
    sync_run_id: string;
    status: string;
    scanned: number;
    upserted: number;
    skipped: number;
    failed: number;
    duration_ms: number;
  }>("/api/vectors/sync", { collection_slug });

export interface VectorProfile {
  name: string;
  description?: string | null;
  path: string;
  spec: {
    mode: "inline" | "sidecar";
    relation: string;
    primary_key: string;
    embedding_column: string;
    vector_type?: "vector" | "halfvec";
    content_columns: string[];
    result_columns?: string[];
    provider: string;
    embedding_model: string;
    dimensions: number;
    distance_metric: "cosine" | "l2" | "ip";
    index?: {
      method: "hnsw" | "ivfflat" | "none";
      options?: Record<string, unknown>;
    };
    sync?: {
      strategy: "manual" | "incremental" | "full" | "pending" | "changed";
      content_hash_column?: string;
      batch_size: number;
    };
    access?: {
      rls_mode: string;
    };
  };
}

export interface DiscoveredVectorRelation {
  schema: string;
  table: string;
  relation: string;
  type: string;
  row_count?: number | null;
  description?: string | null;
  columns: Array<{
    name: string;
    data_type: string;
    nullable: boolean;
    is_primary_key: boolean;
    description?: string | null;
  }>;
  vector_columns: Array<{
    name: string;
    data_type: string;
  }>;
  has_vector_column: boolean;
  configured_profile?: string | null;
  is_configured: boolean;
}

export interface VectorProfileWizardPayload {
  name: string;
  description?: string;
  relation: string;
  primary_key: string;
  embedding_column: string;
  content_columns: string[];
  result_columns?: string[];
  embedding_model?: string;
  dimensions?: number;
  distance_metric?: string;
  index_method?: string;
  add_column_if_missing?: boolean;
  create_index?: boolean;
}

export interface VectorProfileWizardPlanResult {
  status: string;
  profile_name: string;
  target_path: string;
  yaml_content: string;
  ddl_statements: string[];
  plan_id?: string | null;
  plan_summary?: Record<string, number>;
  plan_details?: Array<{ kind: string; name: string; action: string; reason: string }>;
  errors?: string[];
  warnings?: string[];
  summary: {
    relation: string;
    embedding_column: string;
    dimensions: number;
    metric: string;
    content_columns: string[];
  };
}

export const apiListVectorProfiles = (signal?: AbortSignal) =>
  apiGet<{ items: VectorProfile[]; total: number }>("/api/vectors/profiles", signal);

export const apiGetVectorProfile = (slug: string, signal?: AbortSignal) =>
  apiGet<{
    slug: string;
    name: string;
    description: string;
    path: string;
    spec: any;
    status: VectorProfileStatus;
  }>(`/api/vectors/profiles/${encodeURIComponent(slug)}`, signal);

export const apiDeleteVectorProfilePlan = (
  slug: string,
  policy: "bundle_only" | "drop_index" | "drop_all" = "bundle_only"
) =>
  apiDelete<{
    status: string;
    slug: string;
    target_path: string;
    policy: string;
    plan_id: string | null;
    ddl_statements: string[];
    summary: Record<string, number>;
    details: Array<{ kind: string; name: string; action: string; reason: string }>;
    errors: string[];
    warnings: string[];
  }>(`/api/vectors/profiles/${encodeURIComponent(slug)}?policy=${policy}`);

export const apiListDiscoveredVectorRelations = (signal?: AbortSignal) =>
  apiGet<{ items: DiscoveredVectorRelation[]; total: number }>("/api/vectors/discovered", signal);

export const apiGenerateVectorProfilePlan = (payload: VectorProfileWizardPayload) =>
  apiPost<VectorProfileWizardPlanResult>("/api/vectors/profiles/wizard-plan", payload);

export interface VectorProfileStatus {
  profile_slug: string;
  relation: string;
  embedding_column: string;
  total_rows: number;
  embedded_rows: number;
  pending_rows: number;
  coverage_pct: number;
  has_embedding_column: boolean;
  last_synced_at?: string | null;
}

export const apiGetVectorProfileStatus = (slug: string, signal?: AbortSignal) =>
  apiGet<VectorProfileStatus>(`/api/vectors/profiles/${encodeURIComponent(slug)}/status`, signal);

export const apiGetVectorProfileSyncRuns = (slug: string, limit = 30, signal?: AbortSignal) =>
  apiGet<{ items: VectorSyncRun[]; total: number }>(
    `/api/vectors/profiles/${encodeURIComponent(slug)}/sync-runs?limit=${limit}`,
    signal
  );

export const apiTriggerVectorProfileSync = (
  slug: string,
  payload?: { batch_size?: number; force_full?: boolean; sync_mode?: "changed" | "pending" | "full" }
) =>
  apiPost<{
    sync_run_id: string;
    status: string;
    profile_slug: string;
    relation: string;
    sync_mode?: string;
    scanned: number;
    upserted: number;
    skipped: number;
    failed: number;
    batches_processed?: number;
    duration_ms: number;
  }>(`/api/vectors/profiles/${encodeURIComponent(slug)}/sync`, payload || {});

// ==============================================================================
// Unified Enterprise AI Platform Gateway (Contracts & Metadata-Only)
// ==============================================================================

export interface EvidenceItem {
  source: string;
  reference: string;
  fact: string;
}

export interface ExplanationContract {
  summary: string;
  evidence: EvidenceItem[];
  assumptions: string[];
  limitations: string[];
  confidence: number;
}

export interface ProposedAction {
  type:
    | "create_workspace_file"
    | "update_workspace_file"
    | "trigger_dag_run"
    | "no_op"
    | "prefill_form"
    | "spotlight_role"
    | "spotlight_file"
    | "prefill_resource"
    | "navigate_tab";
  path?: string;
  preview_diff?: string;
  requires_approval?: boolean;
  plan_id?: string;
  form_id?: string;
  form_payload?: Record<string, any>;
  target_tab?: string;
  target_role?: string;
  label?: string;
}

export interface DataAccessSummary {
  mode: "metadata_only";
  raw_rows_read: false;
  tables_queried: string[];
  redactions_applied: boolean;
}

export interface AIPlatformResponse {
  request_id: string;
  status: "success" | "degraded" | "error";
  answer: string;
  explanation: ExplanationContract;
  proposed_actions: ProposedAction[];
  data_access: DataAccessSummary;
  provider: string;
}

export interface ColumnProfileSummary {
  name: string;
  inferred_type: string;
  non_null_count: number;
  distinct_count: number;
  uniqueness_ratio: number;
  is_candidate_key: boolean;
  is_datetime: boolean;
  pii_flag?: string | null;
}

export interface MetadataProfileSummary {
  table_name: string;
  schema_name: string;
  total_rows: number;
  columns: ColumnProfileSummary[];
  recommended_primary_key?: string | null;
  recommended_cursor?: string | null;
  recommended_disposition: "append" | "replace" | "merge";
  pii_flags: Array<{ column: string; pii_type: string; severity: string; suggestion: string }>;
  sample_available: false;
  reasoning: string;
}

export interface ChatMessagePayload {
  role: "user" | "assistant";
  content: string;
}

export const apiGatewayQuery = (
  payload: {
    question: string;
    domain?: string;
    entity_id?: string;
    session_id?: string;
    history?: ChatMessagePayload[];
  },
  signal?: AbortSignal
) => apiPost<AIPlatformResponse>("/api/ai/gateway/query", payload, signal);

export const apiGatewayDiagnose = (payload: {
  log_text: string;
  domain?: string;
  entity_id?: string;
}) => apiPost<AIPlatformResponse>("/api/ai/gateway/diagnose", payload);

export const apiGatewayProfileStats = (payload: {
  schema_name?: string;
  table_name: string;
  total_rows: number;
  column_stats: any[];
}) => apiPost<MetadataProfileSummary>("/api/ai/gateway/profile-stats", payload);

export interface ModelConfigResponse {
  is_connected: boolean;
  provider: string;
  model: string;
  key_masked?: string | null;
}

export const apiGetModelConfig = () =>
  apiGet<ModelConfigResponse>("/api/ai/gateway/model-config");

export const apiUpdateModelConfig = (payload: {
  provider: string;
  api_key?: string | null;
  model: string;
}) => apiPost<ModelConfigResponse>("/api/ai/gateway/model-config", payload);


// AI Ingestion Adapter Type Aliases (Mapping to Unified Gateway Types)
export interface PiiWarning {
  column: string;
  pii_type: string;
  severity: "low" | "medium" | "high" | string;
  suggestion: string;
}

