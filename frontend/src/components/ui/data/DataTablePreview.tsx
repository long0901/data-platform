"use client";

import { useState, useMemo, type ReactNode } from "react";
import {
  RefreshCw,
  Search,
  ChevronDown,
  Table as TableIcon,
  Copy,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/Button";

export interface DataTableCellContext {
  value: unknown;
  displayValue: string;
  columnName: string;
  tableName?: string;
  rowIndex: number;
  columnIndex: number;
}

export interface DataTablePreviewProps {
  columns: string[];
  rows: unknown[][];
  totalRows?: number;
  loading?: boolean;
  error?: string | null;
  emptyMessage?: string;
  limit?: number;
  onLimitChange?: (newLimit: number) => void;
  limitOptions?: number[];
  onRefresh?: () => void;
  actions?: ReactNode;
  maxHeight?: string;
  heightMode?: "content" | "viewport";
  tableName?: string;
  className?: string;
  renderCell?: (context: DataTableCellContext) => ReactNode;
}

export function DataTablePreview({
  columns,
  rows,
  totalRows,
  loading = false,
  error = null,
  emptyMessage = "No data available.",
  limit = 50,
  onLimitChange,
  limitOptions = [50, 100, 200, 500],
  onRefresh,
  actions,
  maxHeight = "max-h-data-table",
  heightMode = "content",
  tableName,
  className = "",
  renderCell,
}: DataTablePreviewProps) {
  const [filterText, setFilterText] = useState("");
  const [copiedCell, setCopiedCell] = useState<string | null>(null);

  // Client-side quick filter
  const filteredRows = useMemo(() => {
    if (!filterText.trim()) return rows;
    const lower = filterText.toLowerCase();
    return rows.filter((row) =>
      row.some((cell) => {
        if (cell === null || cell === undefined) return false;
        return String(cell).toLowerCase().includes(lower);
      })
    );
  }, [rows, filterText]);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCell(key);
    setTimeout(() => setCopiedCell(null), 1500);
  };

  return (
    <div className={`flex min-h-0 flex-col rounded-xl border border-border bg-surface shadow-xs overflow-hidden ${className}`}>
      {/* Control Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface-hover/40 px-4 py-2.5">
        <div className="flex items-center gap-3">
          {tableName && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
              <TableIcon className="h-3.5 w-3.5 text-primary" />
              <span className="font-mono">{tableName}</span>
            </div>
          )}
        </div>

        {/* Right Actions, Search & Limit Selector */}
        <div className="flex items-center gap-2.5">
          {/* Quick Filter */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter data..."
              className="h-8 w-44 sm:w-56 rounded-md border border-border bg-surface pl-8 pr-2.5 text-xs text-text-primary placeholder:text-text-disabled outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
            />
          </div>

          {/* Limit Selector */}
          {onLimitChange && (
            <div className="flex items-center gap-1.5 bg-surface rounded-md border border-border px-2.5 py-1 text-xs shadow-2xs">
              <span className="text-2xs text-text-secondary font-medium whitespace-nowrap">Limit:</span>
              <div className="relative">
                <select
                  value={limit}
                  onChange={(e) => onLimitChange(Number(e.target.value))}
                  className="appearance-none bg-transparent pr-4 text-xs font-mono font-semibold text-primary outline-none cursor-pointer"
                  title="Select number of preview rows to fetch"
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
              title="Refresh data preview"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin text-primary" : ""}`} />
              <span className="hidden md:inline">Refresh</span>
            </Button>
          )}

          {actions}
        </div>
      </div>

      {/* Main Table Area */}
      {loading ? (
        <div className="flex h-56 items-center justify-center bg-surface">
          <div className="flex items-center gap-2.5 text-xs text-text-secondary">
            <RefreshCw className="h-4 w-4 animate-spin text-primary" />
            <span>Loading data preview...</span>
          </div>
        </div>
      ) : error && !error.toLowerCase().includes("does not exist") && !error.toLowerCase().includes("not found") ? (
        <div className="p-8 text-center bg-danger/5 border-b border-danger/20 text-xs text-danger font-medium">
          {error}
        </div>
      ) : columns.length === 0 || rows.length === 0 ? (
        <div className="p-12 text-center text-xs text-text-secondary bg-surface flex flex-col items-center justify-center gap-2">
          <div className="size-9 rounded-full bg-surface-subtle border border-border flex items-center justify-center text-text-disabled mb-1">
            <TableIcon className="size-4.5" />
          </div>
          <span className="font-medium text-text-primary">No Data Available</span>
          <span className="text-text-secondary max-w-md text-2xs leading-relaxed">
            {emptyMessage}
          </span>
        </div>
      ) : (
        <div className={`${heightMode === "viewport" ? "min-h-0 flex-1" : maxHeight} w-full overflow-auto focus:outline-none`}>
          <table className="w-full text-left border-separate border-spacing-0 text-xs">
            <thead className="bg-surface-light text-text-secondary select-none">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col}
                    className="sticky top-0 z-20 bg-surface-light border-b border-border px-3.5 py-2.5 text-2xs font-semibold uppercase tracking-wider whitespace-nowrap text-text-secondary"
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="bg-surface">
              {filteredRows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className="hover:bg-surface-hover/50 transition-colors font-mono group"
                >
                  {row.map((cell, cIdx) => {
                    const cellKey = `${rIdx}-${cIdx}`;
                    const isCopied = copiedCell === cellKey;
                    const cellStr =
                      cell === null || cell === undefined
                        ? "NULL"
                        : typeof cell === "object"
                        ? JSON.stringify(cell)
                        : String(cell);

                    const customCell = renderCell?.({
                      value: cell,
                      displayValue: cellStr,
                      columnName: columns[cIdx] || "",
                      tableName,
                      rowIndex: rIdx,
                      columnIndex: cIdx,
                    });

                    return (
                      <td
                        key={cIdx}
                        className="px-3.5 py-2 whitespace-nowrap text-2xs text-text-primary relative group/cell border-b border-border/60"
                        title={cellStr}
                      >
                        <div className="flex items-center justify-between gap-2 max-w-xs md:max-w-md truncate">
                          {customCell ?? (
                            <span
                              className={
                                cell === null || cell === undefined
                                  ? "text-text-muted italic opacity-60"
                                  : typeof cell === "number"
                                  ? "font-semibold text-text-primary"
                                  : typeof cell === "boolean"
                                  ? "text-primary font-semibold"
                                  : "text-text-primary"
                              }
                            >
                              {cellStr}
                            </span>
                          )}
                          {!customCell && cell !== null && cell !== undefined && (
                            <button
                              type="button"
                              onClick={() => handleCopy(cellStr, cellKey)}
                              className="opacity-0 group-hover/cell:opacity-100 transition-opacity p-0.5 rounded hover:bg-surface text-text-secondary hover:text-primary"
                              title="Copy cell value"
                            >
                              {isCopied ? (
                                <Check className="h-3 w-3 text-success" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer Info Bar */}
      {!loading && !error && filteredRows.length > 0 && (
        <div className="flex items-center justify-between border-t border-border bg-surface-hover/30 px-4 py-2 text-2xs text-text-secondary">
          <span>
            Displaying <strong className="text-text-primary font-mono">{filteredRows.length}</strong> loaded rows
            {filterText && <> (filtered from {rows.length})</>}
          </span>
        </div>
      )}
    </div>
  );
}
