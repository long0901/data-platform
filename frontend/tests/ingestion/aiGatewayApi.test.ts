import { beforeEach, describe, expect, it, vi } from "vitest";

const apiPost = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api", () => ({ apiPost }));

import {
  diagnoseIngestionFailure,
  profileIngestionMetadata,
} from "@/features/ingestion/api/aiGatewayApi";
import { buildProfileColumnStats } from "@/components/dlt/FileIngestionTabs";

describe("ingestion AI gateway adapters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiPost.mockResolvedValue({});
  });

  it("bounds diagnosis logs before sending them to the gateway", async () => {
    const logText = "discarded-prefix\n" + "x".repeat(2500);

    await diagnoseIngestionFailure("mysql_orders", logText);

    expect(apiPost).toHaveBeenCalledWith("/api/ai/gateway/diagnose", {
      domain: "ingestion",
      entity_id: "mysql_orders",
      log_text: "x".repeat(2000),
    });
  });

  it("never sends raw samples or file paths", async () => {
    await profileIngestionMetadata({
      schemaName: "raw",
      tableName: "orders",
      totalRows: 10,
      columnStats: [{ name: "order_id", distinct_count: 10 }],
    });

    expect(apiPost).toHaveBeenCalledWith("/api/ai/gateway/profile-stats", {
      schema_name: "raw",
      table_name: "orders",
      total_rows: 10,
      column_stats: [{ name: "order_id", distinct_count: 10 }],
    });
    expect(apiPost).toHaveBeenCalledWith(
      "/api/ai/gateway/profile-stats",
      expect.not.objectContaining({
        file_path: expect.anything(),
        sample_rows: expect.anything(),
      })
    );
  });

  it("derives metadata-only aggregate stats from preview rows", () => {
    const stats = buildProfileColumnStats(
      [
        { name: "order_id", type: "bigint" },
        { name: "customer_email", type: "text" },
        { name: "updated_at", type: "timestamp without time zone" },
      ],
      [
        {
          order_id: 101,
          customer_email: "first@example.com",
          updated_at: "2026-09-09T10:00:00Z",
        },
        {
          order_id: 102,
          customer_email: null,
          updated_at: "2026-09-09T11:00:00Z",
        },
        {
          order_id: 103,
          customer_email: "third@example.com",
          updated_at: "2026-09-09T12:00:00Z",
        },
      ]
    );

    expect(stats).toEqual([
      {
        name: "order_id",
        data_type: "bigint",
        non_null_count: 3,
        distinct_count: 3,
        uniqueness_ratio: 1,
        is_candidate_key: true,
        is_datetime: false,
      },
      {
        name: "customer_email",
        data_type: "text",
        non_null_count: 2,
        distinct_count: 2,
        uniqueness_ratio: 0.6667,
        is_candidate_key: false,
        is_datetime: false,
      },
      {
        name: "updated_at",
        data_type: "timestamp without time zone",
        non_null_count: 3,
        distinct_count: 3,
        uniqueness_ratio: 1,
        is_candidate_key: false,
        is_datetime: true,
      },
    ]);
  });
});
