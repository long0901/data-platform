"use client";

import React, { useState, useEffect } from "react";
import {
  Layers,
  Table as TableIcon,
  FileCode,
  Activity,
  Copy,
  Check,
  RefreshCw,
  Database,
  Terminal,
  Package,
  ExternalLink,
  Workflow,
} from "lucide-react";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import Link from "next/link";
import { DataTablePreview } from "@/components/ui/data/DataTablePreview";
import { LazyMonaco } from "@/components/LazyMonaco";
import { RunSummaryInline } from "@/components/RunSummaryInline";
import { LoadPackageDetailModal, type LoadPackageItem } from "@/components/ui/overlays/LoadPackageDetailModal";
import { formatDateTime } from "@/lib/format";
import type { SourceDetailResponse, CompiledSourceResponse, DagRunRecord, SourceRuntimeStatus } from "@/lib/api";
import { pgPreview, type PgPreview } from "@/lib/pgApi";
import { useToast } from "@/components/ui/overlays/Toast";
import { runtimeConfig } from "@/shared/config/runtime";
import {
  formatConnectionName,
  type ConnectionName,
} from "@/features/ingestion/model/sourcePresentation";

export type IngestionTabKey = "overview" | "preview" | "yaml" | "execution" | "packages";

interface IngestionTabsProps {
  sourceName: string;
  selectedSource?: SourceRuntimeStatus | null;
  connection?: ConnectionName | null;
  sourceDetail: SourceDetailResponse | null;
  compiledSource: CompiledSourceResponse | null;
  sourceYaml?: string | null;
  activeTab: IngestionTabKey;
  onTabChange: (tab: IngestionTabKey) => void;
  isLoadingDetail: boolean;
  onRefreshDetail: () => void;
  executionRuns?: DagRunRecord[];
  isLoadingRuns?: boolean;
  onRefreshRuns?: () => void;
  onOpenRunLogs?: (run: { dagId: string; dagRunId: string; taskId?: string }) => void;
  expandedRunId?: string | null;
  onToggleExpandRun?: (runId: string) => void;
}

export function IngestionTabs({
  sourceName,
  selectedSource,
  connection,
  sourceDetail,
  compiledSource,
  sourceYaml,
  activeTab,
  onTabChange,
  isLoadingDetail,
  onRefreshDetail,
  executionRuns = [],
  isLoadingRuns = false,
  onRefreshRuns,
  onOpenRunLogs,
  expandedRunId,
  onToggleExpandRun,
}: IngestionTabsProps) {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState<LoadPackageItem | null>(null);
  const [localExpandedRunId, setLocalExpandedRunId] = useState<string | null>(null);
  const activeExpandedRunId = expandedRunId !== undefined ? expandedRunId : localExpandedRunId;
  const toggleRunId = (runId: string) => {
    if (onToggleExpandRun) {
      onToggleExpandRun(runId);
    } else {
      setLocalExpandedRunId((prev) => (prev === runId ? null : runId));
    }
  };

  // State cho Data Preview
  const [previewData, setPreviewData] = useState<PgPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLimit, setPreviewLimit] = useState(50);
  const [previewSchema, setPreviewSchema] = useState<"raw" | "raw_smoke">("raw");

  const destTable = selectedSource?.dest_table || sourceDetail?.source?.dest_table || sourceName;

  // Tải dữ liệu preview khi chuyển sang tab preview hoặc khi đổi source/limit/schema
  useEffect(() => {
    if (activeTab !== "preview" || !destTable) return;

    let mounted = true;
    setPreviewLoading(true);
    setPreviewError(null);

    pgPreview(previewSchema, destTable, previewLimit)
      .then((res) => {
        if (!mounted) return;
        setPreviewData(res);
      })
      .catch((err) => {
        if (!mounted) return;
        setPreviewError(err instanceof Error ? err.message : "Failed to query database table");
      })
      .finally(() => {
        if (mounted) setPreviewLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [activeTab, destTable, previewLimit, previewSchema]);

  const handleCopyYaml = () => {
    const yamlContent = sourceYaml || compiledSource?.code || "";
    if (!yamlContent) return;
    navigator.clipboard.writeText(yamlContent);
    setCopied(true);
    showToast("YAML copied to clipboard", "success");
    setTimeout(() => setCopied(false), 2000);
  };

  const tabsConfig: TabItem[] = [
    { id: "overview", label: "Overview & Mapping", icon: <Layers size={14} /> },
    { id: "preview", label: "Data Preview", icon: <TableIcon size={14} /> },
    { id: "yaml", label: "Source YAML", icon: <FileCode size={14} /> },
    { id: "execution", label: "Execution & Logs", icon: <Terminal size={14} /> },
    { id: "packages", label: "Ingestion Packages", icon: <Package size={14} /> },
  ];

  const loads = sourceDetail?.loads || [];
  const schemaCols = sourceDetail?.schema?.columns || [];

  const detailConnection = sourceDetail?.source?.connection;
  const selectedConnection = selectedSource?.connection;
  const sourceConnection = detailConnection || selectedConnection;
  const connName = sourceConnection
    ? formatConnectionName(connection || sourceConnection)
    : "Unknown";

  const primaryKey = sourceDetail?.source?.primary_key || selectedSource?.primary_key;
  const primaryKeyStr = Array.isArray(primaryKey)
    ? primaryKey.join(", ")
    : primaryKey || "None";
  const incrementalKey =
    sourceDetail?.source?.incremental_key || selectedSource?.incremental_key;
  const writeDisposition =
    sourceDetail?.source?.write_disposition || selectedSource?.write_disposition || "merge";

  const downstreamModels: string[] =
    sourceDetail?.source?.downstream_models || selectedSource?.downstream_models || [];

  const getModelLayerBadge = (modelName: string): { label: string; className: string } => {
    if (modelName.startsWith("stg_") || modelName.includes("staging")) {
      return {
        label: "STAGING",
        className: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/20",
      };
    }
    if (
      modelName.startsWith("fact_") ||
      modelName.startsWith("dim_") ||
      modelName.startsWith("dwh_") ||
      modelName.startsWith("fct_")
    ) {
      return {
        label: "DWH",
        className: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30 hover:bg-blue-500/20",
      };
    }
    if (modelName.startsWith("mart_") || modelName.startsWith("rpt_")) {
      return {
        label: "MART",
        className: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/30 hover:bg-purple-500/20",
      };
    }
    return {
      label: "MODEL",
      className: "bg-surface text-text-secondary border-border hover:text-text-primary",
    };
  };

  return (
    <div className="space-y-4">
      {/* Tab Navigation Header */}
      <Tabs
        tabs={tabsConfig}
        activeTab={activeTab}
        onChange={(id) => onTabChange(id as IngestionTabKey)}
      />

      {/* TAB 1: OVERVIEW & MAPPING */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {/* Ingestion Contract: one source of truth for configuration details. */}
          <div className="rounded-xl border border-border bg-surface p-4 shadow-2xs">
            <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-3xs uppercase font-semibold tracking-wider text-text-disabled">
                  Ingestion Contract
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-text-primary">
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <Database size={14} className="text-primary" />
                    {connName}
                  </span>
                  <span className="text-text-disabled">→</span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-primary">
                    <TableIcon size={14} />
                    raw.{destTable}
                  </span>
                </div>
              </div>
              <span className="text-xs text-text-secondary">Database source</span>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-text-secondary">Write mode</dt>
                <dd className="mt-1 font-semibold capitalize text-text-primary">
                  {writeDisposition}
                </dd>
              </div>
              <div>
                <dt className="text-text-secondary">Primary key</dt>
                <dd className="mt-1 truncate font-mono font-semibold text-warning-dark" title={primaryKeyStr}>
                  {primaryKeyStr}
                </dd>
              </div>
              <div>
                <dt className="text-text-secondary">Incremental cursor</dt>
                <dd className="mt-1 truncate font-mono font-semibold text-info" title={incrementalKey || "Full Refresh"}>
                  {incrementalKey || "Full Refresh"}
                </dd>
              </div>
              <div>
                <dt className="text-text-secondary">Columns</dt>
                <dd className="mt-1 font-semibold text-text-primary">{schemaCols.length}</dd>
              </div>
            </dl>
          </div>

          {/* Downstream dbt Transformations Card */}
          <div className="rounded-xl border border-border bg-surface p-4 shadow-2xs">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Workflow size={15} className="text-primary" />
                <span className="text-sm font-semibold text-text-primary">
                  Downstream dbt Transformations
                </span>
                <span className="text-3xs font-mono px-1.5 py-0.5 rounded bg-bg text-text-secondary border border-border">
                  {downstreamModels.length} models
                </span>
              </div>
              <span className="text-2xs text-text-disabled">
                Built automatically during scheduled or ad-hoc pipeline runs
              </span>
            </div>

            <div className="mt-3">
              {downstreamModels.length === 0 ? (
                <p className="text-xs text-text-secondary">
                  No downstream dbt models currently consume <code className="font-mono text-primary font-semibold">raw.{destTable}</code>.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {downstreamModels.map((model) => {
                    const layer = getModelLayerBadge(model);
                    return (
                      <Link
                        key={model}
                        href={`/dbt?model=${encodeURIComponent(model)}`}
                        className={`group inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-mono transition-colors shadow-2xs ${layer.className}`}
                        title={`Navigate to dbt Model Studio for ${model} (${layer.label})`}
                      >
                        <span className="text-3xs font-bold uppercase tracking-wider opacity-75">{layer.label}</span>
                        <span className="font-semibold text-text-primary group-hover:text-primary">{model}</span>
                        <ExternalLink size={10} className="opacity-50 group-hover:opacity-100 transition-opacity" />
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Schema Columns Table */}
          <div className="rounded-xl border border-border bg-surface overflow-hidden shadow-2xs">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-bg/40">
              <div className="flex items-center gap-2">
                <Layers size={15} className="text-primary" />
                <span className="text-sm font-semibold text-text-primary">
                  Schema Columns
                </span>
                <span className="text-3xs font-mono px-1.5 py-0.5 rounded bg-bg text-text-secondary border border-border">
                  {schemaCols.length} columns
                </span>
              </div>
              <button
                type="button"
                onClick={onRefreshDetail}
                className="text-xs text-text-secondary hover:text-primary transition-colors flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw size={12} className={isLoadingDetail ? "animate-spin" : ""} />
                <span>Refresh Schema</span>
              </button>
            </div>

            {schemaCols.length === 0 ? (
              <div className="p-8 text-center text-xs text-text-secondary">
                No schema column information recorded yet. Run ingestion to discover columns.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-bg/20 text-3xs font-semibold uppercase text-text-disabled">
                      <th className="py-2.5 px-4">Column Name</th>
                      <th className="py-2.5 px-4">Data Type</th>
                      <th className="py-2.5 px-4">Nullable</th>
                      <th className="py-2.5 px-4">Classification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {schemaCols.map((col) => {
                      const isPk =
                        col.name === sourceDetail?.source?.primary_key ||
                        (Array.isArray(sourceDetail?.source?.primary_key) &&
                          sourceDetail?.source?.primary_key.includes(col.name));
                      const isCursor = col.name === sourceDetail?.source?.incremental_key;

                      return (
                        <tr key={col.name} className="hover:bg-bg/40 transition-colors">
                          <td className="py-2.5 px-4 font-mono font-semibold text-text-primary flex items-center gap-2">
                            <span>{col.name}</span>
                            {isPk && (
                              <span className="rounded-xs bg-warning-light px-1 py-0.2 text-3xs font-semibold text-warning-dark border border-warning/30">
                                PK
                              </span>
                            )}
                            {isCursor && (
                              <span className="rounded-xs bg-info-light px-1 py-0.2 text-3xs font-semibold text-info-dark border border-info/30">
                                CURSOR
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-text-secondary">
                            {col.data_type}
                          </td>
                          <td className="py-2.5 px-4 text-text-secondary">
                            {col.is_nullable === "NO" ? (
                              <span className="font-semibold text-text-primary">Required</span>
                            ) : (
                              "Nullable"
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            {col.is_system ? (
                              <span className="inline-flex items-center rounded-xs bg-purple-500/10 px-1.5 py-0.5 text-3xs font-medium text-purple-600 dark:text-purple-400 border border-purple-500/20">
                                dlt Metadata
                              </span>
                            ) : (
                              <span className="text-text-muted">Business Data</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: DATA PREVIEW */}
      {activeTab === "preview" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-surface p-3 rounded-xl border border-border shadow-2xs">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-text-secondary">Target Schema:</span>
              <div className="flex items-center rounded-lg border border-border bg-bg p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewSchema("raw")}
                  className={`px-2.5 py-1 rounded-md font-mono transition-colors cursor-pointer ${
                    previewSchema === "raw"
                      ? "bg-surface font-bold text-primary shadow-2xs"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  raw (Production)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSchema("raw_smoke")}
                  className={`px-2.5 py-1 rounded-md font-mono transition-colors cursor-pointer ${
                    previewSchema === "raw_smoke"
                      ? "bg-surface font-bold text-warning-dark shadow-2xs"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  raw_smoke (Sandbox)
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Link
                href={`/postgres?schema=${previewSchema}&table=${encodeURIComponent(destTable)}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text-secondary hover:text-primary hover:border-primary/40 transition-colors shadow-2xs"
                title={`Open ${previewSchema}.${destTable} in Postgres Studio`}
              >
                <span>Open in Postgres</span>
                <ExternalLink size={12} />
              </Link>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setPreviewLoading(true);
                  pgPreview(previewSchema, destTable, previewLimit)
                    .then(setPreviewData)
                    .catch((err) => setPreviewError(err.message))
                    .finally(() => setPreviewLoading(false));
                }}
                className="flex items-center gap-1.5 text-xs"
              >
                <RefreshCw size={12} className={previewLoading ? "animate-spin" : ""} />
                <span>Refresh Data</span>
              </Button>
            </div>
          </div>

          {previewSchema === "raw_smoke" && (!previewData || previewData.rows.length === 0) && !previewLoading && (
            <div className="flex items-center gap-2.5 rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-xs text-text-secondary">
              <span className="inline-flex items-center rounded-xs bg-warning/20 px-1.5 py-0.5 text-3xs font-bold uppercase text-warning-dark border border-warning/30">
                Sandbox
              </span>
              <span>
                Table <code className="font-mono font-semibold text-text-primary">raw_smoke.{destTable}</code> has no sample data yet. Click <strong>Test Mock</strong> in the top toolbar to load 100 sample rows into the sandbox.
              </span>
            </div>
          )}

          <DataTablePreview
            tableName={`${previewSchema}.${destTable}`}
            columns={previewData?.columns || []}
            rows={previewData?.rows || []}
            totalRows={previewData?.rows?.length}
            loading={previewLoading}
            error={previewError}
            emptyMessage={`No data records found in ${previewSchema}.${destTable}. Run an ingestion job to populate data.`}
            limit={previewLimit}
            onLimitChange={(l) => setPreviewLimit(l)}
            limitOptions={[25, 50, 100, 200]}
            onRefresh={() => {
              setPreviewLoading(true);
              pgPreview(previewSchema, destTable, previewLimit)
                .then(setPreviewData)
                .finally(() => setPreviewLoading(false));
            }}
          />
        </div>
      )}

      {/* TAB 3: SOURCE YAML */}
      {activeTab === "yaml" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-xl border border-border bg-surface p-3 shadow-2xs">
            <div className="flex items-center gap-2">
              <FileCode size={15} className="text-primary" />
              <span className="font-mono text-xs font-semibold text-text-primary">
                ingestion/{sourceName}.yaml
              </span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleCopyYaml}
              className="flex items-center gap-1.5 text-xs"
            >
              {copied ? <Check size={12} className="text-success" /> : <Copy size={12} />}
              <span>{copied ? "Copied" : "Copy YAML"}</span>
            </Button>
          </div>

          <div className="h-preview rounded-xl border border-border overflow-hidden shadow-xs bg-bg-app">
            <LazyMonaco
              value={sourceYaml || compiledSource?.code || "# Loading source configuration..."}
              language="yaml"
              height={480}
            />
          </div>
        </div>
      )}

      {/* TAB 4: EXECUTION & LOGS */}
      {activeTab === "execution" && (
        <div className="space-y-6">
          {/* Section 1: Airflow Execution Runs & Task Logs */}
          <div className="rounded-xl border border-border bg-surface overflow-hidden shadow-2xs">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-bg/40">
              <div className="flex items-center gap-2">
                <Terminal size={15} className="text-primary" />
                <span className="text-sm font-semibold text-text-primary">
                  Execution Runs & Task Logs
                </span>
                <span className="text-3xs font-mono px-1.5 py-0.5 rounded bg-bg text-text-secondary border border-border">
                  {executionRuns.length} runs
                </span>
              </div>
              <button
                type="button"
                onClick={onRefreshRuns}
                className="text-xs text-text-secondary hover:text-primary transition-colors flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw size={12} className={isLoadingRuns ? "animate-spin" : ""} />
                <span>Refresh Runs</span>
              </button>
            </div>

            {executionRuns.length === 0 ? (
              <div className="p-8 text-center text-xs text-text-secondary">
                No execution runs recorded for this source yet. Click &ldquo;Test Mock&rdquo; or &ldquo;Live Run&rdquo; above to trigger an ingestion run.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-bg/20 text-3xs font-semibold uppercase text-text-disabled">
                      <th className="py-2.5 px-4">Run ID / Type</th>
                      <th className="py-2.5 px-4">DAG / Trigger</th>
                      <th className="py-2.5 px-4">State</th>
                      <th className="py-2.5 px-4">Start Time</th>
                      <th className="py-2.5 px-4">Duration</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {executionRuns.map((r) => {
                      const conf = ((r as any).conf || {}) as any;
                      const isAdhoc = r.dag_id === "adhoc_ingest";
                      const isTest = Boolean(conf?.test);
                      const targetTaskId = isAdhoc ? "dlt_ingest" : `dlt_${sourceName}`;

                      return (
                        <React.Fragment key={r.dag_run_id}>
                          <tr key={r.dag_run_id} className="hover:bg-bg/40 transition-colors">
                          <td className="py-2.5 px-4">
                            <div className="font-mono font-semibold text-text-primary text-xs truncate max-w-xs" title={r.dag_run_id}>
                              {r.dag_run_id}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1">
                              {isAdhoc ? (
                                isTest ? (
                                  <span className="inline-flex items-center px-1.5 py-0.2 rounded text-3xs font-semibold bg-warning/10 text-warning-dark border border-warning/20">
                                    Test Mock (raw_smoke)
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-1.5 py-0.2 rounded text-3xs font-semibold bg-primary/10 text-primary border border-primary/20">
                                    Ad-hoc Live (raw)
                                  </span>
                                )
                              ) : (
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-3xs font-semibold bg-bg text-text-secondary border border-border">
                                  Scheduled Batch
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-text-secondary text-2xs">
                            {r.dag_id}
                          </td>
                          <td className="py-2.5 px-4">
                            <StatusBadge
                              status={
                                r.state === "success"
                                  ? "success"
                                  : r.state === "failed"
                                  ? "danger"
                                  : r.state === "running" || r.state === "queued"
                                  ? "warning"
                                  : "default"
                              }
                              label={r.state}
                            />
                          </td>
                          <td className="py-2.5 px-4 text-text-secondary">
                            {r.start_date ? formatDateTime(r.start_date) : "—"}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-text-muted">
                            {r.duration != null ? `${Math.round(r.duration)}s` : "—"}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => toggleRunId(r.dag_run_id)}
                                className="h-7 px-2.5 text-xs inline-flex items-center gap-1.5 text-primary hover:bg-primary/10 hover:border-primary/30"
                                title="View execution summary for this run"
                              >
                                <Terminal size={12} />
                                <span>{activeExpandedRunId === r.dag_run_id ? "Hide Logs" : "View Logs"}</span>
                              </Button>
                              <a
                                href={runtimeConfig.airflowUrl ? `${runtimeConfig.airflowUrl}/dags/${r.dag_id || "adhoc_ingest"}/runs/${encodeURIComponent(r.dag_run_id)}` : undefined}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center justify-center size-7 rounded-md border border-border bg-surface text-text-secondary hover:text-primary hover:bg-surface-hover hover:border-primary/30 transition-colors shadow-2xs"
                                title="Open this DAG run directly in Airflow 3 Web UI"
                              >
                                <ExternalLink size={12} />
                              </a>
                            </div>
                          </td>
                        </tr>
                        {activeExpandedRunId === r.dag_run_id && (
                          <tr key={`expanded-${r.dag_run_id}`} className="bg-bg/20">
                            <td colSpan={6} className="px-4 py-2">
                              <RunSummaryInline
                                dagId={r.dag_id || "adhoc_ingest"}
                                runId={r.dag_run_id}
                                state={r.state}
                                duration={r.duration}
                                startDate={r.start_date}
                                onClose={() => toggleRunId(r.dag_run_id)}
                              />
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: INGESTION PACKAGES (_dlt_loads) */}
      {activeTab === "packages" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-border bg-surface overflow-hidden shadow-2xs">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-bg/40">
              <div className="flex items-center gap-2">
                <Package size={15} className="text-primary" />
                <span className="text-sm font-semibold text-text-primary">
                  dlt Ingestion Packages (_dlt_loads)
                </span>
                <span className="text-3xs font-mono px-1.5 py-0.5 rounded bg-bg text-text-secondary border border-border">
                  {loads.length} packages
                </span>
              </div>
              <button
                type="button"
                onClick={onRefreshDetail}
                className="text-xs text-text-secondary hover:text-primary transition-colors flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw size={12} className={isLoadingDetail ? "animate-spin" : ""} />
                <span>Refresh Loads</span>
              </button>
            </div>

            {loads.length === 0 ? (
              <div className="p-8 text-center text-xs text-text-secondary">
                No ingestion packages recorded for this table source yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-bg/20 text-3xs font-semibold uppercase text-text-disabled">
                      <th className="py-2.5 px-4">Load ID</th>
                      <th className="py-2.5 px-4">Timestamp</th>
                      <th className="py-2.5 px-4">Rows Ingested</th>
                      <th className="py-2.5 px-4">Duration</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {loads.map((ld) => {
                      const isSuccess = ld.status === 0;
                      return (
                        <tr key={ld.load_id} className="hover:bg-bg/40 transition-colors">
                          <td className="py-2.5 px-4 font-mono font-bold text-text-primary text-xs">
                            {ld.load_id}
                          </td>
                          <td className="py-2.5 px-4 text-text-secondary">
                            {ld.inserted_at ? formatDateTime(ld.inserted_at) : "—"}
                          </td>
                          <td className="py-2.5 px-4 font-mono font-bold text-success">
                            {typeof ld.rows === "number" && ld.rows > 0
                              ? `+${ld.rows.toLocaleString()}`
                              : "0 (CDC Upsert)"}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-text-muted">
                            {(ld as any).elapsed_seconds != null
                              ? `${(ld as any).elapsed_seconds.toFixed(2)}s`
                              : "—"}
                          </td>
                          <td className="py-2.5 px-4">
                            <StatusBadge
                              status={isSuccess ? "success" : "danger"}
                              label={ld.status_label || (isSuccess ? "Success" : "Failed")}
                            />
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setSelectedPackage(ld as any)}
                              className="h-7 px-2.5 text-xs inline-flex items-center gap-1.5 text-primary hover:bg-primary/10 hover:border-primary/30"
                              title="View detailed package metadata, jobs, and raw logs"
                            >
                              <Activity size={12} />
                              <span>View Details</span>
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Load Package Detail Modal */}
      {selectedPackage && (
        <LoadPackageDetailModal
          isOpen={Boolean(selectedPackage)}
          onClose={() => setSelectedPackage(null)}
          loadPackage={selectedPackage}
          sourceName={sourceName}
          destTable={destTable}
        />
      )}
    </div>
  );
}
