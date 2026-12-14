"use client";

import { useMemo, useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Server,
  Layers,
  Table2,
  Eye,
  Search,
  RefreshCw,
  FolderPlus,
  ChevronDown,
  ChevronRight,
  Lock,
  Plus,
  Trash2,
  Shield,
  Sparkles,
  Split,
  PanelLeft,
} from "lucide-react";
import { NodeMenu } from "./NodeMenu";
import { pgListSchemas, pgListTables, PgSchema, PgRelationType, describePgError } from "@/lib/pgApi";

export function isSystemTable(name: string): boolean {
  return name.startsWith("_dlt_");
}

export interface SelectedNode {
  schema: string;
  table?: string;
  type?: PgRelationType;
}

const SCHEMA_LAYER_ORDER: Record<string, number> = {
  raw: 1,
  raw_smoke: 2,
  staging: 3,
  dwh: 4,
  mart: 5,
  ai: 6,
  public: 99,
};

function SchemaTreeNode({
  schema,
  isExp,
  onToggle,
  selected,
  onSelect,
  query,
  onOpenCreateTable,
  onOpenCreateView,
  onOpenDropSchema,
  onOpenDropRelation,
  onOpenInsertRow,
}: {
  schema: PgSchema;
  isExp: boolean;
  onToggle: () => void;
  selected: SelectedNode | null;
  onSelect: (node: SelectedNode) => void;
  query: string;
  onOpenCreateTable: (schema: string) => void;
  onOpenCreateView: (schema: string) => void;
  onOpenDropSchema: (schema: string) => void;
  onOpenDropRelation: (schema: string, name: string, type: "table" | "view") => void;
  onOpenInsertRow: (schema: string, table: string) => void;
}) {
  const { data: relations = [], isLoading: relsLoading } = useQuery({
    queryKey: ["pg", "tables", schema.name],
    queryFn: ({ signal }) => pgListTables(schema.name, signal),
    enabled: Boolean(isExp),
  });

  const isSchemaSelected = selected?.schema === schema.name && !selected.table;

  const filteredRels = useMemo(() => {
    const matched = query
      ? relations.filter(
          (r) => r.name.toLowerCase().includes(query) || schema.name.toLowerCase().includes(query)
        )
      : relations;

    const businessRels = matched.filter((r) => !isSystemTable(r.name));
    const systemRels = matched.filter((r) => isSystemTable(r.name));

    businessRels.sort((a, b) => a.name.localeCompare(b.name));
    systemRels.sort((a, b) => a.name.localeCompare(b.name));

    return [...businessRels, ...systemRels];
  }, [relations, query, schema.name]);

  // If query is present and schema not expanded and schema name does not match -> hide
  if (query && !isExp && !schema.name.toLowerCase().includes(query)) {
    return null;
  }
  // If query is present and schema is expanded and neither schema nor relations match -> hide
  if (query && isExp && !schema.name.toLowerCase().includes(query) && filteredRels.length === 0) {
    return null;
  }

  return (
    <li className="group">
      <div
        className={`flex cursor-pointer select-none items-center justify-between rounded py-1.5 pl-5 pr-2 transition-colors ${
          isSchemaSelected ? "bg-primary-light font-semibold text-primary" : "hover:bg-bg"
        }`}
      >
        <button
          type="button"
          onClick={() => {
            onToggle();
            onSelect({ schema: schema.name });
          }}
          className="flex flex-1 items-center gap-1.5 truncate text-left focus-visible:outline-none"
        >
          {isExp ? (
            <ChevronDown size={14} className="shrink-0 text-text-secondary" aria-hidden="true" />
          ) : (
            <ChevronRight size={14} className="shrink-0 text-text-secondary" aria-hidden="true" />
          )}
          <Layers size={14} className="shrink-0 text-text-secondary" aria-hidden="true" />
          <span className="truncate text-xs font-semibold uppercase tracking-wider text-text-secondary">
            {schema.name}
          </span>
          {schema.is_protected && (
            <span title="System protected schema" className="shrink-0">
              <Lock size={12} className="text-text-disabled" aria-hidden="true" />
            </span>
          )}
        </button>
        <div className="opacity-70 transition-opacity hover:opacity-100 focus-within:opacity-100">
          <NodeMenu
            items={[
              {
                label: "Create table",
                icon: <Plus size={14} aria-hidden="true" />,
                onClick: () => onOpenCreateTable(schema.name),
              },
              {
                label: "Create view",
                icon: <Table2 size={14} aria-hidden="true" />,
                onClick: () => onOpenCreateView(schema.name),
              },
              {
                label: "Drop schema",
                icon: <Trash2 size={14} aria-hidden="true" />,
                danger: true,
                disabled: schema.is_protected,
                onClick: () => onOpenDropSchema(schema.name),
              },
            ]}
          />
        </div>
      </div>

      {isExp && (
        <ul className="space-y-0.5">
          {relsLoading && relations.length === 0 ? (
            <li className="py-1 pl-8 text-2xs text-text-secondary">Loading...</li>
          ) : (
            filteredRels.map((r) => {
              const isRelSelected = selected?.schema === schema.name && selected?.table === r.name;
              const isSys = isSystemTable(r.name);
              return (
                <li
                  key={r.name}
                  className={`group flex items-center justify-between rounded-md py-1.5 pl-8 pr-2 transition-colors ${
                    isRelSelected
                      ? "bg-primary-light font-semibold text-primary"
                      : "text-text-primary hover:bg-bg"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      onSelect({ schema: schema.name, table: r.name, type: r.type })
                    }
                    className="flex flex-1 items-center gap-1.5 truncate text-left focus-visible:outline-none"
                  >
                    {r.type === "view" ? (
                      <Eye
                        size={14}
                        className={`shrink-0 ${isRelSelected ? "text-primary" : "text-text-secondary"}`}
                        aria-hidden="true"
                      />
                    ) : r.type === "materialized_view" ? (
                      <Sparkles
                        size={14}
                        className={`shrink-0 ${isRelSelected ? "text-primary" : "text-text-secondary"}`}
                        aria-hidden="true"
                      />
                    ) : r.type === "partitioned_table" ? (
                      <Split
                        size={14}
                        className={`shrink-0 ${isRelSelected ? "text-primary" : "text-text-secondary"}`}
                        aria-hidden="true"
                      />
                    ) : isSys ? (
                      <Shield
                        size={14}
                        className={`shrink-0 ${isRelSelected ? "text-primary" : "text-text-secondary"}`}
                        aria-hidden="true"
                      />
                    ) : (
                      <Table2
                        size={14}
                        className={`shrink-0 ${isRelSelected ? "text-primary" : "text-text-secondary"}`}
                        aria-hidden="true"
                      />
                    )}
                    <span
                      className={`truncate text-13 ${
                        isRelSelected ? "text-primary" : "text-text-primary"
                      }`}
                    >
                      {r.name}
                    </span>
                  </button>
                  {!isSys && (
                    <div className="opacity-70 transition-opacity hover:opacity-100 focus-within:opacity-100">
                      <NodeMenu
                        items={
                          r.type === "table" || r.type === "partitioned_table"
                            ? [
                                {
                                  label: "Insert row",
                                  icon: <Plus size={14} aria-hidden="true" />,
                                  onClick: () => onOpenInsertRow(schema.name, r.name),
                                },
                                {
                                  label: "Drop table",
                                  icon: <Trash2 size={14} aria-hidden="true" />,
                                  danger: true,
                                  onClick: () =>
                                    onOpenDropRelation(schema.name, r.name, "table"),
                                },
                              ]
                            : [
                                {
                                  label: r.type === "materialized_view" ? "Drop materialized view" : "Drop view",
                                  icon: <Trash2 size={14} aria-hidden="true" />,
                                  danger: true,
                                  onClick: () => onOpenDropRelation(schema.name, r.name, "view"),
                                },
                              ]
                        }
                      />
                    </div>
                  )}
                </li>
              );
            })
          )}
          {!relsLoading && filteredRels.length === 0 && (
            <li className="py-1 pl-8 text-xs text-text-disabled">(No tables or views)</li>
          )}
        </ul>
      )}
    </li>
  );
}

export function SchemaTree({
  selected,
  onSelect,
  onOpenCreateSchema,
  onOpenCreateTable,
  onOpenCreateView,
  onOpenDropSchema,
  onOpenDropRelation,
  onOpenInsertRow,
  onToggleCollapse,
}: {
  selected: SelectedNode | null;
  onSelect: (node: SelectedNode) => void;
  onOpenCreateSchema: () => void;
  onOpenCreateTable: (schema: string) => void;
  onOpenCreateView: (schema: string) => void;
  onOpenDropSchema: (schema: string) => void;
  onOpenDropRelation: (schema: string, name: string, type: "table" | "view") => void;
  onOpenInsertRow: (schema: string, table: string) => void;
  onToggleCollapse?: () => void;
}) {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (selected?.schema) {
      setExpanded((prev) => ({ ...prev, [selected.schema]: true }));
    }
  }, [selected?.schema]);

  const {
    data: schemas = [],
    isLoading: loading,
    error,
    isFetching,
  } = useQuery({
    queryKey: ["pg", "schemas"],
    queryFn: ({ signal }) => pgListSchemas(signal),
  });

  const toggleExpand = (schemaName: string) => {
    setExpanded((prev) => ({ ...prev, [schemaName]: !prev[schemaName] }));
  };

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ["pg"] });
  };

  const query = searchQuery.trim().toLowerCase();

  const sortedSchemas = useMemo(() => {
    const list = query
      ? schemas.filter((s) => s.name.toLowerCase().includes(query))
      : [...schemas];

    return list.sort((a, b) => {
      const orderA = SCHEMA_LAYER_ORDER[a.name.toLowerCase()] ?? 50;
      const orderB = SCHEMA_LAYER_ORDER[b.name.toLowerCase()] ?? 50;
      if (orderA !== orderB) return orderA - orderB;
      return a.name.localeCompare(b.name);
    });
  }, [schemas, query]);

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      {/* Search Input Box */}
      <div className="relative">
        <Search
          size={14}
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
          aria-hidden="true"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search schemas, tables..."
          className="w-full rounded-md border border-border bg-bg-app py-2 pl-8 pr-2.5 text-13 text-text-primary placeholder:text-text-disabled focus:border-primary focus:bg-surface focus:outline-none"
        />
      </div>

      {/* Section Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Server size={18} className="text-info-text" aria-hidden="true" />
          <span className="text-sm font-semibold text-text-primary">Postgres</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleRefresh}
            aria-label="Refresh"
            className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary cursor-pointer"
          >
            <RefreshCw
              size={14}
              className={isFetching ? "animate-spin" : ""}
              aria-hidden="true"
            />
          </button>
          {onToggleCollapse && (
            <button
              type="button"
              id="btn-postgres-collapse-sidebar"
              onClick={onToggleCollapse}
              aria-label="Collapse schemas panel"
              title="Collapse schemas panel"
              className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
            >
              <PanelLeft size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Row SCHEMAS Header */}
      <div>
        <div className="mb-1.5 flex items-center justify-between border-b border-border px-2 pb-2">
          <span className="text-2xs font-bold uppercase tracking-wider text-text-secondary">
            SCHEMAS
          </span>
          <button
            type="button"
            onClick={onOpenCreateSchema}
            className="flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-primary"
          >
            <FolderPlus size={16} aria-hidden="true" />
            <span>New</span>
          </button>
        </div>

        {error && (
          <div className="border-danger/30 my-2 rounded border bg-red-50 p-2 text-xs text-danger">
            {describePgError(error)}
          </div>
        )}

        {/* Schemas List */}
        {loading && schemas.length === 0 ? (
          <div className="p-4 text-center text-xs text-text-secondary">Loading schemas...</div>
        ) : (
          <ul className="space-y-0.5">
            {sortedSchemas.map((s) => (
              <SchemaTreeNode
                key={s.name}
                schema={s}
                isExp={!!expanded[s.name]}
                onToggle={() => toggleExpand(s.name)}
                selected={selected}
                onSelect={onSelect}
                query={query}
                onOpenCreateTable={onOpenCreateTable}
                onOpenCreateView={onOpenCreateView}
                onOpenDropSchema={onOpenDropSchema}
                onOpenDropRelation={onOpenDropRelation}
                onOpenInsertRow={onOpenInsertRow}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
