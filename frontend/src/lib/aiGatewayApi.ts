import {
  apiPost,
  type AIPlatformResponse,
  type MetadataProfileSummary,
} from "@/lib/api";

export interface IngestionColumnStats {
  name: string;
  data_type?: string;
  non_null_count?: number;
  distinct_count?: number;
  uniqueness_ratio?: number;
  is_candidate_key?: boolean;
  is_datetime?: boolean;
  pii_flag?: "email" | "phone" | "id_number" | null;
}

export interface IngestionMetadataProfileRequest {
  schemaName: string;
  tableName: string;
  totalRows: number;
  columnStats: IngestionColumnStats[];
}

export const diagnoseIngestionFailure = (entityId: string, logText: string) =>
  apiPost<AIPlatformResponse>("/api/ai/gateway/diagnose", {
    domain: "ingestion",
    entity_id: entityId,
    log_text: logText.slice(-2000),
  });

export const profileIngestionMetadata = ({
  schemaName,
  tableName,
  totalRows,
  columnStats,
}: IngestionMetadataProfileRequest) =>
  apiPost<MetadataProfileSummary>("/api/ai/gateway/profile-stats", {
    schema_name: schemaName,
    table_name: tableName,
    total_rows: totalRows,
    column_stats: columnStats,
  });
