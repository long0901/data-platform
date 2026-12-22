"use client";

import { useState } from "react";
import { ArrowRight, Check, CheckCircle2, RotateCcw, Sparkles } from "lucide-react";
import { Button } from "../Button";

export interface ColumnMappingItem {
  name: string;
  type: string;
}

export interface ColumnMappingTableProps {
  sourceColumns: ColumnMappingItem[];
  destColumns?: string[];
  mapping: Record<string, string>;
  onChange: (mapping: Record<string, string>) => void;
}

export function ColumnMappingTable({
  sourceColumns,
  destColumns = [],
  mapping,
  onChange,
}: ColumnMappingTableProps) {
  const handleMapChange = (srcCol: string, targetCol: string) => {
    const updated = { ...mapping };
    const cleaned = targetCol.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
    if (!cleaned || cleaned === srcCol.toLowerCase()) {
      delete updated[srcCol];
    } else {
      updated[srcCol] = cleaned;
    }
    onChange(updated);
  };

  const handleAutoMatch = () => {
    const newMap: Record<string, string> = {};
    sourceColumns.forEach((col) => {
      // Chuẩn hoá tên cột thành snake_case nếu đang là CamelCase hoặc PascalCase
      const snake = col.name
        .replace(/([A-Z]+)/g, "_$1")
        .toLowerCase()
        .replace(/^_/, "")
        .replace(/[^a-z0-9_]/g, "_");
      if (snake && snake !== col.name) {
        newMap[col.name] = snake;
      }
    });
    onChange(newMap);
  };

  const handleReset = () => {
    onChange({});
  };

  if (!sourceColumns || sourceColumns.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-surface/50 p-6 text-center text-xs text-text-secondary">
        No columns detected yet. Please drag & drop or select a file to parse headers.
      </div>
    );
  }

  const mappedCount = Object.keys(mapping).length;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-text-primary">
              Column Mapping & Schema Matching
            </span>
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-2xs font-medium text-primary">
              {sourceColumns.length} columns detected
            </span>
            {mappedCount > 0 && (
              <span className="rounded-full bg-accent-purple/10 px-2 py-0.5 text-2xs font-medium text-accent-purple">
                {mappedCount} renamed
              </span>
            )}
          </div>
          <p className="mt-0.5 text-2xs text-text-secondary">
            Map column names from file to corresponding destination columns in PostgreSQL (raw).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleAutoMatch}
            className="flex items-center gap-1 text-primary hover:bg-primary/10 h-7 px-2 text-2xs"
          >
            <Sparkles className="size-3" />
            Auto snake_case
          </Button>
          {mappedCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleReset}
              className="flex items-center gap-1 text-text-secondary hover:text-text-primary h-7 px-2 text-2xs"
            >
              <RotateCcw className="size-3" />
              Reset
            </Button>
          )}
        </div>
      </div>

      <div className="max-h-60 overflow-y-auto pr-1">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-border text-2xs uppercase tracking-wider text-text-secondary">
              <th className="pb-2 pl-1 font-semibold">Source Column (File)</th>
              <th className="w-8 pb-2 text-center"></th>
              <th className="pb-2 font-semibold">Destination Column (raw)</th>
              <th className="w-24 pb-2 text-right font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {sourceColumns.map((col) => {
              const currentTarget = mapping[col.name] ?? col.name;
              const isRenamed = Boolean(mapping[col.name] && mapping[col.name] !== col.name);

              return (
                <tr key={col.name} className="hover:bg-surface-hover/60 transition-colors">
                  <td className="py-2 pl-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-medium text-text-primary">
                        {col.name}
                      </span>
                      <span className="rounded bg-border px-1.5 py-0.5 font-mono text-2xs text-text-secondary">
                        {col.type || "string"}
                      </span>
                    </div>
                  </td>

                  <td className="py-2 text-center text-text-secondary">
                    <ArrowRight className="inline size-3.5 opacity-60" />
                  </td>

                  <td className="py-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={currentTarget}
                        onChange={(e) => handleMapChange(col.name, e.target.value)}
                        placeholder={col.name}
                        className={`w-full rounded-lg border px-2.5 py-1 font-mono text-xs transition-all focus:outline-none ${isRenamed
                            ? "border-accent-purple/50 bg-accent-purple/5 text-accent-purple ring-1 ring-accent-purple/30"
                            : "border-border bg-surface-hover/50 text-text-primary focus:border-primary focus:ring-1 focus:ring-primary/20"
                          }`}
                      />
                    </div>
                  </td>

                  <td className="py-2 text-right">
                    {isRenamed ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent-purple/10 px-2 py-0.5 text-2xs font-medium text-accent-purple">
                        <Check className="size-3" />
                        Mapped
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-border/60 px-2 py-0.5 text-2xs text-text-secondary">
                        <CheckCircle2 className="size-3 opacity-60" />
                        Direct
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
