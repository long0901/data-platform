import { beforeEach, describe, expect, it, vi } from "vitest";

const getIngestionActivity = vi.hoisted(() => vi.fn());
const useQuery = vi.hoisted(() => vi.fn((options) => options));
const apiGetDagRunsImport = vi.hoisted(() => vi.fn());

vi.mock("@/features/ingestion/api/ingestionActivityApi", () => ({
  getIngestionActivity,
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery,
}));

vi.mock("@/lib/api", () => {
  const exports = {};
  Object.defineProperty(exports, "apiGetDagRuns", {
    enumerable: true,
    get() {
      apiGetDagRunsImport();
      return vi.fn();
    },
  });
  return exports;
});

import { useIngestionActivity } from "@/features/ingestion/hooks/useIngestionActivity";

type CapturedQuery = {
  queryKey: unknown[];
  queryFn: (context: { signal: AbortSignal }) => unknown;
  staleTime: number;
  refetchInterval: number;
  refetchIntervalInBackground: boolean;
};

describe("useIngestionActivity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses one visibility-aware aggregate endpoint call per refresh cycle", async () => {
    getIngestionActivity.mockResolvedValue({});

    const query = useIngestionActivity("mysql_orders") as unknown as CapturedQuery;
    const signal = new AbortController().signal;

    expect(query.queryKey).toEqual(["ingestion", "activity", "mysql_orders"]);
    expect(query.staleTime).toBe(10_000);
    expect(query.refetchInterval).toBe(15_000);
    expect(query.refetchIntervalInBackground).toBe(false);

    await query.queryFn({ signal });
    expect(getIngestionActivity).toHaveBeenLastCalledWith("mysql_orders", signal);
    expect(getIngestionActivity).toHaveBeenCalledTimes(1);

    await query.queryFn({ signal });
    expect(getIngestionActivity).toHaveBeenCalledTimes(2);
    expect(apiGetDagRunsImport).not.toHaveBeenCalled();
  });
});
