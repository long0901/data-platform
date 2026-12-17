import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IngestionActivityResponse } from "@/features/ingestion/api/ingestionActivityApi";
import type { ConnectionName } from "@/features/ingestion/model/sourcePresentation";
import type { SourceDetailResponse, SourceRuntimeStatus } from "@/lib/api";
import { ApiError } from "@/lib/api";

type QueryOptions = {
  queryKey: unknown[];
  queryFn: (context: { signal: AbortSignal }) => unknown;
  enabled?: boolean;
};

type TabsProps = {
  onTabChange: (tab: "overview" | "preview" | "yaml" | "execution" | "packages") => void;
  connection?: ConnectionName | null;
};

type HeaderProps = {
  connection?: ConnectionName | null;
  executionPolicy?: IngestionActivityResponse["execution_policy"] | null;
};

type SidebarProps = {
  onSelectRun?: (run: { dag_id: string; dag_run_id: string }) => void;
};

const testState = vi.hoisted(() => ({
  source: null as string | null,
  tab: "overview",
  activityError: null as Error | null,
  ingestionHeaderProps: null as HeaderProps | null,
  ingestionSidebarProps: null as SidebarProps | null,
  ingestionTabsProps: null as TabsProps | null,
  statusSources: [] as SourceRuntimeStatus[],
  activityResponse: null as IngestionActivityResponse | null,
}));

const useQuery = vi.hoisted(() => vi.fn());
const activityRefetch = vi.hoisted(() => vi.fn());
const getIngestionActivity = vi.hoisted(() => vi.fn());
const apiGet = vi.hoisted(() => vi.fn());
const apiGetIngestionStatus = vi.hoisted(() => vi.fn());
const apiGetSourceDetail = vi.hoisted(() => vi.fn());
const apiGetCompiledSource = vi.hoisted(() => vi.fn());
const apiGetWorkspaceFile = vi.hoisted(() => vi.fn());
const apiGetRecentDagRuns = vi.hoisted(() => vi.fn());
const apiGetDagRuns = vi.hoisted(() => vi.fn());
const apiDeleteSourcePlan = vi.hoisted(() => vi.fn());
const apiApply = vi.hoisted(() => vi.fn());
const apiListConnections = vi.hoisted(() => vi.fn().mockResolvedValue({ connections: [], items: [] }));
const apiDeleteConnection = vi.hoisted(() => vi.fn());
const invalidateQueries = vi.hoisted(() => vi.fn());
const routerReplace = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: routerReplace }),
  useSearchParams: () => ({
    get: (key: string) => {
      if (key === "source") return testState.source;
      if (key === "tab") return testState.tab;
      return null;
    },
  }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery,
  useQueryClient: () => ({ invalidateQueries }),
}));

vi.mock("@/features/ingestion/api/ingestionActivityApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/ingestion/api/ingestionActivityApi")>();
  return { ...actual, getIngestionActivity };
});

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    apiGet,
    apiGetIngestionStatus,
    apiGetSourceDetail,
    apiGetCompiledSource,
    apiGetWorkspaceFile,
    apiGetRecentDagRuns,
    apiGetDagRuns,
    apiDeleteSourcePlan,
    apiApply,
    apiListConnections,
    apiDeleteConnection,
  };
});

vi.mock("@/components/dlt/IngestionSidebar", () => ({
  IngestionSidebar: (props: SidebarProps) => {
    testState.ingestionSidebarProps = props;
    return null;
  },
}));

vi.mock("@/components/dlt/IngestionHeader", () => ({
  IngestionHeader: (props: HeaderProps) => {
    testState.ingestionHeaderProps = props;
    return null;
  },
}));

vi.mock("@/components/dlt/IngestionTabs", () => ({
  IngestionTabs: (props: TabsProps) => {
    testState.ingestionTabsProps = props;
    return null;
  },
}));

vi.mock("@/components/LineageGraph", () => ({
  default: () => null,
}));

vi.mock("@/components/ui/SourceFormModal", () => ({ SourceFormModal: () => null }));
vi.mock("@/components/ui/SourceRunConfirmModal", () => ({ SourceRunConfirmModal: () => null }));
vi.mock("@/components/ui/ConfirmDangerDialog", () => ({ ConfirmDangerDialog: () => null }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import {
  applySourceDelete,
  createSourceDeleteRequest,
  IngestionStudioInner,
} from "@/features/ingestion/components/IngestionStudio";

const sourceFixture: SourceRuntimeStatus = {
  name: "mysql_orders",
  dag_id: "retail_ingest_orders",
  source_type: "mysql",
  connection: {
    name: "mysql_analytics",
    type: "mysql",
    is_multi_entity: false,
  },
  table: "orders",
  dest_table: "orders",
  primary_key: "id",
  incremental_key: "updated_at",
  write_disposition: "merge",
  task_state: "success",
  raw_table: { exists: true, row_count: 2 },
  spec: {},
};

const sourceDetailFixture: SourceDetailResponse = {
  source: {
    name: sourceFixture.name,
    dag_id: sourceFixture.dag_id,
    source_type: sourceFixture.source_type,
    connection: sourceFixture.connection,
    table: sourceFixture.table,
    dest_table: sourceFixture.dest_table,
    primary_key: "id",
    incremental_key: "updated_at",
    write_disposition: "merge",
    spec: {},
  },
  kpi: {
    task_state: "success",
    last_run_at: null,
    total_rows: 2,
    last_load_rows: 2,
    cursor: null,
    table_size: "16 kB",
  },
  loads: [],
  runs: [],
  schema: { columns: [], versions: [] },
  files: [],
};

const activityFixture: IngestionActivityResponse = {
  sources: [{
    name: sourceFixture.name,
    connection: { name: "mysql_analytics", display_name: "MYSQL_ANALYTICS" },
    task_state: "success",
  }],
  recent_runs: [],
  source_status_history: { mysql_orders: [] },
  selected_source_runs: [],
  execution_policy: { can_run: true, retry_after_seconds: 0, reason: null },
  generated_at: "2026-09-09T10:00:00Z",
};

const deletePlan = {
  plan_id: "delete-plan-1",
  errors: [],
  warnings: [],
  summary: { insert: 0, update: 0, delete: 1, no_change: 1 },
  details: [],
};

function queryResult(data: unknown, overrides: Record<string, unknown> = {}) {
  return {
    data,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    ...overrides,
  };
}

function renderStudio() {
  return renderToStaticMarkup(<IngestionStudioInner />);
}

describe("DLT Studio query behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.source = null;
    testState.tab = "overview";
    testState.activityError = null;
    testState.ingestionHeaderProps = null;
    testState.ingestionSidebarProps = null;
    testState.ingestionTabsProps = null;
    testState.statusSources = [sourceFixture];
    testState.activityResponse = activityFixture;

    routerReplace.mockImplementation((url: string) => {
      const parsed = new URL(url, "http://localhost");
      testState.source = parsed.searchParams.get("source");
      testState.tab = parsed.searchParams.get("tab") || "overview";
    });

    apiGetIngestionStatus.mockReturnValue({
      get sources() {
        return testState.statusSources;
      },
      summary: { total_sources: 1, active_sources: 1, total_rows_raw: 2 },
      airflow_connected: true,
    });
    apiGetSourceDetail.mockReturnValue(sourceDetailFixture);
    apiGetCompiledSource.mockReturnValue({
      name: sourceFixture.name,
      path: "ingestion/mysql_orders.yaml",
      code: "name: mysql_orders\n",
    });
    apiGetWorkspaceFile.mockReturnValue({
      path: "ingestion/mysql_orders.yaml",
      content: "name: mysql_orders\n",
      size: 19,
      extension: "yaml",
    });
    apiGetRecentDagRuns.mockReturnValue({ dag_runs: [] });
    apiGetDagRuns.mockReturnValue({ dag_runs: [] });
    apiDeleteSourcePlan.mockResolvedValue(deletePlan);
    apiApply.mockResolvedValue({});
    invalidateQueries.mockResolvedValue(undefined);
    apiGet.mockReturnValue({ nodes: [], edges: [], origin: "manifest" });
    getIngestionActivity.mockImplementation(() => testState.activityResponse);

    useQuery.mockImplementation((options: QueryOptions) => {
      if (options.queryKey[0] === "ingestion" && testState.activityError) {
        return queryResult(undefined, {
          isError: true,
          error: testState.activityError,
          refetch: activityRefetch,
        });
      }
      if (options.enabled === false) return queryResult(undefined);
      const data = options.queryFn({ signal: new AbortController().signal });
      const refetch = options.queryKey[0] === "ingestion" ? activityRefetch : vi.fn();
      return queryResult(data, { refetch });
    });
  });

  it("uses one aggregate activity request and does not request lineage while hidden", () => {
    renderStudio();

    expect(getIngestionActivity).toHaveBeenCalledTimes(1);
    expect(apiGet).not.toHaveBeenCalledWith(
      "/api/workspace/lineage",
      expect.any(AbortSignal),
    );
    expect(apiGetRecentDagRuns).not.toHaveBeenCalled();
    expect(apiGetDagRuns).not.toHaveBeenCalled();
  });

  it("loads source YAML only after Source YAML opens", () => {
    testState.source = sourceFixture.name;
    renderStudio();

    expect(apiGetWorkspaceFile).not.toHaveBeenCalled();
    expect(apiGetCompiledSource).not.toHaveBeenCalled();

    testState.ingestionTabsProps?.onTabChange("yaml");
    renderStudio();

    expect(apiGetWorkspaceFile).toHaveBeenCalledTimes(1);
    expect(apiGetCompiledSource).toHaveBeenCalledTimes(1);
  });

  it("passes the aggregate server policy and display connection to source controls", () => {
    testState.source = sourceFixture.name;

    renderStudio();

    expect(testState.ingestionHeaderProps?.executionPolicy).toEqual(
      activityFixture.execution_policy,
    );
    expect(testState.ingestionHeaderProps?.connection).toEqual(
      activityFixture.sources[0]?.connection,
    );
    expect(testState.ingestionTabsProps?.connection).toEqual(
      activityFixture.sources[0]?.connection,
    );
  });

  it("selects a run by its composite DAG and run identity", () => {
    const secondSource: SourceRuntimeStatus = {
      ...sourceFixture,
      name: "postgres_customers",
      dag_id: "retail_ingest_customers",
      table: "customers",
      dest_table: "customers",
    };
    testState.statusSources = [sourceFixture, secondSource];
    testState.activityResponse = {
      ...activityFixture,
      sources: [
        ...activityFixture.sources,
        {
          name: secondSource.name,
          connection: {
            name: "postgres_analytics",
            display_name: "POSTGRES_ANALYTICS",
          },
          task_state: "success",
        },
      ],
      recent_runs: [
        {
          dag_id: sourceFixture.dag_id || "",
          dag_run_id: "shared-run-id",
          source_name: sourceFixture.name,
          state: "success",
          started_at: "2026-09-09T10:00:00Z",
          duration_seconds: 10,
        },
        {
          dag_id: secondSource.dag_id || "",
          dag_run_id: "shared-run-id",
          source_name: secondSource.name,
          state: "success",
          started_at: "2026-09-09T10:00:00Z",
          duration_seconds: 10,
        },
      ],
    };

    renderStudio();
    testState.ingestionSidebarProps?.onSelectRun?.({
      dag_id: "retail_ingest_customers",
      dag_run_id: "shared-run-id",
    });

    expect(routerReplace).toHaveBeenLastCalledWith(
      "/dlt?source=postgres_customers&tab=execution&expand=shared-run-id",
      { scroll: false },
    );
  });

  it("keeps the source target bound to its review plan without auto-applying", async () => {
    const request = await createSourceDeleteRequest("mysql_orders");

    expect(request).toEqual({ sourceName: "mysql_orders", plan: deletePlan });
    expect(apiDeleteSourcePlan).toHaveBeenCalledWith("mysql_orders");
    expect(apiApply).not.toHaveBeenCalled();
  });

  it("applies a reviewed deletion only through the explicit apply action", async () => {
    await applySourceDelete(
      { invalidateQueries } as unknown as Pick<QueryClient, "invalidateQueries">,
      "delete-plan-1",
      false,
    );

    expect(apiApply).toHaveBeenCalledWith("delete-plan-1", false);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["dlt"] });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["ingestion", "activity"],
    });
  });

  it("retries a 423-locked reviewed deletion with force set to true", async () => {
    apiApply
      .mockRejectedValueOnce(new ApiError("workspace locked", 423))
      .mockResolvedValueOnce({});

    await expect(
      applySourceDelete(
        { invalidateQueries } as unknown as Pick<QueryClient, "invalidateQueries">,
        "delete-plan-1",
        false,
      ),
    ).rejects.toMatchObject({ status: 423 });
    await applySourceDelete(
      { invalidateQueries } as unknown as Pick<QueryClient, "invalidateQueries">,
      "delete-plan-1",
      true,
    );

    expect(apiApply).toHaveBeenNthCalledWith(1, "delete-plan-1", false);
    expect(apiApply).toHaveBeenNthCalledWith(2, "delete-plan-1", true);
  });

  it("does not invalidate activity when delete apply fails", async () => {
    apiApply.mockRejectedValueOnce(new Error("apply failed"));

    await expect(
      applySourceDelete(
        { invalidateQueries } as unknown as Pick<QueryClient, "invalidateQueries">,
        "delete-plan-1",
        false,
      ),
    ).rejects.toThrow("apply failed");

    expect(invalidateQueries).not.toHaveBeenCalled();
  });

  it("renders activity errors with retry instead of the source-selection prompt", () => {
    testState.activityError = new Error("activity unavailable");

    const html = renderStudio();

    expect(html).toContain("Could not load ingestion activity");
    expect(html).toContain("Retry activity");
    expect(html).not.toContain("Select a database source");
  });

  it("keeps a missing URL-selected source until the user returns to the catalog", () => {
    testState.source = "deleted_source";

    const html = renderStudio();

    expect(html).toContain("Source no longer exists");
    expect(html).toContain('href="/dlt"');
    expect(html).toContain("Return to catalog");
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it("renders the shared connection name and keeps source resource contracts", async () => {
    const { IngestionHeader } = await vi.importActual<
      typeof import("@/components/dlt/IngestionHeader")
    >("@/components/dlt/IngestionHeader");
    const { IngestionTabs } = await vi.importActual<
      typeof import("@/components/dlt/IngestionTabs")
    >("@/components/dlt/IngestionTabs");
    const connection = activityFixture.sources[0]?.connection;

    const headerHtml = renderToStaticMarkup(
      <IngestionHeader
        source={sourceFixture}
        connection={connection}
        showLineage={false}
        onToggleLineage={vi.fn()}
        onTriggerRun={vi.fn()}
        onTestRun={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        executionPolicy={{
          can_run: false,
          retry_after_seconds: 15,
          reason: "A run is active.",
        }}
      />,
    );
    const tabsHtml = renderToStaticMarkup(
      <IngestionTabs
        sourceName={sourceFixture.name}
        selectedSource={sourceFixture}
        sourceDetail={sourceDetailFixture}
        compiledSource={null}
        activeTab="overview"
        onTabChange={vi.fn()}
        isLoadingDetail={false}
        onRefreshDetail={vi.fn()}
        connection={connection}
      />,
    );

    expect(headerHtml).toContain("MYSQL_ANALYTICS");
    expect(headerHtml).toContain("A run is active.");
    expect(headerHtml).toContain("/postgres?schema=raw&amp;table=orders");
    expect(headerHtml).toContain("/pipelines?dag=retail_ingest_orders");
    expect(tabsHtml).toContain("MYSQL_ANALYTICS");
    expect(tabsHtml).toContain("Write mode");
    expect(tabsHtml).toContain("Primary key");
    expect(tabsHtml).toContain("Incremental cursor");
    expect(tabsHtml).toContain("Columns");
  });
});
