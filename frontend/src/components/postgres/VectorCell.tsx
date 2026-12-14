"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Sparkles, Copy, Check, ExternalLink, X, Info } from "lucide-react";
import { Button } from "@/components/ui/Button";

export interface VectorSummaryData {
  columnName: string;
  tableName?: string;
  dimensions: number;
  sampleElements: number[];
  l2Norm: number;
  minVal: number;
  maxVal: number;
  rawString: string;
}

export function parseVectorString(val: string, colName = "embedding"): VectorSummaryData | null {
  if (!val || typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return null;

  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return null;

  const parts = inner.split(",");
  if (parts.length < 4 && !colName.toLowerCase().includes("vector") && !colName.toLowerCase().includes("embedding")) {
    return null;
  }

  const nums = parts.map((p) => Number(p.trim())).filter((n) => !isNaN(n));
  if (nums.length === 0) return null;

  const dim = nums.length;
  const norm = Math.sqrt(nums.reduce((acc, x) => acc + x * x, 0));
  const minVal = Math.min(...nums);
  const maxVal = Math.max(...nums);

  return {
    columnName: colName,
    dimensions: dim,
    sampleElements: nums.slice(0, 16),
    l2Norm: Math.round(norm * 10000) / 10000,
    minVal: Math.round(minVal * 10000) / 10000,
    maxVal: Math.round(maxVal * 10000) / 10000,
    rawString: trimmed,
  };
}

export function VectorInspectModal({
  isOpen,
  onClose,
  data,
}: {
  isOpen: boolean;
  onClose: () => void;
  data: VectorSummaryData | null;
}) {
  const [copied, setCopied] = useState(false);

  if (!isOpen || !data) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(data.rawString);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="flex w-full max-w-xl flex-col rounded-xl border border-border bg-surface shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-border bg-surface-hover/50 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex size-7 items-center justify-center rounded-md bg-primary-light text-primary">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-text-primary">
                Inspect Vector Column
              </h3>
              <p className="text-2xs text-text-secondary font-mono">
                {data.tableName ? `${data.tableName}.${data.columnName}` : data.columnName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-text-secondary hover:bg-surface-hover hover:text-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="space-y-4 p-5 text-xs text-text-primary">
          {/* Key Metrics Row */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg border border-border bg-bg-app p-3">
              <span className="text-3xs font-medium uppercase tracking-wider text-text-secondary">
                Dimensions
              </span>
              <div className="mt-1 font-mono text-base font-bold text-primary">
                {data.dimensions}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-bg-app p-3">
              <span className="text-3xs font-medium uppercase tracking-wider text-text-secondary">
                L2 Norm
              </span>
              <div className="mt-1 font-mono text-base font-bold text-text-primary">
                {data.l2Norm}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-bg-app p-3">
              <span className="text-3xs font-medium uppercase tracking-wider text-text-secondary">
                Value Range
              </span>
              <div className="mt-1 font-mono text-xs font-semibold text-text-secondary">
                [{data.minVal} .. {data.maxVal}]
              </div>
            </div>
          </div>

          {/* Sample Components */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-2xs font-semibold uppercase tracking-wider text-text-secondary">
                First {data.sampleElements.length} Vector Elements (Head Preview)
              </span>
              <span className="text-3xs text-text-muted">
                Showing sample floats out of {data.dimensions}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 max-h-44 overflow-y-auto rounded-lg border border-border bg-bg-app p-2.5 font-mono text-3xs">
              {data.sampleElements.map((el, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded bg-surface px-2 py-1 border border-border/50 text-text-primary"
                >
                  <span className="text-text-muted">[{idx}]</span>
                  <span className="font-semibold">{el.toFixed(4)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Integration notice */}
          <div className="flex items-center gap-2.5 rounded-lg border border-primary-border/40 bg-primary-light/40 px-3.5 py-2.5 text-2xs text-text-secondary">
            <Info className="h-4 w-4 shrink-0 text-primary" />
            <span>
              Inspect this value in Postgres Studio, or choose its relation in <strong>Vector Search</strong> for similarity retrieval.
            </span>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between border-t border-border bg-surface-hover/30 px-5 py-3">
          <Link
            href="/vectors"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
          >
            <span>Open in Vector Search</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleCopy}
              className="gap-1 text-xs"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Copied Array" : "Copy Vector"}</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={onClose} className="text-xs">
              Close
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function VectorCell({
  value,
  columnName,
  tableName,
}: {
  value: string;
  columnName: string;
  tableName?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const data = parseVectorString(value, columnName);

  if (!data) {
    return <span className="font-mono text-text-primary">{value}</span>;
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-md border border-primary-border bg-primary-light px-2 py-0.5 font-mono text-3xs font-semibold text-primary shadow-2xs">
          <Sparkles className="h-2.5 w-2.5" />
          <span>[vector: {data.dimensions} dims]</span>
        </span>
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="rounded px-1.5 py-0.5 text-3xs font-medium text-text-secondary hover:bg-surface-hover hover:text-primary transition-colors border border-border"
          title="Inspect vector dimensions and values"
        >
          Inspect
        </button>
      </div>

      <VectorInspectModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        data={{ ...data, tableName }}
      />
    </>
  );
}
