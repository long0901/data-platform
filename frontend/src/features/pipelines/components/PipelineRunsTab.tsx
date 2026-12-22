"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, RefreshCw, Terminal } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { GenericDataTable, type ColumnDef } from "@/components/ui/data/GenericDataTable";
import { StatusBadge, type BadgeStatus } from "@/components/ui/StatusBadge";
import { RunSummaryInline } from "@/components/RunSummaryInline";
import { apiGetDagRuns, type DagRunRecord } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { runtimeConfig } from "@/shared/config/runtime";

export function PipelineRunsTab({
  dagId,
  tasks,
  expandedRunId,
  onToggleExpandRun,
}: {
  dagId: string;
  tasks: string[];
  expandedRunId: string | null;
  onToggleExpandRun: (runId: string) => void;
}) {
  const { data: runsData, isLoading, refetch } = useQuery({
    queryKey: ["airflow", "dag_runs", dagId],
    queryFn: () => apiGetDagRuns(dagId, 50),
    refetchInterval: (query) => {
      const hasActive = query.state.data?.dag_runs?.some(
        (r) => r.state === "running" || r.state === "queued"
      );
      return hasActive ? 5000 : 30000;
    },
  });

  const runs = useMemo(() => runsData?.dag_runs || [], [runsData]);

  const runColumns: ColumnDef<DagRunRecord>[] = [
    {
      header: "DAG Run ID",
      accessorKey: "dag_run_id",
      className: "font-mono font-medium text-text-primary text-xs",
    },
    {
      header: "State",
      cell: (r) => {
        let statusBadge: BadgeStatus = "info";
        if (r.state === "success") statusBadge = "success";
        else if (r.state === "failed") statusBadge = "danger";
        else if (r.state === "running" || r.state === "queued") statusBadge = "warning";
        return <StatusBadge status={statusBadge} label={r.state} />;
      },
    },
    {
      header: "Start Date",
      cell: (r) => (
        <span className="text-xs text-text-secondary">
          {r.start_date ? formatDateTime(r.start_date) : "—"}
        </span>
      ),
    },
    {
      header: "End Date",
      cell: (r) => (
        <span className="text-xs text-text-secondary">
          {r.end_date ? formatDateTime(r.end_date) : "—"}
        </span>
      ),
    },
    {
      header: "Actions",
      headerClassName: "text-right",
      className: "text-right",
      cell: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onToggleExpandRun(r.dag_run_id)}
            className="gap-1 h-7 text-xs"
            title="View execution summary for this run"
          >
            <Terminal className="size-3" />
            <span>{expandedRunId === r.dag_run_id ? "Hide Logs" : "View Logs"}</span>
          </Button>
          <a
            href={runtimeConfig.airflowUrl ? `${runtimeConfig.airflowUrl}/dags/${dagId}/runs/${encodeURIComponent(r.dag_run_id)}` : undefined}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center size-7 rounded-md border border-border bg-surface text-text-secondary hover:text-primary hover:bg-surface-hover hover:border-primary/30 transition-colors shadow-2xs"
            title="Open this DAG run directly in Airflow 3 Web UI"
          >
            <ExternalLink className="size-3.5" />
          </a>
        </div>
      ),
    },
  ];

  return (
    <GenericDataTable
      title={`Recent Execution Runs (${runs.length})`}
      columns={runColumns}
      data={runs}
      emptyMessage="No execution runs recorded for this pipeline DAG yet. Click Trigger Run above to start."
      searchPlaceholder="Search execution runs..."
      initialLimit={50}
      renderExpandedRow={(r) =>
        expandedRunId === r.dag_run_id ? (
          <RunSummaryInline
            dagId={dagId}
            runId={r.dag_run_id}
            state={r.state}
            duration={r.duration}
            startDate={r.start_date}
            onClose={() => onToggleExpandRun(r.dag_run_id)}
          />
        ) : null
      }
      actions={
        <Button
          variant="secondary"
          size="sm"
          onClick={() => refetch()}
          disabled={isLoading}
          className="gap-1.5 h-7 text-xs"
        >
          <RefreshCw size={12} className={isLoading ? "animate-spin" : ""} />
          <span>Refresh Runs</span>
        </Button>
      }
    />
  );
}

