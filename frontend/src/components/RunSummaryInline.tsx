"use client";

import { useEffect, useState, useRef } from "react";
import { AlertCircle, CheckCircle2, ExternalLink, Loader2, RefreshCw, Terminal, X } from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { apiRunLogs } from "@/lib/api";
import { stripAnsi } from "@/lib/ansi";
import { runtimeConfig } from "@/shared/config/runtime";
import { LogDiagnosticianBox } from "@/components/dlt/LogDiagnosticianBox";

export interface RunSummaryInlineProps {
  dagId: string;
  runId: string;
  taskId?: string;
  state?: string;
  duration?: number | null;
  startDate?: string | null;
  compact?: boolean;
  onClose?: () => void;
  className?: string;
}

export function RunSummaryInline({
  dagId,
  runId,
  taskId: explicitTaskId,
  state: initialState = "running",
  duration,
  startDate,
  compact = false,
  onClose,
  className = "",
}: RunSummaryInlineProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState(initialState);
  const [errorSummary, setErrorSummary] = useState<string | null>(null);
  const [successSummary, setSuccessSummary] = useState<string | null>(null);
  const [taskId, setTaskId] = useState<string | null>(explicitTaskId || null);
  const [lastLines, setLastLines] = useState<string[]>([]);

  // Smooth scroll into view when expanded or runId changes
  useEffect(() => {
    if (containerRef.current) {
      const timer = setTimeout(() => {
        containerRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [runId]);

  const airflowBaseUrl = runtimeConfig.airflowUrl;
  const airflowUrl = taskId
    ? `${airflowBaseUrl}/dags/${dagId}/runs/${encodeURIComponent(runId)}/tasks/${encodeURIComponent(taskId)}`
    : `${airflowBaseUrl}/dags/${dagId}/runs/${encodeURIComponent(runId)}`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const targetTask = explicitTaskId || (dagId === "adhoc_ingest" ? "dlt_ingest" : undefined);
    apiRunLogs(dagId, runId, targetTask)
      .then((res) => {
        if (cancelled) return;
        setState(res.state || initialState);
        setTaskId(res.task_id || targetTask || null);

        // Process error message
        if (res.state === "failed") {
          if (res.error_summary) {
            setErrorSummary(stripAnsi(res.error_summary));
          } else {
            // Find error line in raw lines
            const lines = res.lines || [];
            const errLine = lines.reverse().find((l) => {
              const stripped = stripAnsi(l).toLowerCase();
              return (
                stripped.includes("error") ||
                stripped.includes("fail") ||
                stripped.includes("exception")
              );
            });
            setErrorSummary(errLine ? stripAnsi(errLine) : `Task execution failed in DAG ${dagId}`);
          }
        } else if (res.state === "success") {
          if (res.success_summary) {
            setSuccessSummary(stripAnsi(res.success_summary));
          } else {
            setSuccessSummary("Execution completed successfully");
          }
        }

        // Save last 2 clean lines for context
        const cleanLines = (res.lines || [])
          .map(stripAnsi)
          .map((l) => l.trim())
          .filter(
            (l) =>
              l.length > 0 &&
              !l.startsWith("::") &&
              !l.includes("Log message source") &&
              !l.includes("Filling up the DagBag") &&
              !l.includes("DAG bundles loaded")
          );
        setLastLines(cleanLines.slice(-3));
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorSummary(err instanceof Error ? err.message : "Failed to load run details");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [dagId, runId, initialState, explicitTaskId]);

  const isSuccess = state === "success";
  const isFailed = state === "failed";
  const isRunning = state === "running" || state === "queued";

  return (
    <div
      ref={containerRef}
      className={`rounded-lg border transition-all duration-200 text-left ${
        isFailed
          ? "border-danger/30 bg-danger-light/30 text-text-primary"
          : isSuccess
          ? "border-success/30 bg-success-light/20 text-text-primary"
          : "border-warning/30 bg-warning-light/20 text-text-primary"
      } ${compact ? "p-2.5 my-1" : "p-3.5 my-2"} ${className}`}
    >
      {/* Top Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Status Badge (Đồng bộ 100% với cột STATE) */}
          <StatusBadge
            status={
              isSuccess
                ? "success"
                : isFailed
                ? "danger"
                : isRunning
                ? "warning"
                : "default"
            }
            label={state}
          />

          {duration != null && (
            <span className="text-2xs font-mono text-text-secondary">
              • {Math.round(duration)}s
            </span>
          )}

          {taskId && !compact && (
            <span className="text-2xs font-mono text-text-muted">
              • task: <strong className="text-text-primary font-semibold">{taskId}</strong>
            </span>
          )}
        </div>

        {/* Action Link to Airflow 3 */}
        <div className="flex items-center gap-1.5 shrink-0">
          <a
            href={airflowUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-3xs font-medium px-2 py-0.5 rounded border border-border bg-surface text-text-secondary hover:text-primary hover:border-primary/40 hover:bg-surface-hover transition-colors shadow-2xs"
            title="Open task instance in Airflow 3 Web UI for full log details"
          >
            <span>Airflow 3</span>
            <ExternalLink size={10} />
          </a>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="size-5 rounded flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-surface transition-colors cursor-pointer"
              title="Close summary"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Body: Concise Summary or Error Message */}
      <div className="mt-2">
        {loading ? (
          <div className="flex items-center gap-1.5 text-2xs text-text-secondary py-1">
            <Loader2 size={12} className="animate-spin text-primary" />
            <span>Loading summary...</span>
          </div>
        ) : isFailed ? (
          <div className="space-y-1">
            <div className="flex items-start gap-1.5 text-danger font-medium text-xs">
              <AlertCircle size={13} className="shrink-0 mt-0.5" />
              <span className="break-words line-clamp-3 font-mono text-2xs">
                {errorSummary || "Task failed during execution."}
              </span>
            </div>
            {lastLines.length > 0 && (
              <div className="rounded bg-black/5 dark:bg-black/40 p-1.5 text-3xs font-mono text-text-secondary overflow-hidden">
                {lastLines.map((l, i) => (
                  <div key={i} className="truncate">
                    {l}
                  </div>
                ))}
              </div>
            )}
            <LogDiagnosticianBox
              logSnippet={[errorSummary || "", ...lastLines].filter(Boolean).join("\n")}
              entityId={`${dagId}:${runId}`}
              className="mt-2.5"
            />
          </div>
        ) : isSuccess ? (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-success font-medium text-2xs">
              <CheckCircle2 size={12} className="shrink-0" />
              <span className="truncate">
                {successSummary || "Execution finished successfully without errors."}
              </span>
            </div>
            {lastLines.length > 0 && (
              <div className="rounded bg-black/5 dark:bg-black/20 p-1.5 text-3xs font-mono text-text-secondary">
                {lastLines.slice(-2).map((l, i) => (
                  <div key={i} className="truncate">
                    {l}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-warning-dark font-medium text-2xs">
            <Loader2 size={12} className="animate-spin shrink-0 text-warning" />
            <span>Executing task on worker. Logs streaming in background...</span>
          </div>
        )}
      </div>
    </div>
  );
}
