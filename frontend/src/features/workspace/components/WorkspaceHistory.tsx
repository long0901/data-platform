"use client";

import React, { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Table, TableCell, TableHeadCell, TableHeader, TableRow } from "@/components/ui/data/Table";
import { formatDateTime } from "@/lib/format";
import type { WorkspaceHistoryItem } from "../model/workspaceTypes";

export interface WorkspaceHistoryProps {
  items: WorkspaceHistoryItem[] | undefined;
  isLoading: boolean;
  error: unknown;
  activeApplyId?: string | null;
  onRollback: (applyId: string) => void;
}

export function WorkspaceHistory({
  items,
  isLoading,
  error,
  activeApplyId,
  onRollback,
}: WorkspaceHistoryProps) {
  const [historySearch, setHistorySearch] = useState("");

  const filteredHistory = useMemo(() => {
    const list = items || [];
    if (!historySearch.trim()) return list;
    const q = historySearch.toLowerCase().trim();
    return list.filter(
      (h) =>
        (h.apply_id || "").toLowerCase().includes(q) || (h.action || "").toLowerCase().includes(q)
    );
  }, [items, historySearch]);

  return (
    <div className="rounded-xl border border-border bg-surface p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h2 className="text-sm font-semibold text-text-primary">
            Workspace Version History
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            Audited log of declarative plan applications and rollback snapshots.
          </p>
        </div>

        <div className="relative">
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
          />
          <input
            type="text"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Search apply ID..."
            className="w-56 rounded-md border border-border bg-bg-app py-1.5 pl-8 pr-2.5 text-xs text-text-primary placeholder:text-text-disabled focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      {error ? (
        <div className="rounded-md border border-danger/30 bg-danger/5 p-3 text-xs text-danger">
          Failed to load history: {String(error)}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-lg border border-border">
        <Table className="w-full text-left text-xs">
          <TableHeader>
            <TableRow>
              <TableHeadCell>Operation</TableHeadCell>
              <TableHeadCell>Apply ID</TableHeadCell>
              <TableHeadCell>Timestamp</TableHeadCell>
              <TableHeadCell>Changes Summary</TableHeadCell>
              <TableHeadCell className="text-right">Rollback Action</TableHeadCell>
            </TableRow>
          </TableHeader>
          <tbody>
            {filteredHistory.map((h, idx) => {
              const applyId = h.apply_id ?? h.to_apply_id ?? "";
              const rawTime = h.created_at ?? h.at ?? "";
              const isRollbackable = h.can_rollback !== false;
              const isCurrentActive = activeApplyId === applyId;

              return (
                <TableRow key={idx}>
                  <TableCell className="font-semibold uppercase text-2xs">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded ${
                        h.action === "apply"
                          ? "bg-primary/10 text-primary"
                          : "bg-warning/10 text-warning"
                      }`}
                    >
                      {h.action}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-xs font-semibold text-text-primary">
                    <div className="flex items-center gap-2">
                      <span>{applyId}</span>
                      {isCurrentActive && (
                        <span className="rounded bg-success/10 px-1.5 py-0.2 text-3xs font-bold text-success">
                          ACTIVE
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-text-secondary text-xs">
                    {rawTime ? formatDateTime(rawTime) : "-"}
                  </TableCell>
                  <TableCell>
                    {h.summary ? (
                      <div className="flex items-center gap-1.5 text-2xs font-mono">
                        {h.summary.insert ? (
                          <span className="text-success font-semibold">
                            +{h.summary.insert}
                          </span>
                        ) : null}
                        {h.summary.update ? (
                          <span className="text-warning font-semibold">
                            ~{h.summary.update}
                          </span>
                        ) : null}
                        {h.summary.unchanged || h.summary.no_change ? (
                          <span className="text-text-secondary">
                            ={h.summary.unchanged ?? h.summary.no_change}
                          </span>
                        ) : null}
                        {h.summary.orphan || h.summary.delete ? (
                          <span className="text-danger font-semibold">
                            !{h.summary.orphan ?? h.summary.delete}
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-text-disabled">-</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {h.action === "apply" && h.apply_id && !isCurrentActive ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!isRollbackable}
                        onClick={() => onRollback(h.apply_id!)}
                        className="text-xs text-danger hover:bg-danger/10 hover:border-danger/30"
                      >
                        Rollback
                      </Button>
                    ) : isCurrentActive ? (
                      <span className="text-2xs text-text-disabled italic">
                        Current Active Version
                      </span>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
            {filteredHistory.length === 0 && !isLoading && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-text-secondary text-xs">
                  No version records found.
                </TableCell>
              </TableRow>
            )}
          </tbody>
        </Table>
      </div>
    </div>
  );
}
