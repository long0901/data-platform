import { apiGet } from "@/lib/api";

export type SourceActivity = {
  name: string;
  connection: {
    name: string;
    display_name: string;
  };
  task_state: string;
};

export type ActivityRun = {
  dag_id: string;
  dag_run_id: string;
  source_name: string;
  state: string;
  started_at: string | null;
  duration_seconds: number | null;
};

export type ActivityStatusRun = {
  dag_run_id: string;
  state: string;
  started_at: string | null;
  duration_seconds: number | null;
};

export type ExecutionPolicy = {
  can_run: boolean;
  retry_after_seconds: number;
  reason: string | null;
};

export type IngestionActivityResponse = {
  sources: SourceActivity[];
  recent_runs: ActivityRun[];
  source_status_history: Record<string, ActivityStatusRun[]>;
  selected_source_runs: ActivityRun[];
  execution_policy: ExecutionPolicy;
  generated_at: string;
};

export function getIngestionActivity(
  selectedSourceName: string | null,
  signal?: AbortSignal,
): Promise<IngestionActivityResponse> {
  const params = new URLSearchParams();
  if (selectedSourceName) params.set("selected_source", selectedSourceName);
  params.set("recent_limit", "50");

  return apiGet<IngestionActivityResponse>(`/api/ingestion/activity?${params.toString()}`, signal);
}
