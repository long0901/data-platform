"use client";

import React, { useEffect, useMemo, useState } from "react";
import { X, Sparkles, Plus, Layers, FileCode, Database, Zap, FileSpreadsheet } from "lucide-react";
import type { CreateResourcePrefill } from "../lib/workspaceCopilotEvents";

export interface CreateResourceDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (filePath: string, content: string) => Promise<void> | void;
  prefill?: CreateResourcePrefill | null;
}

type ResourceKind = "pipeline" | "model" | "source" | "seed";
type ModelLayer = "staging" | "dwh" | "mart";

function getDefaultTemplate(kind: ResourceKind, name: string, layer: ModelLayer): string {
  const safeName = name.trim() || "sample";
  switch (kind) {
    case "pipeline":
      return `version: "1"
kind: dag
metadata:
  name: ${safeName}
spec:
  schedule: "0 2 * * *"
  catchup: false
  dlt_sources: []
  dbt_models: []
`;
    case "model":
      return `kind: dbt_model
version: 1

metadata:
  name: ${safeName}

spec:
  layer: ${layer}
  materialized: table
  sql: |
    select
      id,
      created_at,
      status
    from {{ source('raw', 'source_table') }}
`;
    case "source":
      return `kind: dlt_source
version: 1

metadata:
  name: ${safeName}

spec:
  source_type: csv
  table: ${safeName}
  write_disposition: replace
  primary_key: id
`;
    case "seed":
      return `id,code,name,description
1,SAMPLE_01,Sample Item,Standard configuration item
`;
  }
}

function calculateFilePath(kind: ResourceKind, name: string, layer: ModelLayer): string {
  let cleanName = name.trim().replace(/[^a-zA-Z0-9_]/g, "");
  if (!cleanName) cleanName = "sample";

  switch (kind) {
    case "pipeline":
      return `pipelines/${cleanName}.yaml`;
    case "model":
      if (layer === "staging" && !cleanName.startsWith("stg_")) {
        cleanName = `stg_${cleanName}`;
      }
      return `transformation/${layer}/${cleanName}.yaml`;
    case "source":
      return `ingestion/${cleanName}.yaml`;
    case "seed":
      return `data/${cleanName}.csv`;
  }
}

export function CreateResourceDialog({
  isOpen,
  onClose,
  onSubmit,
  prefill,
}: CreateResourceDialogProps) {
  const [kind, setKind] = useState<ResourceKind>("pipeline");
  const [layer, setLayer] = useState<ModelLayer>("staging");
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Adjust state during render when prefill changes or dialog opens (avoids useEffect cascading re-renders)
  const [prevProps, setPrevProps] = useState({ isOpen, prefill });
  if (prevProps.isOpen !== isOpen || prevProps.prefill !== prefill) {
    setPrevProps({ isOpen, prefill });
    if (isOpen) {
      if (prefill) {
        setKind(prefill.kind || "pipeline");
        setLayer(prefill.layer || "staging");
        setName(prefill.name || "");
        if (prefill.content) {
          setContent(prefill.content);
        } else {
          setContent(getDefaultTemplate(prefill.kind || "pipeline", prefill.name || "", prefill.layer || "staging"));
        }
      } else {
        setKind("pipeline");
        setLayer("staging");
        setName("");
        setContent(getDefaultTemplate("pipeline", "", "staging"));
      }
    }
  }

  const filePath = useMemo(() => {
    if (prefill?.path && prefill.name === name) return prefill.path;
    return calculateFilePath(kind, name, layer);
  }, [kind, name, layer, prefill]);

  const handleKindChange = (newKind: ResourceKind) => {
    setKind(newKind);
    setContent(getDefaultTemplate(newKind, name, layer));
  };

  const handleLayerChange = (newLayer: ModelLayer) => {
    setLayer(newLayer);
    if (kind === "model") {
      setContent(getDefaultTemplate("model", name, newLayer));
    }
  };

  const handleNameChange = (val: string) => {
    setName(val);
    setContent(getDefaultTemplate(kind, val, layer));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setIsSubmitting(true);
    try {
      await onSubmit(filePath, content);
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id="create-resource-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-xl rounded-xl border border-border bg-surface p-5 shadow-xl space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Plus size={18} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-text-primary">
                Create New Resource (Declarative Bundle)
              </h2>
              <p className="text-2xs text-text-secondary">
                Define standard Declarative configuration file and load directly into Monaco Editor
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-text-muted hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
            aria-label="Close dialog"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Resource Kind Selector */}
          <div>
            <span className="block text-2xs font-semibold uppercase tracking-wider text-text-secondary mb-1.5">
              Resource Type
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                id="btn-kind-pipeline"
                onClick={() => handleKindChange("pipeline")}
                className={`flex flex-col items-center gap-1.5 p-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                  kind === "pipeline"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-2xs"
                    : "border-border bg-bg-app text-text-secondary hover:border-text-muted"
                }`}
              >
                <Zap size={16} />
                <span>Pipeline DAG</span>
              </button>
              <button
                type="button"
                id="btn-kind-model"
                onClick={() => handleKindChange("model")}
                className={`flex flex-col items-center gap-1.5 p-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                  kind === "model"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-2xs"
                    : "border-border bg-bg-app text-text-secondary hover:border-text-muted"
                }`}
              >
                <FileCode size={16} />
                <span>dbt Model</span>
              </button>
              <button
                type="button"
                id="btn-kind-source"
                onClick={() => handleKindChange("source")}
                className={`flex flex-col items-center gap-1.5 p-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                  kind === "source"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-2xs"
                    : "border-border bg-bg-app text-text-secondary hover:border-text-muted"
                }`}
              >
                <Database size={16} />
                <span>dlt Source</span>
              </button>
              <button
                type="button"
                id="btn-kind-seed"
                onClick={() => handleKindChange("seed")}
                className={`flex flex-col items-center gap-1.5 p-2.5 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                  kind === "seed"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-2xs"
                    : "border-border bg-bg-app text-text-secondary hover:border-text-muted"
                }`}
              >
                <FileSpreadsheet size={16} />
                <span>Seed CSV</span>
              </button>
            </div>
          </div>

          {/* Model Layer (Only for dbt models) */}
          {kind === "model" && (
            <div>
              <span className="block text-2xs font-semibold uppercase tracking-wider text-text-secondary mb-1">
                Architecture Layer
              </span>
              <div className="flex gap-2">
                {(["staging", "dwh", "mart"] as ModelLayer[]).map((l) => (
                  <button
                    key={l}
                    type="button"
                    id={`btn-layer-${l}`}
                    onClick={() => handleLayerChange(l)}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-all cursor-pointer capitalize ${
                      layer === l
                        ? "bg-primary text-white shadow-2xs"
                        : "bg-bg border border-border text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Resource Name Input */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="input-resource-name" className="text-2xs font-semibold uppercase tracking-wider text-text-secondary">
                Resource Identifier
              </label>
              <span className="text-3xs font-mono text-text-muted">
                Path: <strong className="text-primary">{filePath}</strong>
              </span>
            </div>
            <input
              id="input-resource-name"
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder={kind === "model" ? "orders (e.g. stg_orders)" : (kind === "pipeline" ? "daily_orders_sync" : "raw_customers")}
              required
              className="w-full rounded-md border border-border bg-bg-app px-3 py-2 text-xs text-text-primary placeholder:text-text-disabled focus:border-primary focus:bg-surface focus:outline-none font-mono"
            />
          </div>

          {/* Template Code Preview */}
          <div>
            <label htmlFor="input-template-content" className="block text-2xs font-semibold uppercase tracking-wider text-text-secondary mb-1">
              Scaffolding Template
            </label>
            <textarea
              id="input-template-content"
              rows={6}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full rounded-md border border-border bg-bg-app p-2.5 font-mono text-2xs text-text-primary focus:border-primary focus:bg-surface focus:outline-none"
            />
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <button
              type="button"
              id="btn-cancel-create-resource"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-md border border-border px-3.5 py-1.5 text-xs font-medium text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              id="btn-submit-create-resource"
              disabled={isSubmitting || !name.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-primary/90 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus size={14} />
              <span>{isSubmitting ? "Creating..." : "Create & Load into Editor"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
