"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutGrid, Plus, Trash2, Table2, Eye, Layers, Sparkles, Split, Shield, Menu, X, PanelLeft } from "lucide-react";
import { useTreePanelCollapse } from "@/shared/lib/persistence";
import { useResizableSidebar } from "@/shared/lib/useResizableSidebar";
import { SidebarResizeHandle } from "@/components/layout/SidebarResizeHandle";
import { Button } from "@/components/ui/Button";
import { SchemaTree, SelectedNode, isSystemTable } from "@/components/postgres/SchemaTree";
import { CatalogTabs, TabKey } from "@/components/postgres/CatalogTabs";
import { NodeMenu } from "@/components/postgres/NodeMenu";
import { PreviewTab } from "@/components/postgres/PreviewTab";
import { OverviewTab } from "@/components/postgres/OverviewTab";
import { SchemaTab } from "@/components/postgres/SchemaTab";
import { DdlTab } from "@/components/postgres/DdlTab";
import { CreateSchemaDialog } from "@/components/postgres/dialogs/CreateSchemaDialog";
import { CreateTableDialog } from "@/components/postgres/dialogs/CreateTableDialog";
import { CreateViewDialog } from "@/components/postgres/dialogs/CreateViewDialog";
import { InsertRowDialog } from "@/components/postgres/dialogs/InsertRowDialog";
import { DropSchemaDialog } from "@/components/postgres/dialogs/DropSchemaDialog";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { useToast } from "@/components/ui/overlays/Toast";
import {
  pgDropTable,
  pgDropView,
  pgListSchemas,
  pgListTables,
  describePgError,
  PgRelationType,
  PgRelation,
} from "@/lib/pgApi";
import {
  onSpotlightPgRelation,
  onInspectPgBloat,
  onRecommendPgVacuum,
  onPrefillPgTableForm,
} from "@/lib/platformCopilotBus";

function PostgresPageContent() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const urlSchema = searchParams.get("schema");
  const urlTable = searchParams.get("table");
  const urlTab = searchParams.get("tab") as TabKey | null;

  const [selectedNode, setSelectedNode] = useState<SelectedNode | null>(() => {
    if (urlSchema) {
      return { schema: urlSchema, table: urlTable || undefined };
    }
    return null;
  });
  const [activeTab, setActiveTab] = useState<TabKey>(() => {
    if (urlTab && ["overview", "schema", "preview", "ddl"].includes(urlTab)) {
      return urlTab;
    }
    return "preview";
  });
  const { isCollapsed: isSidebarCollapsed, toggleCollapse: toggleSidebarCollapse } =
    useTreePanelCollapse("dp_postgres_sidebar_collapsed");
  const { width: sidebarWidth, isResizing: isResizingSidebar, handleStartResize, handleResetWidth } =
    useResizableSidebar("dp_postgres_sidebar_width");

  const { data: schemas = [] } = useQuery({
    queryKey: ["pg", "schemas"],
    queryFn: ({ signal }) => pgListSchemas(signal),
  });

  useEffect(() => {
    if (urlSchema) {
      setSelectedNode({ schema: urlSchema, table: urlTable || undefined });
    }
  }, [urlSchema, urlTable]);

  useEffect(() => {
    if (urlTab && ["overview", "schema", "preview", "ddl"].includes(urlTab)) {
      setActiveTab(urlTab);
    }
  }, [urlTab]);

  // Dialog States
  const [isCreateSchemaOpen, setIsCreateSchemaOpen] = useState(false);
  const [createTableSchema, setCreateTableSchema] = useState<string | null>(null);
  const [createTablePrefill, setCreateTablePrefill] = useState<{ name?: string; comment?: string }>({});
  const [createViewSchema, setCreateViewSchema] = useState<string | null>(null);
  const [dropSchemaName, setDropSchemaName] = useState<string | null>(null);
  const [insertRowTarget, setInsertRowTarget] = useState<{ schema: string; table: string } | null>(
    null
  );
  const [dropRelationTarget, setDropRelationTarget] = useState<{
    schema: string;
    name: string;
    type: "table" | "view";
  } | null>(null);
  const [isDroppingRelation, setIsDroppingRelation] = useState(false);
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);

  // Lắng nghe sự kiện từ Copilot Event Bus với Fail-Fast Entity Guardrail
  useEffect(() => {
    const resolveRelation = async (
      schemaName: string,
      tableName?: string
    ): Promise<{ ok: true; schema: string; relation?: PgRelation } | { ok: false; error: string }> => {
      const normSchema = (schemaName || "").trim().toLowerCase();
      const matchedSchema = schemas.find((s) => s.name.toLowerCase() === normSchema);
      if (!matchedSchema && schemas.length > 0) {
        return {
          ok: false,
          error: `Notice: Relation '${schemaName}${tableName ? "." + tableName : ""}' not found in database.`,
        };
      }
      const resolvedSchema = matchedSchema ? matchedSchema.name : schemaName;
      if (!tableName) {
        return { ok: true, schema: resolvedSchema };
      }
      const normTable = tableName.trim().toLowerCase();
      let tables = queryClient.getQueryData<PgRelation[]>(["pg", "tables", resolvedSchema]);
      if (!tables) {
        try {
          tables = await queryClient.fetchQuery({
            queryKey: ["pg", "tables", resolvedSchema],
            queryFn: ({ signal }) => pgListTables(resolvedSchema, signal),
          });
        } catch {
          tables = [];
        }
      }
      const matchedRel = tables?.find((t) => t.name.toLowerCase() === normTable);
      if (!matchedRel && tables && tables.length > 0) {
        return {
          ok: false,
          error: `Notice: Relation '${resolvedSchema}.${tableName}' not found in database.`,
        };
      }
      return {
        ok: true,
        schema: resolvedSchema,
        relation: matchedRel || { name: tableName, type: "table" as PgRelationType, owner: "" },
      };
    };

    // 1. Spotlight PostgreSQL Relation (VIEW)
    const unbindSpotlight = onSpotlightPgRelation(async (payload) => {
      const schema = payload.schema;
      if (!schema) return;
      const check = await resolveRelation(schema, payload.table);
      if (!check.ok) {
        showToast(check.error, "error");
        return;
      }
      setSelectedNode({
        schema: check.schema,
        table: check.relation?.name,
        type: check.relation?.type,
      });
      const targetTab = payload.targetTab as TabKey | undefined;
      if (targetTab && ["overview", "schema", "preview", "ddl"].includes(targetTab)) {
        setActiveTab(targetTab);
      }
      const relName = check.relation?.name ? `${check.schema}.${check.relation.name}` : check.schema;
      showToast(`Focused relation '${relName}' in Postgres Studio.`, "info");
    });

    // 2. Inspect Bloat Statistics (VIEW)
    const unbindInspect = onInspectPgBloat(async (payload) => {
      const { schema, table } = payload;
      if (!schema || !table) return;
      const check = await resolveRelation(schema, table);
      if (!check.ok) {
        showToast(check.error, "error");
        return;
      }
      setSelectedNode({
        schema: check.schema,
        table: check.relation?.name || table,
        type: check.relation?.type,
      });
      setActiveTab("overview");
      showToast(`Inspecting storage and bloat metrics for '${check.schema}.${table}'.`, "info");
    });

    // 3. Recommend VACUUM Operation (DRAFT)
    const unbindVacuum = onRecommendPgVacuum(async (payload) => {
      const { schema, table } = payload;
      if (!schema || !table) return;
      const check = await resolveRelation(schema, table);
      if (!check.ok) {
        showToast(check.error, "error");
        return;
      }
      setSelectedNode({
        schema: check.schema,
        table: check.relation?.name || table,
        type: check.relation?.type,
      });
      setActiveTab("ddl");
      const cmd = payload.safeCommand || `VACUUM (ANALYZE) ${check.schema}.${table};`;
      showToast(`Recommended maintenance command: ${cmd}`, "info");
    });

    // 4. Pre-fill Create Table Form (DRAFT)
    const unbindPrefill = onPrefillPgTableForm((payload) => {
      const schema = payload.schema || "public";
      setCreateTableSchema(schema);
      setCreateTablePrefill({
        name: payload.tableName,
        comment: payload.tableComment,
      });
      showToast(`Pre-filled table creation form for schema '${schema}'.`, "info");
    });

    return () => {
      unbindSpotlight();
      unbindInspect();
      unbindVacuum();
      unbindPrefill();
    };
  }, [schemas, queryClient, showToast]);

  const handleDropRelation = async () => {
    if (!dropRelationTarget) return;
    setIsDroppingRelation(true);
    try {
      if (dropRelationTarget.type === "table") {
        await pgDropTable(dropRelationTarget.schema, dropRelationTarget.name);
        showToast(`Table "${dropRelationTarget.schema}.${dropRelationTarget.name}" dropped`, "success");
      } else {
        await pgDropView(dropRelationTarget.schema, dropRelationTarget.name);
        showToast(`View "${dropRelationTarget.schema}.${dropRelationTarget.name}" dropped`, "success");
      }
      queryClient.invalidateQueries({ queryKey: ["pg", "tables", dropRelationTarget.schema] });
      if (
        selectedNode?.schema === dropRelationTarget.schema &&
        selectedNode?.table === dropRelationTarget.name
      ) {
        setSelectedNode({ schema: dropRelationTarget.schema });
      }
      setDropRelationTarget(null);
    } catch (e) {
      showToast(describePgError(e), "error");
    } finally {
      setIsDroppingRelation(false);
    }
  };

  const isSys = selectedNode?.table ? isSystemTable(selectedNode.table) : false;

  return (
    <div className="flex h-screen-minus-topbar overflow-hidden">
      {/* Tree View (Left Pane) */}
      <aside
        style={{ width: isSidebarCollapsed ? undefined : `${sidebarWidth}px` }}
        className={`shrink-0 border-r border-border bg-surface select-none relative ${
          isSidebarCollapsed ? "hidden" : "hidden md:block"
        } ${isResizingSidebar ? "transition-none" : "transition-width duration-75"}`}
      >
        <SchemaTree
          selected={selectedNode}
          onSelect={setSelectedNode}
          onOpenCreateSchema={() => setIsCreateSchemaOpen(true)}
          onOpenCreateTable={(s) => setCreateTableSchema(s)}
          onOpenCreateView={(s) => setCreateViewSchema(s)}
          onOpenDropSchema={(s) => setDropSchemaName(s)}
          onOpenDropRelation={(s, name, type) => setDropRelationTarget({ schema: s, name, type })}
          onOpenInsertRow={(s, table) => setInsertRowTarget({ schema: s, table })}
          onToggleCollapse={toggleSidebarCollapse}
        />
        <SidebarResizeHandle
          onMouseDown={handleStartResize}
          onDoubleClick={handleResetWidth}
        />
      </aside>

      {isCatalogOpen && (
        <div className="fixed inset-0 z-drawer md:hidden">
          <button
            type="button"
            aria-label="Close catalog"
            className="absolute inset-0 bg-black/20"
            onClick={() => setIsCatalogOpen(false)}
          />
          <div className="relative h-full w-access-drawer border-r border-border bg-surface shadow-lg">
            <div className="flex items-center justify-end border-b border-border p-2">
              <button
                type="button"
                aria-label="Close catalog"
                className="flex size-8 items-center justify-center rounded text-text-secondary hover:bg-bg hover:text-text-primary"
                onClick={() => setIsCatalogOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <SchemaTree
                selected={selectedNode}
                onSelect={(node) => {
                  setSelectedNode(node);
                  setIsCatalogOpen(false);
                }}
                onOpenCreateSchema={() => setIsCreateSchemaOpen(true)}
                onOpenCreateTable={(s) => setCreateTableSchema(s)}
                onOpenCreateView={(s) => setCreateViewSchema(s)}
                onOpenDropSchema={(s) => setDropSchemaName(s)}
                onOpenDropRelation={(s, name, type) => setDropRelationTarget({ schema: s, name, type })}
                onOpenInsertRow={(s, table) => setInsertRowTarget({ schema: s, table })}
              />
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-hidden bg-bg-app p-6">
        {isSidebarCollapsed && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn-postgres-expand-sidebar"
              onClick={toggleSidebarCollapse}
              title="Expand schemas catalog"
              aria-label="Expand schemas catalog"
              className="hidden md:flex size-7 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-light transition-colors cursor-pointer"
            >
              <PanelLeft size={16} />
            </button>
            <span className="text-xs text-text-secondary font-mono">Postgres Schemas</span>
          </div>
        )}
        {selectedNode ? (
          <div className="flex min-h-0 flex-1 flex-col gap-4">
            {/* Header with Title and Action Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
              <div className="space-y-1">
                <button
                  type="button"
                  className="mb-1 inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-text-secondary md:hidden"
                  onClick={() => setIsCatalogOpen(true)}
                >
                  <Menu size={14} />
                  Catalog
                </button>
                {/* Breadcrumb Header */}
                <div className="flex items-center gap-1.5 text-13 text-text-secondary">
                  <span>postgres</span>
                  <span>/</span>
                  <span className={selectedNode.table ? "text-text-secondary" : "font-semibold text-text-primary"}>
                    {selectedNode.schema}
                  </span>
                  {selectedNode.table && (
                    <>
                      <span>/</span>
                      <span className="font-semibold text-text-primary">
                        {selectedNode.table}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  {selectedNode.table ? (
                    selectedNode.type === "view" ? (
                      <Eye size={18} className="shrink-0 text-primary" aria-hidden="true" />
                    ) : selectedNode.type === "materialized_view" ? (
                      <Sparkles size={18} className="shrink-0 text-primary" aria-hidden="true" />
                    ) : selectedNode.type === "partitioned_table" ? (
                      <Split size={18} className="shrink-0 text-primary" aria-hidden="true" />
                    ) : isSys ? (
                      <Shield size={18} className="shrink-0 text-primary" aria-hidden="true" />
                    ) : (
                      <Table2 size={18} className="shrink-0 text-primary" aria-hidden="true" />
                    )
                  ) : (
                    <Layers size={18} className="shrink-0 text-primary" aria-hidden="true" />
                  )}
                  <h1 className="text-xl font-bold tracking-tight text-text-primary font-mono break-all">
                    {selectedNode.table || selectedNode.schema}
                  </h1>
                  <span className="rounded border border-border bg-surface px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-text-secondary">
                    {selectedNode.table
                      ? selectedNode.type
                        ? selectedNode.type.replace(/_/g, " ")
                        : "TABLE"
                      : "SCHEMA"}
                  </span>
                </div>
              </div>

              {/* Action Toolbar on Header */}
              <div className="flex items-center gap-2">
                {selectedNode.table ? (
                  !isSys && (
                    <NodeMenu
                      variant="secondary"
                      items={
                        selectedNode.type === "view" || selectedNode.type === "materialized_view"
                          ? [
                              {
                                label:
                                  selectedNode.type === "materialized_view"
                                    ? "Drop materialized view"
                                    : "Drop view",
                                icon: <Trash2 size={14} aria-hidden="true" />,
                                danger: true,
                                onClick: () =>
                                  setDropRelationTarget({
                                    schema: selectedNode.schema,
                                    name: selectedNode.table!,
                                    type: "view",
                                  }),
                              },
                            ]
                          : [
                              {
                                label: "Drop table",
                                icon: <Trash2 size={14} aria-hidden="true" />,
                                danger: true,
                                onClick: () =>
                                  setDropRelationTarget({
                                    schema: selectedNode.schema,
                                    name: selectedNode.table!,
                                    type: "table",
                                  }),
                              },
                            ]
                      }
                    />
                  )
                ) : (
                  <>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setCreateTableSchema(selectedNode.schema)}
                      className="flex items-center gap-1.5"
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>Create table</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setCreateViewSchema(selectedNode.schema)}
                      className="flex items-center gap-1.5"
                    >
                      <Table2 size={14} aria-hidden="true" />
                      <span>Create view</span>
                    </Button>
                    <NodeMenu
                      variant="secondary"
                      items={[
                        {
                          label: "Create table",
                          icon: <Plus size={14} aria-hidden="true" />,
                          onClick: () => setCreateTableSchema(selectedNode.schema),
                        },
                        {
                          label: "Create view",
                          icon: <Table2 size={14} aria-hidden="true" />,
                          onClick: () => setCreateViewSchema(selectedNode.schema),
                        },
                        {
                          label: "Drop schema",
                          icon: <Trash2 size={14} aria-hidden="true" />,
                          danger: true,
                          disabled: ["raw", "raw_staging", "raw_smoke", "staging", "dwh", "mart"].includes(
                            selectedNode.schema
                          ),
                          onClick: () => setDropSchemaName(selectedNode.schema),
                        },
                      ]}
                    />
                  </>
                )}
              </div>
            </div>

            {selectedNode.table ? (
              <div className="flex min-h-0 flex-1 flex-col gap-4">
                {/* Catalog Tabs outside of the card */}
                <CatalogTabs activeTab={activeTab} onTabChange={setActiveTab} />

                {/* Card wrapping tab content */}
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-border bg-surface shadow-sm">
                  {(() => {
                    const isViewLike =
                      selectedNode.type === "view" || selectedNode.type === "materialized_view";
                    return (
                      <>
                        {activeTab === "preview" && (
                          <PreviewTab
                            schema={selectedNode.schema}
                            table={selectedNode.table}
                            isView={isViewLike}
                            onOpenInsertRow={() =>
                              setInsertRowTarget({
                                schema: selectedNode.schema,
                                table: selectedNode.table!,
                              })
                            }
                          />
                        )}
                        {activeTab === "overview" && (
                          <div className="p-6">
                            <OverviewTab schema={selectedNode.schema} table={selectedNode.table} />
                          </div>
                        )}
                        {activeTab === "schema" && (
                          <SchemaTab
                            schema={selectedNode.schema}
                            table={selectedNode.table}
                            isView={isViewLike}
                          />
                        )}
                        {activeTab === "ddl" && (
                          <div className="p-6">
                            <DdlTab schema={selectedNode.schema} table={selectedNode.table} />
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
            ) : (
              <div className="rounded-md border border-border bg-surface p-12 text-center shadow-sm">
                <LayoutGrid size={32} className="mx-auto mb-3 text-primary" aria-hidden="true" />
                <h3 className="text-base font-semibold text-text-primary">
                  Schema: {selectedNode.schema}
                </h3>
                <p className="mt-1 text-sm text-text-secondary">
                  Select a table or view from the left catalog to inspect data preview, schema structure, and DDL.
                </p>
                <div className="mt-6 flex justify-center gap-3">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setCreateTableSchema(selectedNode.schema)}
                  >
                    + Create Table
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setCreateViewSchema(selectedNode.schema)}
                  >
                    + Create View
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center">
            <div className="max-w-md text-center">
              <LayoutGrid size={40} className="mx-auto mb-4 text-primary" aria-hidden="true" />
              <h1 className="text-xl font-bold tracking-tight text-text-primary mb-1">PostgreSQL Catalog & Editor</h1>
              <p className="mt-1.5 text-sm text-text-secondary">
                Browse warehouse schemas, tables, and views, or inspect data and execute DDL operations directly.
              </p>
              <p className="mt-3 text-xs text-text-secondary">
                Select a schema or table from the catalog on the left to begin.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Modals & Dialogs */}
      <CreateSchemaDialog
        isOpen={isCreateSchemaOpen}
        onClose={() => setIsCreateSchemaOpen(false)}
        onSuccess={(name) => {
          showToast(`Schema "${name}" created`, "success");
          setSelectedNode({ schema: name });
        }}
      />

      {createTableSchema && (
        <CreateTableDialog
          isOpen={true}
          schema={createTableSchema}
          initialTableName={createTablePrefill.name}
          initialDescription={createTablePrefill.comment}
          onClose={() => {
            setCreateTableSchema(null);
            setCreateTablePrefill({});
          }}
          onSuccess={(tableName) => {
            showToast(`Table "${createTableSchema}.${tableName}" created`, "success");
            setSelectedNode({ schema: createTableSchema, table: tableName, type: "table" });
            setCreateTablePrefill({});
          }}
        />
      )}

      {createViewSchema && (
        <CreateViewDialog
          isOpen={true}
          schema={createViewSchema}
          onClose={() => setCreateViewSchema(null)}
          onSuccess={(viewName) => {
            showToast(`View "${createViewSchema}.${viewName}" created`, "success");
            setSelectedNode({ schema: createViewSchema, table: viewName, type: "view" });
          }}
        />
      )}

      {dropSchemaName && (
        <DropSchemaDialog
          isOpen={true}
          schema={dropSchemaName}
          onClose={() => setDropSchemaName(null)}
          onSuccess={() => {
            showToast(`Schema "${dropSchemaName}" dropped`, "success");
            if (selectedNode?.schema === dropSchemaName) {
              setSelectedNode(null);
            }
          }}
        />
      )}

      {insertRowTarget && (
        <InsertRowDialog
          isOpen={true}
          schema={insertRowTarget.schema}
          table={insertRowTarget.table}
          onClose={() => setInsertRowTarget(null)}
          onSuccess={() => {
            showToast(
              `Row inserted into "${insertRowTarget.schema}.${insertRowTarget.table}"`,
              "success"
            );
            setActiveTab("preview");
          }}
        />
      )}

      {dropRelationTarget && (
        <ConfirmDangerDialog
          isOpen={true}
          title={`Drop ${dropRelationTarget.type === "table" ? "Table" : "View"} "${
            dropRelationTarget.schema
          }.${dropRelationTarget.name}"`}
          description={`Are you sure you want to drop ${
            dropRelationTarget.type === "table" ? "table" : "view"
          } ${dropRelationTarget.schema}.${dropRelationTarget.name}? This action cannot be undone.`}
          expectedInput={dropRelationTarget.name}
          confirmLabel={
            isDroppingRelation
              ? "Dropping..."
              : `Drop ${dropRelationTarget.type === "table" ? "Table" : "View"}`
          }
          onConfirm={handleDropRelation}
          onClose={() => setDropRelationTarget(null)}
        />
      )}
    </div>
  );
}

export default function PostgresPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen-minus-topbar items-center justify-center text-text-secondary text-sm">
          Loading Postgres Studio...
        </div>
      }
    >
      <PostgresPageContent />
    </Suspense>
  );
}
