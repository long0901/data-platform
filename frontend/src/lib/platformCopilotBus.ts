/**
 * Enterprise Platform Copilot Event Bus.
 *
 * Centralized, strongly-typed publish/subscribe bridge connecting the
 * GlobalAssistantDrawer to individual domain pages (Access Studio, Workspace, DLT Ingestion, Pipelines).
 *
 * Enforces:
 * 1. Discriminated union payloads for end-to-end type safety.
 * 2. Risk classification: view (read-only navigate), draft (pre-fill review), mutate (confirm required).
 * 3. Backward-compatible wrappers for domain-specific events.
 */

export type ActionRiskLevel = "view" | "draft" | "mutate";

export interface AIUserPrefillPayload {
  username: string;
  base_role: string;
  has_expiry?: boolean;
  valid_until?: string | null;
  rationale?: string;
}

export interface AIRlsPrefillPayload {
  username: string;
  entity_code: string;
  access_role: "viewer" | "analyst" | "manager";
  notes?: string;
}

export interface CreateResourcePrefill {
  kind: "pipeline" | "model" | "source" | "seed";
  name: string;
  layer?: "staging" | "dwh" | "mart";
  path?: string;
  content?: string;
  rationale?: string;
}

export interface DltSourceSpotlightPayload {
  sourceName: string;
  targetTab?: string;
}

export interface DltSourcePrefillPayload {
  sourceName?: string;
  sourceType?: string;
  connectionName?: string;
  writeDisposition?: string;
}

export interface DltSourceTestPayload {
  sourceName: string;
  isTest: boolean;
}

export interface DltLandingFileSpotlightPayload {
  fileName: string;
  targetTab?: string;
}

export interface DltFileInspectPayload {
  fileName: string;
  targetTab?: string;
}

export interface DltFileSourcePrefillPayload {
  sourceName?: string;
  sourceType?: string;
  fileGlob?: string;
  destTable?: string;
  writeDisposition?: string;
}

export interface DbtModelSpotlightPayload {
  modelName: string;
  targetTab?: "sql" | "yaml" | "preview" | "tests" | "logs" | string;
}

export interface DbtModelPreviewPayload {
  modelName: string;
  limit?: number;
}

export interface DbtModelPrefillPayload {
  name: string;
  layer?: "staging" | "dwh" | "mart";
  materialized?: "view" | "table" | "incremental";
  uniqueKey?: string;
  sql?: string;
}

export interface PipelineDagSpotlightPayload {
  dagId: string;
  targetTab?: "composition" | "schedule" | "yaml" | "runs" | string;
}

export interface PipelineRunDiagnosePayload {
  dagId: string;
  runId?: string;
}

export interface PipelineFormPrefillPayload {
  name?: string;
  schedule?: string;
  catchup?: boolean;
  dltSources?: string[];
  dbtModels?: string[];
}

export interface PipelineRunTriggerPayload {
  dagId: string;
}

export interface PostgresRelationSpotlightPayload {
  schema: string;
  table?: string;
  targetTab?: "overview" | "schema" | "preview" | "ddl" | string;
}

export interface PostgresBloatInspectPayload {
  schema: string;
  table: string;
  deadTuplesRatio?: number;
}

export interface PostgresVacuumRecommendPayload {
  schema: string;
  table: string;
  analyze?: boolean;
  command?: string;
  safeCommand?: string;
}

export interface PostgresTablePrefillPayload {
  schema: string;
  tableName?: string;
  tableComment?: string;
}

export interface VectorTargetSpotlightPayload {
  target: string;
  targetTab?: "search" | "overview" | "schema" | "history" | "yaml" | string;
}

export interface VectorSearchExecutePayload {
  target: string;
  query: string;
  metric?: "cosine" | "l2" | "inner_product" | string;
  topK?: number;
}

export interface VectorHnswAuditPayload {
  target: string;
}

export interface VectorProfilePrefillPayload {
  targetTable: string;
  textColumns?: string[];
  dimensions?: number;
  model?: string;
}

export type PlatformAction =
  | { type: "spotlight_role"; payload: { roleName: string }; risk: "view" }
  | { type: "prefill_user"; payload: AIUserPrefillPayload; risk: "draft" }
  | { type: "prefill_rls"; payload: AIRlsPrefillPayload; risk: "draft" }
  | { type: "open_sessions"; payload?: Record<string, never>; risk: "view" }
  | { type: "spotlight_workspace_file"; payload: { filePath: string }; risk: "view" }
  | { type: "prefill_workspace_resource"; payload: CreateResourcePrefill; risk: "draft" }
  | { type: "spotlight_source"; payload: DltSourceSpotlightPayload; risk: "view" }
  | { type: "prefill_source"; payload: DltSourcePrefillPayload; risk: "draft" }
  | { type: "trigger_source_test"; payload: DltSourceTestPayload; risk: "draft" }
  | { type: "spotlight_landing_file"; payload: DltLandingFileSpotlightPayload; risk: "view" }
  | { type: "inspect_file_profile"; payload: DltFileInspectPayload; risk: "view" }
  | { type: "prefill_file_source"; payload: DltFileSourcePrefillPayload; risk: "draft" }
  | { type: "spotlight_model"; payload: DbtModelSpotlightPayload; risk: "view" }
  | { type: "preview_model"; payload: DbtModelPreviewPayload; risk: "view" }
  | { type: "prefill_dbt_model"; payload: DbtModelPrefillPayload; risk: "draft" }
  | { type: "spotlight_pipeline_dag"; payload: PipelineDagSpotlightPayload; risk: "view" }
  | { type: "diagnose_pipeline_run"; payload: PipelineRunDiagnosePayload; risk: "view" }
  | { type: "prefill_pipeline_form"; payload: PipelineFormPrefillPayload; risk: "draft" }
  | { type: "trigger_dag_run"; payload: PipelineRunTriggerPayload; risk: "mutate" }
  | { type: "spotlight_pg_relation"; payload: PostgresRelationSpotlightPayload; risk: "view" }
  | { type: "inspect_pg_bloat"; payload: PostgresBloatInspectPayload; risk: "view" }
  | { type: "recommend_pg_vacuum"; payload: PostgresVacuumRecommendPayload; risk: "draft" }
  | { type: "prefill_pg_table_form"; payload: PostgresTablePrefillPayload; risk: "draft" }
  | { type: "spotlight_vector_target"; payload: VectorTargetSpotlightPayload; risk: "view" }
  | { type: "execute_vector_search"; payload: VectorSearchExecutePayload; risk: "view" }
  | { type: "audit_vector_hnsw"; payload: VectorHnswAuditPayload; risk: "view" }
  | { type: "prefill_vector_profile"; payload: VectorProfilePrefillPayload; risk: "draft" };

export type PlatformActionType = PlatformAction["type"];

const EVENT_PREFIX = "dp:platform-action";

const nodeBus = new EventTarget();

function getEventTarget(): {
  addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
  dispatchEvent: (event: Event) => boolean;
} {
  if (typeof window !== "undefined") return window;
  return nodeBus;
}

export function emitPlatformAction(
  action: PlatformAction | { type: PlatformActionType; payload: any; risk?: ActionRiskLevel }
): void {
  const target = getEventTarget();
  const eventName = `${EVENT_PREFIX}:${action.type}`;
  target.dispatchEvent(new CustomEvent(eventName, { detail: action.payload }));
  // Also dispatch generic catch-all for monitoring/audit
  target.dispatchEvent(new CustomEvent(EVENT_PREFIX, { detail: action }));

  // Legacy Access Events compatibility
  if (action.type === "prefill_user") {
    target.dispatchEvent(new CustomEvent("dp:prefill-user-form", { detail: action.payload }));
  } else if (action.type === "prefill_rls") {
    target.dispatchEvent(new CustomEvent("dp:prefill-rls-grant", { detail: action.payload }));
  } else if (action.type === "spotlight_role") {
    target.dispatchEvent(new CustomEvent("dp:spotlight-role", { detail: action.payload }));
  } else if (action.type === "open_sessions") {
    target.dispatchEvent(new CustomEvent("dp:open-active-sessions", { detail: action.payload }));
  } else if (action.type === "prefill_workspace_resource") {
    target.dispatchEvent(new CustomEvent("dp:open-create-resource", { detail: action.payload }));
  } else if (action.type === "spotlight_workspace_file") {
    target.dispatchEvent(new CustomEvent("dp:spotlight-workspace-file", { detail: action.payload }));
  } else if (action.type === "spotlight_source") {
    target.dispatchEvent(new CustomEvent("dp:spotlight-dlt-source", { detail: action.payload }));
  } else if (action.type === "prefill_source") {
    target.dispatchEvent(new CustomEvent("dp:prefill-dlt-source", { detail: action.payload }));
  } else if (action.type === "trigger_source_test") {
    target.dispatchEvent(new CustomEvent("dp:trigger-dlt-source-test", { detail: action.payload }));
  }
}

export function onPlatformAction<T extends PlatformActionType>(
  type: T,
  callback: (payload: any) => void
): () => void {
  const target = getEventTarget();
  const eventName = `${EVENT_PREFIX}:${type}`;
  const handler = (e: Event) => {
    const customEvent = e as CustomEvent<any>;
    callback(customEvent.detail);
  };
  target.addEventListener(eventName, handler);
  return () => target.removeEventListener(eventName, handler);
}

// ==============================================================================
// Backward Compatibility Wrappers (for Access Studio)
// ==============================================================================

export function emitSpotlightRole(roleName: string): void {
  emitPlatformAction({ type: "spotlight_role", payload: { roleName }, risk: "view" });
}

export function onSpotlightRole(callback: (roleName: string) => void): () => void {
  return onPlatformAction("spotlight_role", (p) => callback(p.roleName));
}

export function emitAIUserPrefill(payload: AIUserPrefillPayload): void {
  emitPlatformAction({ type: "prefill_user", payload, risk: "draft" });
}

export function onAIUserPrefill(callback: (payload: AIUserPrefillPayload) => void): () => void {
  return onPlatformAction("prefill_user", callback);
}

export function emitAIRlsPrefill(payload: AIRlsPrefillPayload): void {
  emitPlatformAction({ type: "prefill_rls", payload, risk: "draft" });
}

export function onAIRlsPrefill(callback: (payload: AIRlsPrefillPayload) => void): () => void {
  return onPlatformAction("prefill_rls", callback);
}

export function emitOpenActiveSessions(): void {
  emitPlatformAction({ type: "open_sessions", payload: {}, risk: "view" });
}

export function onOpenActiveSessions(callback: () => void): () => void {
  return onPlatformAction("open_sessions", () => callback());
}

// ==============================================================================
// Backward Compatibility Wrappers (for Workspace Studio)
// ==============================================================================

export function emitSpotlightWorkspaceFile(filePath: string): void {
  emitPlatformAction({ type: "spotlight_workspace_file", payload: { filePath }, risk: "view" });
}

export function onSpotlightWorkspaceFile(callback: (filePath: string) => void): () => void {
  return onPlatformAction("spotlight_workspace_file", (p) => callback(p.filePath));
}

export function emitOpenCreateResourceModal(prefill?: CreateResourcePrefill): void {
  emitPlatformAction({
    type: "prefill_workspace_resource",
    payload: prefill || { kind: "pipeline", name: "new_resource" },
    risk: "draft",
  });
}

export function onOpenCreateResourceModal(
  callback: (prefill: CreateResourcePrefill | null) => void
): () => void {
  return onPlatformAction("prefill_workspace_resource", callback);
}

// ==============================================================================
// Ingestion Studio Wrappers (for DLT Database & File Sources)
// ==============================================================================

export function emitSpotlightSource(sourceName: string, targetTab?: string): void {
  emitPlatformAction({
    type: "spotlight_source",
    payload: { sourceName, targetTab },
    risk: "view",
  });
}

export function onSpotlightSource(
  callback: (payload: DltSourceSpotlightPayload) => void
): () => void {
  return onPlatformAction("spotlight_source", callback);
}

export function emitPrefillSourceForm(payload: DltSourcePrefillPayload): void {
  emitPlatformAction({
    type: "prefill_source",
    payload,
    risk: "draft",
  });
}

export function onPrefillSourceForm(
  callback: (payload: DltSourcePrefillPayload) => void
): () => void {
  return onPlatformAction("prefill_source", callback);
}

export function emitTriggerSourceTest(sourceName: string, isTest: boolean = true): void {
  emitPlatformAction({
    type: "trigger_source_test",
    payload: { sourceName, isTest },
    risk: "draft",
  });
}

export function onTriggerSourceTest(
  callback: (payload: DltSourceTestPayload) => void
): () => void {
  return onPlatformAction("trigger_source_test", callback);
}

export function emitSpotlightLandingFile(fileName: string, targetTab?: string): void {
  emitPlatformAction({
    type: "spotlight_landing_file",
    payload: { fileName, targetTab },
    risk: "view",
  });
}

export function onSpotlightLandingFile(
  callback: (payload: DltLandingFileSpotlightPayload) => void
): () => void {
  return onPlatformAction("spotlight_landing_file", callback);
}

export function emitInspectFileProfile(fileName: string, targetTab?: string): void {
  emitPlatformAction({
    type: "inspect_file_profile",
    payload: { fileName, targetTab },
    risk: "view",
  });
}

export function onInspectFileProfile(
  callback: (payload: DltFileInspectPayload) => void
): () => void {
  return onPlatformAction("inspect_file_profile", callback);
}

export function emitPrefillFileSource(payload: DltFileSourcePrefillPayload): void {
  emitPlatformAction({
    type: "prefill_file_source",
    payload,
    risk: "draft",
  });
}

export function onPrefillFileSource(
  callback: (payload: DltFileSourcePrefillPayload) => void
): () => void {
  return onPlatformAction("prefill_file_source", callback);
}

export function emitSpotlightModel(payload: DbtModelSpotlightPayload): void {
  emitPlatformAction({
    type: "spotlight_model",
    payload,
    risk: "view",
  });
}

export function onSpotlightModel(
  callback: (payload: DbtModelSpotlightPayload) => void
): () => void {
  return onPlatformAction("spotlight_model", callback);
}

export function emitPreviewModel(payload: DbtModelPreviewPayload): void {
  emitPlatformAction({
    type: "preview_model",
    payload,
    risk: "view",
  });
}

export function onPreviewModel(
  callback: (payload: DbtModelPreviewPayload) => void
): () => void {
  return onPlatformAction("preview_model", callback);
}

export function emitPrefillDbtModel(payload: DbtModelPrefillPayload): void {
  emitPlatformAction({
    type: "prefill_dbt_model",
    payload,
    risk: "draft",
  });
}

export function onPrefillDbtModel(
  callback: (payload: DbtModelPrefillPayload) => void
): () => void {
  return onPlatformAction("prefill_dbt_model", callback);
}

// ==============================================================================
// Airflow Pipelines Orchestrator Wrappers
// ==============================================================================

export function emitSpotlightPipelineDag(payload: PipelineDagSpotlightPayload): void {
  emitPlatformAction({
    type: "spotlight_pipeline_dag",
    payload,
    risk: "view",
  });
}

export function onSpotlightPipelineDag(
  callback: (payload: PipelineDagSpotlightPayload) => void
): () => void {
  return onPlatformAction("spotlight_pipeline_dag", callback);
}

export function emitDiagnosePipelineRun(payload: PipelineRunDiagnosePayload): void {
  emitPlatformAction({
    type: "diagnose_pipeline_run",
    payload,
    risk: "view",
  });
}

export function onDiagnosePipelineRun(
  callback: (payload: PipelineRunDiagnosePayload) => void
): () => void {
  return onPlatformAction("diagnose_pipeline_run", callback);
}

export function emitPrefillPipelineForm(payload: PipelineFormPrefillPayload): void {
  emitPlatformAction({
    type: "prefill_pipeline_form",
    payload,
    risk: "draft",
  });
}

export function onPrefillPipelineForm(
  callback: (payload: PipelineFormPrefillPayload) => void
): () => void {
  return onPlatformAction("prefill_pipeline_form", callback);
}

export function emitTriggerDagRun(payload: PipelineRunTriggerPayload): void {
  emitPlatformAction({
    type: "trigger_dag_run",
    payload,
    risk: "mutate",
  });
}

export function onTriggerDagRun(
  callback: (payload: PipelineRunTriggerPayload) => void
): () => void {
  return onPlatformAction("trigger_dag_run", callback);
}

// ==============================================================================
// PostgreSQL Operations & Explorer Wrappers
// ==============================================================================

export function emitSpotlightPgRelation(payload: PostgresRelationSpotlightPayload): void {
  emitPlatformAction({
    type: "spotlight_pg_relation",
    payload,
    risk: "view",
  });
}

export function onSpotlightPgRelation(
  callback: (payload: PostgresRelationSpotlightPayload) => void
): () => void {
  return onPlatformAction("spotlight_pg_relation", callback);
}

export function emitInspectPgBloat(payload: PostgresBloatInspectPayload): void {
  emitPlatformAction({
    type: "inspect_pg_bloat",
    payload,
    risk: "view",
  });
}

export function onInspectPgBloat(
  callback: (payload: PostgresBloatInspectPayload) => void
): () => void {
  return onPlatformAction("inspect_pg_bloat", callback);
}

export function emitRecommendPgVacuum(payload: PostgresVacuumRecommendPayload): void {
  emitPlatformAction({
    type: "recommend_pg_vacuum",
    payload,
    risk: "draft",
  });
}

export function onRecommendPgVacuum(
  callback: (payload: PostgresVacuumRecommendPayload) => void
): () => void {
  return onPlatformAction("recommend_pg_vacuum", callback);
}

export function emitPrefillPgTableForm(payload: PostgresTablePrefillPayload): void {
  emitPlatformAction({
    type: "prefill_pg_table_form",
    payload,
    risk: "draft",
  });
}

export function onPrefillPgTableForm(
  callback: (payload: PostgresTablePrefillPayload) => void
): () => void {
  return onPlatformAction("prefill_pg_table_form", callback);
}

// ==============================================================================
// pgvector Knowledge & Embeddings Wrappers
// ==============================================================================

export function emitSpotlightVectorTarget(payload: VectorTargetSpotlightPayload): void {
  emitPlatformAction({
    type: "spotlight_vector_target",
    payload,
    risk: "view",
  });
}

export function onSpotlightVectorTarget(
  callback: (payload: VectorTargetSpotlightPayload) => void
): () => void {
  return onPlatformAction("spotlight_vector_target", callback);
}

export function emitExecuteVectorSearch(payload: VectorSearchExecutePayload): void {
  emitPlatformAction({
    type: "execute_vector_search",
    payload,
    risk: "view",
  });
}

export function onExecuteVectorSearch(
  callback: (payload: VectorSearchExecutePayload) => void
): () => void {
  return onPlatformAction("execute_vector_search", callback);
}

export function emitAuditVectorHnsw(payload: VectorHnswAuditPayload): void {
  emitPlatformAction({
    type: "audit_vector_hnsw",
    payload,
    risk: "view",
  });
}

export function onAuditVectorHnsw(
  callback: (payload: VectorHnswAuditPayload) => void
): () => void {
  return onPlatformAction("audit_vector_hnsw", callback);
}

export function emitPrefillVectorProfile(payload: VectorProfilePrefillPayload): void {
  emitPlatformAction({
    type: "prefill_vector_profile",
    payload,
    risk: "draft",
  });
}

export function onPrefillVectorProfile(
  callback: (payload: VectorProfilePrefillPayload) => void
): () => void {
  return onPlatformAction("prefill_vector_profile", callback);
}



