export type WorkspaceFileKind =
  | "dag"
  | "dlt_source"
  | "dbt_model"
  | "dbt_seed"
  | "data_file"
  | "vector_profile"
  | "bi_dashboard"
  | "metabase_dashboard"
  | "metabase_question"
  | "metabase_model"
  | "metabase_collection"
  | "bi_model"
  | "bi_question"
  | "bi_collection"
  | "system"
  | "other";

export interface WorkspaceFileItem {
  path: string;
  name: string;
  size: number;
  extension: string;
  kind: WorkspaceFileKind;
}

export interface WorkspaceTreeResponse {
  active_apply_id?: string | null;
  files: WorkspaceFileItem[];
  stats: {
    dags: number;
    sources: number;
    models: number;
    seeds: number;
    data_files?: number;
    vectors?: number;
    dashboards?: number;
    other: number;
    total_files: number;
    total_bytes: number;
  };
}

export interface WorkspaceFileDetailResponse {
  path: string;
  content: string;
  size: number;
  extension: string;
}

export interface WorkspaceHistoryItem {
  action: string;
  apply_id?: string;
  plan_id?: string;
  to_apply_id?: string;
  created_at?: string;
  at?: string;
  summary?: {
    insert?: number;
    update?: number;
    unchanged?: number;
    orphan?: number;
    delete?: number;
    no_change?: number;
  };
  warnings?: string[];
  can_rollback?: boolean;
}
