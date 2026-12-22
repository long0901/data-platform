"use client";

import { AlertTriangle, CheckCircle2, FileCode } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Table, TableCell, TableHeadCell, TableHeader, TableRow } from "@/components/ui/data/Table";
import type { PlanResult } from "@/lib/api";

const ACTION_STYLE: Record<string, string> = {
  INSERT: "text-success font-semibold",
  UPDATE: "text-warning font-semibold",
  "NO-CHANGE": "text-text-secondary",
  ORPHAN: "text-danger font-semibold",
};

interface WorkspacePlanReviewProps {
  planResult: PlanResult | null;
  filteredDetails: NonNullable<PlanResult["details"]>;
  diffFilter: string;
  canApply: boolean;
  applying: boolean;
  onFilterChange: (filter: string) => void;
  onApply: () => void;
}

export function WorkspacePlanReview({
  planResult,
  filteredDetails,
  diffFilter,
  canApply,
  applying,
  onFilterChange,
  onApply,
}: WorkspacePlanReviewProps) {
  if (!planResult) return null;

  const detailCount = planResult.details?.length ?? 0;
  const hasErrors = Boolean(planResult.errors?.length);
  const hasWarnings = Boolean(planResult.warnings?.length);
  const hasRuntimeChanges = Boolean(planResult.file_changes?.length);

  return (
    <section aria-labelledby="workspace-plan-review-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary-light/20 p-4">
        <div>
          <p className="text-3xs font-semibold uppercase tracking-wide text-primary">Step 2 · Review</p>
          <h2 id="workspace-plan-review-heading" className="mt-1 text-sm font-semibold text-text-primary">
            Review proposed changes
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            Plan <code className="font-mono font-semibold text-text-primary">{planResult.plan_id ?? "validation failed"}</code> is ready for inspection.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={onApply} disabled={!canApply} className="gap-1 text-xs">
          <CheckCircle2 size={13} />
          <span>{applying ? "Applying…" : "Apply changes"}</span>
        </Button>
      </div>

      {hasErrors && (
        <div role="alert" className="rounded-xl border border-danger/30 bg-danger/5 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-danger">
            <AlertTriangle size={15} aria-hidden="true" />
            <span>Plan validation failed ({planResult.errors!.length})</span>
          </div>
          <ul className="list-disc space-y-1 pl-5 font-mono text-xs text-danger">
            {planResult.errors!.map((error, index) => <li key={index}>{error}</li>)}
          </ul>
        </div>
      )}

      {hasWarnings && (
        <div className="rounded-xl border border-warning/40 bg-warning/5 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-warning">
            <AlertTriangle size={15} aria-hidden="true" />
            <span>Workspace warnings ({planResult.warnings!.length})</span>
          </div>
          <ul className="list-disc space-y-1 pl-5 font-mono text-xs text-text-secondary">
            {planResult.warnings!.map((warning, index) => <li key={index}>{warning}</li>)}
          </ul>
        </div>
      )}

      {hasRuntimeChanges && (
        <div className="rounded-xl border border-primary/30 bg-primary-light/30 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-primary">
            <FileCode size={15} aria-hidden="true" />
            <span>Runtime file changes ({planResult.file_changes!.length})</span>
          </div>
          <ul className="space-y-1 font-mono text-xs text-text-primary">
            {planResult.file_changes!.map((change) => (
              <li key={`${change.action}:${change.path}`}>
                <span className={change.action === "DELETE" ? "text-danger" : change.action === "MODIFY" ? "text-warning" : "text-success"}>{change.action}</span>{" "}
                {change.path} <span className="text-text-secondary">({change.kind})</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {detailCount > 0 && (
        <div className="rounded-xl border border-border bg-surface p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">Resource changes</h3>
              <p className="mt-0.5 text-2xs text-text-secondary">{detailCount} item(s) in the zipper diff.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {[
                ["ALL", `All (${detailCount})`],
                ["INSERT", `+${planResult.summary?.insert ?? 0} Add`],
                ["UPDATE", `~${planResult.summary?.update ?? 0} Modify`],
                ["NO-CHANGE", `=${(planResult.summary?.unchanged ?? planResult.summary?.no_change) ?? 0} Unchanged`],
                ["ORPHAN", `!${(planResult.summary?.orphan ?? planResult.summary?.delete) ?? 0} Orphan`],
              ].map(([filter, label]) => (
                <button key={filter} type="button" onClick={() => onFilterChange(filter)} aria-pressed={diffFilter === filter} className={`rounded px-2 py-0.5 text-xs font-medium transition-colors ${diffFilter === filter ? "bg-primary text-white" : "bg-bg text-text-secondary hover:text-text-primary"}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table className="w-full text-left text-xs">
              <TableHeader><TableRow><TableHeadCell>Resource kind</TableHeadCell><TableHeadCell>Name</TableHeadCell><TableHeadCell>Action</TableHeadCell><TableHeadCell>Reason</TableHeadCell></TableRow></TableHeader>
              <tbody>{filteredDetails.map((detail, index) => <TableRow key={`${detail.kind}:${detail.name}:${index}`}>
                <TableCell className="font-mono text-2xs font-medium uppercase text-text-secondary">{detail.kind}</TableCell>
                <TableCell className="font-mono text-xs font-semibold text-text-primary">{detail.name}</TableCell>
                <TableCell className={ACTION_STYLE[detail.action] ?? ""}>{detail.action}</TableCell>
                <TableCell className="text-xs text-text-secondary">{detail.reason}</TableCell>
              </TableRow>)}</tbody>
            </Table>
          </div>
        </div>
      )}
    </section>
  );
}
