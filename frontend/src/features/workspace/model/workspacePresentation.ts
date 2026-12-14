import type { WorkspaceFileGroups } from "./workspaceFileGrouping";
import type { WorkspaceTreeResponse } from "./workspaceTypes";

export const WORKSPACE_GROUP_DEFINITIONS = [
  { key: "pipelines", label: "Pipelines" },
  { key: "ingestion", label: "Ingestion" },
  { key: "transformation", label: "Transformation" },
  { key: "seeds", label: "Seeds" },
  { key: "dataFiles", label: "Data files" },
  { key: "vectors", label: "Vector profiles" },
  { key: "dashboards", label: "Metabase BI" },
  { key: "other", label: "Other resources" },
] as const;

export function getVisibleWorkspaceGroups(groups: WorkspaceFileGroups) {
  return WORKSPACE_GROUP_DEFINITIONS.filter(({ key }) => groups[key].length > 0)
    .map((definition) => ({ ...definition, files: groups[definition.key] }));
}

type WorkspaceStats = WorkspaceTreeResponse["stats"];

type WorkspaceSummaryKey =
  | "sources"
  | "models"
  | "seeds"
  | "dataFiles"
  | "dags"
  | "vectors"
  | "dashboards";

export type WorkspaceSummaryItem = {
  key: WorkspaceSummaryKey;
  label: string;
};

const SUMMARY_DEFINITIONS = [
  ["sources", "source"],
  ["models", "model"],
  ["seeds", "seed"],
  ["dataFiles", "data file"],
  ["dags", "DAG"],
  ["vectors", "vector profile"],
  ["dashboards", "dashboard"],
] as const;

export function getWorkspaceSummaryItems(stats: WorkspaceStats): WorkspaceSummaryItem[] {
  const counts: Record<WorkspaceSummaryKey, number | undefined> = {
    sources: stats.sources,
    models: stats.models,
    seeds: stats.seeds,
    dataFiles: stats.data_files,
    dags: stats.dags,
    vectors: stats.vectors,
    dashboards: stats.dashboards,
  };

  return SUMMARY_DEFINITIONS.flatMap(([key, singular]) => {
    const count = counts[key];
    if (!count) return [];
    return [{
      key,
      label: `${count} ${singular}${count === 1 ? "" : "s"}`,
    }];
  });
}

export type PlanChangeSummary = {
  insert?: number;
  update?: number;
  orphan?: number;
  delete?: number;
};

export function getPlanChangeCount(summary?: PlanChangeSummary | null): number {
  if (!summary) return 0;
  return (summary.insert ?? 0)
    + (summary.update ?? 0)
    + (summary.orphan ?? summary.delete ?? 0);
}
