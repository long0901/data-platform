"use client";

import { useState, useMemo, Fragment, type ReactNode } from "react";
import { Search, ChevronDown, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";

export interface ColumnDef<T> {
  header: string;
  accessorKey?: keyof T;
  cell?: (row: T, index: number) => ReactNode;
  className?: string;
  headerClassName?: string;
}

export interface GenericDataTableProps<T> {
  columns: ColumnDef<T>[];
  data: T[];
  loading?: boolean;
  emptyMessage?: string;
  initialLimit?: number;
  limitOptions?: number[];
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  renderExpandedRow?: (row: T, index: number) => ReactNode;
  actions?: ReactNode;
  maxHeight?: string;
  title?: string;
  onRefresh?: () => void;
  className?: string;
}

export function GenericDataTable<T>({
  columns,
  data,
  loading = false,
  emptyMessage = "No data available.",
  initialLimit = 50,
  limitOptions = [50, 100, 200, 500],
  searchPlaceholder = "Filter records...",
  searchFilter,
  renderExpandedRow,
  actions,
  maxHeight = "max-h-data-table-sm",
  title,
  onRefresh,
  className = "",
}: GenericDataTableProps<T>) {
  const [filterText, setFilterText] = useState("");
  const [limit, setLimit] = useState<number>(initialLimit);

  // Filtered dataset
  const filteredData = useMemo(() => {
    if (!filterText.trim()) return data;
    const lower = filterText.toLowerCase();

    if (searchFilter) {
      return data.filter((item) => searchFilter(item, lower));
    }

    // Default fallback filter: search all string/number properties
    return data.filter((item: any) =>
      Object.values(item).some((val) => {
        if (val === null || val === undefined) return false;
        return String(val).toLowerCase().includes(lower);
      })
    );
  }, [data, filterText, searchFilter]);

  // Paginated/Limited dataset
  const paginatedData = useMemo(() => {
    return filteredData.slice(0, limit);
  }, [filteredData, limit]);

  return (
    <div className={`flex flex-col rounded-xl border border-border bg-surface shadow-xs overflow-hidden ${className}`}>
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface-hover/40 px-4 py-2.5">
        <div className="flex items-center gap-3">
          {title && (
            <div className="text-xs font-semibold text-text-primary whitespace-nowrap">
              {title}
            </div>
          )}
        </div>

        {/* Right Controls: Search, Limit selector & Actions */}
        <div className="flex items-center gap-2.5">
          {/* Quick Search */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-8 w-44 sm:w-56 rounded-md border border-border bg-surface pl-8 pr-2.5 text-xs text-text-primary placeholder:text-text-disabled outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
            />
          </div>

          {/* Limit selector */}
          {data.length > 0 && (
            <div className="flex items-center gap-1.5 bg-surface rounded-md border border-border px-2.5 py-1 text-xs shadow-2xs">
              <span className="text-2xs text-text-secondary font-medium whitespace-nowrap">Show:</span>
              <div className="relative">
                <select
                  value={limit}
                  onChange={(e) => setLimit(Number(e.target.value))}
                  className="appearance-none bg-transparent pr-4 text-xs font-mono font-semibold text-primary outline-none cursor-pointer"
                  title="Rows per page limit"
                >
                  {limitOptions.map((opt) => (
                    <option key={opt} value={opt} className="bg-surface text-text-primary">
                      {opt} rows
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-0 top-1/2 h-3 w-3 -translate-y-1/2 text-text-secondary" />
              </div>
            </div>
          )}

          {onRefresh && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onRefresh}
              disabled={loading}
              className="h-8 px-2.5 text-xs gap-1.5"
              title="Refresh data"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin text-primary" : ""}`} />
              <span className="hidden md:inline">Refresh</span>
            </Button>
          )}

          {actions}
        </div>
      </div>

      {/* Main Table Container */}
      {loading ? (
        <div className="flex h-48 items-center justify-center bg-surface">
          <div className="flex items-center gap-2 text-xs text-text-secondary">
            <RefreshCw className="h-4 w-4 animate-spin text-primary" />
            <span>Loading records...</span>
          </div>
        </div>
      ) : paginatedData.length === 0 ? (
        <div className="p-12 text-center text-xs text-text-secondary bg-surface">
          {filterText ? `No records matching "${filterText}".` : emptyMessage}
        </div>
      ) : (
        <div className={`overflow-auto ${maxHeight} w-full focus:outline-none`}>
          <table className="w-full text-left border-separate border-spacing-0 text-xs">
            <thead className="bg-surface-light text-text-secondary select-none">
              <tr>
                {columns.map((col, idx) => (
                  <th
                    key={idx}
                    className={`sticky top-0 z-20 bg-surface-light border-b border-border px-4 py-2.5 text-2xs font-semibold uppercase tracking-wider whitespace-nowrap text-text-secondary ${
                      col.headerClassName || ""
                    }`}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="bg-surface">
              {paginatedData.map((row, rIdx) => {
                const expandedContent = renderExpandedRow ? renderExpandedRow(row, rIdx) : null;
                return (
                  <Fragment key={rIdx}>
                    <tr
                      className="hover:bg-surface-hover/40 transition-colors group"
                    >
                      {columns.map((col, cIdx) => (
                        <td
                          key={cIdx}
                          className={`px-4 py-2.5 whitespace-nowrap text-text-primary border-b border-border/60 ${col.className || ""}`}
                        >
                          {col.cell
                            ? col.cell(row, rIdx)
                            : col.accessorKey
                            ? String((row as any)[col.accessorKey] ?? "")
                            : ""}
                        </td>
                      ))}
                    </tr>
                    {expandedContent && (
                      <tr className="bg-bg/25">
                        <td colSpan={columns.length} className="px-4 py-2 border-b border-border/60">
                          {expandedContent}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer Info Bar */}
      {!loading && paginatedData.length > 0 && (
        <div className="flex items-center justify-between border-t border-border bg-surface-hover/30 px-4 py-2 text-2xs text-text-secondary">
          <span>
            Showing <strong className="text-text-primary font-mono">{paginatedData.length}</strong> of{" "}
            <strong className="text-text-primary font-mono">{filteredData.length}</strong> records
            {limit < filteredData.length && (
              <span className="text-primary font-medium ml-1">
                (Increase limit to show all)
              </span>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
