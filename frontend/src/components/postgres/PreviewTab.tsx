import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { useToast } from "@/components/ui/overlays/Toast";
import { DataTablePreview } from "@/components/ui/data/DataTablePreview";
import { VectorCell } from "@/components/postgres/VectorCell";
import {
  pgPreview,
  pgTruncateTable,
  describePgError,
} from "@/lib/pgApi";

export function PreviewTab({
  schema,
  table,
  isView = false,
  onOpenInsertRow,
}: {
  schema: string;
  table: string;
  isView?: boolean;
  onOpenInsertRow: () => void;
}) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [isTruncateOpen, setIsTruncateOpen] = useState(false);
  const [isTruncating, setIsTruncating] = useState(false);
  const [limit, setLimit] = useState<number>(50);

  const {
    data,
    isLoading: previewLoading,
    error: previewError,
    isFetching,
  } = useQuery({
    queryKey: ["pg", "preview", schema, table, limit],
    queryFn: ({ signal }) => pgPreview(schema, table, limit, signal),
  });

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ["pg", "preview", schema, table] });
    queryClient.invalidateQueries({ queryKey: ["pg", "overview", schema, table] });
  };

  const handleTruncate = async (options?: { cascade?: boolean }) => {
    setIsTruncating(true);
    try {
      await pgTruncateTable(schema, table, options?.cascade ?? false);
      showToast(`All rows deleted from "${schema}.${table}"`, "success");
      handleRefresh();
      setIsTruncateOpen(false);
    } catch (err) {
      showToast(describePgError(err), "error");
      throw err;
    } finally {
      setIsTruncating(false);
    }
  };

  const error = previewError ? describePgError(previewError) : null;

  const isSys = table.startsWith("_dlt_");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {isTruncateOpen && (
        <ConfirmDangerDialog
          isOpen={true}
          title={`Delete All Rows from "${schema}.${table}"`}
          description={`Are you sure you want to delete all rows from table "${schema}.${table}"? All records will be permanently removed.`}
          expectedInput={table}
          confirmLabel={isTruncating ? "Deleting..." : "Delete All Rows"}
          showCascade={true}
          cascadeLabel="CASCADE: Truncate dependent foreign key tables as well"
          onConfirm={handleTruncate}
          onClose={() => setIsTruncateOpen(false)}
        />
      )}

      <DataTablePreview
        tableName={`${schema}.${table}`}
        columns={data?.columns || []}
        rows={data?.rows || []}
        loading={previewLoading || isFetching}
        error={error}
        emptyMessage={`Table "${schema}.${table}" has no rows or has not been created yet.`}
        limit={limit}
        onLimitChange={(newLimit) => setLimit(newLimit)}
        limitOptions={[50, 100, 200, 500]}
        onRefresh={handleRefresh}
        heightMode="viewport"
        renderCell={({ displayValue, columnName, tableName, value }) => {
          const isVectorColumn = columnName.toLowerCase().includes("embedding") ||
            columnName.toLowerCase().includes("vector");
          if (isVectorColumn && typeof value === "string" && value.startsWith("[")) {
            return <VectorCell value={displayValue} columnName={columnName} tableName={tableName} />;
          }
          return null;
        }}
        actions={
          <div className="flex items-center gap-1.5">
            {!isView && !isSys && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsTruncateOpen(true)}
                  className="h-8 gap-1 text-danger hover:bg-danger-light hover:border-danger/40 px-2.5 text-xs"
                  title="Delete all rows in this table (Truncate)"
                >
                  <Trash2 size={13} aria-hidden="true" />
                  <span className="hidden md:inline">Delete All Rows</span>
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onOpenInsertRow}
                  className="h-8 gap-1 px-2.5 text-xs"
                >
                  <Plus size={13} aria-hidden="true" />
                  <span>Insert Data</span>
                </Button>
              </>
            )}
          </div>
        }
      />
    </div>
  );
}
