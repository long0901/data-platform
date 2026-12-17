"use client";

import React, { useState } from "react";
import { AlertCircle, ChevronDown, ChevronUp, RefreshCw, Terminal } from "lucide-react";
import type { AIPlatformResponse } from "@/lib/api";
import { diagnoseIngestionFailure } from "@/features/ingestion/api/aiGatewayApi";

interface LogDiagnosticianBoxProps {
  logSnippet: string;
  entityId: string;
  className?: string;
}

export function LogDiagnosticianBox({
  logSnippet,
  entityId,
  className = "",
}: LogDiagnosticianBoxProps) {
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<AIPlatformResponse | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const runDiagnosis = async () => {
    if (!logSnippet || logSnippet.trim().length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await diagnoseIngestionFailure(entityId, logSnippet);
      setResponse(res);
      setExpanded(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to analyze execution logs");
    } finally {
      setLoading(false);
    }
  };

  if (!logSnippet || logSnippet.trim().length === 0) {
    return null;
  }

  return (
    <div className={`rounded-lg border border-amber-200 bg-amber-50/40 p-3 text-xs shadow-2xs ${className}`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-md bg-amber-100 text-amber-700 border border-amber-300">
            <Terminal size={15} />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h4 className="font-semibold text-text-primary text-xs">
                Log Diagnostician
              </h4>
              <span className="rounded bg-surface px-1.5 py-0.5 text-3xs font-medium text-text-secondary border border-border">
                Ingestion Diagnostic
              </span>
            </div>
            <p className="text-2xs text-text-secondary">
              Diagnose pipeline execution failures via AI Gateway with safety redaction
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!response && (
            <button
              type="button"
              onClick={runDiagnosis}
              disabled={loading}
              className="flex items-center gap-1.5 rounded-md bg-surface hover:bg-surface-hover px-2.5 py-1 text-xs font-medium text-text-primary border border-border transition-colors disabled:opacity-50 cursor-pointer shadow-2xs"
            >
              <RefreshCw size={12} className={loading ? "animate-spin text-primary" : "text-text-secondary"} />
              {loading ? "Diagnosing..." : "Diagnose failure"}
            </button>
          )}

          {response && (
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              className="text-text-secondary hover:text-text-primary p-1 rounded transition-colors cursor-pointer"
              title={expanded ? "Collapse" : "Expand"}
              aria-label={expanded ? "Collapse diagnosis" : "Expand diagnosis"}
            >
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-2 text-2xs text-danger flex items-center gap-1">
          <AlertCircle size={13} />
          <span>{error}</span>
        </div>
      )}

      {response && expanded && (
        <div className="mt-2.5 space-y-2.5 border-t border-amber-200/60 pt-2.5">
          <div className="rounded-md bg-surface p-2.5 border border-border text-xs text-text-primary whitespace-pre-wrap leading-relaxed shadow-2xs">
            {response.answer}
          </div>

          <div className="rounded-md border border-border bg-bg/60 p-2.5 text-2xs text-text-secondary space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-success">Metadata-Only · Credentials Redacted</span>
              <span>
                Confidence: <strong className="text-text-primary">{Math.round(response.explanation.confidence * 100)}%</strong>
              </span>
            </div>

            {response.explanation.evidence.length > 0 && (
              <div>
                <span className="font-medium text-text-primary">Evidence</span>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {response.explanation.evidence.map((item, index) => (
                    <li key={`${item.reference}-${index}`}>
                      <code className="font-mono text-primary">{item.reference}</code>: {item.fact}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {response.explanation.assumptions.length > 0 && (
              <div>
                <span className="font-medium text-text-primary">Assumptions</span>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {response.explanation.assumptions.map((assumption, index) => (
                    <li key={index}>{assumption}</li>
                  ))}
                </ul>
              </div>
            )}

            {response.explanation.limitations.length > 0 && (
              <div>
                <span className="font-medium text-text-primary">Limitations</span>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {response.explanation.limitations.map((limitation, index) => (
                    <li key={index}>{limitation}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
