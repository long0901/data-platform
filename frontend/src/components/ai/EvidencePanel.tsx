"use client";

import React, { useState } from "react";
import { ShieldCheck, ChevronDown, ChevronUp, FileText, AlertTriangle } from "lucide-react";
import { ExplanationContract, DataAccessSummary } from "@/lib/api";

interface EvidencePanelProps {
  explanation: ExplanationContract;
  dataAccess: DataAccessSummary;
  status?: string;
  provider?: string;
  className?: string;
}

export function EvidencePanel({
  explanation,
  dataAccess,
  status = "success",
  provider,
  className = "",
}: EvidencePanelProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className={`mt-2 rounded-lg border border-border bg-bg/60 p-2.5 text-2xs ${className}`}>
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded bg-success-light px-2 py-0.5 text-3xs font-medium text-success border border-success-border">
            <ShieldCheck size={12} />
            <span>Metadata-Only</span>
          </span>

          {dataAccess.redactions_applied && (
            <span className="rounded bg-surface px-1.5 py-0.5 text-3xs text-text-muted border border-border">
              Credentials Redacted
            </span>
          )}

          {status === "degraded" && (
            <span className="inline-flex items-center gap-1 rounded bg-warning-light px-1.5 py-0.5 text-3xs font-medium text-warning-dark border border-warning-border">
              <AlertTriangle size={11} />
              <span>Degraded Mode</span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1 text-3xs text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
        >
          <span>{open ? "Hide Evidence" : "View Evidence"}</span>
          {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>
      </div>

      {/* Expandable Evidence Details */}
      {open && (
        <div className="mt-2 space-y-2 border-t border-border pt-2 text-2xs">
          {/* Summary & Confidence */}
          <div className="flex items-center justify-between text-text-muted">
            <span>
              Confidence: <strong className="text-text-primary">{Math.round((explanation.confidence || 0.9) * 100)}%</strong>
            </span>
            {provider && (
              <span>
                Provider: <code className="font-mono text-primary">{provider}</code>
              </span>
            )}
          </div>

          {/* Evidence List */}
          {explanation.evidence && explanation.evidence.length > 0 && (
            <div className="space-y-1">
              <span className="font-medium text-text-secondary block">Evidence & Context Referenced:</span>
              <ul className="space-y-1 pl-1">
                {explanation.evidence.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-1.5 text-text-secondary">
                    <FileText size={12} className="text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-text-primary font-mono">[{item.reference}]</strong>: {item.fact}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Limitations */}
          {explanation.limitations && explanation.limitations.length > 0 && (
            <div className="space-y-0.5">
              <span className="font-medium text-text-secondary block">Access Limitations:</span>
              <ul className="list-disc pl-4 space-y-0.5 text-text-muted">
                {explanation.limitations.map((lim, idx) => (
                  <li key={idx}>{lim}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
