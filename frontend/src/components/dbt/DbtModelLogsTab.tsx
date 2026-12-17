"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Terminal,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  GitBranch,
  Database,
  Calendar,
  Zap,
  Info,
} from "lucide-react";
import RunTerminal from "@/components/RunTerminal";
import { apiGetModelExecutionMeta } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { NodeRunStatus } from "@/components/LineageGraph";

export interface DbtModelLogsTabProps {
  modelName: string;
  targetTable: string;
  layer: string;
  materialized: string;
  runStatus?: NodeRunStatus;
  runInfo?: {
    dagId: string;
    runId: string;
    taskId: string;
    action: string;
    timestamp?: string;
  } | null;
  onRefresh?: () => void;
  onRunAction?: (action: "build" | "test") => void;
  onTerminalStateChange?: (state: "success" | "failed") => void;
}

export function DbtModelLogsTab({
  modelName,
  targetTable,
  layer,
  materialized,
  runStatus,
  runInfo,
  onRefresh,
  onRunAction,
  onTerminalStateChange,
}: DbtModelLogsTabProps) {
  const queryClient = useQueryClient();
  // Default is CLOSED (HIDE) as requested by user
  const [isLogsOpen, setIsLogsOpen] = useState(false);
  const currentRunKey = `${modelName}:${runInfo?.runId ?? ""}`;
  const [terminalStateEntry, setTerminalStateEntry] = useState<{ key: string; state: string } | null>(null);
  const terminalState = terminalStateEntry?.key === currentRunKey ? terminalStateEntry.state : null;

  // Fetch zero-scan execution metadata (from run_results.json)
  const { data: execMeta, isLoading: isMetaLoading } = useQuery({
    queryKey: ["model", "execution-meta", modelName],
    queryFn: () => apiGetModelExecutionMeta(modelName),
    staleTime: 5000,
  });

  const isTerminalFinished = terminalState === "success" || terminalState === "failed";
  const isRunning = !isTerminalFinished && runStatus === "running";
  const effectiveStatus = isRunning
    ? "running"
    : terminalState === "success"
      ? "success"
      : terminalState === "failed"
        ? "error"
        : execMeta?.status || (runStatus === "success" ? "success" : runStatus === "failed" ? "error" : null);
  const isSuccess = effectiveStatus === "success";
  const isFailed = effectiveStatus === "error";
  const isSkipped = effectiveStatus === "skipped";

  const formattedBuiltAt = execMeta?.generated_at
    ? formatDateTime(execMeta.generated_at)
    : null;

  return (
    <div className="flex flex-col h-full space-y-4">
      {/* 1. Execution & Freshness Overview Card (100% Zero-Scan Metadata) */}
      <div className="rounded-xl border border-border bg-surface p-4 space-y-3.5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-3">
            {isRunning && (
              <div className="flex size-9 items-center justify-center rounded-lg bg-warning/10 text-warning border border-warning/30">
                <Loader2 className="size-5 animate-spin" />
              </div>
            )}
            {isSuccess && (
              <div className="flex size-9 items-center justify-center rounded-lg bg-success/10 text-success border border-success/30">
                <CheckCircle2 className="size-5" />
              </div>
            )}
            {isFailed && (
              <div className="flex size-9 items-center justify-center rounded-lg bg-danger/10 text-danger border border-danger/30">
                <XCircle className="size-5" />
              </div>
            )}
            {isSkipped && (
              <div className="flex size-9 items-center justify-center rounded-lg bg-warning/10 text-warning border border-warning/30">
                <Clock className="size-5 text-warning" />
              </div>
            )}
            {!isRunning && !isSuccess && !isFailed && !isSkipped && (
              <div className="flex size-9 items-center justify-center rounded-lg bg-bg text-text-disabled border border-border">
                <Terminal className="size-5" />
              </div>
            )}

            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-text-primary font-mono">{modelName}</h4>
                {isRunning && (
                  <span className="rounded-full bg-warning/15 px-2 py-0.5 text-2xs font-bold text-warning border border-warning/30">
                    RUNNING
                  </span>
                )}
                {isSuccess && (
                  <span className="rounded-full bg-success/15 px-2 py-0.5 text-2xs font-bold text-success border border-success/30">
                    SUCCESS
                  </span>
                )}
                {isFailed && (
                  <span className="rounded-full bg-danger/15 px-2 py-0.5 text-2xs font-bold text-danger border border-danger/30">
                    FAILED
                  </span>
                )}
                {isSkipped && (
                  <span className="rounded-full bg-warning/15 px-2 py-0.5 text-2xs font-bold text-warning border border-warning/30">
                    SKIPPED
                  </span>
                )}
                {!isRunning && !isSuccess && !isFailed && !isSkipped && (
                  <span className="rounded-full bg-bg px-2 py-0.5 text-2xs font-semibold text-text-secondary border border-border">
                    NOT BUILT YET
                  </span>
                )}
              </div>
              <p className="text-xs text-text-secondary mt-0.5">
                Target: <code className="font-mono text-primary font-semibold">{targetTable}</code> • Layer: <span className="uppercase font-semibold">{layer}</span> ({materialized})
              </p>
            </div>
          </div>
        </div>

        {/* Zero-Scan Metadata Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <div className="rounded-lg border border-border bg-bg/50 p-2.5 space-y-1">
            <span className="text-2xs uppercase font-bold tracking-wider text-text-secondary flex items-center gap-1">
              <Calendar size={11} className="text-primary" />
              <span>Last Built At</span>
            </span>
            <p className="font-mono text-xs font-semibold text-text-primary truncate">
              {formattedBuiltAt || "Never"}
            </p>
          </div>

          <div className="rounded-lg border border-border bg-bg/50 p-2.5 space-y-1">
            <span className="text-2xs uppercase font-bold tracking-wider text-text-secondary flex items-center gap-1">
              <Zap size={11} className="text-primary" />
              <span>Build Duration</span>
            </span>
            <p className="font-mono text-xs font-semibold text-text-primary truncate">
              {execMeta?.execution_time !== null && execMeta?.execution_time !== undefined
                ? `${execMeta.execution_time.toFixed(2)}s`
                : "-"}
            </p>
          </div>

          <div className="rounded-lg border border-border bg-bg/50 p-2.5 space-y-1">
            <span className="text-2xs uppercase font-bold tracking-wider text-text-secondary flex items-center gap-1">
              <GitBranch size={11} className="text-primary" />
              <span>Pipeline DAG</span>
            </span>
            <p className="font-mono text-xs font-semibold text-text-primary truncate">
              {execMeta?.dag_id || runInfo?.dagId || "None"}
            </p>
          </div>

          <div className="rounded-lg border border-border bg-bg/50 p-2.5 space-y-1">
            <span className="text-2xs uppercase font-bold tracking-wider text-text-secondary flex items-center gap-1">
              <Info size={11} className="text-primary" />
              <span>Adapter Result</span>
            </span>
            <p className="font-mono text-xs text-text-secondary truncate" title={execMeta?.message || "None"}>
              {execMeta?.message || "No execution recorded"}
            </p>
          </div>
        </div>
      </div>

      {/* 2. Collapsible Terminal Logs Accordion (Default: CLOSED / HIDE) */}
      <div className="rounded-xl border border-border bg-surface overflow-hidden shadow-xs">
        <button
          type="button"
          onClick={() => setIsLogsOpen((prev) => !prev)}
          className="w-full flex items-center justify-between p-3.5 bg-surface-hover/50 hover:bg-surface-hover transition-colors text-left cursor-pointer select-none"
        >
          <div className="flex items-center gap-2">
            <Terminal className="size-4 text-primary" />
            <span className="text-xs font-bold uppercase tracking-wider text-text-primary">
              Airflow & dbt Execution Logs
            </span>
            <span className="rounded bg-bg border border-border px-1.5 py-0.5 text-2xs font-mono text-text-secondary">
              {isLogsOpen ? "Expanded" : "Collapsed"}
            </span>
          </div>

          <div className="flex items-center gap-1 text-xs font-medium text-text-secondary">
            <span>{isLogsOpen ? "Hide Logs" : "Show Logs"}</span>
            {isLogsOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </div>
        </button>

        {/* Expanded RunTerminal View */}
        {isLogsOpen && (
          <div className="p-4 border-t border-border bg-surface-light/30 animate-in fade-in duration-150">
            {runInfo?.runId ? (
              <RunTerminal
                dagId={runInfo.dagId}
                runId={runInfo.runId}
                taskId={runInfo.taskId}
                onStateChange={(state) => {
                  setTerminalStateEntry({ key: currentRunKey, state });
                  if (state === "success" || state === "failed") {
                    onTerminalStateChange?.(state);
                    void queryClient.invalidateQueries({ queryKey: ["model", "execution-meta", modelName] });
                    onRefresh?.();
                  }
                }}
              />
            ) : (
              <div className="p-8 text-center text-xs text-text-secondary flex flex-col items-center justify-center gap-2">
                <Terminal className="size-6 text-text-disabled" />
                <p className="font-medium text-text-primary">No active log stream available for this model.</p>
                <p className="text-2xs text-text-secondary">Click &quot;Build This Model&quot; or &quot;Test This Model&quot; to execute this model and view live logs.</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

