"use client";

import React, { useState } from "react";
import { Code2, Plus, Check } from "lucide-react";

interface DbtJinjaToolbarProps {
  models: string[];
  sources: string[];
  onInsertSnippet?: (snippet: string) => void;
}

export const DbtJinjaToolbar: React.FC<DbtJinjaToolbarProps> = ({
  models,
  sources,
  onInsertSnippet,
}) => {
  const [copied, setCopied] = useState<string | null>(null);

  const handleSnippetClick = (snippet: string) => {
    if (onInsertSnippet) {
      onInsertSnippet(snippet);
    } else {
      navigator.clipboard.writeText(snippet);
      setCopied(snippet);
      setTimeout(() => setCopied(null), 2000);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-bg/80 px-3 py-1.5 text-xs backdrop-blur-sm">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 text-2xs font-semibold text-text-secondary pr-2 border-r border-border">
          <Code2 className="size-3.5 text-primary" />
          <span>Jinja Helpers</span>
        </div>

        {/* source helper */}
        <div className="flex items-center gap-1">
          <select
            className="h-6 rounded border border-border bg-surface px-2 text-2xs text-text-primary font-mono outline-none hover:border-primary transition-colors cursor-pointer"
            onChange={(e) => {
              if (e.target.value) {
                handleSnippetClick(`{{ source('raw', '${e.target.value}') }}`);
                e.target.value = "";
              }
            }}
            defaultValue=""
          >
            <option value="" disabled>+ source(&apos;raw&apos;, ...)</option>
            {sources.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        {/* ref helper */}
        <div className="flex items-center gap-1">
          <select
            className="h-6 rounded border border-border bg-surface px-2 text-2xs text-text-primary font-mono outline-none hover:border-primary transition-colors cursor-pointer"
            onChange={(e) => {
              if (e.target.value) {
                handleSnippetClick(`{{ ref('${e.target.value}') }}`);
                e.target.value = "";
              }
            }}
            defaultValue=""
          >
            <option value="" disabled>+ ref(...)</option>
            {models.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>

        {/* is_incremental snippet */}
        <button
          type="button"
          onClick={() =>
            handleSnippetClick(
              "{% if is_incremental() %}\n  WHERE updated_at > (SELECT MAX(updated_at) FROM {{ this }})\n{% endif %}"
            )
          }
          className="flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 font-mono text-2xs text-text-secondary hover:text-primary hover:border-primary transition-colors cursor-pointer shadow-xs"
          title="Copy is_incremental() block to clipboard"
        >
          <Plus className="size-3 text-primary" />
          <span>is_incremental()</span>
        </button>

        {/* PII Masking helper */}
        <div className="flex items-center gap-1">
          <select
            className="h-6 rounded border border-primary/40 bg-primary/5 px-2 text-2xs text-primary font-medium outline-none hover:border-primary transition-colors cursor-pointer"
            onChange={(e) => {
              if (e.target.value) {
                handleSnippetClick(e.target.value);
                e.target.value = "";
              }
            }}
            defaultValue=""
          >
            <option value="" disabled>🛡️ Mask PII Column...</option>
            <option value="{{ mask_email('email') }} AS email">Email (mask_email)</option>
            <option value="{{ mask_phone('phone') }} AS phone">Phone (mask_phone)</option>
            <option value="{{ mask_national_id('national_id') }} AS national_id">National ID / CCCD (mask_national_id)</option>
            <option value="{{ mask_credit_card('card_number') }} AS card_number">Credit Card (mask_credit_card)</option>
            <option value="{{ mask_hash('customer_id') }} AS customer_id">MD5 Hash / Anonymize (mask_hash)</option>
          </select>
        </div>

        {/* config block */}
        <button
          type="button"
          onClick={() =>
            handleSnippetClick(
              "{{ config(\n  materialized = 'incremental',\n  unique_key = 'id'\n) }}"
            )
          }
          className="flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 font-mono text-2xs text-text-secondary hover:text-primary hover:border-primary transition-colors cursor-pointer shadow-xs"
          title="Copy config() block to clipboard"
        >
          <Plus className="size-3 text-primary" />
          <span>config()</span>
        </button>
      </div>

      {copied && (
        <div className="flex items-center gap-1 text-2xs font-medium text-success animate-in fade-in">
          <Check className="size-3" />
          <span>Copied!</span>
        </div>
      )}
    </div>
  );
};
