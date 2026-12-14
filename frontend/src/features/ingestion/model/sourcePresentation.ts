import type { StatusRunItem } from "@/components/ui/StatusHistoryDots";
import type { DagRunRecord } from "@/lib/api";
import type {
  ActivityRun,
  ActivityStatusRun,
  ExecutionPolicy,
  IngestionActivityResponse,
  SourceActivity,
} from "@/features/ingestion/api/ingestionActivityApi";

export type ConnectionName = {
  name: string;
  display_name?: string | null;
};

export type ConnectionGroup = {
  name: string;
  type: string;
  isMultiEntity: boolean;
  sources: SourceActivity[];
};

export type IngestionActivityView = {
  connectionGroups: ConnectionGroup[];
  recentRuns: DagRunRecord[];
  sourceStatusHistory: Record<string, StatusRunItem[]>;
  selectedSourceRuns: DagRunRecord[];
  executionPolicy: {
    canRun: boolean;
    retryAfterSeconds: number;
    reason: string | null;
  };
};

export function formatConnectionName(connection: ConnectionName): string {
  return connection.display_name || connection.name;
}

function groupSources(sources: SourceActivity[]): ConnectionGroup[] {
  const groups = new Map<string, ConnectionGroup>();

  for (const source of sources) {
    const connection = source.connection;
    const key = connection.name;
    // Bỏ qua landing / filesystem trong Database Sources
    if (key.toLowerCase() === "landing" || key.toLowerCase() === "filesystem") {
      continue;
    }
    const existing = groups.get(key);
    if (existing) {
      existing.sources.push(source);
      continue;
    }

    groups.set(key, {
      name: formatConnectionName(connection),
      type: "database",
      isMultiEntity: false,
      sources: [source],
    });
  }

  return Array.from(groups.values());
}

function presentRun(run: ActivityRun): DagRunRecord {
  return {
    dag_id: run.dag_id,
    dag_run_id: run.dag_run_id,
    state: run.state,
    start_date: run.started_at,
    duration: run.duration_seconds,
  };
}

function presentStatusRun(run: ActivityStatusRun): StatusRunItem {
  return {
    id: run.dag_run_id,
    state: run.state,
    date: run.started_at,
    duration: run.duration_seconds,
  };
}

function presentStatusHistory(
  history: IngestionActivityResponse["source_status_history"],
): Record<string, StatusRunItem[]> {
  return Object.fromEntries(
    Object.entries(history).map(([sourceName, runs]) => [
      sourceName,
      runs.map(presentStatusRun),
    ]),
  );
}

function presentExecutionPolicy(policy: ExecutionPolicy): IngestionActivityView["executionPolicy"] {
  return {
    canRun: policy.can_run,
    retryAfterSeconds: policy.retry_after_seconds,
    reason: policy.reason,
  };
}

export function toIngestionActivityView(response: IngestionActivityResponse): IngestionActivityView {
  return {
    connectionGroups: groupSources(response.sources),
    recentRuns: response.recent_runs.map(presentRun),
    sourceStatusHistory: presentStatusHistory(response.source_status_history),
    selectedSourceRuns: response.selected_source_runs.map(presentRun),
    executionPolicy: presentExecutionPolicy(response.execution_policy),
  };
}
