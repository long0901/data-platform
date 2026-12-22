"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/overlays/Modal";
import type { PlanResult } from "@/lib/api";

interface SourceDeletePlanReviewDialogProps {
  plan: PlanResult;
  onApply: (force: boolean) => void | Promise<void>;
  onClose: () => void;
}

const summaryItems = (summary: PlanResult["summary"]) => [
  ["Add", summary.insert ?? 0],
  ["Modify", summary.update ?? 0],
  ["Delete", summary.delete ?? summary.orphan ?? 0],
  ["Unchanged", summary.no_change ?? summary.unchanged ?? 0],
] as const;

export function SourceDeletePlanReviewDialog({
  plan,
  onApply,
  onClose,
}: SourceDeletePlanReviewDialogProps) {
  const canApply = Boolean(plan.plan_id) && plan.errors.length === 0;

  return (
    <Modal isOpen onClose={onClose} title="Review deletion changes" size="lg">
        <div className="space-y-4">
          <div className="rounded-lg border border-danger/30 bg-danger/5 p-3">
            <p className="text-xs text-text-secondary">
              Review the declarative plan before removing this source from the workspace.
            </p>
            <p className="mt-1 font-mono text-2xs text-text-primary">
              Plan: {plan.plan_id ?? "validation failed"}
            </p>
          </div>

          {plan.errors.length > 0 && (
            <div role="alert" className="rounded-lg border border-danger/30 bg-danger/5 p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-danger">
                <AlertTriangle size={15} aria-hidden="true" />
                Plan errors
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-5 font-mono text-xs text-danger">
                {plan.errors.map((error, index) => <li key={index}>{error}</li>)}
              </ul>
            </div>
          )}

          {Boolean(plan.warnings?.length) && (
            <div className="rounded-lg border border-warning/40 bg-warning/5 p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-warning">
                <AlertTriangle size={15} aria-hidden="true" />
                Plan warnings
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-5 font-mono text-xs text-text-secondary">
                {plan.warnings!.map((warning, index) => <li key={index}>{warning}</li>)}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Plan summary">
            {summaryItems(plan.summary).map(([label, count]) => (
              <div key={label} className="rounded-lg border border-border bg-surface-subtle p-3">
                <div className="text-2xs uppercase tracking-wide text-text-secondary">{label}</div>
                <div className="mt-1 text-sm font-semibold text-text-primary">{count}</div>
              </div>
            ))}
          </div>

          <div className="max-h-64 overflow-auto rounded-lg border border-border">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-surface text-2xs uppercase text-text-secondary">
                <tr>
                  <th className="border-b border-border px-3 py-2 font-semibold">Resource</th>
                  <th className="border-b border-border px-3 py-2 font-semibold">Kind</th>
                  <th className="border-b border-border px-3 py-2 font-semibold">Action</th>
                  <th className="border-b border-border px-3 py-2 font-semibold">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {plan.details.map((detail, index) => (
                  <tr key={detail.key ?? `${detail.kind}:${detail.name}:${index}`}>
                    <td className="px-3 py-2 font-mono font-medium text-text-primary">{detail.name}</td>
                    <td className="px-3 py-2 font-mono text-2xs text-text-secondary">{detail.kind}</td>
                    <td className="px-3 py-2 font-semibold uppercase text-danger">{detail.action}</td>
                    <td className="px-3 py-2 text-text-secondary">{detail.reason ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button
              variant="danger"
              disabled={!canApply}
              onClick={() => onApply(false)}
            >
              Apply deletion
            </Button>
          </div>
        </div>
    </Modal>
  );
}
