"use client";

import React, { useMemo, useState, useEffect } from "react";
import {
  Layers,
  Table as TableIcon,
  Terminal,
  RefreshCw,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  Play,
  Pencil,
  FileText,
  Database,
  Package,
} from "lucide-react";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTablePreview } from "@/components/ui/data/DataTablePreview";
import { RunSummaryInline } from "@/components/RunSummaryInline";
import { formatDateTime } from "@/lib/format";
import { pgPreview, type PgPreview } from "@/lib/pgApi";
import type {
  FileColumnInfo,
  FileImportLogItem,
  InspectUploadResponse,
  SourceRuntimeStatus,
  DagRunRecord,
  SourceLoadItem,
} from "@/lib/api";
import { runtimeConfig } from "@/shared/config/runtime";
import { SmartProfileCard } from "@/features/ingestion/components/SmartProfileCard";
import type { IngestionColumnStats } from "@/features/ingestion/api/aiGatewayApi";

export type FileIngestionTabKey = "overview" | "preview" | "execution" | "packages";

export interface FileIngestionTabsProps {
  activeTab: FileIngestionTabKey;
  onTabChange: (tab: FileIngestionTabKey) => void;
  fileName: string;
  fileLog: FileImportLogItem | null;
  previewData: InspectUploadResponse | null;
  previewLoading?: boolean;
  previewError?: string | null;
  sourceStatus: SourceRuntimeStatus | null;
  runs?: DagRunRecord[];
  runsLoading?: boolean;
  onRefreshPreview?: () => void;
  onRefreshRuns?: () => void;
  onTriggerRun?: () => void;
  onEditConfig?: () => void;
  expandedRunId?: string | null;
  onToggleExpandRun?: (runId: string) => void;
  loads?: SourceLoadItem[];
  isLoadingLoads?: boolean;
  onRefreshLoads?: () => void;
}

const distinctValueKey = (value: unknown) => {
  if (typeof value === "object") {
    try {
      return `object:${JSON.stringify(value)}`;
    } catch {
      return `object:${String(value)}`;
    }
  }
  return `${typeof value}:${String(value)}`;
};

export function buildProfileColumnStats(
  columns: readonly FileColumnInfo[],
  sampleRows: readonly Record<string, unknown>[],
  columnsMap?: Record<string, string>
): IngestionColumnStats[] {
  return columns.map((column) => {
    const name = columnsMap?.[column.name] || column.name;
    const dataType = column.type || "text";
    const nonNullValues = sampleRows
      .map((row) => row[column.name])
      .filter((value) => value !== null && value !== undefined);
    const distinctCount = new Set(nonNullValues.map(distinctValueKey)).size;
    const uniquenessRatio =
      sampleRows.length > 0
        ? Math.round((distinctCount / sampleRows.length) * 10_000) / 10_000
        : 0;
    const isDatetime =
      /(?:date|time|timestamp)/i.test(dataType) ||
      /(?:date|time|updated|created|modified)/i.test(name);
    const isCandidateKey =
      sampleRows.length > 0 &&
      nonNullValues.length === sampleRows.length &&
      distinctCount === sampleRows.length &&
      !isDatetime;

    return {
      name,
      data_type: dataType,
      non_null_count: nonNullValues.length,
      distinct_count: distinctCount,
      uniqueness_ratio: uniquenessRatio,
      is_candidate_key: isCandidateKey,
      is_datetime: isDatetime,
    };
  });
}

export function FileIngestionTabs({
  activeTab,
  onTabChange,
  fileName,
  fileLog,
  previewData,
  previewLoading = false,
  previewError = null,
  sourceStatus,
  runs = [],
  runsLoading = false,
  onRefreshPreview,
  onRefreshRuns,
  onTriggerRun,
  onEditConfig,
  expandedRunId,
  onToggleExpandRun,
  loads = [],
  isLoadingLoads = false,
  onRefreshLoads,
}: FileIngestionTabsProps) {
  const [previewSourceMode, setPreviewSourceMode] = useState<"landing" | "raw">("raw");
  const [dbPreviewData, setDbPreviewData] = useState<PgPreview | null>(null);
  const [dbPreviewLoading, setDbPreviewLoading] = useState(false);
  const [dbPreviewError, setDbPreviewError] = useState<string | null>(null);

  const destTable =
    fileLog?.dest_table ||
    sourceStatus?.dest_table ||
    fileName.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_");
  const writeDisposition = fileLog?.write_disposition || "merge";
  const primaryKeyStr = Array.isArray(fileLog?.primary_key)
    ? fileLog.primary_key.join(", ")
    : fileLog?.primary_key ||
      (sourceStatus?.primary_key
        ? Array.isArray(sourceStatus.primary_key)
          ? sourceStatus.primary_key.join(", ")
          : sourceStatus.primary_key
        : "None (Append only)");
  const profileColumnStats = useMemo(
    () =>
      buildProfileColumnStats(
        previewData?.columns || [],
        previewData?.sample_rows || [],
        fileLog?.columns_map || undefined
      ),
    [fileLog?.columns_map, previewData?.columns, previewData?.sample_rows]
  );
  const profileTotalRows = fileLog?.rows_loaded ?? previewData?.total_preview_rows ?? 0;

  // Khi ở tab preview và chọn mode 'raw', tải dữ liệu từ PostgreSQL Warehouse
  useEffect(() => {
    if (activeTab !== "preview" || previewSourceMode !== "raw" || !destTable) return;
    let mounted = true;
    setDbPreviewLoading(true);
    setDbPreviewError(null);

    pgPreview("raw", destTable, 50)
      .then((res) => {
        if (!mounted) return;
        setDbPreviewData(res);
      })
      .catch((err) => {
        if (!mounted) return;
        setDbPreviewError(err instanceof Error ? err.message : "No rows in raw schema yet");
      })
      .finally(() => {
        if (mounted) setDbPreviewLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [activeTab, previewSourceMode, destTable]);

  // Tab bar config chuẩn 100% như IngestionTabs
  const tabsConfig: TabItem[] = [
    { id: "overview", label: "Overview & Mapping", icon: <Layers size={14} /> },
    { id: "preview", label: "Data Preview", icon: <TableIcon size={14} /> },
    { id: "execution", label: "Execution & Logs", icon: <Terminal size={14} /> },
    { id: "packages", label: "Ingestion Packages", icon: <Package size={14} /> },
  ];

  // Preview Data: Hoặc từ PostgreSQL raw table hoặc từ File Landing Inspection
  const currentPreviewColumns = useMemo(() => {
    if (previewSourceMode === "raw" && dbPreviewData) {
      return dbPreviewData.columns || [];
    }
    return previewData?.columns?.map((c) => c.name) || [];
  }, [previewSourceMode, dbPreviewData, previewData]);

  const currentPreviewRows = useMemo(() => {
    if (previewSourceMode === "raw" && dbPreviewData) {
      return dbPreviewData.rows || [];
    }
    if (!previewData?.sample_rows || !previewData?.columns) return [];
    return previewData.sample_rows.map((row) =>
      previewData.columns.map((c) => row[c.name] ?? null)
    );
  }, [previewSourceMode, dbPreviewData, previewData]);

  return (
    <div className="space-y-4">
      {/* 1. Standard Tab Navigation Header (Giống 100% IngestionTabs) */}
      <div className="flex items-center justify-between border-b border-border">
        <Tabs
          tabs={tabsConfig}
          activeTab={activeTab}
          onChange={(tab) => onTabChange(tab as FileIngestionTabKey)}
        />
      </div>

      {/* 2. Tab Content Panels */}
      {/* TAB 1: OVERVIEW & MAPPING */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {/* 3 Summary Cards chuẩn */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-border bg-surface p-4 shadow-2xs">
              <div className="text-3xs uppercase font-semibold text-text-disabled tracking-wider mb-1">
                Source File / Landing
              </div>
              <div className="flex items-center gap-2 font-mono text-sm font-bold text-text-primary truncate">
                <FileText size={16} className="text-primary shrink-0" />
                <span className="truncate">{fileName}</span>
              </div>
              <div className="mt-2 text-xs text-text-secondary space-y-1">
                <div className="flex items-center justify-between">
                  <span>Format:</span>
                  <span className="font-mono font-semibold uppercase text-text-primary">
                    {fileLog?.format || previewData?.format || "CSV"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>File Size:</span>
                  <span className="font-mono text-text-primary">
                    {fileLog?.size_formatted || previewData?.file?.size_formatted || "N/A"}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface p-4 shadow-2xs">
              <div className="text-3xs uppercase font-semibold text-text-disabled tracking-wider mb-1">
                Destination Warehouse
              </div>
              <div className="flex items-center gap-2 font-mono text-sm font-bold text-primary">
                <Database size={16} className="text-primary shrink-0" />
                <span>raw.{destTable}</span>
              </div>
              <div className="mt-2 text-xs text-text-secondary space-y-1">
                <div className="flex items-center justify-between">
                  <span>Write Mode:</span>
                  <span className="capitalize font-semibold text-text-primary font-mono">
                    {writeDisposition}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Target Schema:</span>
                  <span className="font-mono text-text-primary">raw</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface p-4 shadow-2xs">
              <div className="text-3xs uppercase font-semibold text-text-disabled tracking-wider mb-1">
                Key Constraints & CDC
              </div>
              <div className="mt-2 text-xs text-text-secondary space-y-1">
                <div className="flex items-center justify-between">
                  <span>Primary Key:</span>
                  <code className="font-mono font-bold text-text-primary">{primaryKeyStr}</code>
                </div>
                <div className="flex items-center justify-between">
                  <span>Multi-Entity Code:</span>
                  <span className="font-mono text-text-secondary">
                    {fileLog?.entity_code || "N/A"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Rows Ingested:</span>
                  <span className="font-mono font-bold text-text-primary">
                    {fileLog?.rows_loaded != null ? fileLog.rows_loaded.toLocaleString() : "—"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* AI Smart Profiler Card */}
          <SmartProfileCard
            schemaName="raw"
            tableName={destTable}
            totalRows={profileTotalRows}
            columnStats={profileColumnStats}
            onApplyProfile={(_cfg) => {
              if (onEditConfig) {
                onEditConfig();
              }
            }}
          />

          {/* Schema Columns Table */}
          <div className="rounded-xl border border-border bg-surface overflow-hidden shadow-2xs">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-bg/40">
              <div className="flex items-center gap-2">
                <Layers size={15} className="text-primary" />
                <span className="text-sm font-semibold text-text-primary">
                  Target Warehouse Schema
                </span>
                <span className="text-3xs font-mono px-1.5 py-0.5 rounded bg-bg text-text-secondary border border-border">
                  {previewData?.columns?.length || 0} columns
                </span>
              </div>
              {onEditConfig && (
                <button
                  type="button"
                  onClick={onEditConfig}
                  className="text-xs text-primary font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Pencil size={12} />
                  <span>Configure Schema</span>
                </button>
              )}
            </div>

            {!previewData?.columns || previewData.columns.length === 0 ? (
              <div className="p-8 text-center text-xs text-text-secondary">
                No column definitions detected for this file.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-bg/20 text-3xs font-semibold uppercase text-text-disabled">
                      <th className="py-2.5 px-4">Source Column</th>
                      <th className="py-2.5 px-4">Mapped Column (Postgres)</th>
                      <th className="py-2.5 px-4">Inferred Type</th>
                      <th className="py-2.5 px-4">Constraint</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {previewData.columns.map((col) => {
                      const mappedName =
                        fileLog?.columns_map?.[col.name] ||
                        col.name.toLowerCase().replace(/[^a-z0-9_]/g, "_");
                      const isPk = Array.isArray(fileLog?.primary_key)
                        ? fileLog.primary_key.includes(col.name) ||
                          fileLog.primary_key.includes(mappedName)
                        : fileLog?.primary_key === col.name || fileLog?.primary_key === mappedName;

                      return (
                        <tr key={col.name} className="hover:bg-bg/40 transition-colors">
                          <td className="py-2.5 px-4 font-mono font-semibold text-text-primary">
                            {col.name}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-primary font-medium">
                            {mappedName}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-text-secondary">
                            <span className="rounded bg-surface-light border border-border px-1.5 py-0.5 text-3xs">
                              {col.type || "text"}
                            </span>
                          </td>
                          <td className="py-2.5 px-4">
                            {isPk ? (
                              <span className="inline-flex items-center gap-1 rounded bg-warning/10 border border-warning/30 px-1.5 py-0.5 text-3xs font-mono font-bold text-warning-dark">
                                PRIMARY KEY
                              </span>
                            ) : (
                              <span className="text-3xs text-text-disabled">nullable</span>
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-text-secondary">Source:</span>
              <div className="flex rounded-md border border-border bg-bg p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewSourceMode("raw")}
                  className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer ${
                    previewSourceMode === "raw"
                      ? "bg-surface shadow-xs font-semibold text-primary"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  raw.{destTable}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSourceMode("landing")}
                  className={`px-2.5 py-1 rounded font-medium transition-colors cursor-pointer ${
                    previewSourceMode === "landing"
                      ? "bg-surface shadow-xs font-semibold text-primary"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  Landing Sample File
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {onRefreshPreview && (
                <button
                  type="button"
                  onClick={() => {
                    onRefreshPreview();
                    if (previewSourceMode === "raw" && destTable) {
                      setDbPreviewLoading(true);
                      pgPreview("raw", destTable, 50)
                        .then((res) => setDbPreviewData(res))
                        .catch((err) =>
                          setDbPreviewError(
                            err instanceof Error ? err.message : "No rows in raw schema yet"
                          )
                        )
                        .finally(() => setDbPreviewLoading(false));
                    }
                  }}
                  disabled={previewLoading || dbPreviewLoading}
                  className="flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-surface-light transition-colors cursor-pointer"
                >
                  <RefreshCw
                    size={12}
                    className={
                      previewLoading || dbPreviewLoading ? "animate-spin text-primary" : ""
                    }
                  />
                  <span>Refresh Preview</span>
                </button>
              )}
            </div>
          </div>

          <DataTablePreview
            columns={currentPreviewColumns}
            rows={currentPreviewRows}
            loading={previewSourceMode === "raw" ? dbPreviewLoading : previewLoading}
            error={previewSourceMode === "raw" ? dbPreviewError : previewError}
            tableName={previewSourceMode === "raw" ? `raw.${destTable}` : fileName}
            emptyMessage={
              previewSourceMode === "raw"
                ? `No rows loaded yet into raw.${destTable}. Run an ingestion to populate this table.`
                : "No preview data available for this file."
            }
            maxHeight="max-h-preview-lg"
          />
        </div>
      )}

      {/* TAB 3: EXECUTION & LOGS (ĐỒNG BỘ 100% THEO IngestionTabs) */}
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
                  {runs.length} runs
                </span>
              </div>
              {onRefreshRuns && (
                <button
                  type="button"
                  onClick={onRefreshRuns}
                  className="text-xs text-text-secondary hover:text-primary transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw size={12} className={runsLoading ? "animate-spin" : ""} />
                  <span>Refresh Runs</span>
                </button>
              )}
            </div>

            {runs.length === 0 ? (
              <div className="p-8 text-center text-xs text-text-secondary">
                No execution runs recorded for this file yet. Click &ldquo;Test Mock&rdquo; or &ldquo;Live Run&rdquo; above to trigger an ingestion run.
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
                    {runs.map((r) => {
                      const conf = ((r as any).conf || {}) as any;
                      const isAdhoc = r.dag_id === "adhoc_ingest";
                      const isTest = Boolean(conf?.test);
                      const targetTaskId = isAdhoc ? "dlt_ingest" : undefined;
                      const isExpanded = expandedRunId === r.dag_run_id;

                      return (
                        <React.Fragment key={r.dag_run_id}>
                          <tr className="hover:bg-bg/40 transition-colors">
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
                                  onClick={() => onToggleExpandRun?.(r.dag_run_id)}
                                  className="h-7 px-2.5 text-xs inline-flex items-center gap-1.5 text-primary hover:bg-primary/10 hover:border-primary/30 cursor-pointer"
                                  title="View execution summary for this run"
                                >
                                  <Terminal size={12} />
                                  <span>{isExpanded ? "Hide Logs" : "View Logs"}</span>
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
                          {isExpanded && (
                            <tr key={`expanded-${r.dag_run_id}`} className="bg-bg/20">
                              <td colSpan={6} className="px-4 py-2">
                                <RunSummaryInline
                                  dagId={r.dag_id || "adhoc_ingest"}
                                  runId={r.dag_run_id}
                                  taskId={targetTaskId}
                                  state={r.state}
                                  duration={r.duration}
                                  startDate={r.start_date}
                                  onClose={() => onToggleExpandRun?.(r.dag_run_id)}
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

      {/* TAB 5: INGESTION PACKAGES (_dlt_loads - ĐỒNG BỘ 100% THEO IngestionTabs) */}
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
              {onRefreshLoads && (
                <button
                  type="button"
                  onClick={onRefreshLoads}
                  className="text-xs text-text-secondary hover:text-primary transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw size={12} className={isLoadingLoads ? "animate-spin" : ""} />
                  <span>Refresh Loads</span>
                </button>
              )}
            </div>

            {loads.length === 0 ? (
              <div className="p-8 text-center text-xs text-text-secondary">
                No ingestion packages recorded for this file yet.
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
    </div>
  );
}
