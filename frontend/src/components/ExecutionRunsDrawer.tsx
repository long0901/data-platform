"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Layers, RefreshCw, Terminal, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import RunTerminal from "@/components/RunTerminal";
import { GenericDataTable, type ColumnDef } from "@/components/ui/data/GenericDataTable";
import { apiGetDagRunTasks, apiGetDbtResults, type DbtNodeResult } from "@/lib/api";
import { runtimeConfig } from "@/shared/config/runtime";

export interface ExecutionRunsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  dagId: string;
  runId: string;
  initialType?: "logs" | "dbt";
  activeTask?: string;
  tasks?: string[];
  isIngestionOnly?: boolean;
  state?: string;
}

export default function ExecutionRunsDrawer({
  isOpen,
  onClose,
  dagId,
  runId,
  initialType = "logs",
  activeTask,
  tasks = [],
  isIngestionOnly = false,
  state,
}: ExecutionRunsDrawerProps) {
  const [currentType, setCurrentType] = useState<"logs" | "dbt">(initialType);
  const [discoveredTasks, setDiscoveredTasks] = useState<string[]>(tasks);
  const [currentTask, setCurrentTask] = useState<string>(
    activeTask || (tasks.length > 0 ? tasks[0] : "")
  );

  // Sync initialType when it changes
  useEffect(() => {
    setCurrentType(initialType);
  }, [initialType]);

  // Fetch tasks if not provided
  useEffect(() => {
    if (tasks && tasks.length > 0) {
      setDiscoveredTasks(tasks);
    } else if (dagId && runId && isOpen) {
      apiGetDagRunTasks(dagId, runId)
        .then((res) => {
          if (res?.tasks && res.tasks.length > 0) {
            setDiscoveredTasks(res.tasks);
          }
        })
        .catch(() => {});
    }
  }, [dagId, runId, tasks, isOpen]);

  // Sync currentTask when activeTask or discoveredTasks change
  useEffect(() => {
    if (activeTask) {
      setCurrentTask(activeTask);
    } else if (discoveredTasks.length > 0) {
      if (!currentTask || !discoveredTasks.includes(currentTask)) {
        if (!isIngestionOnly && discoveredTasks.includes("dbt_build")) {
          setCurrentTask("dbt_build");
        } else {
          const mainTask =
            discoveredTasks.find((t) => t !== "refresh_notify") || discoveredTasks[0];
          setCurrentTask(mainTask);
        }
      }
    }
  }, [activeTask, discoveredTasks, currentTask, isIngestionOnly]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const effectiveTasks =
    discoveredTasks.length > 0
      ? discoveredTasks
      : currentTask
      ? [currentTask]
      : [];

  return (
    <div className="relative z-modal">
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-modal-overlay bg-black/50 backdrop-blur-xs transition-opacity duration-300"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over Sheet */}
      <div className="fixed inset-y-0 right-0 z-modal flex max-w-full pl-6 sm:pl-10">
        <div className="w-screen max-w-3xl sm:max-w-4xl bg-surface shadow-2xl flex flex-col h-full border-l border-border animate-in slide-in-from-right duration-300">
          {/* Drawer Top Header Bar */}
          <div className="flex items-center justify-between border-b border-border bg-surface px-6 py-4 shrink-0">
            <div className="flex items-center gap-3">
              <div className="rounded-lg bg-primary-light p-2 text-primary">
                {currentType === "logs" ? (
                  <Terminal className="size-5" />
                ) : (
                  <Layers className="size-5" />
                )}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-text-primary text-base">
                    {currentType === "logs"
                      ? "Live Task Execution Log"
                      : "dbt Model Execution Results"}
                  </h3>
                  {state && (
                    <StatusBadge
                      status={
                        state === "success"
                          ? "success"
                          : state === "failed"
                          ? "danger"
                          : "warning"
                      }
                      label={state}
                    />
                  )}
                </div>
                <p className="font-mono text-xs text-text-secondary">
                  Run ID: {runId}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {!isIngestionOnly && (
                <div className="flex items-center rounded-lg border border-border bg-surface-light p-0.5">
                  <button
                    type="button"
                    onClick={() => setCurrentType("logs")}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      currentType === "logs"
                        ? "bg-primary text-white shadow-xs"
                        : "text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    <Terminal className="size-3.5" />
                    Live Logs
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentType("dbt")}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      currentType === "dbt"
                        ? "bg-primary text-white shadow-xs"
                        : "text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    <Layers className="size-3.5" />
                    dbt Models
                  </button>
                </div>
              )}

              <a
                href={
                  currentTask
                    ? runtimeConfig.airflowUrl ? `${runtimeConfig.airflowUrl}/dags/${dagId}/runs/${encodeURIComponent(runId)}/tasks/${encodeURIComponent(currentTask)}` : undefined
                    : runtimeConfig.airflowUrl ? `${runtimeConfig.airflowUrl}/dags/${dagId}/runs/${encodeURIComponent(runId)}` : undefined
                }
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text-secondary hover:text-primary hover:bg-surface-hover hover:border-primary/30 transition-colors shadow-2xs"
                title="Open directly in Airflow 3 Web UI"
              >
                <ExternalLink className="size-3.5" />
                <span className="hidden sm:inline">Airflow UI</span>
              </a>

              <Button
                variant="ghost"
                size="sm"
                onClick={onClose}
                className="size-8 p-0 rounded-full hover:bg-surface-hover text-text-secondary"
                aria-label="Close drawer"
              >
                <X className="size-4" />
              </Button>
            </div>
          </div>

          {/* Sub-Header: Task Tabs (only for logs mode) */}
          {currentType === "logs" && effectiveTasks.length > 0 && (
            <div className="flex items-center gap-2 border-b border-border bg-surface-light/60 px-6 py-2 shrink-0 overflow-x-auto">
              <span className="text-2xs font-semibold uppercase tracking-wider text-text-secondary shrink-0">
                Tasks:
              </span>
              <div className="flex items-center gap-1.5">
                {effectiveTasks.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setCurrentTask(t)}
                    className={`rounded-full px-2.5 py-0.5 font-mono text-2xs font-medium transition-colors ${
                      currentTask === t
                        ? "bg-primary text-white shadow-xs"
                        : "bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary border border-border"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Drawer Body Container */}
          <div className="flex-1 overflow-hidden p-6 bg-surface flex flex-col min-h-0">
            {currentType === "logs" ? (
              <div className="flex-1 min-h-0 flex flex-col">
                <RunTerminal
                  key={`${dagId}:${runId}:${currentTask}`}
                  dagId={dagId}
                  runId={runId}
                  taskId={currentTask}
                  fillHeight
                  onResolvedTask={(t) => {
                    if (!currentTask) setCurrentTask(t);
                  }}
                />
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto">
                <DbtRunResultsDetail dagId={dagId} runId={runId} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DbtRunResultsDetail({
  dagId,
  runId,
}: {
  dagId: string;
  runId: string;
}) {
  const [results, setResults] = useState<DbtNodeResult[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiGetDbtResults(dagId, runId)
      .then((res) => {
        if (!cancelled) setResults(res.results);
      })
      .catch((e) => {
        if (!cancelled)
          setError(e instanceof Error ? e.message : "Failed to load dbt results");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dagId, runId]);

  const dbtNodeColumns: ColumnDef<DbtNodeResult>[] = [
    {
      header: "Node / Model",
      accessorKey: "node",
      className: "font-mono font-medium text-text-primary text-xs",
    },
    {
      header: "Type",
      cell: (r) => (
        <span className="text-text-secondary font-sans text-xs">
          {r.resource_type || "model"}
        </span>
      ),
    },
    {
      header: "Status",
      cell: (r) => {
        const isPass = r.status === "success" || r.status === "pass";
        const isWarn = r.status === "warn" || r.status === "warning";
        const isSkipped = r.status === "skipped";
        return (
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-2xs font-medium ${
              isPass
                ? "bg-success-light text-success border border-success-border"
                : isWarn
                ? "bg-warning-light text-warning border border-warning-border"
                : isSkipped
                ? "bg-surface-light text-text-secondary border border-border"
                : "bg-danger-light text-danger border border-danger-border"
            }`}
          >
            {r.status}
          </span>
        );
      },
    },
    {
      header: "Time (s)",
      cell: (r) => (
        <span className="font-mono text-xs text-text-secondary">
          {r.execution_time !== null && r.execution_time !== undefined
            ? r.execution_time.toFixed(2)
            : "—"}
        </span>
      ),
    },
    {
      header: "Message",
      cell: (r) => (
        <span
          className="text-text-secondary max-w-xs truncate font-sans text-2xs inline-block"
          title={r.message || ""}
        >
          {r.message || "—"}
        </span>
      ),
    },
  ];

  return (
    <GenericDataTable
      title={`dbt Model Execution Summary (${dagId})`}
      columns={dbtNodeColumns}
      data={results || []}
      loading={loading}
      emptyMessage={
        error
          ? error.includes("404") || error.includes("No dbt execution results")
            ? "No per-model execution summary recorded in this run."
            : error
          : "No dbt models were executed in this run."
      }
      searchPlaceholder="Search models..."
      initialLimit={50}
      limitOptions={[50, 100, 200, 500]}
      maxHeight="max-h-run-summary"
    />
  );
}
