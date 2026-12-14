import { describe, expect, it } from "vitest";
import { groupWorkspaceFiles } from "@/features/workspace/model/workspaceFileGrouping";
import {
  getVisibleWorkspaceGroups,
  getWorkspaceSummaryItems,
} from "@/features/workspace/model/workspacePresentation";

describe("groupWorkspaceFiles", () => {
  it("separates data assets from dbt seeds and config files", () => {
    const groups = groupWorkspaceFiles([
      { path: "data/example.csv", name: "example", size: 1, extension: "csv", kind: "data_file" },
      { path: "seeds/regions.csv", name: "regions", size: 1, extension: "csv", kind: "dbt_seed" },
      { path: "system.yaml", name: "system", size: 1, extension: "yaml", kind: "other" },
    ], "");
    expect(groups.dataFiles.map((file) => file.path)).toEqual(["data/example.csv"]);
    expect(groups.seeds.map((file) => file.path)).toEqual(["seeds/regions.csv"]);
    expect(groups.other.map((file) => file.path)).toEqual(["system.yaml"]);
  });

  it("keeps system files in the config and other group", () => {
    const groups = groupWorkspaceFiles([
      { path: "system.yaml", name: "system", size: 1, extension: "yaml", kind: "system" },
    ], "");

    expect(groups.other.map((file) => file.path)).toEqual(["system.yaml"]);
  });

  it("keeps only non-empty navigator groups in stable product order", () => {
    const groups = groupWorkspaceFiles([
      { path: "data/example.csv", name: "example", size: 1, extension: "csv", kind: "data_file" },
      { path: "seeds/regions.csv", name: "regions", size: 1, extension: "csv", kind: "dbt_seed" },
    ], "");

    expect(getVisibleWorkspaceGroups(groups).map((group) => group.key))
      .toEqual(["seeds", "dataFiles"]);
  });

  it("builds a compact summary without zero-value resource types", () => {
    expect(getWorkspaceSummaryItems({
      dags: 0, sources: 3, models: 12, seeds: 0, data_files: 1,
      vectors: 0, dashboards: 0, other: 2, total_files: 18, total_bytes: 20,
    })).toEqual([
      { key: "sources", label: "3 sources" },
      { key: "models", label: "12 models" },
      { key: "dataFiles", label: "1 data file" },
    ]);
  });

  it("groups metabase native resources under dashboards group", () => {
    const groups = groupWorkspaceFiles([
      { path: "metabase/retail_analytics/collection.yaml", name: "collection", size: 1, extension: "yaml", kind: "metabase_collection" },
      { path: "metabase/retail_analytics/models/mart_kpi.yaml", name: "mart_kpi", size: 1, extension: "yaml", kind: "metabase_model" },
      { path: "metabase/retail_analytics/questions/kpi_gmv.yaml", name: "kpi_gmv", size: 1, extension: "yaml", kind: "metabase_question" },
      { path: "metabase/retail_analytics/dashboards/executive.yaml", name: "executive", size: 1, extension: "yaml", kind: "metabase_dashboard" },
    ], "");

    expect(groups.dashboards.map((file) => file.path)).toEqual([
      "metabase/retail_analytics/collection.yaml",
      "metabase/retail_analytics/models/mart_kpi.yaml",
      "metabase/retail_analytics/questions/kpi_gmv.yaml",
      "metabase/retail_analytics/dashboards/executive.yaml",
    ]);
  });
});
