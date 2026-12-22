"use client";

// Pipeline Builder — scheduling theo data-product:
//   • ingestion job: chọn sources và chỉ nạp raw theo cadence của source
//   • refresh job: chọn mart target; compiler tự build toàn bộ upstream cần thiết
// Flow 2 bước: Form -> Plan diff review -> Apply to workspace.

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CheckCircle2, Layers, Sparkles, AlertCircle, Network } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/overlays/Modal";
import { SelectWithCustom } from "@/components/ui/SelectWithCustom";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/overlays/Toast";
import LineageGraph, { type LineageData } from "@/components/LineageGraph";
import { apiApply, apiGet, apiUpsertDagPlan, type PlanResult, ApiError } from "@/lib/api";

export interface PipelineSourceOption {
  name: string;
  dest_table?: string;
  downstream_models?: string[];
  downstream_selector?: string;
  /** metadata.name của DAG doc đang sở hữu source này (null = chưa thuộc DAG nào) */
  claimedBy: string | null;
}

export interface PipelineDagDoc {
  name: string;
  spec: Record<string, unknown>;
}

export interface PipelineFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialData?: PipelineDagDoc | null;
  sources: PipelineSourceOption[];
}

const SCHEDULE_PRESETS = [
  { label: "Daily — 00:00 UTC", value: "@daily" },
  { label: "Daily — 06:00 UTC", value: "0 6 * * *" },
  { label: "Hourly", value: "@hourly" },
  { label: "Weekly — Monday 00:00 UTC", value: "0 0 * * 1" },
];

export function PipelineFormModal(props: PipelineFormModalProps) {
  if (!props.isOpen) return null;
  const modalKey = props.initialData?.name ? `edit_${props.initialData.name}` : "new_pipeline";
  return <PipelineFormModalContent key={modalKey} {...props} />;
}

function PipelineFormModalContent({
  isOpen,
  onClose,
  onSuccess,
  initialData,
  sources,
}: PipelineFormModalProps) {
  const { showToast } = useToast();
  const isEdit = Boolean(initialData);
  const initialSpec = initialData?.spec ?? {};
  const initialSchedule = typeof initialSpec.schedule === "string" ? initialSpec.schedule : "@daily";
  const initialSelector = typeof initialSpec.dbt_selector === "string" ? initialSpec.dbt_selector : "";
  const initialDltSources = Array.isArray(initialSpec.dlt_sources) ? (initialSpec.dlt_sources as string[]) : [];
  const initialRefreshTargets = Array.isArray(initialSpec.refresh_targets)
    ? (initialSpec.refresh_targets as string[])
    : [];

  const [step, setStep] = useState<"form" | "review">("form");
  const [name, setName] = useState(initialData?.name ?? "");
  const [schedule, setSchedule] = useState<string>(() => initialSchedule);
  const [selectedSources, setSelectedSources] = useState<Set<string>>(
    () => new Set(initialDltSources),
  );
  const [jobKind, setJobKind] = useState<"ingest" | "refresh">(
    () => initialRefreshTargets.length > 0 ? "refresh" : "ingest",
  );
  const [selectedTargets, setSelectedTargets] = useState<Set<string>>(
    () => new Set(initialRefreshTargets),
  );
  const [notifyCommand, setNotifyCommand] = useState(
    typeof initialSpec.notify_command === "string" ? initialSpec.notify_command : "",
  );
  const [planResult, setPlanResult] = useState<PlanResult | null>(null);
  const [planning, setPlanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [lockedReason, setLockedReason] = useState<string | null>(null);

  // Selector tự do là cấu hình cũ; workspace mới dùng refresh_targets.
  const isLegacyConfig = isEdit && (
    Boolean(initialSelector) && initialRefreshTargets.length === 0
  );

  // Models downstream of selected source: hỗ trợ giải thích tác động của ingestion.
  const previewDownstreamModels = useMemo(() => {
    const modelsSet = new Set<string>();
    for (const src of sources) {
      if (selectedSources.has(src.name) && src.downstream_models) {
        src.downstream_models.forEach((m) => modelsSet.add(m));
      }
    }
    return Array.from(modelsSet);
  }, [sources, selectedSources]);

  // Fetch Lineage data to preview downstream graph
  const { data: fullLineage } = useQuery({
    queryKey: ["dbt", "lineage"],
    queryFn: ({ signal }) => apiGet<LineageData>("/api/workspace/lineage", signal),
  });

  const refreshTargetOptions = useMemo(() => (
    (fullLineage?.nodes ?? [])
      .filter((node) => node.layer === "mart" && node.resource_type === "model")
      .map((node) => node.id)
      .sort()
  ), [fullLineage]);

  const modalLineageData: LineageData = useMemo(() => {
    if (!fullLineage || !fullLineage.nodes || selectedSources.size === 0) {
      return { nodes: [], edges: [], origin: "manifest" };
    }

    const srcArray = Array.from(selectedSources);

    // 1. Identify active source node IDs
    const sourceNodeIds = new Set<string>();
    fullLineage.nodes.forEach((n) => {
      if (n.layer === "raw" || n.layer === "ingestion" || n.resource_type === "source") {
        const parts = n.id.split(".");
        const rawName = parts.length > 1 ? parts[1] : parts[0];
        if (srcArray.some((ds) => n.id.includes(ds) || rawName === ds || n.id === `raw.${ds}`)) {
          sourceNodeIds.add(n.id);
        }
      }
    });

    // 2. Downstream traversal
    const includedNodeIds = new Set<string>(sourceNodeIds);
    const queue = Array.from(sourceNodeIds);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const outgoing = fullLineage.edges.filter((e) => e.source === curr);
      outgoing.forEach((edge) => {
        if (!includedNodeIds.has(edge.target)) {
          includedNodeIds.add(edge.target);
          queue.push(edge.target);
        }
      });
    }

    const filteredNodes = fullLineage.nodes.filter((n) => includedNodeIds.has(n.id));
    const filteredEdges = fullLineage.edges.filter(
      (e) => includedNodeIds.has(e.source) && includedNodeIds.has(e.target)
    );

    return {
      nodes: filteredNodes,
      edges: filteredEdges,
      origin: fullLineage.origin,
    };
  }, [fullLineage, selectedSources]);

  function toggleSource(srcName: string) {
    setSelectedSources((prev) => {
      const next = new Set(prev);
      if (next.has(srcName)) next.delete(srcName);
      else next.add(srcName);
      return next;
    });
  }

  function toggleTarget(target: string) {
    setSelectedTargets((prev) => {
      const next = new Set(prev);
      if (next.has(target)) next.delete(target);
      else next.add(target);
      return next;
    });
  }

  const handlePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showToast("Pipeline DAG name is required", "error");
      return;
    }
    if (!schedule) {
      showToast("Schedule (cron) is required", "error");
      return;
    }
    if (jobKind === "ingest" && selectedSources.size === 0) {
      showToast("Select at least one ingestion source", "error");
      return;
    }
    if (jobKind === "refresh" && selectedTargets.size === 0) {
      showToast("Select at least one mart refresh target", "error");
      return;
    }

    const spec: Record<string, unknown> = {
      dag_id: isEdit ? String(initialSpec.dag_id || initialData?.name || name.trim()) : name.trim(),
      schedule,
    };
    if (jobKind === "ingest") {
      spec.dlt_sources = Array.from(selectedSources);
      spec.no_dbt = true;
    } else {
      spec.refresh_targets = Array.from(selectedTargets);
    }

    if (notifyCommand.trim()) {
      spec.notify_command = notifyCommand.trim();
    }

    setPlanning(true);
    setLockedReason(null);
    try {
      const res = await apiUpsertDagPlan({ name: name.trim(), spec });
      if (res.errors && res.errors.length > 0) {
        showToast(`Plan failed: ${res.errors.join("; ")}`, "error");
        return;
      }
      setPlanResult(res);
      setStep("review");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`Planning failed: ${msg}`, "error");
    } finally {
      setPlanning(false);
    }
  };

  const handleApplyPlan = async (force = false) => {
    if (!planResult || !planResult.plan_id) return;
    setApplying(true);
    try {
      const res = await apiApply(planResult.plan_id, force);
      if (res.status === "applied") {
        showToast(
          isEdit ? `Pipeline DAG "${name}" updated!` : `Pipeline DAG "${name}" created!`,
          "success",
        );
        onSuccess();
        onClose();
      } else if (res.status === "failed") {
        showToast(`Apply failed: ${res.errors?.join("; ") || "Unknown error"}`, "error");
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 423) {
        setLockedReason(
          "This DAG currently has active runs executing on Airflow. You can Force Apply to overwrite.",
        );
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`Apply failed: ${msg}`, "error");
      }
    } finally {
      setApplying(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={step === "form" ? (isEdit ? "Edit Pipeline DAG" : "Create Pipeline DAG") : "Workspace Plan Diff Review"}
      size="xl"
    >
      {step === "form" ? (
        <form onSubmit={handlePlan} className="space-y-5">
          {/* Legacy Config Notice */}
          {isLegacyConfig && (
            <div className="rounded-xl border border-info/30 bg-info/5 p-4 text-xs text-info space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertCircle className="size-4" />
                <span>Legacy Pipeline Configuration</span>
              </div>
              <p>This DAG uses legacy selector <code>{initialSelector}</code>. Saving migrates it to explicit mart refresh targets.</p>
            </div>
          )}

          {/* 1. DAG Name */}
          <FormField label="Pipeline DAG Name" required>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. daily_elt_finance"
              disabled={isEdit}
              required
            />
          </FormField>

          {/* 2. Schedule */}
          <FormField label="Schedule" required>
            <SelectWithCustom
              value={schedule}
              onChange={setSchedule}
              options={SCHEDULE_PRESETS}
              placeholder="Custom cron (e.g. 0 2 * * *)"
            />
          </FormField>

          {/* 3. Job intent */}
          <FormField label="Job Type" required>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant={jobKind === "ingest" ? "primary" : "secondary"} onClick={() => setJobKind("ingest")}>
                Ingest sources
              </Button>
              <Button type="button" variant={jobKind === "refresh" ? "primary" : "secondary"} onClick={() => setJobKind("refresh")}>
                Refresh marts
              </Button>
            </div>
          </FormField>

          {jobKind === "ingest" ? <FormField label={`Ingestion Sources (${selectedSources.size} selected)`} required>
            <div className="max-h-52 overflow-y-auto rounded-xl border border-border bg-surface-light p-3 space-y-2">
              {sources.length === 0 ? (
                <div className="py-4 text-center text-xs text-text-muted">
                  No dlt sources available in the workspace. Create a source first.
                </div>
              ) : (
                sources.map((s) => {
                  const isChecked = selectedSources.has(s.name);
                  const isAlsoInOther = Boolean(s.claimedBy && s.claimedBy !== (initialData?.name ?? name));

                  return (
                    <label
                      key={s.name}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors cursor-pointer ${
                        isChecked
                          ? "border-primary/40 bg-primary/5 text-text-primary"
                          : "border-border bg-surface text-text-secondary hover:border-border-strong hover:bg-surface-hover"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSource(s.name)}
                          className="size-4 rounded border-border text-primary focus:ring-primary/20 cursor-pointer"
                        />
                        <div className="flex items-center gap-2">
                          <Layers className="size-3.5 text-text-muted" />
                          <span className="font-mono font-medium">{s.name}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isAlsoInOther && (
                          <span className="font-mono text-3xs text-text-secondary bg-surface-light px-1.5 py-0.5 rounded border border-border">
                            also in {s.claimedBy}
                          </span>
                        )}
                        {s.dest_table && s.dest_table !== s.name && (
                          <span className="font-mono text-2xs text-text-muted">
                            &rarr; raw.{s.dest_table}
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </FormField> : <FormField label={`Mart Refresh Targets (${selectedTargets.size} selected)`} required>
            <div className="max-h-52 overflow-y-auto rounded-xl border border-border bg-surface-light p-3 space-y-2">
              {refreshTargetOptions.length === 0 ? (
                <div className="py-4 text-center text-xs text-text-muted">No mart models are available in the active lineage.</div>
              ) : refreshTargetOptions.map((target) => (
                <label key={target} className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-xs ${selectedTargets.has(target) ? "border-primary/40 bg-primary/5 text-text-primary" : "border-border bg-surface text-text-secondary"}`}>
                  <input type="checkbox" checked={selectedTargets.has(target)} onChange={() => toggleTarget(target)} className="size-4 rounded border-border text-primary" />
                  <span className="font-mono font-medium">{target}</span>
                </label>
              ))}
            </div>
          </FormField>}

          {/* 4. Downstream Transform Preview & Mini Lineage Graph */}
          <div className="rounded-xl border border-border bg-surface-light p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
                <Sparkles className="size-4 text-primary" />
                <span>{jobKind === "ingest" ? "Affected downstream models" : "dbt Transformation (Upstream resolved)"}</span>
              </div>
              <span className="font-mono text-2xs text-text-muted">
                {jobKind === "ingest" ? previewDownstreamModels.length : selectedTargets.size} model{(jobKind === "ingest" ? previewDownstreamModels.length : selectedTargets.size) === 1 ? "" : "s"} selected
              </span>
            </div>

            <p className="text-xs text-text-secondary">
              {jobKind === "ingest"
                ? "This job only loads raw data. Downstream marts refresh in their own scheduled jobs."
                : "Builds each selected mart and its required upstream models; no tag-based selector is stored in the workspace."}
            </p>

            {jobKind === "ingest" && selectedSources.size > 0 ? (
              <div>
                {/* Mini Lineage Graph Canvas */}
                {modalLineageData.nodes.length > 0 ? (
                  <div className="rounded-xl border border-border bg-surface overflow-hidden shadow-2xs">
                    <LineageGraph
                      data={modalLineageData}
                      height={240}
                    />
                  </div>
                ) : (
                  <div className="rounded-lg bg-surface border border-border p-3 text-center text-xs text-text-muted italic">
                    No downstream dbt models currently reference these sources.
                  </div>
                )}
              </div>
            ) : jobKind === "ingest" ? (
              <div className="text-xs text-text-muted italic py-2">
                Select at least one Ingestion Source above to preview downstream models &amp; lineage flow.
              </div>
            ) : <div className="text-xs text-text-muted italic py-2">Select marts above; dbt resolves their upstream lineage automatically.</div>}
          </div>

          {/* 5. Notify Command */}
          <FormField label="Notify Command (Optional)">
            <Input
              value={notifyCommand}
              onChange={(e) => setNotifyCommand(e.target.value)}
              placeholder="e.g. echo 'refresh done' or curl webhook"
            />
          </FormField>

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
            <Button variant="ghost" type="button" onClick={onClose} disabled={planning}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              disabled={planning || (jobKind === "ingest" ? selectedSources.size === 0 : selectedTargets.size === 0)}
              className="gap-1.5"
            >
              <span>{planning ? "Planning..." : "Preview Changes (Plan)"}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </form>
      ) : (
        /* STEP 2: PLAN DIFF REVIEW */
        <div className="space-y-5">
          {/* Summary Badges */}
          <div className="rounded-xl border border-border bg-surface-light p-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-semibold text-text-primary">Diff Review: Workspace DAG</h4>
                <p className="text-xs text-text-secondary mt-0.5">
                  Review planned modifications before applying to Airflow and active workspace.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {Boolean(planResult?.summary?.insert) && (
                  <StatusBadge status="success" label={`+${planResult?.summary?.insert} Added`} />
                )}
                {Boolean(planResult?.summary?.update) && (
                  <StatusBadge status="warning" label={`~${planResult?.summary?.update} Updated`} />
                )}
                {Boolean(planResult?.summary?.delete) && (
                  <StatusBadge status="danger" label={`-${planResult?.summary?.delete} Deleted`} />
                )}
              </div>
            </div>
          </div>

          {/* Diff Table */}
          <div className="max-h-64 overflow-y-auto rounded-xl border border-border bg-surface">
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <thead className="text-2xs uppercase text-text-secondary select-none">
                <tr>
                  <th className="sticky top-0 z-20 bg-surface border-b border-border px-4 py-2 font-semibold shadow-2xs">Resource</th>
                  <th className="sticky top-0 z-20 bg-surface border-b border-border px-4 py-2 font-semibold shadow-2xs">Kind</th>
                  <th className="sticky top-0 z-20 bg-surface border-b border-border px-4 py-2 font-semibold shadow-2xs">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle bg-surface">
                {planResult?.details?.map((item) => (
                  <tr key={item.key} className="hover:bg-surface-hover">
                    <td className="px-4 py-2.5 font-mono font-medium text-text-primary">
                      {item.name}
                    </td>
                    <td className="px-4 py-2.5 text-text-secondary">
                      {item.kind}
                    </td>
                    <td className="px-4 py-2.5">
                      {item.action === "insert" && (
                        <StatusBadge status="success" label="INSERT" />
                      )}
                      {item.action === "update" && (
                        <StatusBadge status="warning" label="UPDATE" />
                      )}
                      {item.action === "delete" && (
                        <StatusBadge status="danger" label="DELETE" />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Non-blocking Plan Warnings */}
          {planResult?.warnings && planResult.warnings.length > 0 && (
            <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-xs text-warning space-y-1">
              <p className="font-semibold">Plan Warnings (Non-blocking):</p>
              <ul className="list-disc pl-4 space-y-0.5">
                {planResult.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Locked Reason Warning */}
          {lockedReason && (
            <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-xs text-warning">
              <p className="font-semibold mb-1">Airflow DAG Active</p>
              <p>{lockedReason}</p>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-border pt-4">
            <Button
              variant="secondary"
              type="button"
              onClick={() => setStep("form")}
              disabled={applying}
              className="gap-1.5"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Back to Form</span>
            </Button>

            <div className="flex items-center gap-3">
              <Button variant="ghost" type="button" onClick={onClose} disabled={applying}>
                Cancel
              </Button>
              {lockedReason ? (
                <Button
                  variant="danger"
                  type="button"
                  onClick={() => handleApplyPlan(true)}
                  disabled={applying}
                  className="gap-1.5"
                >
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  <span>{applying ? "Force Applying..." : "Force Apply Plan"}</span>
                </Button>
              ) : (
                <Button
                  variant="primary"
                  type="button"
                  onClick={() => handleApplyPlan(false)}
                  disabled={applying}
                  className="gap-1.5"
                >
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  <span>{applying ? "Applying..." : "Apply to Workspace"}</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

export { PipelineFormModal as PipelineFormDialog };
export type { PipelineFormModalProps as PipelineFormDialogProps };
