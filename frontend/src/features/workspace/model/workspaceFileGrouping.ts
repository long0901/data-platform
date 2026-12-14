import type { WorkspaceFileItem } from "./workspaceTypes";

export type WorkspaceFileGroups = {
  pipelines: WorkspaceFileItem[];
  ingestion: WorkspaceFileItem[];
  transformation: WorkspaceFileItem[];
  seeds: WorkspaceFileItem[];
  dataFiles: WorkspaceFileItem[];
  vectors: WorkspaceFileItem[];
  dashboards: WorkspaceFileItem[];
  other: WorkspaceFileItem[];
};

const matchesQuery = (file: WorkspaceFileItem, query: string): boolean => {
  const normalizedQuery = query.trim().toLowerCase();
  return normalizedQuery.length === 0
    || file.path.toLowerCase().includes(normalizedQuery)
    || file.name.toLowerCase().includes(normalizedQuery);
};

export function groupWorkspaceFiles(files: WorkspaceFileItem[], query: string): WorkspaceFileGroups {
  const groups: WorkspaceFileGroups = {
    pipelines: [],
    ingestion: [],
    transformation: [],
    seeds: [],
    dataFiles: [],
    vectors: [],
    dashboards: [],
    other: [],
  };

  files.filter((file) => matchesQuery(file, query)).forEach((file) => {
    if (file.kind === "data_file" || file.path.startsWith("data/")) {
      groups.dataFiles.push(file);
    } else if (file.kind === "dag" || file.path.startsWith("pipelines/") || file.path.startsWith("dags/")) {
      groups.pipelines.push(file);
    } else if (file.kind === "dlt_source" || file.path.startsWith("ingestion/") || file.path.startsWith("sources/")) {
      groups.ingestion.push(file);
    } else if (file.kind === "dbt_model" || file.path.startsWith("transformation/") || file.path.startsWith("models/")) {
      groups.transformation.push(file);
    } else if (file.kind === "dbt_seed" || file.path.startsWith("seeds/")) {
      groups.seeds.push(file);
    } else if (file.kind === "vector_profile" || file.path.startsWith("vectors/")) {
      groups.vectors.push(file);
    } else if (
      file.kind === "bi_dashboard"
      || file.kind === "metabase_dashboard"
      || file.kind === "metabase_question"
      || file.kind === "metabase_model"
      || file.kind === "metabase_collection"
      || file.kind === "bi_model"
      || file.kind === "bi_question"
      || file.kind === "bi_collection"
      || file.path.startsWith("dashboards/")
      || file.path.startsWith("metabase/")
      || file.path.startsWith("bi/")
    ) {
      groups.dashboards.push(file);
    } else {
      groups.other.push(file);
    }
  });

  return groups;
}

export const DEFAULT_EXPANDED_GROUPS: Record<keyof WorkspaceFileGroups, boolean> = {
  pipelines: false,
  ingestion: false,
  transformation: false,
  seeds: false,
  dataFiles: false,
  vectors: false,
  dashboards: false,
  other: false,
};

export function getGroupForFilePath(filePath: string): keyof WorkspaceFileGroups {
  if (filePath.startsWith("pipelines/") || filePath.startsWith("dags/")) return "pipelines";
  if (filePath.startsWith("transformation/") || filePath.startsWith("models/")) return "transformation";
  if (filePath.startsWith("ingestion/") || filePath.startsWith("sources/")) return "ingestion";
  if (filePath.startsWith("seeds/")) return "seeds";
  if (filePath.startsWith("data/")) return "dataFiles";
  if (filePath.startsWith("vectors/") || filePath.startsWith("vector/")) return "vectors";
  if (filePath.startsWith("dashboards/") || filePath.startsWith("metabase/") || filePath.startsWith("bi/")) return "dashboards";
  return "other";
}
