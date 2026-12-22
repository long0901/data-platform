"use client";

import { useEffect, useState } from "react";
import { Play, Database, Layers, ArrowRight, CheckCircle2, AlertCircle, Info } from "lucide-react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
export interface SourceInfoForConfirm {
  name: string;
  table?: string;
  dest_table?: string;
  source_type?: string;
  connection?: { name: string } | null;
  write_disposition?: string;
  downstream_models?: string[];
  downstream_dbt?: string[];
  downstream_selector?: string;
}

export interface SourceRunConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  source: SourceInfoForConfirm | null;
  onConfirm: (withDbt: boolean) => Promise<void>;
  isTriggering?: boolean;
}

function getModelLayer(name: string): { label: string; bg: string; text: string; border: string } {
  if (name.startsWith("stg_") || name.includes("staging")) {
    return { label: "STAGING", bg: "bg-amber-50 dark:bg-amber-950/30", text: "text-amber-700 dark:text-amber-300", border: "border-amber-200 dark:border-amber-800" };
  }
  if (name.startsWith("fact_") || name.startsWith("fct_") || name.startsWith("dim_") || name.includes("dwh")) {
    return { label: "DWH", bg: "bg-emerald-50 dark:bg-emerald-950/30", text: "text-emerald-700 dark:text-emerald-300", border: "border-emerald-200 dark:border-emerald-800" };
  }
  if (name.startsWith("mart_") || name.includes("mart")) {
    return { label: "MART", bg: "bg-purple-50 dark:bg-purple-950/30", text: "text-purple-700 dark:text-purple-300", border: "border-purple-200 dark:border-purple-800" };
  }
  return { label: "MODEL", bg: "bg-blue-50 dark:bg-blue-950/30", text: "text-blue-700 dark:text-blue-300", border: "border-blue-200 dark:border-blue-800" };
}

export function SourceRunConfirmModal({
  isOpen,
  onClose,
  source,
  onConfirm,
  isTriggering = false,
}: SourceRunConfirmModalProps) {
  const [withDbt, setWithDbt] = useState(true);

  useEffect(() => {
    if (isOpen) {
      setWithDbt(true);
    }
  }, [isOpen, source?.name]);

  if (!source) return null;

  const downstreamModels = source.downstream_models || source.downstream_dbt || [];
  const rawDest = source.dest_table || source.table || source.name || "";
  const destTable = rawDest.startsWith("raw.") ? rawDest.slice(4) : rawDest;
  const connName = source.connection?.name || source.source_type || "Source";
  const selector = source.downstream_selector || `source:raw.${destTable}+`;

  const handleConfirm = async () => {
    await onConfirm(withDbt);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isTriggering ? () => {} : onClose}
      title={`Run Ingestion Source: ${source.name}`}
      size="lg"
    >
      <div className="space-y-5 text-sm">
        {/* Section 1: Ingestion Target Summary */}
        <div className="rounded-lg border border-border bg-surface-subtle p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-text-secondary uppercase tracking-wider mb-2.5">
            <Database className="h-3.5 w-3.5 text-primary" />
            Ingestion Target Details
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="text-text-muted block">Connection</span>
              <span className="font-medium text-text-primary truncate block" title={connName}>
                {connName}
              </span>
            </div>
            <div>
              <span className="text-text-muted block">Source Table</span>
              <span className="font-mono font-medium text-text-primary truncate block" title={source.table || "—"}>
                {source.table || "—"}
              </span>
            </div>
            <div>
              <span className="text-text-muted block">Destination Table</span>
              <span className="font-mono font-semibold text-primary truncate block" title={`raw.${destTable}`}>
                raw.{destTable}
              </span>
            </div>
            <div>
              <span className="text-text-muted block">Write Mode</span>
              <span className="font-mono text-text-secondary uppercase font-medium">
                {source.write_disposition || "merge"}
              </span>
            </div>
          </div>
        </div>

        {/* Section 2: Manifest-Driven Downstream dbt Preview */}
        <div className="rounded-lg border border-border bg-surface p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-text-primary uppercase tracking-wider">
              <Layers className="h-3.5 w-3.5 text-primary" />
              Downstream dbt Transformations
            </div>
            <span className="text-2xs text-text-muted font-mono">
              Source: dbt manifest.json ({downstreamModels.length} models)
            </span>
          </div>

          {downstreamModels.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 rounded-md bg-surface-subtle p-3 border border-border">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-blue-50 border border-blue-200 text-blue-800 text-xs font-mono font-semibold">
                  raw.{destTable}
                </span>

                <ArrowRight className="h-3.5 w-3.5 text-text-muted shrink-0" />

                {downstreamModels.map((modelName, idx) => {
                  const meta = getModelLayer(modelName);
                  return (
                    <div key={modelName} className="flex items-center gap-2">
                      <div className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-mono border ${meta.bg} ${meta.text} ${meta.border}`}>
                        <span className="font-semibold">{modelName}</span>
                        <span className="text-4xs opacity-75 uppercase tracking-wider font-sans font-bold">({meta.label})</span>
                      </div>
                      {idx < downstreamModels.length - 1 && (
                        <ArrowRight className="h-3.5 w-3.5 text-text-muted shrink-0" />
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-start gap-2 text-xs text-text-secondary px-1">
                <Info className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                <span>
                  When enabled, dbt will execute <code className="px-1 py-0.5 rounded bg-surface-subtle border border-border font-mono text-text-primary">dbt build --select {selector}</code> immediately after ingestion succeeds.
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-dashed border-border bg-surface-subtle p-4 text-center">
              <p className="text-xs text-text-muted">
                No downstream dbt models currently reference <span className="font-mono text-text-secondary font-medium">raw.{destTable}</span>.
              </p>
              <p className="text-2xs text-text-muted mt-1">
                Data will be loaded into PostgreSQL RAW layer. Models can be created later under Transformation.
              </p>
            </div>
          )}
        </div>

        {/* Section 3: Checkbox Option */}
        <div className="rounded-lg border border-border bg-surface-subtle p-4 transition-colors">
          <label htmlFor="source-run-with-dbt-checkbox" aria-label="Run downstream dbt models" className="flex items-start gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              id="source-run-with-dbt-checkbox"
              checked={withDbt}
              onChange={(e) => setWithDbt(e.target.checked)}
              disabled={isTriggering}
              className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-primary focus:ring-offset-0 transition"
            />
            <div className="space-y-0.5">
              <span className="font-medium text-text-primary block text-sm">
                Run downstream dbt models {downstreamModels.length > 0 && <span className="text-xs text-emerald-600 font-semibold">(Recommended)</span>}
              </span>
              <span className="text-xs text-text-secondary block">
                {withDbt
                  ? "Standard production flow: Ingests raw data, then automatically compiles and builds all dependent transformation models."
                  : "Ingest Raw Only: Updates PostgreSQL raw table without triggering downstream dbt transformations (useful for debugging and raw backfills)."}
              </span>
            </div>
          </label>
        </div>

        {/* Section 4: Modal Actions */}
        <div className="flex items-center justify-between border-t border-border pt-4 mt-6">
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={isTriggering}
          >
            Cancel
          </Button>

          <Button
            variant="primary"
            onClick={handleConfirm}
            disabled={isTriggering}
            className="flex items-center gap-2"
          >
            <Play className={`h-4 w-4 fill-current ${isTriggering ? "animate-spin" : ""}`} />
            {isTriggering ? "Triggering..." : withDbt ? "Run Ingestion & Build" : "Ingest Raw Only"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export { SourceRunConfirmModal as SourceRunConfirmDialog };
export type { SourceRunConfirmModalProps as SourceRunConfirmDialogProps };
