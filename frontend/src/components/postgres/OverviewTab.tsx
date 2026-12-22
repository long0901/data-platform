"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  RefreshCw,
  Sparkles,
  Eye,
  Split,
  Table2,
  Copy,
  Check,
  Layers,
} from "lucide-react";
import {
  pgOverview,
  pgRefreshMaterializedView,
  describePgError,
  PgRelationType,
} from "@/lib/pgApi";
import { formatBytes, formatNumber } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/overlays/Toast";

export function OverviewTab({ schema, table }: { schema: string; table: string }) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [exactTarget, setExactTarget] = useState<string | null>(null);
  const [isRefreshingMatView, setIsRefreshingMatView] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const isExact = exactTarget === `${schema}.${table}`;

  const {
    data,
    isLoading: loading,
    isFetching,
    error: overviewError,
  } = useQuery({
    queryKey: ["pg", "overview", schema, table, isExact],
    queryFn: ({ signal }) => pgOverview(schema, table, isExact, signal),
  });

  const handleRefreshMatView = async () => {
    setIsRefreshingMatView(true);
    try {
      await pgRefreshMaterializedView(schema, table);
      showToast(`Materialized view "${schema}.${table}" refreshed successfully.`, "success");
      queryClient.invalidateQueries({ queryKey: ["pg", "overview", schema, table] });
      queryClient.invalidateQueries({ queryKey: ["pg", "preview", schema, table] });
    } catch (err) {
      showToast(describePgError(err), "error");
    } finally {
      setIsRefreshingMatView(false);
    }
  };

  const handleCopySql = () => {
    if (data?.view_definition) {
      navigator.clipboard.writeText(data.view_definition);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    }
  };

  const error = overviewError ? describePgError(overviewError) : "";

  if (loading && !data) {
    return <div className="p-8 text-center text-sm text-text-secondary">Loading details...</div>;
  }
  if (error) return <div className="p-4 text-xs text-danger">{error}</div>;
  if (!data) return null;

  const relType: PgRelationType = data.type || "table";

  return (
    <div className="max-w-3xl space-y-6">
      {/* Top Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Row Count Card */}
        <div className="rounded-md border border-border bg-surface p-4 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-2xs font-semibold uppercase tracking-wider text-text-secondary">
                Row Count
              </span>
              {relType === "view" && (
                <span className="rounded border border-border bg-surface-hover/60 px-1.5 py-0.2 font-mono text-3xs font-medium text-text-secondary">
                  Virtual
                </span>
              )}
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-text-primary">
                {relType === "view"
                  ? "Computed on read"
                  : data.exact_row_count !== null
                  ? formatNumber(data.exact_row_count)
                  : data.row_estimate !== null
                  ? `~${formatNumber(data.row_estimate)}`
                  : "—"}
              </span>
              {relType !== "view" && data.exact_row_count === null && data.row_estimate !== null && (
                <span className="text-xs text-text-secondary">(estimate)</span>
              )}
            </div>
          </div>

          {relType !== "view" && data.exact_row_count === null && data.row_estimate !== null && (
            <div className="mt-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setExactTarget(`${schema}.${table}`)}
                disabled={isFetching}
                className="flex items-center gap-1.5 text-xs h-7 px-2"
              >
                <RefreshCw size={12} className={isFetching ? "animate-spin shrink-0" : "shrink-0"} aria-hidden="true" />
                <span>{isFetching ? "Counting..." : "Count Exact"}</span>
              </Button>
            </div>
          )}
        </div>

        {/* Storage Size Card */}
        <div className="rounded-md border border-border bg-surface p-4 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-2xs font-semibold uppercase tracking-wider text-text-secondary">
                Storage Size
              </span>
              {relType === "materialized_view" && (
                <span className="rounded border border-border bg-surface-hover/60 px-1.5 py-0.2 font-mono text-3xs font-medium text-text-secondary">
                  On Disk
                </span>
              )}
            </div>
            <div className="mt-1 text-2xl font-bold text-text-primary">
              {relType === "view"
                ? "0 B (Virtual Query)"
                : data.total_size_bytes !== null
                ? formatBytes(data.total_size_bytes)
                : "—"}
            </div>
          </div>

          {relType === "materialized_view" && (
            <div className="mt-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleRefreshMatView}
                disabled={isRefreshingMatView}
                className="flex items-center gap-1.5 text-xs h-7 px-2.5"
              >
                <RefreshCw size={12} className={isRefreshingMatView ? "animate-spin shrink-0" : "shrink-0"} aria-hidden="true" />
                <span>{isRefreshingMatView ? "Refreshing Data..." : "Refresh View Data"}</span>
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* View Definition Section (for Standard View and Materialized View) */}
      {data.view_definition && (
        <div className="rounded-md border border-border bg-surface p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {relType === "materialized_view" ? (
                <Sparkles size={14} className="shrink-0 text-text-secondary" />
              ) : (
                <Eye size={14} className="shrink-0 text-text-secondary" />
              )}
              <h4 className="text-2xs font-semibold uppercase tracking-wider text-text-secondary">
                SQL View Definition
              </h4>
            </div>
            <button
              type="button"
              onClick={handleCopySql}
              className="flex items-center gap-1 text-2xs font-medium text-text-secondary hover:text-primary transition-colors"
            >
              {copiedSql ? (
                <>
                  <Check size={12} className="shrink-0 text-success" />
                  <span className="text-success">Copied</span>
                </>
              ) : (
                <>
                  <Copy size={12} className="shrink-0" />
                  <span>Copy SQL</span>
                </>
              )}
            </button>
          </div>
          <pre className="max-h-56 overflow-auto rounded bg-surface-light p-3 font-mono text-xs text-text-primary leading-relaxed border border-border/60">
            {data.view_definition}
          </pre>
        </div>
      )}

      {/* Partition Information Section (for Partitioned Table) */}
      {relType === "partitioned_table" && (
        <div className="rounded-md border border-border bg-surface p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Split size={14} className="shrink-0 text-text-secondary" />
              <h4 className="text-2xs font-semibold uppercase tracking-wider text-text-secondary">
                Partition Strategy & Partitions
              </h4>
            </div>
            {data.partition_strategy && (
              <span className="rounded border border-border bg-surface-hover/60 px-2 py-0.5 font-mono text-2xs font-medium text-text-secondary">
                {data.partition_strategy}
              </span>
            )}
          </div>

          {data.partitions && data.partitions.length > 0 ? (
            <div className="overflow-hidden rounded border border-border">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-surface-light border-b border-border text-2xs uppercase text-text-secondary">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Partition Name</th>
                    <th className="px-3 py-2 font-semibold">Bound Expression</th>
                    <th className="px-3 py-2 font-semibold text-right">Size</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.partitions.map((p) => (
                    <tr key={p.name} className="hover:bg-surface-hover/40 transition-colors">
                      <td className="px-3 py-2 font-medium text-text-primary">{p.name}</td>
                      <td className="px-3 py-2 text-text-secondary text-2xs">{p.bound || "—"}</td>
                      <td className="px-3 py-2 text-right text-text-secondary">
                        {p.size_bytes !== null ? formatBytes(p.size_bytes) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-4 text-center text-xs text-text-secondary">
              No child partition tables attached yet.
            </div>
          )}
        </div>
      )}

      {/* Table Description (COMMENT ON TABLE) */}
      <div className="rounded-md border border-border bg-surface p-4 shadow-xs">
        <h4 className="mb-2 text-2xs font-semibold uppercase tracking-wider text-text-secondary">
          Table Description (COMMENT ON TABLE)
        </h4>
        <p className="text-xs text-text-primary leading-relaxed">
          {data.description ? (
            data.description
          ) : (
            <span className="italic text-text-muted">No description set in PostgreSQL catalog.</span>
          )}
        </p>
      </div>

      {/* System Metadata Card */}
      <div className="rounded-md border border-border bg-surface p-4 shadow-xs">
        <h4 className="mb-3 text-2xs font-semibold uppercase tracking-wider text-text-secondary">
          System Metadata
        </h4>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-text-secondary">Object Type:</dt>
          <dd className="font-medium uppercase text-text-primary">
            {relType.replace(/_/g, " ")}
          </dd>
          <dt className="text-text-secondary">Schema:</dt>
          <dd className="font-medium text-text-primary">{schema}</dd>
          <dt className="text-text-secondary">Relation Name:</dt>
          <dd className="font-medium text-text-primary">{table}</dd>
          <dt className="text-text-secondary">Owner:</dt>
          <dd className="font-medium text-text-primary">{data.owner}</dd>
        </dl>
      </div>

    </div>
  );
}
