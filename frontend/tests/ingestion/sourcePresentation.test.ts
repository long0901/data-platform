import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiGet } from "@/lib/api";
import {
  getIngestionActivity,
  type IngestionActivityResponse,
} from "@/features/ingestion/api/ingestionActivityApi";
import {
  formatConnectionName,
  toIngestionActivityView,
} from "@/features/ingestion/model/sourcePresentation";
import "./useIngestionActivity.test.tsx";

vi.mock("@/lib/api", () => ({
  apiGet: vi.fn(),
}));

const mockedApiGet = vi.mocked(apiGet);

function activityFixture(selectedSourceName: string): IngestionActivityResponse {
  const run2 = {
    dag_id: "batch_ingest",
    dag_run_id: "run-2",
    source_name: selectedSourceName,
    state: "success",
    started_at: "2026-09-09T10:00:00Z",
    duration_seconds: 43,
  };
  const run1 = {
    dag_id: "adhoc_ingest",
    dag_run_id: "run-1",
    source_name: selectedSourceName,
    state: "failed",
    started_at: "2026-09-09T09:00:00Z",
    duration_seconds: null,
  };

  return {
    sources: [{
      name: selectedSourceName,
      connection: {
        name: "mysql_analytics",
        display_name: "MYSQL_ANALYTICS",
      },
      task_state: "success",
    }],
    recent_runs: [run2, run1],
    source_status_history: {
      [selectedSourceName]: [
        {
          dag_run_id: "run-2",
          state: "success",
          started_at: "2026-09-09T10:00:00Z",
          duration_seconds: 43,
        },
        {
          dag_run_id: "run-1",
          state: "failed",
          started_at: "2026-09-09T09:00:00Z",
          duration_seconds: null,
        },
      ],
    },
    selected_source_runs: [run2, run1],
    execution_policy: {
      can_run: false,
      retry_after_seconds: 15,
      reason: "A run is active.",
    },
    generated_at: "2026-09-09T10:00:00Z",
  };
}

describe("source presentation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses one connection display name everywhere", () => {
    expect(formatConnectionName({
      name: "mysql_analytics",
      display_name: "MYSQL_ANALYTICS",
    })).toBe("MYSQL_ANALYTICS");
  });

  it("maps only server-attributed run collections", () => {
    const response = activityFixture("mysql_orders");
    const view = toIngestionActivityView(response);

    expect(view.selectedSourceRuns.map((run) => run.dag_run_id)).toEqual(["run-2", "run-1"]);
    expect(view.selectedSourceRuns[0]).toEqual({
      dag_id: "batch_ingest",
      dag_run_id: "run-2",
      state: "success",
      start_date: "2026-09-09T10:00:00Z",
      duration: 43,
    });
    expect(view.recentRuns[1]).toEqual({
      dag_id: "adhoc_ingest",
      dag_run_id: "run-1",
      state: "failed",
      start_date: "2026-09-09T09:00:00Z",
      duration: null,
    });
    expect(view.sourceStatusHistory.mysql_orders).toEqual([
      {
        id: "run-2",
        state: "success",
        date: "2026-09-09T10:00:00Z",
        duration: 43,
      },
      {
        id: "run-1",
        state: "failed",
        date: "2026-09-09T09:00:00Z",
        duration: null,
      },
    ]);
    expect(view.connectionGroups[0]?.name).toBe("MYSQL_ANALYTICS");
    expect(view.executionPolicy).toEqual({
      canRun: false,
      retryAfterSeconds: 15,
      reason: "A run is active.",
    });
  });

  it("builds the bounded aggregate activity URL", async () => {
    const signal = new AbortController().signal;
    mockedApiGet.mockResolvedValue(activityFixture("mysql_orders"));

    await getIngestionActivity("mysql orders", signal);

    const [url, forwardedSignal] = mockedApiGet.mock.calls[0] ?? [];
    const parsed = new URL(url as string, "http://localhost");
    expect(parsed.pathname).toBe("/api/ingestion/activity");
    expect(Object.fromEntries(parsed.searchParams)).toEqual({
      selected_source: "mysql orders",
      recent_limit: "50",
    });
    expect(forwardedSignal).toBe(signal);
    expect(mockedApiGet).toHaveBeenCalledTimes(1);
  });
});
