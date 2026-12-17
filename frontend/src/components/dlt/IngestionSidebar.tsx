"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  Database,
  Search,
  Plus,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  History,
  ExternalLink,
  Table as TableIcon,
  FolderInput,
  Network,
  Loader2,
  PanelLeft,
  Pencil,
  Trash2,
} from "lucide-react";
import { StatusBadge, type BadgeStatus } from "@/components/ui/StatusBadge";
import { StatusHistoryDots, type StatusRunItem } from "@/components/ui/StatusHistoryDots";
import type { SourceRuntimeStatus, DagRunRecord } from "@/lib/api";
import { runtimeConfig } from "@/shared/config/runtime";
import { useResizableSidebar } from "@/shared/lib/useResizableSidebar";
import { SidebarResizeHandle } from "@/components/layout/SidebarResizeHandle";
import { formatRelativeTime } from "@/lib/format";

export interface ConnectionGroup {
  name: string;
  type: string;
  isMultiEntity: boolean;
  sources: SourceRuntimeStatus[];
  managed?: boolean;
  dbType?: string;
  host?: string;
  database?: string;
}

interface IngestionSidebarProps {
  connectionGroups: ConnectionGroup[];
  selectedSourceName: string | null;
  onSelectSource: (sourceName: string) => void;
  onNewSource: () => void;
  onNewConnection?: () => void;
  onEditConnection?: (connName: string) => void;
  onDeleteConnection?: (connName: string) => void;
  onAddSourceForConnection?: (connName: string) => void;
  onRefresh: () => void;
  isLoading: boolean;
  recentRuns?: DagRunRecord[];
  recentRunsLoading?: boolean;
  onRefetchRuns?: () => void;
  onOpenRunDrawer?: (run: { dagId: string; dagRunId: string; taskId?: string }) => void;
  sourceRunsMap?: Record<string, StatusRunItem[]>;
  allRuns?: DagRunRecord[];
  selectedRunId?: string | null;
  onSelectRun?: (run: { dag_id: string; dag_run_id: string }) => void;
  title?: string;
  sectionTitle?: string;
  newButtonLabel?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  onGroupAdd?: (groupName: string) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

const STORAGE_KEY = "dp_dlt_expanded_connections";

function getTaskStatusBadge(state: SourceRuntimeStatus["task_state"]): {
  status: BadgeStatus;
  label: string;
} {
  switch (state) {
    case "success":
      return { status: "success", label: "Success" };
    case "running":
      return { status: "info", label: "Running" };
    case "failed":
      return { status: "danger", label: "Failed" };
    case "queued":
      return { status: "warning", label: "Queued" };
    default:
      return { status: "default", label: state || "Ready" };
  }
}

export function IngestionSidebar({
  connectionGroups,
  selectedSourceName,
  onSelectSource,
  onNewSource,
  onNewConnection,
  onEditConnection,
  onDeleteConnection,
  onAddSourceForConnection,
  onRefresh,
  isLoading,
  recentRuns = [],
  recentRunsLoading = false,
  onRefetchRuns,
  onOpenRunDrawer,
  sourceRunsMap,
  allRuns,
  selectedRunId,
  onSelectRun,
  title,
  sectionTitle,
  newButtonLabel,
  searchPlaceholder,
  emptyMessage,
  onGroupAdd,
  isCollapsed = false,
  onToggleCollapse,
}: IngestionSidebarProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedConnections, setExpandedConnections] = useState<Record<string, boolean>>({});
  const [historyExpanded, setHistoryExpanded] = useState(true);
  const { width: sidebarWidth, isResizing, handleStartResize, handleResetWidth } =
    useResizableSidebar("dp_ingestion_sidebar_width");

  // Khởi tạo trạng thái mở/đóng từ localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        setExpandedConnections(JSON.parse(saved));
      } else {
        const initial: Record<string, boolean> = {};
        connectionGroups.forEach((g) => {
          initial[g.name] = true;
        });
        setExpandedConnections(initial);
      }
    } catch {
      // ignore
    }
  }, [connectionGroups]);

  const toggleConnection = (connName: string) => {
    setExpandedConnections((prev) => {
      const next = { ...prev, [connName]: !prev[connName] };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredGroups = useMemo(() => {
    if (!q) return connectionGroups;
    return connectionGroups
      .map((group) => {
        const matchesGroup =
          group.name.toLowerCase().includes(q) || group.type.toLowerCase().includes(q);
        const filteredSources = group.sources.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.table.toLowerCase().includes(q) ||
            s.dest_table.toLowerCase().includes(q)
        );
        if (matchesGroup) return group;
        if (filteredSources.length > 0) {
          return { ...group, sources: filteredSources };
        }
        return null;
      })
      .filter((g): g is ConnectionGroup => g !== null);
  }, [connectionGroups, q]);


  const runsByDagId = useMemo(() => {
    const map = new Map<string, StatusRunItem[]>();
    recentRuns.forEach((r) => {
      if (!r.dag_id || r.dag_id === "adhoc_ingest") return;
      const list = map.get(r.dag_id) || [];
      list.push({
        id: r.dag_run_id,
        state: r.state,
        date: r.start_date || r.logical_date,
        duration: r.duration,
      });
      map.set(r.dag_id, list);
    });
    return map;
  }, [recentRuns]);

  return (
    <aside
      style={{ width: isCollapsed ? undefined : `${sidebarWidth}px` }}
      className={`shrink-0 border-r border-border bg-surface flex-col h-full select-none relative ${
        isCollapsed ? "hidden" : "hidden md:flex"
      } ${isResizing ? "transition-none" : "transition-width duration-75"}`}
    >
      {/* Top: Search & Header */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
        {/* Search Box */}
        <div className="relative">
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={searchPlaceholder || "Search sources, tables..."}
            className="w-full rounded-md border border-border bg-bg-app py-2 pl-8 pr-2.5 text-13 text-text-primary placeholder:text-text-disabled focus:border-primary focus:bg-surface focus:outline-none"
          />
        </div>

        {/* Section Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderInput size={18} className="text-primary shrink-0" aria-hidden="true" />
            <span className="text-sm font-semibold text-text-primary whitespace-nowrap">
              {title || "Database Sources"}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh"
              className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
            >
              <RefreshCw
                size={14}
                className={isLoading ? "animate-spin" : ""}
                aria-hidden="true"
              />
            </button>
            {onToggleCollapse && (
              <button
                type="button"
                id="btn-dlt-collapse-sidebar"
                onClick={onToggleCollapse}
                aria-label="Collapse sources catalog"
                title="Collapse sources catalog"
                className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
              >
                <PanelLeft size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Subheader CONNECTIONS */}
        <div className="mb-1.5 flex items-center justify-between border-b border-border px-2 pb-2">
          <span className="text-2xs font-bold uppercase tracking-wider text-text-secondary">
            {sectionTitle || "CONNECTIONS"}
          </span>
          <button
            type="button"
            onClick={onNewConnection || onNewSource}
            className="flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-primary transition-colors cursor-pointer"
          >
            <Plus size={16} aria-hidden="true" />
            <span>{newButtonLabel || (onNewConnection ? "New Connection" : "New")}</span>
          </button>
        </div>

        {/* Connection Accordions */}
        <div className="space-y-3">
          {filteredGroups.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-4 text-center space-y-2">
              <p className="text-xs text-text-secondary">
                {emptyMessage || "No database connections configured yet."}
              </p>
              {onNewConnection && (
                <button
                  type="button"
                  onClick={onNewConnection}
                  className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-2xs font-medium text-white hover:bg-primary/90 transition-colors cursor-pointer"
                >
                  <Plus size={13} aria-hidden="true" />
                  <span>Add Database Connection</span>
                </button>
              )}
            </div>
          ) : (
            filteredGroups.map((group) => {
              const isOpen = expandedConnections[group.name] ?? true;
              const dbBadge =
                group.dbType === "postgres"
                  ? "PG"
                  : group.dbType === "mysql"
                  ? "MySQL"
                  : group.dbType === "mssql"
                  ? "MSSQL"
                  : null;
              return (
                <div key={group.name} className="space-y-0.5">
                  {/* Connection Header Accordion */}
                  <div
                    className="group/conn flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary hover:bg-bg/50"
                    title={group.host ? `${group.dbType || group.type}://${group.host}/${group.database || ""}` : group.name}
                  >
                    <button
                      type="button"
                      onClick={() => toggleConnection(group.name)}
                      className="flex items-center gap-1.5 min-w-0 flex-1 cursor-pointer focus-visible:outline-none"
                    >
                      {isOpen ? <ChevronDown size={14} className="text-text-secondary shrink-0" /> : <ChevronRight size={14} className="text-text-secondary shrink-0" />}
                      <Database size={14} className="text-text-secondary shrink-0" />
                      <span className="truncate text-xs font-semibold uppercase tracking-wider text-text-secondary">
                        {group.name}
                      </span>
                      {dbBadge && (
                        <span className="shrink-0 rounded bg-bg border border-border px-1 py-0.5 text-3xs font-mono font-medium text-text-muted normal-case">
                          {dbBadge}
                        </span>
                      )}
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0 ml-1">
                      {onAddSourceForConnection && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddSourceForConnection(group.name);
                          }}
                          className="flex size-5 items-center justify-center rounded p-0.5 text-text-secondary opacity-0 group-hover/conn:opacity-100 hover:bg-primary-light hover:text-primary transition-all cursor-pointer"
                          title={`Add table source to ${group.name}`}
                        >
                          <Plus size={13} aria-hidden="true" />
                        </button>
                      )}
                      {onEditConnection && group.managed && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditConnection(group.name);
                          }}
                          className="flex size-5 items-center justify-center rounded p-0.5 text-text-secondary opacity-0 group-hover/conn:opacity-100 hover:bg-bg hover:text-text-primary transition-all cursor-pointer"
                          title={`Edit connection ${group.name}`}
                        >
                          <Pencil size={11} aria-hidden="true" />
                        </button>
                      )}
                      {onDeleteConnection && group.managed && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteConnection(group.name);
                          }}
                          className="flex size-5 items-center justify-center rounded p-0.5 text-text-secondary opacity-0 group-hover/conn:opacity-100 hover:bg-danger/10 hover:text-danger transition-all cursor-pointer"
                          title={`Delete connection ${group.name}`}
                        >
                          <Trash2 size={11} aria-hidden="true" />
                        </button>
                      )}
                      {onGroupAdd && group.name === "LANDING_FILES" && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onGroupAdd(group.name);
                          }}
                          className="flex size-5 items-center justify-center rounded p-0.5 text-text-secondary hover:bg-primary-light hover:text-primary transition-colors cursor-pointer"
                          title="Upload files to Landing Zone"
                        >
                          <Plus size={13} aria-hidden="true" />
                        </button>
                      )}
                      <span className="text-3xs font-mono font-normal text-text-disabled pl-0.5">
                        {group.sources.length}
                      </span>
                    </div>
                  </div>

                  {/* Table Sources List */}
                  {isOpen && (
                    <ul className="space-y-0.5 pl-3">
                      {group.sources.map((source) => {
                        const isSelected = selectedSourceName === source.name;
                        let sourceRuns: StatusRunItem[] = [];
                        if (sourceRunsMap && sourceRunsMap[source.name]) {
                          sourceRuns = sourceRunsMap[source.name];
                        } else if (source.dag_id && source.dag_id !== "adhoc_ingest" && runsByDagId.has(source.dag_id)) {
                          sourceRuns = runsByDagId.get(source.dag_id)!;
                        } else if (source.dag_run && source.dag_run.dag_run_id) {
                          sourceRuns = [{
                            id: source.dag_run.dag_run_id,
                            state: source.dag_run.state || "unknown",
                            date: source.dag_run.start_date || undefined,
                          }];
                        } else if (source.task_state && source.task_state !== "not_run" && source.task_state !== "unassigned") {
                          sourceRuns = [{ id: "latest", state: source.task_state }];
                        }

                        return (
                          <li key={source.name}>
                            <div
                              className={`group flex flex-col justify-center rounded-md py-1.5 pl-3 pr-2 transition-colors ${
                                isSelected
                                  ? "bg-primary-light font-semibold text-primary"
                                  : "text-text-primary hover:bg-bg"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => onSelectSource(source.name)}
                                className="flex w-full items-center gap-2 truncate text-left focus-visible:outline-none cursor-pointer"
                                title={`Source Identifier: ${source.name}\nSource Table: ${source.table}\nTarget Table: raw.${source.dest_table}`}
                              >
                                <TableIcon
                                  size={14}
                                  className={`shrink-0 ${
                                    isSelected ? "text-primary" : "text-text-secondary"
                                  }`}
                                  aria-hidden="true"
                                />
                                <span
                                  className={`truncate text-13 font-normal ${
                                    isSelected ? "font-semibold text-primary" : "text-text-primary"
                                  }`}
                                >
                                  {source.name}
                                </span>
                              </button>
                              <div className="mt-1 pl-5.5 flex items-center">
                                <StatusHistoryDots
                                  runs={sourceRuns}
                                  limit={8}
                                  size="sm"
                                  onSelectRun={(runId) => {
                                    onSelectSource(source.name);
                                    if (onSelectRun) {
                                      const pool = allRuns || recentRuns || [];
                                      const targetRun = pool.find((r) => r.dag_run_id === runId);
                                      const dagId = targetRun?.dag_id || source.dag_id || "adhoc_ingest";
                                      onSelectRun({
                                        dag_id: dagId,
                                        dag_run_id: runId,
                                      });
                                    }
                                  }}
                                />
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Bottom: Run History Timeline (VS Code Git Graph Style) */}
      <div className="border-t border-border flex flex-col shrink-0 bg-surface">
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-border/70 bg-bg/40">
          <button
            type="button"
            onClick={() => setHistoryExpanded((p) => !p)}
            className="flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wider text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
          >
            {historyExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <History size={13} className="text-primary shrink-0" />
            <span>Run History</span>
            <span className="text-3xs font-mono font-normal px-1 py-0.2 rounded bg-bg text-text-secondary border border-border">
              {recentRuns.length}
            </span>
          </button>
          <div className="flex items-center gap-1">
            {onRefetchRuns && (
              <button
                type="button"
                onClick={onRefetchRuns}
                aria-label="Refresh Runs"
                className="size-5 flex items-center justify-center rounded text-text-secondary hover:text-text-primary hover:bg-bg transition-colors cursor-pointer"
                title="Refresh Run History"
              >
                <RefreshCw size={11} className={recentRunsLoading ? "animate-spin" : ""} />
              </button>
            )}
            <a
              href={runtimeConfig.airflowUrl || undefined}
              target="_blank"
              rel="noreferrer"
              className="size-5 flex items-center justify-center rounded text-text-secondary hover:text-primary hover:bg-bg transition-colors"
              title="Open Airflow 3 Web UI (Full History)"
            >
              <ExternalLink size={11} />
            </a>
          </div>
        </div>

        {/* Timeline List (Max 50) */}
        {historyExpanded && (
          <div className="h-64 overflow-y-auto p-2 space-y-1">
            {recentRuns.length === 0 ? (
              <div className="py-8 text-center text-xs text-text-disabled">
                No recent runs recorded
              </div>
            ) : (
              recentRuns.slice(0, 50).map((run, idx) => {
                const isSelected = selectedRunId ? selectedRunId === run.dag_run_id : false;
                const isSuccess = run.state === "success";
                const isFailed = run.state === "failed";
                const isRunning = run.state === "running";
                const durationSec = run.duration ? `${Math.round(run.duration)}s` : null;

                // Compute time ago
                const timeAgo = run.start_date ? formatRelativeTime(run.start_date) : "pending";

                return (
                  <button
                    key={`${run.dag_id}-${run.dag_run_id}-${idx}`}
                    type="button"
                    onClick={() => {
                      if (onSelectRun && run.dag_id) {
                        onSelectRun({ dag_id: run.dag_id, dag_run_id: run.dag_run_id });
                      }
                    }}
                    className={`group flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-primary-light text-primary font-semibold"
                        : "hover:bg-bg text-text-primary"
                    }`}
                    title={`DAG: ${run.dag_id}\nRun ID: ${run.dag_run_id}\nState: ${run.state}`}
                  >
                    {/* Left: Pipeline / DAG Icon */}
                    <Network
                      size={14}
                      className={`shrink-0 ${
                        isSelected ? "text-primary" : "text-text-secondary group-hover:text-primary"
                      } transition-colors`}
                      aria-hidden="true"
                    />

                    {/* Middle: Name & Relative Time */}
                    <div className="min-w-0 flex-1">
                      <span
                        className={`truncate text-xs block ${
                          isSelected ? "font-semibold text-primary" : "font-normal text-text-primary"
                        }`}
                        title={run.dag_id}
                      >
                        {(() => {
                          const conf = (run as any).conf;
                          const targetLabel = conf?.file || conf?.source || conf?.table || conf?.dest_table;
                          if (run.dag_id === "adhoc_ingest" && targetLabel) {
                            return `${targetLabel} (adhoc)`;
                          }
                          return run.dag_id;
                        })()}
                      </span>
                      <div className="flex items-center gap-1.5 text-3xs text-text-disabled font-mono mt-0.5">
                        <span>{timeAgo}</span>
                        {durationSec && (
                          <>
                            <span>•</span>
                            <span>{durationSec}</span>
                          </>
                        )}
                        {isRunning && (
                          <span className="text-primary font-semibold animate-pulse">• running</span>
                        )}
                        {isFailed && (
                          <span className="text-danger font-semibold">• failed</span>
                        )}
                      </div>
                    </div>

                    {/* Right: Visual Status Dot */}
                    <div className="shrink-0 flex items-center justify-center pl-1">
                      {isRunning ? (
                        <Loader2 size={12} className="animate-spin text-primary shrink-0" />
                      ) : isSuccess ? (
                        <span className="size-2 rounded-full bg-success shrink-0" title="Success" />
                      ) : isFailed ? (
                        <span className="size-2 rounded-full bg-danger shrink-0" title="Failed" />
                      ) : (
                        <span className="size-2 rounded-full bg-warning shrink-0" title="Queued" />
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* Footer note */}
        <div className="px-3 py-1.5 border-t border-border/60 bg-bg/30 flex items-center justify-between text-3xs text-text-disabled font-mono">
          <span>Showing max 50 runs</span>
          <a
              href={runtimeConfig.airflowUrl || undefined}
            target="_blank"
            rel="noreferrer"
            className="hover:text-primary transition-colors flex items-center gap-0.5 text-text-secondary"
          >
            <span>Airflow 3</span>
            <ExternalLink size={10} />
          </a>
        </div>
      </div>

      <SidebarResizeHandle
        onMouseDown={handleStartResize}
        onDoubleClick={handleResetWidth}
      />
    </aside>
  );
}
