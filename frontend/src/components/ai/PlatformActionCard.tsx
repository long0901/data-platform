"use client";

import React, { useState } from "react";
import {
  UserPlus,
  ShieldCheck,
  Zap,
  Crosshair,
  FileCode,
  FileSearch,
  Sparkles,
  Check,
  Database,
  PlayCircle,
  FileText,
  Eye,
  FolderInput,
  Table2,
  GitBranch,
  Activity,
  AlertTriangle,
  Play,
  Layers,
  Wrench,
  Percent,
  Search,
  Compass,
  Cpu,
  Binary,
} from "lucide-react";
import {
  emitAIUserPrefill,
  emitAIRlsPrefill,
  emitSpotlightRole,
  emitOpenActiveSessions,
  emitOpenCreateResourceModal,
  emitSpotlightWorkspaceFile,
  emitSpotlightSource,
  emitPrefillSourceForm,
  emitTriggerSourceTest,
  emitSpotlightLandingFile,
  emitInspectFileProfile,
  emitPrefillFileSource,
  emitSpotlightModel,
  emitPreviewModel,
  emitPrefillDbtModel,
  emitSpotlightPipelineDag,
  emitDiagnosePipelineRun,
  emitPrefillPipelineForm,
  emitTriggerDagRun,
  emitSpotlightPgRelation,
  emitInspectPgBloat,
  emitRecommendPgVacuum,
  emitPrefillPgTableForm,
  emitSpotlightVectorTarget,
  emitExecuteVectorSearch,
  emitAuditVectorHnsw,
  emitPrefillVectorProfile,
} from "@/lib/platformCopilotBus";

export interface ActionCardProps {
  action: {
    type: string;
    path?: string | null;
    form_id?: string | null;
    form_payload?: Record<string, any> | null;
    target_tab?: string | null;
    target_role?: string | null;
    source_name?: string | null;
    file_name?: string | null;
    model_name?: string | null;
    dag_id?: string | null;
    relation_name?: string | null;
    schema_name?: string | null;
    table_name?: string | null;
    vector_target?: string | null;
    search_query?: string | null;
    metric?: string | null;
    label?: string | null;
    requires_approval?: boolean;
  };
  onExecuted?: () => void;
}

export function PlatformActionCard({ action, onExecuted }: ActionCardProps) {
  const [executed, setExecuted] = useState(false);

  const handleExecute = () => {
    const payload = action.form_payload || {};

    if (action.type === "prefill_form") {
      if (action.form_id === "grant_entity_access") {
        emitAIRlsPrefill({
          username: payload.username || "",
          entity_code: payload.entity_code || "",
          access_role: payload.access_role || "viewer",
          notes: payload.notes || "Pre-filled by AI Copilot",
        });
      } else if (action.form_id === "create_dlt_source") {
        emitPrefillSourceForm({
          sourceName: payload.sourceName || payload.name,
          sourceType: payload.sourceType || payload.source_type || "postgres",
          connectionName: payload.connectionName || payload.connection_name,
          writeDisposition: payload.writeDisposition || payload.write_disposition || "append",
        });
      } else {
        emitAIUserPrefill({
          username: payload.username || "",
          base_role: payload.base_role || "bi_user",
          valid_until: payload.valid_until || null,
          rationale: payload.rationale || "",
        });
      }
    } else if (action.type === "spotlight_role") {
      emitSpotlightRole(action.target_role || "bi_user");
    } else if (action.type === "navigate_tab" && action.target_tab === "sessions") {
      emitOpenActiveSessions();
    } else if (action.type === "prefill_resource") {
      emitOpenCreateResourceModal({
        kind: payload.kind || "pipeline",
        name: payload.name || "new_resource",
        layer: payload.layer,
        path: action.path || undefined,
        content: payload.content,
        rationale: payload.rationale,
      });
    } else if (action.type === "spotlight_file") {
      emitSpotlightWorkspaceFile(action.path || "");
    } else if (action.type === "spotlight_source") {
      emitSpotlightSource(
        payload.sourceName || action.source_name || (action as any).path || "pos_mysql",
        action.target_tab || "overview"
      );
    } else if (action.type === "prefill_source") {
      emitPrefillSourceForm({
        sourceName: payload.sourceName || payload.name,
        sourceType: payload.sourceType || payload.source_type || "postgres",
        connectionName: payload.connectionName || payload.connection_name,
        writeDisposition: payload.writeDisposition || payload.write_disposition || "append",
      });
    } else if (action.type === "trigger_source_test") {
      emitTriggerSourceTest(
        payload.sourceName || action.source_name || (action as any).path || "pos_mysql",
        true
      );
    } else if (action.type === "spotlight_landing_file") {
      emitSpotlightLandingFile(
        action.file_name || payload.fileName || payload.name || "orders.csv",
        action.target_tab || "files"
      );
    } else if (action.type === "inspect_file_profile") {
      emitInspectFileProfile(
        action.file_name || payload.fileName || payload.name || "orders.csv",
        action.target_tab || "preview"
      );
    } else if (action.type === "prefill_file_source") {
      emitPrefillFileSource({
        sourceName: payload.sourceName || "landing_file_source",
        sourceType: "filesystem",
        fileGlob: payload.fileGlob || "*.csv",
        destTable: payload.destTable,
        writeDisposition: payload.writeDisposition || "append",
      });
    } else if (action.type === "spotlight_model") {
      emitSpotlightModel({
        modelName: action.model_name || payload.modelName || payload.name || "stg_orders",
        targetTab: action.target_tab || "sql",
      });
    } else if (action.type === "preview_model") {
      emitPreviewModel({
        modelName: action.model_name || payload.modelName || payload.name || "stg_orders",
        limit: payload.limit || 5,
      });
    } else if (action.type === "prefill_dbt_model") {
      emitPrefillDbtModel({
        name: action.model_name || payload.name || "new_model",
        layer: payload.layer || "staging",
        materialized: payload.materialized || "view",
        uniqueKey: payload.unique_key || payload.uniqueKey,
        sql: payload.sql,
      });
    } else if (action.type === "spotlight_pipeline_dag") {
      emitSpotlightPipelineDag({
        dagId: action.dag_id || payload.dag_id || payload.name || "pos_sync",
        targetTab: action.target_tab || "composition",
      });
    } else if (action.type === "diagnose_pipeline_run") {
      emitDiagnosePipelineRun({
        dagId: action.dag_id || payload.dag_id || payload.name || "pos_sync",
        runId: payload.run_id,
      });
    } else if (action.type === "prefill_pipeline_form") {
      emitPrefillPipelineForm({
        name: action.dag_id || payload.name || "new_pipeline",
        schedule: payload.schedule || "0 2 * * *",
        catchup: payload.catchup ?? false,
        dltSources: payload.dlt_sources,
        dbtModels: payload.dbt_models,
      });
    } else if (action.type === "trigger_dag_run") {
      emitTriggerDagRun({
        dagId: action.dag_id || payload.dag_id || payload.name || "pos_sync",
      });
    } else if (action.type === "spotlight_pg_relation") {
      const rel = action.relation_name || payload.relation || payload.name || "raw.customers";
      const s = action.schema_name || payload.schema || (rel.includes(".") ? rel.split(".")[0] : "raw");
      const t = action.table_name || payload.table || (rel.includes(".") ? rel.split(".")[1] : rel);
      emitSpotlightPgRelation({
        schema: s,
        table: t,
        targetTab: action.target_tab || "overview",
      });
    } else if (action.type === "inspect_pg_bloat") {
      const rel = action.relation_name || payload.relation || payload.name || "raw.customers";
      const s = action.schema_name || payload.schema || (rel.includes(".") ? rel.split(".")[0] : "raw");
      const t = action.table_name || payload.table || (rel.includes(".") ? rel.split(".")[1] : rel);
      emitInspectPgBloat({
        schema: s,
        table: t,
        deadTuplesRatio: payload.dead_tuple_pct || payload.deadTuplesRatio,
      });
    } else if (action.type === "recommend_pg_vacuum") {
      const rel = action.relation_name || payload.relation || payload.name || "raw.customers";
      const s = action.schema_name || payload.schema || (rel.includes(".") ? rel.split(".")[0] : "raw");
      const t = action.table_name || payload.table || (rel.includes(".") ? rel.split(".")[1] : rel);
      emitRecommendPgVacuum({
        schema: s,
        table: t,
        analyze: payload.analyze ?? true,
        command: payload.command || `VACUUM (ANALYZE) ${s}.${t};`,
      });
    } else if (action.type === "prefill_pg_table_form") {
      emitPrefillPgTableForm({
        schema: action.schema_name || payload.schema || "raw",
        tableName: action.table_name || payload.name || "new_table",
      });
    } else if (action.type === "spotlight_vector_target") {
      const target = action.vector_target || payload.target || payload.name || "ai.schema_metadata_embeddings";
      emitSpotlightVectorTarget({
        target,
        targetTab: action.target_tab || payload.targetTab || "overview",
      });
    } else if (action.type === "execute_vector_search") {
      const target = action.vector_target || payload.target || payload.name || "ai.schema_metadata_embeddings";
      const query = action.search_query || payload.query || "sample query";
      emitExecuteVectorSearch({
        target,
        query,
        metric: (action.metric as any) || payload.metric || "cosine",
        topK: payload.top_k || payload.topK || 5,
      });
    } else if (action.type === "audit_vector_hnsw") {
      const target = action.vector_target || payload.target || payload.name || "ai.schema_metadata_embeddings";
      emitAuditVectorHnsw({
        target,
      });
    } else if (action.type === "prefill_vector_profile") {
      const target = action.relation_name || action.vector_target || payload.targetTable || payload.name || "dwh.products";
      emitPrefillVectorProfile({
        targetTable: target,
        dimensions: payload.dimensions || 1536,
        model: payload.model || "text-embedding-3-small",
        textColumns: payload.textColumns || [],
      });
    }

    setExecuted(true);
    if (onExecuted) onExecuted();
    setTimeout(() => setExecuted(false), 2000);
  };

  // 1. User Provisioning Proposal
  if (action.type === "prefill_form" && (!action.form_id || action.form_id === "create_database_user")) {
    const p = action.form_payload || {};
    return (
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <UserPlus size={13} className="text-primary" />
            <span>User Provisioning Proposal</span>
          </span>
          <span className="rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-amber-500/20">
            DRAFT
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Username:</span>
            <span className="font-semibold text-text-primary">{p.username}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Base Role:</span>
            <span className="text-primary font-semibold">{p.base_role || "bi_user"}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Expiration:</span>
            <span className="text-text-secondary">{p.valid_until ? new Date(p.valid_until).toLocaleDateString() : "Never (Permanent)"}</span>
          </div>
        </div>

        {p.rationale && <p className="text-3xs text-text-muted italic">{p.rationale}</p>}

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *AI only pre-fills the form. You review and click Create.*
          </span>
          <button
            type="button"
            id="btn-prefill-user-form"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Sparkles size={12} />}
            <span>{executed ? "Pre-filled" : "Pre-fill Form"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 2. RLS Entity Grant Proposal
  if (action.type === "prefill_form" && action.form_id === "grant_entity_access") {
    const p = action.form_payload || {};
    return (
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <ShieldCheck size={13} className="text-primary" />
            <span>RLS Entity Grant Proposal</span>
          </span>
          <span className="rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-amber-500/20">
            DRAFT
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target User:</span>
            <span className="font-semibold text-text-primary">{p.username}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Legal Entity:</span>
            <span className="text-primary font-semibold">{p.entity_code}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Access Role:</span>
            <span className="text-primary font-semibold">{p.access_role || "viewer"}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *AI only pre-fills the form. You review and click Grant.*
          </span>
          <button
            type="button"
            id="btn-prefill-rls-form"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Sparkles size={12} />}
            <span>{executed ? "Pre-filled" : "Pre-fill RLS Grant"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 3. Spotlight Role Action
  if (action.type === "spotlight_role") {
    return (
      <div className="rounded-lg border border-primary/40 bg-primary/5 p-2.5 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <Crosshair size={13} className="text-primary" />
            <span>Role Inspection Spotlight</span>
          </span>
          <span className="rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-blue-500/20">
            VIEW
          </span>
        </div>

        <p className="text-2xs text-text-secondary leading-normal">
          {action.label || `Highlight and focus role '${action.target_role}' in Access Studio.`}
        </p>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            id="btn-spotlight-role"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            <Crosshair size={12} />
            <span>{executed ? "Focused" : `Focus ${action.target_role || "Role"}`}</span>
          </button>
        </div>
      </div>
    );
  }

  // 4. Active Sessions Action
  if (action.type === "navigate_tab" && action.target_tab === "sessions") {
    return (
      <div className="rounded-lg border border-primary/40 bg-primary/5 p-2.5 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <Zap size={13} className="text-primary" />
            <span>Connection &amp; Leak Monitor</span>
          </span>
          <span className="rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-blue-500/20">
            VIEW
          </span>
        </div>

        <p className="text-2xs text-text-secondary leading-normal">
          {action.label || "Open real-time PostgreSQL connection monitor for the dwh database."}
        </p>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            id="btn-open-active-sessions"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            <span>{executed ? "Opened" : "Open Active Sessions"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 5. Workspace Resource Prefill
  if (action.type === "prefill_resource") {
    const p = action.form_payload || {};
    return (
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <FileCode size={13} className="text-primary" />
            <span>Workspace Scaffold Proposal</span>
          </span>
          <span className="rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-amber-500/20">
            DRAFT
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Path:</span>
            <span className="font-semibold text-text-primary">{action.path || p.path || p.name}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Resource Kind:</span>
            <span className="text-primary font-semibold">{p.kind || "model"}</span>
          </div>
          {p.layer && (
            <div className="flex items-center justify-between">
              <span className="text-text-muted">Layer:</span>
              <span className="text-text-secondary">{p.layer}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *AI only prepares configuration template. You review and click Create.*
          </span>
          <button
            type="button"
            id="btn-prefill-workspace-resource"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Sparkles size={12} />}
            <span>{executed ? "Prefilled" : "Pre-fill Resource"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 6. Workspace Spotlight File
  if (action.type === "spotlight_file") {
    return (
      <div className="rounded-lg border border-primary/40 bg-primary/5 p-2.5 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <FileSearch size={13} className="text-primary" />
            <span>Workspace File Focus</span>
          </span>
          <span className="rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-blue-500/20">
            VIEW
          </span>
        </div>

        <p className="text-2xs text-text-secondary leading-normal">
          {action.label || `Open and inspect '${action.path}' in Workspace Editor.`}
        </p>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            id="btn-spotlight-workspace-file"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            <FileSearch size={12} />
            <span>{executed ? "Opened" : "Open in Editor"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 7. DLT Source Spotlight
  if (action.type === "spotlight_source") {
    const srcName = action.source_name || action.form_payload?.sourceName || (action as any).path || "pos_mysql";
    return (
      <div className="rounded-lg border border-primary/40 bg-primary/5 p-2.5 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <Database size={13} className="text-primary" />
            <span>DLT Source Spotlight</span>
          </span>
          <span className="rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-blue-500/20">
            VIEW
          </span>
        </div>

        <p className="text-2xs text-text-secondary leading-normal">
          {action.label || `Spotlight database source '${srcName}' in DLT Ingestion Studio.`}
        </p>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            id="btn-spotlight-dlt-source"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            <Database size={12} />
            <span>{executed ? "Focused" : "Focus Source"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 8. DLT Source Provisioning Proposal
  if (action.type === "prefill_source" || (action.type === "prefill_form" && action.form_id === "create_dlt_source")) {
    const p = action.form_payload || {};
    return (
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <Database size={13} className="text-primary" />
            <span>DLT Source Provisioning</span>
          </span>
          <span className="rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-amber-500/20">
            DRAFT
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Source Name:</span>
            <span className="font-semibold text-text-primary">{p.sourceName || p.name || "new_source"}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Type:</span>
            <span className="text-primary font-semibold">{p.sourceType || p.source_type || "postgres"}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Write Disposition:</span>
            <span className="text-text-secondary">{p.writeDisposition || p.write_disposition || "append"}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *AI pre-fills configuration parameters. You review and save.*
          </span>
          <button
            type="button"
            id="btn-prefill-dlt-source"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Sparkles size={12} />}
            <span>{executed ? "Prefilled" : "Pre-fill Source"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 9. DLT Source Smoke Test Proposal
  if (action.type === "trigger_source_test") {
    const srcName = action.source_name || action.form_payload?.sourceName || (action as any).path || "pos_mysql";
    return (
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400 text-2xs uppercase tracking-wider">
            <PlayCircle size={13} className="text-amber-600 dark:text-amber-400" />
            <span>Smoke Test Proposal</span>
          </span>
          <span className="rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-amber-500/20">
            DRAFT
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Source:</span>
            <span className="font-semibold text-text-primary">{srcName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Schema:</span>
            <span className="text-amber-600 dark:text-amber-400 font-semibold">raw_smoke (Isolated)</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Row Limit:</span>
            <span className="text-text-secondary">100 rows</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Runs isolated in raw_smoke without modifying production tables.*
          </span>
          <button
            type="button"
            id="btn-trigger-dlt-source-test"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 dark:bg-amber-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-amber-700 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            <PlayCircle size={12} />
            <span>{executed ? "Reviewing..." : "Review Test Run (100 Rows)"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 10. Landing File Spotlight (VIEW)
  if (action.type === "spotlight_landing_file") {
    const fname = action.file_name || action.form_payload?.fileName || action.form_payload?.name || "orders.csv";
    return (
      <div className="rounded-lg border border-blue-500/30 bg-blue-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-blue-600 dark:text-blue-400 text-2xs uppercase tracking-wider">
            <FileText size={13} className="text-blue-600 dark:text-blue-400" />
            <span>Landing File Spotlight</span>
          </span>
          <span className="rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-blue-500/20">
            VIEW
          </span>
        </div>
        <p className="text-2xs text-text-secondary">
            Spotlight landing file <span className="font-mono font-semibold text-text-primary">&apos;{fname}&apos;</span> in Files Ingestion Studio.
        </p>
        <div className="flex justify-end pt-1">
          <button
            type="button"
            id="btn-focus-landing-file"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 dark:bg-blue-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-blue-700 transition-all cursor-pointer shadow-2xs"
          >
            {executed ? <Check size={12} /> : <Crosshair size={12} />}
            <span>{executed ? "Focused" : "Focus File"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 11. Inspect File Profile (VIEW)
  if (action.type === "inspect_file_profile") {
    const fname = action.file_name || action.form_payload?.fileName || action.form_payload?.name || "orders.csv";
    return (
      <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-indigo-600 dark:text-indigo-400 text-2xs uppercase tracking-wider">
            <Eye size={13} className="text-indigo-600 dark:text-indigo-400" />
            <span>File Profile Inspection</span>
          </span>
          <span className="rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-indigo-500/20">
            VIEW
          </span>
        </div>
        <p className="text-2xs text-text-secondary">
            Inspect schema columns, delimiter, and 50 sample rows for <span className="font-mono font-semibold text-text-primary">&apos;{fname}&apos;</span>.
        </p>
        <div className="flex justify-end pt-1">
          <button
            type="button"
            id="btn-inspect-file-profile"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 dark:bg-indigo-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-indigo-700 transition-all cursor-pointer shadow-2xs"
          >
            {executed ? <Check size={12} /> : <Eye size={12} />}
            <span>{executed ? "Inspecting..." : "Inspect Profile"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 12. Filesystem Source Provisioning (DRAFT)
  if (action.type === "prefill_file_source") {
    const p = action.form_payload || {};
    const srcName = p.sourceName || "landing_file_source";
    const glob = p.fileGlob || "*.csv";
    return (
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <FolderInput size={13} className="text-primary" />
            <span>Filesystem Source Proposal</span>
          </span>
          <span className="rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-amber-500/20">
            DRAFT
          </span>
        </div>
        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Source Name:</span>
            <span className="font-semibold text-text-primary">{srcName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Type:</span>
            <span className="text-primary font-semibold">filesystem</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">File Glob:</span>
            <span className="text-text-secondary">{glob}</span>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Pre-fills filesystem source with glob pattern for review.*
          </span>
          <button
            type="button"
            id="btn-prefill-file-source"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <FolderInput size={12} />}
            <span>{executed ? "Prefilled" : "Configure Filesystem Source"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 12. dbt Model Spotlight
  if (action.type === "spotlight_model") {
    const p = action.form_payload || {};
    const modelName = action.model_name || p.modelName || p.name || "stg_orders";
    const targetTab = action.target_tab || "sql";

    return (
      <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-cyan-600 dark:text-cyan-400 text-2xs uppercase tracking-wider">
            <FileCode size={13} className="text-cyan-500" />
            <span>DBT Model Spotlight</span>
          </span>
          <span className="rounded bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-cyan-500/20">
            VIEW
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Model:</span>
            <span className="font-semibold text-text-primary">{modelName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Tab:</span>
            <span className="text-cyan-600 dark:text-cyan-400 font-semibold">{targetTab.toUpperCase()}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Studio:</span>
            <span className="text-text-secondary">dbt Transformation Studio</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Navigates and spotlights model source code and config in editor.*
          </span>
          <button
            type="button"
            id="btn-spotlight-dbt-model"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-cyan-600 dark:bg-cyan-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-cyan-700 dark:hover:bg-cyan-600 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Crosshair size={12} />}
            <span>{executed ? "Focused" : "Spotlight Model"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 13. Safe Model Preview (5 rows)
  if (action.type === "preview_model") {
    const p = action.form_payload || {};
    const modelName = action.model_name || p.modelName || p.name || "stg_orders";
    const limit = p.limit || 5;

    return (
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400 text-2xs uppercase tracking-wider">
            <Eye size={13} className="text-emerald-500" />
            <span>Safe Model Preview (5 Rows)</span>
          </span>
          <span className="rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-emerald-500/20">
            VIEW
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Model:</span>
            <span className="font-semibold text-text-primary">{modelName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Safe Execution:</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">dbt show --limit {limit}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Guardrail:</span>
              <span className="text-text-secondary">Strictly bans &apos;dbt --empty&apos; (Zero Data Truncation)</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Runs isolated read-only preview without altering production tables.*
          </span>
          <button
            type="button"
            id="btn-preview-dbt-model"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 dark:bg-emerald-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-emerald-700 dark:hover:bg-emerald-600 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <PlayCircle size={12} />}
            <span>{executed ? "Preview Opened" : "Preview 5 Rows (Safe)"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 14. dbt Model Provisioning Proposal
  if (action.type === "prefill_dbt_model") {
    const p = action.form_payload || {};
    const modelName = action.model_name || p.name || "new_model";
    const layer = p.layer || "staging";
    const materialized = p.materialized || "view";

    return (
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <Table2 size={13} className="text-primary" />
            <span>dbt Model Provisioning</span>
          </span>
          <span className="rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-amber-500/20">
            DRAFT
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Model Name:</span>
            <span className="font-semibold text-text-primary">{modelName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Architectural Layer:</span>
            <span className="text-primary font-semibold uppercase">{layer}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Materialization:</span>
            <span className="text-text-secondary">{materialized}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Pre-fills model creation form adhering to strict 4-layer architecture.*
          </span>
          <button
            type="button"
            id="btn-prefill-dbt-model"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Sparkles size={12} />}
            <span>{executed ? "Pre-filled" : "Pre-fill Model Form"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 15. Pipeline DAG Spotlight (VIEW)
  if (action.type === "spotlight_pipeline_dag") {
    const p = action.form_payload || {};
    const dagId = action.dag_id || p.dag_id || p.name || "pos_sync";
    const targetTab = action.target_tab || "composition";

    return (
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400 text-2xs uppercase tracking-wider">
            <GitBranch size={13} className="text-emerald-500" />
            <span>Pipeline DAG Spotlight</span>
          </span>
          <span className="rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-emerald-500/20">
            VIEW
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target DAG:</span>
            <span className="font-semibold text-text-primary">{dagId}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target View:</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold uppercase">{targetTab}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Task Engine:</span>
            <span className="text-text-secondary">Airflow 3 LocalExecutor</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Navigates directly to DAG graph and execution topology.*
          </span>
          <button
            type="button"
            id="btn-spotlight-pipeline-dag"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 dark:bg-emerald-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-emerald-700 dark:hover:bg-emerald-600 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Crosshair size={12} />}
            <span>{executed ? "DAG Focused" : "Inspect DAG Spec"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 16. Pipeline Run Diagnostics (VIEW)
  if (action.type === "diagnose_pipeline_run") {
    const p = action.form_payload || {};
    const dagId = action.dag_id || p.dag_id || p.name || "pos_sync";

    return (
      <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-sky-600 dark:text-sky-400 text-2xs uppercase tracking-wider">
            <Activity size={13} className="text-sky-500" />
            <span>Task Failure Diagnostics</span>
          </span>
          <span className="rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-sky-500/20">
            VIEW
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target DAG:</span>
            <span className="font-semibold text-text-primary">{dagId}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Triage Focus:</span>
            <span className="text-sky-600 dark:text-sky-400 font-semibold">Airflow Task Failure Logs</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Remediation Policy:</span>
            <span className="text-text-secondary">Clear Task Instance (Safe Retry)</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Inspect recent execution logs and failed task traceback.*
          </span>
          <button
            type="button"
            id="btn-diagnose-pipeline-run"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 dark:bg-sky-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-sky-700 dark:hover:bg-sky-600 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <FileSearch size={12} />}
            <span>{executed ? "Logs Opened" : "View Error Logs"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 17. Pipeline DAG Scaffolding (DRAFT)
  if (action.type === "prefill_pipeline_form") {
    const p = action.form_payload || {};
    const dagId = action.dag_id || p.name || "new_pipeline";
    const schedule = p.schedule || "0 2 * * *";
    const catchup = p.catchup ?? false;

    return (
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <FolderInput size={13} className="text-primary" />
            <span>Pipeline DAG Scaffolding</span>
          </span>
          <span className="rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-amber-500/20">
            DRAFT
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Pipeline Name:</span>
            <span className="font-semibold text-text-primary">{dagId}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Proposed Schedule:</span>
            <span className="text-primary font-semibold">{schedule}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Catchup Policy:</span>
            <span className="text-text-secondary font-semibold">{catchup ? "true" : "false (anti-storm)"}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Pre-fills standard pipeline chain: [dlt] &gt;&gt; dbt_build &gt;&gt; refresh_notify.*
          </span>
          <button
            type="button"
            id="btn-prefill-pipeline-form"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Sparkles size={12} />}
            <span>{executed ? "Pre-filled" : "Pre-fill DAG Spec"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 18. Trigger DAG Execution (MUTATE)
  if (action.type === "trigger_dag_run") {
    const p = action.form_payload || {};
    const dagId = action.dag_id || p.dag_id || p.name || "pos_sync";

    return (
      <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-rose-600 dark:text-rose-400 text-2xs uppercase tracking-wider">
            <AlertTriangle size={13} className="text-rose-500" />
            <span>Trigger Pipeline Execution</span>
          </span>
          <span className="rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-rose-500/20">
            MUTATE
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Pipeline:</span>
            <span className="font-semibold text-text-primary">{dagId}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Task Chain:</span>
            <span className="text-rose-600 dark:text-rose-400 font-semibold">[dlt] &gt;&gt; dbt_build &gt;&gt; notify</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Safety Guard:</span>
            <span className="text-text-secondary">Requires user confirmation</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Queues run in Airflow scheduler and persists data to DWH.*
          </span>
          <button
            type="button"
            id="btn-trigger-dag-run"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 dark:bg-rose-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-rose-700 dark:hover:bg-rose-600 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Play size={12} />}
            <span>{executed ? "Trigger Review..." : "Review Run Execution"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 19. PostgreSQL Relation Spotlight (VIEW)
  if (action.type === "spotlight_pg_relation") {
    const p = action.form_payload || {};
    const rel = action.relation_name || p.relation || p.name || "raw.customers";
    const targetTab = action.target_tab || "overview";

    return (
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400 text-2xs uppercase tracking-wider">
            <Layers size={13} className="text-emerald-500" />
            <span>PostgreSQL Relation Spotlight</span>
          </span>
          <span className="rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-emerald-500/20">
            VIEW
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Relation:</span>
            <span className="font-semibold text-text-primary">{rel}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Focus Tab:</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold uppercase">{targetTab}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Database Engine:</span>
            <span className="text-text-secondary">PostgreSQL 18 DWH</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Focuses relation on Schema Tree and switches to requested view.*
          </span>
          <button
            type="button"
            id="btn-spotlight-pg-relation"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 dark:bg-emerald-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-emerald-700 dark:hover:bg-emerald-600 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Crosshair size={12} />}
            <span>{executed ? "Relation Focused" : "Focus Table / View"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 20. Dead Tuples & Bloat Audit (VIEW)
  if (action.type === "inspect_pg_bloat") {
    const p = action.form_payload || {};
    const rel = action.relation_name || p.relation || p.name || "raw.customers";
    const deadRatio = p.dead_tuple_pct ?? 14.5;

    return (
      <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-sky-600 dark:text-sky-400 text-2xs uppercase tracking-wider">
            <Percent size={13} className="text-sky-500" />
            <span>Dead Tuples &amp; Bloat Audit</span>
          </span>
          <span className="rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-sky-500/20">
            VIEW
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Relation:</span>
            <span className="font-semibold text-text-primary">{rel}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Bloat Indicator:</span>
            <span className="text-sky-600 dark:text-sky-400 font-semibold">{deadRatio}% Dead Tuples</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Catalog Source:</span>
            <span className="text-text-secondary">pg_stat_user_tables</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Audits table bloat and recommends non-blocking cleanup.*
          </span>
          <button
            type="button"
            id="btn-inspect-pg-bloat"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 dark:bg-sky-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-sky-700 dark:hover:bg-sky-600 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <FileSearch size={12} />}
            <span>{executed ? "Stats Focused" : "Inspect Bloat Stats"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 21. Safe VACUUM Maintenance Plan (DRAFT)
  if (action.type === "recommend_pg_vacuum") {
    const p = action.form_payload || {};
    const rel = action.relation_name || p.table || "raw.customers";
    const command = p.command || `VACUUM (ANALYZE) ${rel};`;

    return (
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400 text-2xs uppercase tracking-wider">
            <Wrench size={13} className="text-amber-500" />
            <span>Safe VACUUM Maintenance Plan</span>
          </span>
          <span className="rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-amber-500/20">
            DRAFT
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Relation:</span>
            <span className="font-semibold text-text-primary">{rel}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Execution Mode:</span>
            <span className="text-amber-600 dark:text-amber-400 font-semibold">Non-blocking (Concurrent Safe)</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Strict Guardrail:</span>
            <span className="text-text-secondary">Prohibits VACUUM FULL (No Locks)</span>
          </div>
        </div>

        <div className="rounded bg-surface/80 p-1.5 text-3xs font-mono border border-border/50 text-text-secondary">
          <code>{command}</code>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Review and copy safe maintenance command.*
          </span>
          <button
            type="button"
            id="btn-recommend-pg-vacuum"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 dark:bg-amber-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-amber-700 dark:hover:bg-amber-600 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Wrench size={12} />}
            <span>{executed ? "Plan Reviewed" : "Review VACUUM SQL"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 22. Table Scaffolding Proposal (DRAFT)
  if (action.type === "prefill_pg_table_form") {
    const p = action.form_payload || {};
    const schema = action.schema_name || p.schema || "raw";
    const tableName = action.table_name || p.name || "new_table";

    return (
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <Table2 size={13} className="text-primary" />
            <span>Table Scaffolding Proposal</span>
          </span>
          <span className="rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-amber-500/20">
            DRAFT
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Schema:</span>
            <span className="text-primary font-semibold uppercase">{schema}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Table Name:</span>
            <span className="font-semibold text-text-primary">{tableName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Layer Topology:</span>
            <span className="text-text-secondary">4-Layer Schema Standard</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Pre-fills table creation form with architectural standards.*
          </span>
          <button
            type="button"
            id="btn-prefill-pg-table-form"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Sparkles size={12} />}
            <span>{executed ? "Pre-filled" : "Pre-fill Table Form"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 23. Vector Target Spotlight (VIEW)
  if (action.type === "spotlight_vector_target") {
    const p = action.form_payload || {};
    const target = action.vector_target || p.target || p.name || "ai.schema_metadata_embeddings";
    const targetTab = action.target_tab || p.targetTab || "overview";

    return (
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400 text-2xs uppercase tracking-wider">
            <Compass size={13} className="text-emerald-500" />
            <span>Vector Profile Focus</span>
          </span>
          <span className="rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-emerald-500/20">
            VIEW
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Relation:</span>
            <span className="font-semibold text-text-primary">{target}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target View:</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold uppercase">{targetTab}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Data Boundary:</span>
            <span className="text-text-secondary">metadata_only (No raw vectors)</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Focuses the vector embedding relation in Explorer.*
          </span>
          <button
            type="button"
            id="btn-spotlight-vector-target"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 dark:bg-emerald-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-emerald-700 dark:hover:bg-emerald-600 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Compass size={12} />}
            <span>{executed ? "Profile Focused" : "Select Vector Profile"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 24. Semantic Vector Search Query (VIEW)
  if (action.type === "execute_vector_search") {
    const p = action.form_payload || {};
    const target = action.vector_target || p.target || p.name || "ai.schema_metadata_embeddings";
    const query = action.search_query || p.query || "sample query";
    const metric = action.metric || p.metric || "cosine";
    const topK = p.top_k || p.topK || 5;

    return (
      <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-sky-600 dark:text-sky-400 text-2xs uppercase tracking-wider">
            <Search size={13} className="text-sky-500" />
            <span>Semantic Search Query</span>
          </span>
          <span className="rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-sky-500/20">
            VIEW
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Relation:</span>
            <span className="font-semibold text-text-primary">{target}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Distance Metric:</span>
            <span className="text-sky-600 dark:text-sky-400 font-semibold">{metric} (&lt;=&gt;)</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Top Results Limit:</span>
            <span className="text-text-secondary">{topK} nearest neighbors</span>
          </div>
        </div>

        <div className="rounded bg-surface/80 p-1.5 text-3xs font-mono border border-border/50 text-text-secondary">
          <span className="text-text-muted">Query: </span>
              <span className="font-semibold text-text-primary">&quot;{query}&quot;</span>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Dispatches semantic similarity search on pgvector index.*
          </span>
          <button
            type="button"
            id="btn-execute-vector-search"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 dark:bg-sky-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-sky-700 dark:hover:bg-sky-600 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Search size={12} />}
            <span>{executed ? "Query Sent" : "Run Query on Playground"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 25. HNSW Acceleration Audit (VIEW)
  if (action.type === "audit_vector_hnsw") {
    const p = action.form_payload || {};
    const target = action.vector_target || p.target || p.name || "ai.schema_metadata_embeddings";

    return (
      <div className="rounded-lg border border-violet-500/30 bg-violet-500/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-violet-600 dark:text-violet-400 text-2xs uppercase tracking-wider">
            <Cpu size={13} className="text-violet-500" />
            <span>HNSW Acceleration Audit</span>
          </span>
          <span className="rounded bg-violet-500/10 text-violet-600 dark:text-violet-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-violet-500/20">
            VIEW
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Table:</span>
            <span className="font-semibold text-text-primary">{target}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Index Method:</span>
            <span className="text-violet-600 dark:text-violet-400 font-semibold">HNSW Graph Index</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Complexity:</span>
            <span className="text-text-secondary">O(log N) ANN vs O(N) Scan</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Catalog Probe:</span>
            <span className="text-text-secondary">pg_am &amp; pg_opclass</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Audits vector index acceleration and operator class compatibility.*
          </span>
          <button
            type="button"
            id="btn-audit-vector-hnsw"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-violet-600 dark:bg-violet-500 px-2.5 py-1 text-2xs font-medium text-white hover:bg-violet-700 dark:hover:bg-violet-600 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Cpu size={12} />}
            <span>{executed ? "HNSW Audited" : "Audit HNSW Index"}</span>
          </button>
        </div>
      </div>
    );
  }

  // 26. Enable Vector Search Profile (DRAFT)
  if (action.type === "prefill_vector_profile") {
    const p = action.form_payload || {};
    const targetTable = action.relation_name || action.vector_target || p.targetTable || p.name || "dwh.products";
    const dimensions = p.dimensions || 1536;
    const model = p.model || "text-embedding-3-small";

    return (
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-2 shadow-2xs transition-all">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-primary text-2xs uppercase tracking-wider">
            <Sparkles size={13} className="text-primary" />
            <span>Enable Vector Search</span>
          </span>
          <span className="rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider border border-amber-500/20">
            DRAFT
          </span>
        </div>

        <div className="rounded bg-surface/60 p-2 text-2xs font-mono space-y-1 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Source Table:</span>
            <span className="font-semibold text-text-primary">{targetTable}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Target Dimensions:</span>
            <span className="text-primary font-semibold">{dimensions}-dim</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-text-muted">Embedding Model:</span>
            <span className="text-text-secondary">{model}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-3xs text-text-muted leading-tight">
            *Pre-fills vectorization pipeline and embeddings profile.*
          </span>
          <button
            type="button"
            id="btn-prefill-vector-profile"
            onClick={handleExecute}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-2xs font-medium text-white hover:bg-primary/90 transition-all cursor-pointer shadow-2xs shrink-0"
          >
            {executed ? <Check size={12} /> : <Sparkles size={12} />}
            <span>{executed ? "Wizard Opened" : "Open Profile Wizard"}</span>
          </button>
        </div>
      </div>
    );
  }

  return null;
}
