"use client";

import { useState } from "react";
import { Modal } from "./Modal";
import { Button } from "../Button";
import { Tabs } from "../Tabs";
import { StatusBadge } from "../StatusBadge";
import {
  Activity,
  Layers,
  FileCode,
  Copy,
  Check,
  Clock,
  Calendar,
  FileText,
  Boxes,
} from "lucide-react";

export interface LoadJobItem {
  job_id: string;
  table_name: string;
  file_format: string;
  file_size: number;
  elapsed: number;
  state: string;
  failed_message?: string | null;
}

export interface LoadPackageItem {
  load_id: string;
  schema_name: string;
  status: number;
  status_label: string;
  inserted_at: string | null;
  rows: number | null;
  row_counts?: Record<string, number>;
  jobs?: LoadJobItem[];
  summary_text?: string;
  elapsed_seconds?: number | null;
}

interface LoadPackageDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  loadPackage: LoadPackageItem | null;
  sourceName: string;
  destTable: string;
}

import { formatBytes, formatDateTime } from "@/lib/format";

export function LoadPackageDetailModal({
  isOpen,
  onClose,
  loadPackage,
  sourceName,
  destTable,
}: LoadPackageDetailModalProps) {
  const [activeTab, setActiveTab] = useState<"overview" | "jobs" | "log">("overview");
  const [copied, setCopied] = useState(false);

  if (!loadPackage) return null;

  const rowCounts = loadPackage.row_counts || {};
  const rowCountEntries = Object.entries(rowCounts);
  const jobs = loadPackage.jobs || [];
  const hasRawLog = Boolean(loadPackage.summary_text);

  const handleCopyLog = () => {
    if (loadPackage.summary_text) {
      navigator.clipboard.writeText(loadPackage.summary_text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`dlt Load Package Details: ${loadPackage.load_id}`}
      size="xl"
    >
      <div className="space-y-5">
        {/* Header Summary Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-surface-subtle p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-subtle text-brand">
              <Boxes className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-semibold text-text-primary">
                  {loadPackage.load_id}
                </span>
                <StatusBadge
                  status={loadPackage.status === 0 ? "success" : "danger"}
                  label={loadPackage.status === 0 ? "Completed" : "Failed"}
                />
              </div>
              <p className="text-xs text-text-muted mt-0.5">
                Schema: <span className="font-medium text-text-secondary">{loadPackage.schema_name}</span> &bull; Ingested into dataset <span className="font-medium text-text-secondary">raw</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs text-text-muted">
            {loadPackage.inserted_at && (
              <div className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" />
                <span>{formatDateTime(loadPackage.inserted_at)}</span>
              </div>
            )}
            {loadPackage.elapsed_seconds != null && (
              <div className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                <Clock className="h-3.5 w-3.5" />
                <span>{loadPackage.elapsed_seconds.toFixed(2)}s</span>
              </div>
            )}
          </div>
        </div>

        {/* Tab Navigation */}
        <Tabs
          tabs={[
            { id: "overview", label: "Metrics & Rows Breakdown", icon: <Activity className="h-3.5 w-3.5" /> },
            { id: "jobs", label: `Job Files (${jobs.length})`, icon: <Layers className="h-3.5 w-3.5" /> },
            { id: "log", label: "Native dlt Log", icon: <FileCode className="h-3.5 w-3.5" /> },
          ]}
          activeTab={activeTab}
          onChange={(tab) => setActiveTab(tab as "overview" | "jobs" | "log")}
          ariaLabel="Load package tabs"
          size="sm"
        />

        {/* Tab 1: Overview & Rows Breakdown */}
        {activeTab === "overview" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-surface p-3.5">
                <span className="text-xs text-text-muted">Total Rows for this Load</span>
                <p className="mt-1 font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400">
                  {loadPackage.rows != null ? (loadPackage.rows > 0 ? `+${loadPackage.rows.toLocaleString()}` : "0 (Upsert / Incremental)") : "—"}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-3.5">
                <span className="text-xs text-text-muted">Destination Table</span>
                <p className="mt-1 font-mono text-sm font-semibold text-text-primary truncate">
                  raw.{destTable}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-surface p-3.5">
                <span className="text-xs text-text-muted">Execution Duration</span>
                <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
                  {loadPackage.elapsed_seconds != null ? `${loadPackage.elapsed_seconds.toFixed(2)} seconds` : "—"}
                </p>
              </div>
            </div>

            {/* Table-by-Table Row Counts from dlt Normalize Trace */}
            <div className="rounded-lg border border-border overflow-hidden">
              <div className="bg-surface-subtle px-4 py-2.5 border-b border-border flex items-center justify-between">
                <span className="text-xs font-semibold text-text-primary">
                  dlt Normalize Step Row Counts ({rowCountEntries.length} tables)
                </span>
                <span className="text-2xs text-text-muted">
                  Source: <code className="font-mono text-xs">pipeline.last_trace.last_normalize_info</code>
                </span>
              </div>
              {rowCountEntries.length > 0 ? (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-surface text-text-muted uppercase text-3xs tracking-wider">
                    <tr>
                      <th className="px-4 py-2">Resource / Target Table</th>
                      <th className="px-4 py-2">Type</th>
                      <th className="px-4 py-2 text-right">Rows Processed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-surface">
                    {rowCountEntries.map(([tname, cnt]) => {
                      const isSystem = tname.startsWith("_dlt");
                      return (
                        <tr key={tname} className="hover:bg-surface-subtle/50 transition-colors">
                          <td className="px-4 py-2.5 font-mono font-medium text-text-primary">
                            {tname}
                          </td>
                          <td className="px-4 py-2.5">
                            {isSystem ? (
                              <span className="rounded bg-surface-light px-1.5 py-0.5 text-3xs text-text-secondary font-mono">
                                dlt system
                              </span>
                            ) : (
                              <span className="rounded bg-brand-subtle px-1.5 py-0.5 text-3xs text-brand font-mono font-medium">
                                raw table
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            +{cnt.toLocaleString()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <div className="p-6 text-center text-xs text-text-muted">
                  No table breakdown recorded for this load.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Job Files */}
        {activeTab === "jobs" && (
          <div className="rounded-lg border border-border overflow-hidden">
            <div className="bg-surface-subtle px-4 py-2.5 border-b border-border flex items-center justify-between">
              <span className="text-xs font-semibold text-text-primary">
                Individual Job Files in Load Package ({jobs.length})
              </span>
              <span className="text-2xs text-text-muted">
                Source: <code className="font-mono text-xs">load_package.jobs</code>
              </span>
            </div>
            {jobs.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-surface text-text-muted uppercase text-3xs tracking-wider">
                    <tr>
                      <th className="px-4 py-2">Job File ID</th>
                      <th className="px-4 py-2">Table</th>
                      <th className="px-4 py-2">Format</th>
                      <th className="px-4 py-2">Size</th>
                      <th className="px-4 py-2">Duration</th>
                      <th className="px-4 py-2">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-surface">
                    {jobs.map((job, idx) => (
                      <tr key={job.job_id || idx} className="hover:bg-surface-subtle/50 transition-colors">
                        <td className="px-4 py-2.5 font-mono text-xs text-text-primary truncate max-w-cell-id" title={job.job_id}>
                          {job.job_id}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-text-secondary">
                          {job.table_name || "—"}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="rounded bg-surface-subtle border border-border px-1.5 py-0.5 font-mono text-3xs text-text-muted uppercase">
                            {job.file_format || "csv"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-text-muted">
                          {formatBytes(job.file_size)}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-text-muted">
                          {job.elapsed ? `${job.elapsed.toFixed(2)}s` : "—"}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-3xs font-medium ${
                            job.state === "completed_jobs" || !job.state
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                              : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400"
                          }`}>
                            {job.state === "completed_jobs" || !job.state ? "Completed" : "Failed"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-text-muted">
                <FileText className="h-8 w-8 text-text-muted/40 mx-auto mb-2" />
                <p>No individual file jobs metadata captured for this package.</p>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Native dlt Log */}
        {activeTab === "log" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-text-muted">
                Native standard report generated by <code className="font-mono text-xs">load_info.asstr(verbosity=2)</code>
              </span>
              {hasRawLog && (
                <Button variant="secondary" size="sm" onClick={handleCopyLog}>
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy Log</span>
                    </>
                  )}
                </Button>
              )}
            </div>
            {hasRawLog ? (
              <div className="rounded-lg border border-border bg-surface-subtle p-4 font-mono text-xs text-text-primary shadow-xs overflow-x-auto max-h-code-panel whitespace-pre leading-relaxed overscroll-contain">
                {loadPackage.summary_text}
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-surface-subtle p-8 text-center text-xs text-text-muted">
                No raw dlt log string captured for this load package.
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex justify-end pt-2 border-t border-border">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}
