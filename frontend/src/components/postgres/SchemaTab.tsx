import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Key, Plus, Pencil, Trash2, Layers, Sparkles, ExternalLink, MessageSquare, CheckCircle2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/overlays/Modal";
import { FormField } from "@/components/ui/FormField";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { GenericDataTable, ColumnDef } from "@/components/ui/data/GenericDataTable";
import { useToast } from "@/components/ui/overlays/Toast";
import { PgTypeIcon } from "./pgTypeIcon";
import { pgColumns, pgIndexes, pgOverview, pgUpdateTableDescription, pgDropIndex, shortPgType, PgColumn, describePgError } from "@/lib/pgApi";
import {
  apiListVectorProfiles,
  apiGetVectorProfileStatus,
  apiTriggerVectorProfileSync,
} from "@/lib/api";
import { AddColumnDialog } from "./dialogs/AddColumnDialog";
import { EditColumnDialog } from "./dialogs/EditColumnDialog";
import { DropColumnDialog } from "./dialogs/DropColumnDialog";
import { AddIndexDialog } from "./dialogs/AddIndexDialog";
import { EnableVectorSearchModal } from "@/components/vectors/EnableVectorSearchModal";

export function SchemaTab({
  schema,
  table,
  isView = false,
}: {
  schema: string;
  table: string;
  isView?: boolean;
}) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isAddIndexOpen, setIsAddIndexOpen] = useState(false);
  const [editingCol, setEditingCol] = useState<PgColumn | null>(null);
  const [droppingColName, setDroppingColName] = useState<string | null>(null);
  const [droppingIndexName, setDroppingIndexName] = useState<string | null>(null);
  const [isDroppingIndex, setIsDroppingIndex] = useState(false);
  const [isEditTableDescOpen, setIsEditTableDescOpen] = useState(false);
  const [isVectorWizardOpen, setIsVectorWizardOpen] = useState(false);
  const [isSyncingVector, setIsSyncingVector] = useState(false);
  const [tableDescDraft, setTableDescDraft] = useState("");
  const [savingTableDesc, setSavingTableDesc] = useState(false);
  const [tableDescError, setTableDescError] = useState("");

  const {
    data: columns = [],
    isLoading: loading,
    isFetching,
  } = useQuery({
    queryKey: ["pg", "columns", schema, table],
    queryFn: ({ signal }) => pgColumns(schema, table, signal),
  });

  const {
    data: tableOverview,
  } = useQuery({
    queryKey: ["pg", "overview", schema, table],
    queryFn: ({ signal }) => pgOverview(schema, table, false, signal),
  });

  const {
    data: indexes = [],
    isLoading: indexesLoading,
  } = useQuery({
    queryKey: ["pg", "indexes", schema, table],
    queryFn: ({ signal }) => pgIndexes(schema, table, signal),
  });

  // Vector Profiles from workspace
  const { data: vectorProfilesData } = useQuery({
    queryKey: ["vectors", "profiles"],
    queryFn: ({ signal }) => apiListVectorProfiles(signal),
  });
  const vectorProfiles = vectorProfilesData?.items || [];
  const matchingProfile = vectorProfiles.find((p) => p.spec.relation === `${schema}.${table}`);

  const { data: profileStatus, refetch: refetchProfileStatus } = useQuery({
    queryKey: ["vectors", "profile-status", matchingProfile?.name],
    queryFn: ({ signal }) => apiGetVectorProfileStatus(matchingProfile!.name, signal),
    enabled: !!matchingProfile,
  });

  const handleSyncEmbeddings = async () => {
    if (!matchingProfile) return;
    setIsSyncingVector(true);
    try {
      const res = await apiTriggerVectorProfileSync(matchingProfile.name, { batch_size: 100 });
      showToast(
        `Synchronized ${res.upserted} embeddings (${res.skipped} skipped, ${res.failed} failed)`,
        res.failed > 0 ? "warning" : "success"
      );
      refetchProfileStatus();
      handleRefresh();
    } catch (err: any) {
      showToast(err?.message || "Failed to sync embeddings", "error");
    } finally {
      setIsSyncingVector(false);
    }
  };

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ["pg", "columns", schema, table] });
    queryClient.invalidateQueries({ queryKey: ["pg", "indexes", schema, table] });
    queryClient.invalidateQueries({ queryKey: ["pg", "preview", schema, table] });
    queryClient.invalidateQueries({ queryKey: ["pg", "overview", schema, table] });
    queryClient.invalidateQueries({ queryKey: ["pg", "ddl", schema, table] });
    queryClient.invalidateQueries({ queryKey: ["vectors", "profiles"] });
  };

  const handleDropIndex = async () => {
    if (!droppingIndexName) return;
    try {
      setIsDroppingIndex(true);
      await pgDropIndex(schema, droppingIndexName);
      showToast(`Index "${droppingIndexName}" dropped successfully.`, "success");
      setDroppingIndexName(null);
      handleRefresh();
    } catch (err: any) {
      showToast(describePgError(err), "error");
    } finally {
      setIsDroppingIndex(false);
    }
  };

  const handleSaveTableDescription = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTableDesc(true);
    setTableDescError("");
    try {
      await pgUpdateTableDescription(schema, table, tableDescDraft.trim() || null);
      handleRefresh();
      setIsEditTableDescOpen(false);
      showToast("Table description updated", "success");
    } catch (err) {
      setTableDescError(describePgError(err));
    } finally {
      setSavingTableDesc(false);
    }
  };

  const openTableDescModal = () => {
    setTableDescDraft(tableOverview?.description || "");
    setTableDescError("");
    setIsEditTableDescOpen(true);
  };

  const isSys = table.startsWith("_dlt_") || schema.startsWith("pg_") || schema === "information_schema";
  const hasVectorColumn = columns.some(
    (c) => c.data_type.toLowerCase().includes("vector") || c.name.toLowerCase().includes("embedding")
  );
  const firstVectorColumn = columns.find((column) => column.data_type.toLowerCase().includes("vector"));

  const schemaColumns: ColumnDef<PgColumn>[] = [
    {
      header: "Column Name",
      cell: (c) => (
        <div className="flex items-center gap-2">
          <PgTypeIcon type={c.data_type} size={14} />
          <span className="text-xs font-semibold text-text-primary">{c.name}</span>
          {c.is_primary_key && (
            <span className="inline-flex items-center gap-1 rounded border border-border bg-surface-hover px-1.5 py-0.5 text-3xs font-mono font-medium text-text-secondary">
              <Key size={10} className="text-text-tertiary" aria-hidden="true" />
              <span>PK</span>
            </span>
          )}
        </div>
      ),
    },
    {
      header: "Data Type",
      cell: (c) => {
        const isVec = c.data_type.toLowerCase().includes("vector");
        const shortName = shortPgType(c.data_type);
        return (
          <span className={`font-mono text-xs ${isVec ? "font-semibold text-text-primary" : "text-text-secondary"}`}>
            {shortName || c.data_type}
          </span>
        );
      },
    },
    {
      header: "Nullable",
      cell: (c) => (
        <span className={`text-xs font-mono ${c.nullable ? "text-text-tertiary" : "text-text-secondary font-medium"}`}>
          {c.nullable ? "YES" : "NO"}
        </span>
      ),
    },
    {
      header: "Default Value",
      cell: (c) => <span className="font-mono text-xs text-text-secondary">{c.default || "—"}</span>,
    },
    {
      header: "Description (COMMENT)",
      cell: (c) => (
        <span
          className={`text-xs ${c.description ? "text-text-primary" : "text-text-tertiary italic"}`}
          title={c.description || undefined}
        >
          {c.description || "—"}
        </span>
      ),
    },
    ...(!isView && !isSys
      ? [
          {
            header: "Actions",
            headerClassName: "text-right",
            className: "text-right",
            cell: (c: PgColumn) => (
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => setEditingCol(c)}
                  title="Edit column & description"
                  className="flex items-center justify-center rounded p-1 text-text-secondary hover:bg-surface-hover hover:text-text-primary transition-colors"
                >
                  <Pencil size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setDroppingColName(c.name)}
                  title="Drop column"
                  className="flex items-center justify-center rounded p-1 text-text-secondary hover:bg-danger-light hover:text-danger transition-colors"
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              </div>
            ),
          } as ColumnDef<PgColumn>,
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Table Description Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
        <div className="flex items-start gap-3 flex-1 min-w-panel">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-surface-hover text-text-secondary mt-0.5 border border-border/60">
            <MessageSquare className="h-3.5 w-3.5" />
          </div>
          <div className="space-y-0.5">
            <span className="text-xs font-semibold text-text-primary">
              Table Description (COMMENT)
            </span>
            <p className="text-xs text-text-secondary leading-relaxed">
              {tableOverview?.description ? (
                tableOverview.description
              ) : (
                <span className="italic text-text-tertiary">
                  No table description set. Click &quot;Edit Description&quot; to add business context for AI search and catalog documentation.
                </span>
              )}
            </p>
          </div>
        </div>
        {!isView && !isSys && (
          <Button
            variant="secondary"
            size="sm"
            onClick={openTableDescModal}
            className="gap-1.5 text-xs shrink-0 h-8"
          >
            <Pencil size={12} />
            <span>Edit Description</span>
          </Button>
        )}
      </div>

      {/* Vector Collection Banner if vector column is detected */}
      {hasVectorColumn && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center gap-3">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-surface-hover text-text-primary border border-border/60">
              <Sparkles className="h-3.5 w-3.5 text-text-secondary" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-text-primary">
                  Vector Embeddings
                </span>
                {profileStatus && (
                  <span className="inline-flex items-center gap-1 rounded border border-border bg-surface-hover px-1.5 py-0.5 text-3xs font-mono text-text-secondary">
                    <CheckCircle2 size={10} className="text-success" />
                    <span>Coverage: {profileStatus.coverage_pct}% ({profileStatus.embedded_rows}/{profileStatus.total_rows})</span>
                  </span>
                )}
              </div>
              <p className="text-2xs text-text-secondary">
                Integrated with Vector Search and Semantic Retrieval.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {matchingProfile && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleSyncEmbeddings}
                disabled={isSyncingVector}
                className="gap-1.5 text-xs h-8"
              >
                <RefreshCw size={12} className={isSyncingVector ? "animate-spin" : ""} />
                <span>{isSyncingVector ? "Syncing..." : "Sync"}</span>
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsVectorWizardOpen(true)}
              className="gap-1.5 text-xs h-8"
            >
              <span>{matchingProfile ? "Configure" : "Enable Auto-Sync"}</span>
            </Button>
            <Link
              href={firstVectorColumn ? `/vectors?target=${encodeURIComponent(`${schema}.${table}.${firstVectorColumn.name}`)}` : "/vectors"}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface hover:bg-surface-hover px-2.5 py-1.5 text-xs font-medium text-text-primary transition-colors h-8"
            >
              <span>Vector Search</span>
              <ExternalLink className="h-3 w-3 text-text-tertiary" />
            </Link>
          </div>
        </div>
      )}


      <GenericDataTable
        title={`Schema Columns (${schema}.${table})`}
        columns={schemaColumns}
        data={columns}
        loading={loading || isFetching}
        emptyMessage={`No columns found in table "${schema}.${table}".`}
        searchPlaceholder="Search columns..."
        initialLimit={50}
        limitOptions={[50, 100, 200, 500]}
        onRefresh={handleRefresh}
        actions={
          !isView && !isSys ? (
            <div className="flex items-center gap-2">
              {!hasVectorColumn && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsVectorWizardOpen(true)}
                  className="h-8 gap-1.5 px-2.5 text-xs"
                >
                  <Sparkles size={12} className="text-text-secondary" />
                  <span>Enable Vector Search</span>
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                onClick={() => setIsAddOpen(true)}
                className="h-8 gap-1 px-2.5 text-xs"
              >
                <Plus size={13} aria-hidden="true" />
                <span>Add Column</span>
              </Button>
            </div>
          ) : undefined
        }
      />


      {/* PostgreSQL Indexes Section */}
      {!isView && (
        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-3.5 w-3.5 text-text-secondary" />
              <h3 className="text-xs font-semibold text-text-primary">
                PostgreSQL Indexes ({indexes.length})
              </h3>
            </div>
            {!isSys && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setIsAddIndexOpen(true)}
                className="h-7 gap-1 px-2 text-2xs"
              >
                <Plus size={11} aria-hidden="true" />
                <span>Add Index</span>
              </Button>
            )}
          </div>

          {indexes.length === 0 ? (
            <div className="rounded-lg border border-border/60 bg-bg-app/40 p-4 text-center">
              <p className="text-xs text-text-secondary">No indexes created for this table yet.</p>
              <p className="text-3xs text-text-tertiary mt-0.5">Click &quot;Add Index&quot; above to speed up queries on specific columns.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {indexes.map((idx) => (
                <div
                  key={idx.name}
                  className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-bg-app/50 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-text-primary">
                        {idx.name}
                      </span>
                      <span className="inline-flex items-center rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-3xs text-text-secondary">
                        {idx.access_method}
                      </span>
                      {idx.is_primary && (
                        <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-3xs font-mono font-medium text-text-secondary">
                          PK
                        </span>
                      )}
                      {idx.is_unique && !idx.is_primary && (
                        <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-3xs font-mono font-medium text-text-secondary">
                          UNIQUE
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-3xs font-mono text-text-tertiary">
                      <span>Size: {Math.round(idx.size_bytes / 1024)} KB</span>
                      {idx.is_valid && (
                        <span className="flex items-center gap-1 text-text-secondary">
                          <CheckCircle2 size={11} className="text-success" />
                          <span>Valid</span>
                        </span>
                      )}
                      {!isSys && !idx.is_primary && (
                        <button
                          type="button"
                          onClick={() => setDroppingIndexName(idx.name)}
                          title={`Drop index ${idx.name}`}
                          className="flex items-center justify-center rounded p-1 text-text-secondary hover:bg-danger-light hover:text-danger transition-colors ml-1"
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="overflow-x-auto rounded bg-surface p-2 font-mono text-3xs text-text-secondary border border-border/50">
                    {idx.definition}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Dialogs */}
      <AddColumnDialog
        schema={schema}
        table={table}
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        onSuccess={handleRefresh}
      />

      <AddIndexDialog
        schema={schema}
        table={table}
        columns={columns}
        isOpen={isAddIndexOpen}
        onClose={() => setIsAddIndexOpen(false)}
        onSuccess={handleRefresh}
      />

      <EditColumnDialog
        schema={schema}
        table={table}
        column={editingCol}
        isOpen={!!editingCol}
        onClose={() => setEditingCol(null)}
        onSuccess={handleRefresh}
      />

      {droppingColName && (
        <DropColumnDialog
          schema={schema}
          table={table}
          columnName={droppingColName}
          isOpen={!!droppingColName}
          onClose={() => setDroppingColName(null)}
          onSuccess={handleRefresh}
        />
      )}

      {/* Drop Index Confirmation Dialog */}
      {droppingIndexName && (
        <ConfirmDangerDialog
          isOpen={!!droppingIndexName}
          onClose={() => setDroppingIndexName(null)}
          onConfirm={handleDropIndex}
          title={`Drop Index "${droppingIndexName}"`}
          description={`Are you sure you want to drop index "${droppingIndexName}" from ${schema}.${table}? Query performance on the indexed columns may decrease.`}
          confirmLabel="Drop Index"
        />
      )}

      {/* Edit Table Description Modal */}
      <Modal
        isOpen={isEditTableDescOpen}
        onClose={() => setIsEditTableDescOpen(false)}
        title={`Edit Table Description: ${schema}.${table}`}
        size="md"
      >
        <form onSubmit={handleSaveTableDescription} className="flex flex-col gap-4">
          {tableDescError && (
            <div className="rounded border border-danger/30 bg-red-50 p-2.5 text-xs text-danger">
              {tableDescError}
            </div>
          )}

          <FormField label="Table Description (COMMENT ON TABLE)">
            <textarea
              rows={4}
              value={tableDescDraft}
              onChange={(e) => setTableDescDraft(e.target.value)}
              placeholder="What does one row represent? Which business questions should this table answer?"
              className="w-full rounded border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-none"
            />
            <p className="mt-1 text-3xs text-text-secondary">
              Stored as a PostgreSQL COMMENT ON TABLE. Used by AI Assistant and semantic search to understand table context.
            </p>
          </FormField>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsEditTableDescOpen(false)}
              disabled={savingTableDesc}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={savingTableDesc}>
              {savingTableDesc ? "Saving..." : "Save Description"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Enable Vector Search Wizard Modal */}
      <EnableVectorSearchModal
        isOpen={isVectorWizardOpen}
        onClose={() => setIsVectorWizardOpen(false)}
        initialRelation={`${schema}.${table}`}
        onSuccess={handleRefresh}
      />
    </div>
  );
}
