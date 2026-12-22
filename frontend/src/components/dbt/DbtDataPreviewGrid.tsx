"use client";

import React, { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { DataTablePreview } from "@/components/ui/data/DataTablePreview";
import { apiGetModelPreviewData } from "@/lib/api";

export interface DbtDataPreviewGridProps {
  modelName: string;
  layer?: string;
  materialized?: string;
  onBuild?: () => void;
}

export function DbtDataPreviewGrid({
  modelName,
  layer = "dwh",
  materialized = "view",
  onBuild,
}: DbtDataPreviewGridProps) {
  const queryClient = useQueryClient();
  const [limit, setLimit] = useState<number>(50);

  const {
    data,
    isLoading,
    isFetching,
    error: queryError,
  } = useQuery({
    queryKey: ["dbt", "preview-data", modelName, limit],
    queryFn: () => apiGetModelPreviewData(modelName, limit),
    enabled: Boolean(modelName),
  });

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ["dbt", "preview-data", modelName] });
  };

  const columns = useMemo(() => {
    return (data?.columns || []).map((c) => c.name);
  }, [data?.columns]);

  const rows = !data?.rows || !data.columns
    ? []
    : data.rows.map((row) => data.columns.map((c) => row[c.name]));

  const errorMessage = queryError
    ? queryError instanceof Error
      ? queryError.message
      : String(queryError)
    : !data?.has_data && data?.message
    ? data.message
    : null;

  return (
    <div className="flex flex-col">
      <DataTablePreview
        tableName={`${data?.layer || layer}.${modelName}`}
        columns={columns}
        rows={rows}
        totalRows={data?.total_rows}
        loading={isLoading || isFetching}
        error={data?.has_data === false ? null : errorMessage}
        emptyMessage={
          data?.message ||
          `Model "${modelName}" has no data in Data Warehouse yet. Run "Build This Model" to materialize data.`
        }
        limit={limit}
        onLimitChange={(newLimit) => setLimit(newLimit)}
        limitOptions={[50, 100, 200, 500]}
        onRefresh={handleRefresh}
        actions={
          onBuild ? (
            <Button
              variant="primary"
              size="sm"
              onClick={onBuild}
              className="h-8 gap-1.5 px-3 text-xs"
            >
              <Play size={13} aria-hidden="true" />
              <span>Build This Model</span>
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}
