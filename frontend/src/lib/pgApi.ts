import { apiGet, ApiError } from "./api";
import { parseApiResponse } from "@/shared/api/client";

export type PgRelationType = "table" | "view" | "materialized_view" | "partitioned_table";

export interface PgSchema {
  name: string;
  owner: string;
  is_protected: boolean;
}

export interface PgRelation {
  name: string;
  type: PgRelationType;
  owner: string;
}

export interface PgColumn {
  ordinal: number;
  name: string;
  data_type: string;
  nullable: boolean;
  default: string | null;
  is_primary_key: boolean;
  description?: string | null;
}

export interface PgPreview {
  columns: string[];
  rows: (string | number | boolean | null)[][];
  truncated: boolean;
}

export interface PgChildPartition {
  name: string;
  schema: string;
  size_bytes: number | null;
  bound?: string | null;
}

export interface PgOverview {
  type: PgRelationType;
  owner: string;
  description?: string | null;
  row_estimate: number | null;
  exact_row_count: number | null;
  total_size_bytes: number | null;
  view_definition?: string | null;
  partition_strategy?: string | null;
  partitions?: PgChildPartition[];
}

export const DEFAULT_PREVIEW_LIMIT = 50;

export const pgListSchemas = (signal?: AbortSignal) =>
  apiGet<{ schemas: PgSchema[] }>("/api/pg/schemas", signal).then((d) => d.schemas);

export const pgListTables = (schema: string, signal?: AbortSignal) =>
  apiGet<{ tables: PgRelation[] }>(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables`,
    signal
  ).then((d) => d.tables);

export interface PgVectorRelation {
  relation_schema: string;
  relation_name: string;
  embedding_column: string;
  data_type: string;
  dimensions: number | null;
  description: string | null;
  embedding_description: string | null;
  id_column: string | null;
  index_name: string | null;
  access_method: string | null;
  opclass: string | null;
}

export const pgVectorRelations = (signal?: AbortSignal) =>
  apiGet<{ items: PgVectorRelation[] }>("/api/pg/vector-relations", signal).then((d) => d.items);

export const pgColumns = (schema: string, table: string, signal?: AbortSignal) =>
  apiGet<{ columns: PgColumn[] }>(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/columns`,
    signal
  ).then((d) => d.columns);

export const pgPreview = (
  schema: string,
  table: string,
  limit = DEFAULT_PREVIEW_LIMIT,
  signal?: AbortSignal
) =>
  apiGet<PgPreview>(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/preview?limit=${limit}`,
    signal
  );

export const pgOverview = (schema: string, table: string, exact: boolean = false, signal?: AbortSignal) => {
  const query = exact ? "?exact=true" : "";
  return apiGet<PgOverview>(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/overview${query}`,
    signal
  );
};

export const pgDdl = (schema: string, table: string, signal?: AbortSignal) =>
  apiGet<{ ddl: string }>(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/ddl`,
    signal
  ).then((d) => d.ddl);

export const pgRefreshMaterializedView = (schema: string, table: string, concurrently = false) =>
  fetch(
    `/api/pg/schemas/${encodeURIComponent(schema)}/materialized-views/${encodeURIComponent(table)}/refresh?concurrently=${concurrently}`,
    {
      method: "POST",
    }
  ).then((r) => parseApiResponse<{ status: string; message: string }>(r));

export const pgCreateSchema = (name: string) =>
  fetch("/api/pg/schemas", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  }).then((r) => parseApiResponse<{ name: string }>(r));

export const pgDropSchema = (schema: string, cascade = false) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}?cascade=${cascade}`, {
    method: "DELETE",
  }).then((r) => parseApiResponse<{ status: string; schema: string }>(r));

export const pgCreateTable = (
  schema: string,
  name: string,
  columns: { name: string; data_type: string; nullable?: boolean; primary_key?: boolean; description?: string }[],
  description?: string
) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/tables`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, columns, description }),
  }).then((r) => parseApiResponse<{ schema: string; name: string }>(r));

export const pgDropTable = (schema: string, table: string) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}`, {
    method: "DELETE",
  }).then((r) => parseApiResponse<{ status: string }>(r));

export const pgCreateView = (schema: string, name: string, sql: string) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/views`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, sql }),
  }).then((r) => parseApiResponse<{ schema: string; name: string }>(r));

export const pgDropView = (schema: string, view: string) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/views/${encodeURIComponent(view)}`, {
    method: "DELETE",
  }).then((r) => parseApiResponse<{ status: string }>(r));

export const pgInsertRow = (schema: string, table: string, values: Record<string, any>) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/rows`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ values }),
  }).then((r) => parseApiResponse<{ status: string }>(r));

export const pgTruncateTable = (schema: string, table: string, cascade = false) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/rows?cascade=${cascade}`, {
    method: "DELETE",
  }).then((r) => parseApiResponse<{ status: string; schema: string; table: string }>(r));

export const pgAddColumn = (
  schema: string,
  table: string,
  column: { name: string; data_type: string; nullable?: boolean; default?: string; description?: string }
) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/columns`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(column),
  }).then((r) => parseApiResponse<{ status: string; schema: string; table: string; column: string }>(r));

export const pgAlterColumn = (
  schema: string,
  table: string,
  column: string,
  patch: { new_name?: string; data_type?: string; nullable?: boolean; default?: string; description?: string | null }
) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/columns/${encodeURIComponent(column)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  }).then((r) => parseApiResponse<{ status: string; schema: string; table: string; column: string }>(r));

export const pgUpdateTableDescription = (
  schema: string,
  table: string,
  description: string | null
) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/description`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ description }),
  }).then((r) => parseApiResponse<{ status: string; schema: string; table: string; description: string | null }>(r));

export const pgDropColumn = (schema: string, table: string, column: string, cascade: boolean = false) =>

  fetch(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/columns/${encodeURIComponent(column)}${cascade ? "?cascade=true" : ""}`,
    {
      method: "DELETE",
    }
  ).then((r) => parseApiResponse<{ status: string; schema: string; table: string; column: string }>(r));

export function describePgError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.message && !e.message.startsWith("Request failed") && !e.message.startsWith("API ")) {
      return e.message;
    }
    switch (e.status) {
      case 400:
        return "Invalid request or SQL error.";
      case 401:
        return "Unauthorized (invalid or missing API token).";
      case 403:
        return "Action denied: insufficient privileges or protected system schema.";
      case 404:
        return "Object (schema/table/view/column) not found.";
      case 409:
        return "Object name already exists in database.";
      case 502:
        return "Cannot connect to PostgreSQL — ensure the postgres container is running.";
    }
  }
  return e instanceof Error ? e.message : String(e);
}

export function shortPgType(t: string): string {
  if (!t) return "";
  const lower = t.toLowerCase().trim();
  if (lower.startsWith("character varying") || lower.startsWith("varchar")) return "varchar";
  if (lower.startsWith("timestamp with time zone") || lower.startsWith("timestamptz")) return "timestamptz";
  if (lower.startsWith("timestamp without time zone") || lower.startsWith("timestamp")) return "timestamp";
  if (lower === "double precision") return "float8";
  if (lower === "integer") return "int4";
  if (lower === "bigint") return "int8";
  if (lower === "smallint") return "int2";
  if (lower === "boolean") return "bool";
  return lower;
}

export interface PgIndex {
  name: string;
  access_method: string;
  is_unique: boolean;
  is_primary: boolean;
  is_valid: boolean;
  definition: string;
  size_bytes: number;
  opclass?: string;
}

export interface PgVectorSummary {
  schema: string;
  table: string;
  column: string;
  data_type: string;
  dimensions: number | null;
  has_data: boolean;
  sample_head: number[];
  min_val: number | null;
  max_val: number | null;
  l2_norm: number | null;
}

export const pgIndexes = (schema: string, table: string, signal?: AbortSignal) =>
  apiGet<{ indexes: PgIndex[] }>(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/indexes`,
    signal
  ).then((d) => d.indexes);

export interface CreateIndexParams {
  index_name: string;
  columns: string[];
  method?: string;
  is_unique?: boolean;
  opclass?: string;
}

export const pgCreateIndex = (schema: string, table: string, params: CreateIndexParams) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/indexes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  }).then((r) => parseApiResponse<{ status: string; schema: string; table: string; index_name: string }>(r));

export const pgDropIndex = (schema: string, indexName: string) =>
  fetch(`/api/pg/schemas/${encodeURIComponent(schema)}/indexes/${encodeURIComponent(indexName)}`, {
    method: "DELETE",
  }).then((r) => parseApiResponse<{ status: string; schema: string; index_name: string }>(r));

export const pgVectorSummary = (schema: string, table: string, column: string, signal?: AbortSignal) =>
  apiGet<PgVectorSummary>(
    `/api/pg/schemas/${encodeURIComponent(schema)}/tables/${encodeURIComponent(table)}/columns/${encodeURIComponent(column)}/vector-summary`,
    signal
  );
