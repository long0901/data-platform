"use client";

import React, { useState } from "react";
import { X, Eye, EyeOff, KeyRound, Cpu, ShieldCheck, Loader2 } from "lucide-react";
import { apiUpdateModelConfig, ModelConfigResponse } from "@/lib/api";

export interface ModelConfig extends ModelConfigResponse {}

interface ModelConfigDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (config: ModelConfig) => void;
  currentConfig?: ModelConfig | null;
}

const GROQ_MODELS = [
  {
    id: "qwen/qwen3.8-27b",
    name: "Qwen 3.8 27B",
    badge: "Recommended",
    desc: "Best for SQL modeling, dbt transformations, and data pipeline logic (1,000 req/day).",
  },
  {
    id: "openai/gpt-oss-120b",
    name: "GPT-OSS 120B",
    badge: "Deep Reasoning",
    desc: "120B parameter model for complex data warehouse architecture and root-cause analysis (1,000 req/day).",
  },
  {
    id: "openai/gpt-oss-20b",
    name: "GPT-OSS 20B",
    badge: "Ultra Fast",
    desc: "Lightweight and ultra-low latency for instant metadata queries (1,000 req/day).",
  },
  {
    id: "groq/compound",
    name: "Groq Compound",
    badge: "Agentic",
    desc: "Native compound AI system optimized for tool execution and multi-step reasoning (250 req/day).",
  },
  {
    id: "llama-3.3-70b-versatile",
    name: "Llama 3.3 70B Versatile",
    badge: "Standard",
    desc: "High-capability general reasoning model on Groq LPU.",
  },
  {
    id: "custom",
    name: "Custom Model ID...",
    badge: "Custom",
    desc: "Manually specify any other model ID supported by your Groq endpoint.",
  },
];

export function ModelConfigDialog({
  isOpen,
  onClose,
  onSuccess,
  currentConfig,
}: ModelConfigDialogProps) {
  const [apiKey, setApiKey] = useState("");
  const isCustomInitial =
    Boolean(currentConfig?.model) &&
    !GROQ_MODELS.some((m) => m.id === currentConfig?.model && m.id !== "custom");
  const [selectedModel, setSelectedModel] = useState(
    isCustomInitial ? "custom" : currentConfig?.model || "qwen/qwen3.8-27b"
  );
  const [customModelId, setCustomModelId] = useState(
    isCustomInitial ? currentConfig?.model || "" : ""
  );
  const [showKey, setShowKey] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const effectiveModel = selectedModel === "custom" ? customModelId.trim() : selectedModel;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim() && !currentConfig?.is_connected) {
      setError("Please enter your Groq API Key.");
      return;
    }
    if (selectedModel === "custom" && !customModelId.trim()) {
      setError("Please specify a custom model identifier.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const updatedConfig = await apiUpdateModelConfig({
        provider: "groq",
        api_key: apiKey.trim() ? apiKey.trim() : undefined,
        model: effectiveModel,
      });

      onSuccess(updatedConfig);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "An error occurred while validating connection";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-modal flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-surface shadow-2xl animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-md bg-bg border border-border text-text-primary">
              <Cpu size={15} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-text-primary">AI Model Configuration</h3>
              <p className="text-3xs text-text-secondary">Configure your LLM provider for DE Platform Assistant</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text-primary cursor-pointer transition-colors"
          >
            <X size={15} />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="rounded-lg border border-danger/30 bg-danger-light/30 p-2.5 text-2xs text-danger leading-relaxed">
              {error}
            </div>
          )}

          {/* Provider indicator */}
          <div>
            <span className="block text-2xs font-medium text-text-secondary mb-1">Provider</span>
            <div className="flex items-center justify-between rounded-lg border border-border bg-bg px-3 py-2 text-xs text-text-primary font-medium">
              <span>Groq Cloud (LPU Inference)</span>
              <span className="rounded bg-success-light px-1.5 py-0.5 text-3xs font-semibold text-success border border-success-border">
                Ultra-Fast
              </span>
            </div>
          </div>

          {/* Model selection */}
          <div>
            <label htmlFor="groq-model" className="block text-2xs font-medium text-text-secondary mb-1">Model</label>
            <select
              id="groq-model"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-none cursor-pointer"
            >
              {GROQ_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.badge})
                </option>
              ))}
            </select>
            <p className="mt-1 text-3xs text-text-muted">
              {GROQ_MODELS.find((m) => m.id === selectedModel)?.desc}
            </p>
          </div>

          {/* Custom Model Input if Custom selected */}
          {selectedModel === "custom" && (
            <div>
              <label htmlFor="custom-model-id" className="block text-2xs font-medium text-text-secondary mb-1">Custom Model Identifier</label>
              <input
                id="custom-model-id"
                type="text"
                value={customModelId}
                onChange={(e) => setCustomModelId(e.target.value)}
                placeholder="e.g. qwen/qwen3.6-27b"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs font-mono text-text-primary placeholder:text-text-muted focus:border-primary focus:outline-none"
              />
            </div>
          )}

          {/* API Key */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="groq-api-key" className="text-2xs font-medium text-text-secondary">Groq API Key</label>
              {currentConfig?.is_connected && currentConfig.key_masked && (
                <span className="text-3xs font-mono text-text-muted">
                  Current: {currentConfig.key_masked}
                </span>
              )}
            </div>
            <div className="relative">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-text-muted">
                <KeyRound size={14} />
              </div>
              <input
                id="groq-api-key"
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={currentConfig?.is_connected ? "Leave blank to keep current key" : "gsk_••••••••••••••••"}
                className="w-full rounded-lg border border-border bg-surface py-2 pl-9 pr-9 text-xs font-mono text-text-primary placeholder:text-text-muted focus:border-primary focus:outline-none"
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-text-muted hover:text-text-primary cursor-pointer"
              >
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
            <p className="mt-1 text-3xs text-text-muted">
              Get a free API key at <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">console.groq.com</a>.
            </p>
          </div>

          {/* Security badge note */}
          <div className="flex items-start gap-2 rounded-lg border border-border bg-bg p-2.5 text-3xs text-text-secondary leading-relaxed">
            <ShieldCheck size={14} className="text-success shrink-0 mt-0.5" />
            <span>
              <strong>Zero-Secret Client:</strong> API keys are validated and stored securely in the server workspace. Keys are never saved in browser storage (localStorage or cookies).
            </span>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-medium text-white hover:bg-primary/90 disabled:opacity-50 cursor-pointer shadow-2xs transition-colors"
            >
              {loading ? (
                <>
                  <Loader2 size={13} className="animate-spin" />
                  Testing connection...
                </>
              ) : (
                "Test & Connect"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
