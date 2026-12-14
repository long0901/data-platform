"use client";

import { useQuery } from "@tanstack/react-query";
import { LazyMonaco } from "@/components/LazyMonaco";
import { pgDdl, describePgError } from "@/lib/pgApi";

export function DdlTab({ schema, table }: { schema: string; table: string }) {
  const {
    data: ddl = "",
    isLoading: loading,
    error: ddlError,
  } = useQuery({
    queryKey: ["pg", "ddl", schema, table],
    queryFn: ({ signal }) => pgDdl(schema, table, signal),
  });

  const error = ddlError ? describePgError(ddlError) : "";

  if (loading && !ddl) {
    return <div className="p-8 text-center text-sm text-text-secondary">Loading DDL definition...</div>;
  }
  if (error) return <div className="p-4 text-xs text-danger">{error}</div>;

  return (
    <div className="overflow-hidden rounded-md border border-border bg-surface p-1">
      <LazyMonaco value={ddl} language="sql" height={450} />
    </div>
  );
}
