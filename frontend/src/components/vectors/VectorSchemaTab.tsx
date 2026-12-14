"use client";

import { useQuery } from "@tanstack/react-query";
import { Table2, Key, Sparkles, Layers } from "lucide-react";
import { pgColumns, pgIndexes, PgVectorRelation, PgColumn, PgIndex } from "@/lib/pgApi";
import { VectorProfile } from "@/lib/api";

export function VectorSchemaTab({
  activeRelation,
  matchingProfile,
}: {
  activeRelation: PgVectorRelation | null;
  matchingProfile?: VectorProfile | undefined;
}) {
  const schema = activeRelation?.relation_schema || "";
  const table = activeRelation?.relation_name || "";

  const { data: columns = [], isLoading: columnsLoading } = useQuery({
    queryKey: ["pg", "columns", schema, table],
    queryFn: ({ signal }) => (schema && table ? pgColumns(schema, table, signal) : Promise.resolve([] as PgColumn[])),
    enabled: !!(schema && table),
  });

  const { data: indexes = [], isLoading: indexesLoading } = useQuery({
    queryKey: ["pg", "indexes", schema, table],
    queryFn: ({ signal }) => (schema && table ? pgIndexes(schema, table, signal) : Promise.resolve([] as PgIndex[])),
    enabled: !!(schema && table),
  });

  const contentCols = matchingProfile?.spec?.content_columns || [];
  const hashCol = matchingProfile?.spec?.sync?.content_hash_column || "embedding_content_hash";

  return (
    <div className="space-y-6">
      {/* 1. Columns Table */}
      <div className="rounded-xl border border-border bg-bg-app/40 overflow-hidden">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Table2 className="h-4 w-4 text-primary" />
            <h3 className="text-xs font-semibold text-text-primary uppercase tracking-wider">
              Relation Columns ({columns.length})
            </h3>
          </div>
          <span className="font-mono text-3xs text-text-tertiary">
            {schema}.{table}
          </span>
        </div>

        {columnsLoading ? (
          <div className="p-8 text-center text-xs text-text-tertiary animate-pulse">
            Loading relation columns...
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-surface/80 text-2xs uppercase text-text-secondary">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Column Name</th>
                <th className="px-4 py-2.5 font-semibold">Data Type</th>
                <th className="px-4 py-2.5 font-semibold">Role</th>
                <th className="px-4 py-2.5 font-semibold">Nullable</th>
                <th className="px-4 py-2.5 font-semibold">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {columns.map((col: PgColumn) => {
                const isVector =
                  col.data_type.toLowerCase().includes("vector") || col.name === activeRelation?.embedding_column;
                const isHash = col.name === hashCol;
                const isContent = contentCols.includes(col.name) || (contentCols.includes("*") && !isVector && !isHash);

                return (
                  <tr key={col.name} className="hover:bg-surface/50 transition-colors">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-text-primary">
                          {col.name}
                        </span>
                        {col.is_primary_key && (
                          <span className="inline-flex items-center gap-1 rounded bg-primary-light border border-primary/20 px-1.5 py-0.2 font-mono text-3xs font-medium text-primary">
                            <Key size={9} /> PK
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-mono text-2xs text-text-secondary">{col.data_type}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      {isVector ? (
                        <span className="inline-flex items-center gap-1 rounded bg-success/15 px-1.5 py-0.5 font-mono text-3xs font-medium text-success">
                          <Sparkles size={9} /> VECTOR TARGET
                        </span>
                      ) : isHash ? (
                        <span className="inline-flex items-center gap-1 rounded bg-warning/15 px-1.5 py-0.5 font-mono text-3xs font-medium text-warning">
                          CONTENT HASH
                        </span>
                      ) : isContent ? (
                        <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-3xs font-medium text-primary">
                          CONTENT SOURCE
                        </span>
                      ) : (
                        <span className="font-mono text-3xs text-text-tertiary">METADATA</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-2xs text-text-tertiary">
                      {col.nullable ? "YES" : "NO"}
                    </td>
                    <td className="px-4 py-2.5 text-2xs text-text-secondary">
                      {col.description || "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* 2. PostgreSQL Indexes */}
      <div className="rounded-xl border border-border bg-bg-app/40 overflow-hidden p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-primary" />
          <h3 className="text-xs font-semibold text-text-primary uppercase tracking-wider">
            PostgreSQL Indexes ({indexes.length})
          </h3>
        </div>

        {indexesLoading ? (
          <div className="text-center text-xs text-text-tertiary animate-pulse py-4">
            Loading indexes...
          </div>
        ) : indexes.length === 0 ? (
          <p className="text-xs text-text-secondary py-2">No indexes found on this table.</p>
        ) : (
          <div className="space-y-2">
            {indexes.map((idx: PgIndex) => (
              <div
                key={idx.name}
                className="rounded-lg border border-border/80 bg-bg-app p-3 font-mono space-y-1.5"
              >
                <div className="flex items-center justify-between text-2xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-text-primary">{idx.name}</span>
                    <span className="rounded border border-border bg-surface px-1.5 py-0.2 text-3xs text-text-secondary">
                      {idx.access_method}
                    </span>
                    {idx.is_primary && (
                      <span className="rounded border border-border bg-surface px-1.5 py-0.2 text-3xs text-text-secondary">
                        PK
                      </span>
                    )}
                  </div>
                  <span className="text-3xs text-text-tertiary">{idx.size_bytes ? `${Math.round(idx.size_bytes / 1024)} KB` : "—"}</span>
                </div>
                <div className="text-3xs text-text-secondary break-all bg-surface p-2 rounded border border-border/50">
                  {idx.definition}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
