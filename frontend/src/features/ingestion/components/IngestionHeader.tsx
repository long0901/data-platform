"use client";

import React from "react";
import Link from "next/link";
import {
  Table as TableIcon,
  GitBranch,
  Play,
  FlaskConical,
  Clock,
  Pencil,
  Trash2,
  ExternalLink,
  Network,
  Database,
  Layers,
  MoreVertical,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { DropdownMenu, type DropdownMenuItem } from "@/components/ui/overlays/DropdownMenu";
import { StatusBadge, type BadgeStatus } from "@/components/ui/StatusBadge";
import type { ExecutionPolicy } from "@/features/ingestion/api/ingestionActivityApi";
import {
  formatConnectionName,
  type ConnectionName,
} from "@/features/ingestion/model/sourcePresentation";
import type { SourceRuntimeStatus } from "@/lib/api";
import { formatRelativeTime } from "@/lib/format";

interface IngestionHeaderProps {
  source: SourceRuntimeStatus;
  connection?: ConnectionName | null;
  kpi?: {
    task_state?: string;
    last_run_at?: string | null;
    total_rows?: number | null;
    last_load_rows?: number | null;
    cursor?: string | null;
    table_size?: string | null;
  } | null;
  showLineage: boolean;
  onToggleLineage: () => void;
  onTriggerRun: () => void;
  onTestRun: () => void;
  onEdit: () => void;
  onDelete: () => void;
  isRunning?: boolean;
  cooldownSeconds?: number;
  executionPolicy?: ExecutionPolicy | null;
}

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
    case "skipped":
      return { status: "default", label: "Skipped" };
    default:
      return { status: "default", label: state || "Ready" };
  }
}

export function IngestionHeader({
  source,
  connection,
  kpi,
  showLineage,
  onToggleLineage,
  onTriggerRun,
  onTestRun,
  onEdit,
  onDelete,
  isRunning = false,
  cooldownSeconds = 0,
  executionPolicy,
}: IngestionHeaderProps) {
  const badge = getTaskStatusBadge(source.task_state);
  const sourceConnection =
    typeof source.connection === "object"
      ? source.connection
      : { name: source.connection };
  const connName = formatConnectionName(connection || sourceConnection);

  const lastRunIso = kpi?.last_run_at || source.last_load?.inserted_at;
  const lastRunText = lastRunIso ? formatRelativeTime(lastRunIso) : "Not Run";

  const policyRetrySeconds = executionPolicy?.retry_after_seconds || 0;
  const retrySeconds = Math.max(cooldownSeconds, policyRetrySeconds);
  const isPolicyBlocked = executionPolicy?.can_run === false;
  const isRateLimited = retrySeconds > 0 || isPolicyBlocked;
  const policyTitle = executionPolicy?.reason
    ? `${executionPolicy.reason}${policyRetrySeconds > 0 ? ` Retry in ${policyRetrySeconds}s.` : ""}`
    : null;

  const moreActions: DropdownMenuItem[] = [
    {
      label: "Edit Source YAML",
      icon: <Pencil size={14} aria-hidden="true" />,
      onClick: onEdit,
    },
    {
      label: "Delete Source",
      icon: <Trash2 size={14} aria-hidden="true" />,
      onClick: onDelete,
      danger: true,
    },
  ];

  return (
    <div className="space-y-4 border-b border-border pb-4">
      {/* Top Header: Title, Metadata, Actions (Adaptive flex layout) */}
      <div className="flex flex-col gap-3.5 xl:flex-row xl:items-start xl:justify-between">
        {/* Title & Metadata */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/20">
              <TableIcon className="size-4" />
            </div>
            <h1 className="font-mono text-xl font-bold text-text-primary break-all">{source.name}</h1>
            <StatusBadge status={badge.status} label={badge.label} />
            {connName && (
              <span className="text-3xs uppercase font-semibold px-2 py-0.5 rounded bg-bg text-text-secondary border border-border shrink-0">
                {connName}
              </span>
            )}
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-text-secondary">
            <span className="flex items-center gap-1">
              Target Table:{" "}
              <Link
                href={`/postgres?schema=raw&table=${encodeURIComponent(source.dest_table)}`}
                className="font-mono text-primary font-semibold hover:underline inline-flex items-center gap-1"
                title="Open raw table in Postgres Studio"
              >
                <code>raw.{source.dest_table}</code>
                <ExternalLink size={11} className="opacity-70" />
              </Link>
            </span>
            <span className="flex items-center gap-1">
              Source Table:{" "}
              <span className="font-mono font-medium text-text-primary">{source.table}</span>
            </span>
            {source.dag_id && (
              <span className="flex items-center gap-1">
                Pipeline:{" "}
                <Link
                  href={`/pipelines?dag=${encodeURIComponent(source.dag_id)}`}
                  className="inline-flex items-center gap-1 font-mono font-medium text-primary hover:underline"
                  title="View Pipeline DAG in Pipelines Studio"
                >
                  <Network size={12} />
                  <span>{source.dag_id}</span>
                </Link>
              </span>
            )}
          </div>
        </div>

        {/* Action Toolbar: Max 3 main actions + 3-dots Dropdown Menu */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            onClick={onToggleLineage}
            className="flex items-center gap-1.5 text-text-secondary"
            title="Toggle Lineage Graph"
          >
            <GitBranch size={14} aria-hidden="true" />
            <span>{showLineage ? "Hide Lineage" : "Show Lineage"}</span>
          </Button>

          <Button
            variant="secondary"
            size="sm"
            onClick={onTestRun}
            disabled={isRunning || isRateLimited}
            className="flex items-center gap-1.5 text-text-secondary hover:text-text-primary disabled:opacity-50"
            title={
              policyTitle || (isRateLimited
                ? `Rate limit active: Please wait ${retrySeconds}s before running a test to avoid overloading the Airflow queue.`
                : "Run isolated mock test (100 sample rows into raw_smoke)"
              )
            }
          >
            {isRateLimited ? (
              <Clock size={13} className="animate-pulse text-amber-500" aria-hidden="true" />
            ) : (
              <FlaskConical size={14} aria-hidden="true" />
            )}
            <span>Test Mock{retrySeconds > 0 ? ` (${retrySeconds}s)` : ""}</span>
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={onTriggerRun}
            disabled={isRunning || isRateLimited}
            className="flex items-center gap-1.5 disabled:opacity-50"
            title={
              policyTitle || (isRateLimited
                ? `Rate limit active: Please wait ${retrySeconds}s before triggering the next run to protect the Airflow queue.`
                : "Trigger live production ingestion into schema raw"
              )
            }
          >
            {isRateLimited ? (
              <Clock size={13} className="animate-pulse text-amber-300" aria-hidden="true" />
            ) : (
              <Play size={14} aria-hidden="true" className="fill-current" />
            )}
            <span>Live Run{retrySeconds > 0 ? ` (${retrySeconds}s)` : ""}</span>
          </Button>

          {/* 3-dots Menu for Edit & Delete */}
          <DropdownMenu items={moreActions} variant="secondary" ariaLabel="More source actions" />
        </div>
      </div>

      {/* KPI Metric Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
        <div className="rounded-xl border border-border bg-surface px-3.5 py-2.5 shadow-2xs">
          <div className="text-3xs uppercase font-semibold tracking-wider text-text-disabled">Total Records</div>
          <div className="mt-1 font-mono text-sm font-bold text-text-primary">
            {kpi?.total_rows != null
              ? kpi.total_rows.toLocaleString()
              : source.raw_table?.row_count != null
              ? source.raw_table.row_count.toLocaleString()
              : "—"}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface px-3.5 py-2.5 shadow-2xs">
          <div className="text-3xs uppercase font-semibold tracking-wider text-text-disabled">Table Size</div>
          <div className="mt-1 font-mono text-sm font-bold text-text-primary">
            {kpi?.table_size || "—"}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface px-3.5 py-2.5 shadow-2xs">
          <div className="text-3xs uppercase font-semibold tracking-wider text-text-disabled">Last Ingestion</div>
          <div className="mt-1 text-xs font-semibold text-text-primary truncate" title={lastRunIso || undefined}>
            {lastRunText}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface px-3.5 py-2.5 shadow-2xs">
          <div className="text-3xs uppercase font-semibold tracking-wider text-text-disabled">Latest Load</div>
          <div className="mt-1 font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
            {kpi?.last_load_rows != null
              ? (kpi.last_load_rows > 0 ? `+${kpi.last_load_rows.toLocaleString()}` : "0 (CDC Upsert)")
              : "—"}
          </div>
        </div>
      </div>
    </div>
  );
}
