"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, FileSpreadsheet, Plus, Upload, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { apiApply, apiUpsertSeedPlan, type PlanResult, ApiError, type SeedDetailItem } from "@/lib/api";

interface SeedFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialData?: SeedDetailItem | null;
}

const SCHEMAS = ["dwh", "staging", "mart"] as const;

export function SeedFormModal(props: SeedFormModalProps) {
  if (!props.isOpen) return null;
  const modalKey = props.initialData?.name ? `edit_${props.initialData.name}` : "new_seed";
  return <SeedFormModalContent key={modalKey} {...props} />;
}

function SeedFormModalContent({
  isOpen, onClose, onSuccess, initialData,
}: SeedFormModalProps) {
  const { showToast } = useToast();
  const isEdit = Boolean(initialData);
  const initialSpec = initialData?.spec ?? {};

  const [step, setStep] = useState<"form" | "review">("form");
  const [name, setName] = useState(initialData?.name ?? "");
  const [schemaName, setSchemaName] = useState<string>(
    typeof initialSpec.schema_name === "string" ? initialSpec.schema_name : "dwh"
  );
  const [csvContent, setCsvContent] = useState<string>(
    typeof initialSpec.csv_content === "string"
      ? initialSpec.csv_content
      : "code,name,category\nVN,Vietnam,APAC\nUS,United States,NA\nSG,Singapore,APAC"
  );

  const [planResult, setPlanResult] = useState<PlanResult | null>(null);
  const [planning, setPlanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [lockedReason, setLockedReason] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Parse CSV for quick table preview
  const parseCsvPreview = (text: string) => {
    const lines = text.trim().split("\n").filter((l) => l.trim().length > 0);
    if (lines.length === 0) return { headers: [], rows: [] };
    const headers = lines[0].split(",").map((h) => h.trim());
    const rows = lines.slice(1, 6).map((l) => l.split(",").map((c) => c.trim()));
    return { headers, rows, totalRows: Math.max(0, lines.length - 1) };
  };

  const preview = parseCsvPreview(csvContent);

  const processFile = (file: File) => {
    if (!name && !isEdit) {
      const defaultName = file.name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
      setName(defaultName);
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) setCsvContent(content);
    };
    reader.readAsText(file);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
  };

  const handlePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showToast("Seed name is required", "error");
      return;
    }
    if (!csvContent.trim()) {
      showToast("CSV content is required", "error");
      return;
    }
    const spec: Record<string, unknown> = {
      schema_name: schemaName,
      csv_content: csvContent.trim(),
    };

    setPlanning(true);
    setLockedReason(null);
    try {
      const res = await apiUpsertSeedPlan({ name: name.trim(), spec });
      if (res.errors && res.errors.length > 0) {
        showToast(`Configuration error: ${res.errors.join("; ")}`, "error");
        return;
      }
      setPlanResult(res);
      setStep("review");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setPlanning(false);
    }
  };

  const handleApply = async () => {
    if (!planResult?.plan_id) return;
    setApplying(true);
    try {
      await apiApply(planResult.plan_id);
      showToast(
        isEdit ? `Seed '${name}' updated successfully` : `Seed '${name}' created successfully`,
        "success"
      );
      onSuccess();
      onClose();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setApplying(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={step === "form" ? (isEdit ? "Edit dbt Seed" : "Create dbt Seed (Static Lookup CSV)") : "Workspace Plan Diff Review"}
      size="lg"
    >
      {step === "form" && (
        <form onSubmit={handlePlan} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Seed Name" required>
              <Input
                id="seed-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. vietnam_provinces"
                disabled={isEdit}
                className="font-mono"
              />
            </FormField>
            <FormField label="Destination Schema" required>
              <select
                id="seed-schema-select"
                className="h-10 w-full rounded-md border border-border bg-surface px-3 text-sm text-text-primary"
                value={schemaName}
                onChange={(e) => setSchemaName(e.target.value)}
              >
                {SCHEMAS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </FormField>
          </div>

          {/* Drag and drop upload zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) processFile(file);
            }}
            className={`flex items-center justify-between rounded-lg border-2 border-dashed p-3 transition-colors ${
              isDragging
                ? "border-primary bg-primary-light/50"
                : "border-border bg-surface-light hover:border-primary/50"
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Upload className="size-4 text-primary shrink-0" />
              <div>
                <span className="text-xs font-medium text-text-primary">Drag & drop .csv file here</span>
                <p className="text-3xs text-text-secondary">or browse from your computer to auto-fill name & preview</p>
              </div>
            </div>
            <label className="cursor-pointer rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-primary hover:border-primary hover:text-primary transition-colors shadow-2xs shrink-0">
              <span>Choose .csv file</span>
              <input type="file" accept=".csv" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>

          <FormField label="CSV Content (Header + Rows)" required>
            <textarea
              id="seed-csv-textarea"
              value={csvContent}
              onChange={(e) => setCsvContent(e.target.value)}
              rows={7}
              spellCheck={false}
              placeholder="code,name,region&#10;01,Ha Noi,Mien Bac&#10;79,TP Ho Chi Minh,Mien Nam"
              className="w-full rounded-md border border-border bg-surface p-3 font-mono text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </FormField>

          {/* Table preview */}
          {preview.headers.length > 0 && (
            <div className="rounded-lg border border-border bg-surface-light p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-2xs font-semibold text-text-primary uppercase tracking-wider">
                  CSV Preview ({preview.totalRows} data rows)
                </span>
                <span className="text-3xs font-mono text-text-secondary">Destination: {schemaName}.{name || "..."}</span>
              </div>
              <div className="max-h-40 overflow-auto rounded border border-border bg-surface">
                <table className="w-full border-separate border-spacing-0 text-left text-xs font-mono">
                  <thead className="text-text-secondary select-none">
                    <tr>
                      {preview.headers.map((h, i) => (
                        <th key={i} className="sticky top-0 z-20 bg-surface border-b border-border px-2.5 py-1.5 font-medium shadow-2xs">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-surface">
                    {preview.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-bg/40">
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="border-b border-border/50 px-2.5 py-1 text-text-primary">{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={planning} className="gap-1.5">
              <span>{planning ? "Generating Plan..." : "Preview Changes (Plan)"}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Button>
          </div>
        </form>
      )}

      {step === "review" && planResult && (
        <div className="space-y-4">
          <div className="rounded-lg border border-primary/20 bg-primary-light/30 p-3.5 flex items-center justify-between">
            <div>
              <span className="text-xs font-mono font-semibold text-primary">PLAN ID: {planResult.plan_id}</span>
              <p className="text-2xs text-text-secondary mt-0.5">
                The seed will be compiled into <code className="font-mono text-text-primary">dbt/seeds/{name}.csv</code>
              </p>
            </div>
            <StatusBadge status="success" label={`+${planResult.summary.insert || 1} Added`} />
          </div>

          <div className="max-h-60 overflow-y-auto rounded-lg border border-border bg-surface">
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <thead className="text-text-secondary font-medium select-none">
                <tr>
                  <th className="sticky top-0 z-20 bg-surface border-b border-border px-3 py-2 shadow-2xs">RESOURCE</th>
                  <th className="sticky top-0 z-20 bg-surface border-b border-border px-3 py-2 shadow-2xs">KIND</th>
                  <th className="sticky top-0 z-20 bg-surface border-b border-border px-3 py-2 shadow-2xs">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono bg-surface">
                {planResult.details.map((d, i) => (
                  <tr key={i} className={String(d.action).toLowerCase() !== "no_change" ? "bg-primary/5" : ""}>
                    <td className="px-3 py-2 text-text-primary">{d.name}</td>
                    <td className="px-3 py-2 text-text-secondary">{d.kind}</td>
                    <td className="px-3 py-2">
                      <span className={String(d.action).toLowerCase() === "insert" ? "text-success font-semibold" : "text-text-secondary"}>
                        {d.action}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-border">
            <Button type="button" variant="secondary" onClick={() => setStep("form")} className="gap-1.5">
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Back to Form</span>
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" onClick={onClose}>
                Close
              </Button>
              <Button type="button" variant="primary" onClick={handleApply} disabled={applying} className="gap-1.5 font-semibold">
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>{applying ? "Applying..." : "Confirm & Apply"}</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

export { SeedFormModal as SeedFormDialog };
export type { SeedFormModalProps as SeedFormDialogProps };
