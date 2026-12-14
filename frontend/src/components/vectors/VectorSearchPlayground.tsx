"use client";

import { useState } from "react";
import { Search, Sparkles, Activity, ChevronDown, ChevronUp, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { VectorSearchResultItem } from "@/lib/api";
import { PgVectorRelation } from "@/lib/pgApi";

const SAMPLE_PROMPTS = [
  "Daily sales and revenue metrics by legal entity",
  "Customer master profile and contact information",
  "Landing raw ingestion sources for orders",
  "Entity dimensions and multi-tenant access control",
];

export function VectorSearchPlayground({
  activeRelation,
  searchPrompt,
  onSearchPromptChange,
  distanceMetric,
  onDistanceMetricChange,
  topK,
  onTopKChange,
  isSearching,
  onSearch,
  searchResults,
  searchMeta,
}: {
  activeRelation: PgVectorRelation | null;
  searchPrompt: string;
  onSearchPromptChange: (val: string) => void;
  distanceMetric: "cosine" | "l2" | "inner_product";
  onDistanceMetricChange: (val: "cosine" | "l2" | "inner_product") => void;
  topK: number;
  onTopKChange: (val: number) => void;
  isSearching: boolean;
  onSearch: () => void;
  searchResults: VectorSearchResultItem[] | null;
  searchMeta: {
    executionTimeMs: number;
    dimensions: number;
    metric: string;
    model: string;
    index_accelerated?: boolean;
    index_warning?: string | null;
  } | null;
  contentColumns?: string[];
}) {
  const [expandedRowIndex, setExpandedRowIndex] = useState<number | null>(null);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && searchPrompt.trim() && !isSearching) {
      e.preventDefault();
      onSearch();
    }
  };

  return (
    <div className="space-y-6">
      {/* Upper: Search Input & Controls Bar */}
      <div className="rounded-xl border border-border bg-bg-app/40 p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-text-primary">
              Semantic Vector Query Playground
            </h3>
          </div>
          <span className="text-3xs text-text-tertiary font-mono">
            Powered by pgvector HNSW
          </span>
        </div>

        {/* Input Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
            <input
              type="text"
              value={searchPrompt}
              onChange={(e) => onSearchPromptChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type a natural language query to retrieve matching vector embeddings..."
              className="w-full rounded-lg border border-border bg-bg-app pl-10 pr-4 py-2.5 text-xs text-text-primary placeholder:text-text-tertiary focus:border-primary focus:outline-none transition-colors"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Metric Select */}
            <select
              value={distanceMetric}
              onChange={(e) => onDistanceMetricChange(e.target.value as any)}
              className="rounded-lg border border-border bg-surface px-2.5 py-2.5 text-xs font-medium text-text-primary focus:border-primary focus:outline-none transition-colors h-10"
            >
              <option value="cosine">Cosine (&lt;=&gt;)</option>
              <option value="l2">Euclidean L2 (&lt;-&gt;)</option>
              <option value="inner_product">Inner Product (&lt;#&gt;)</option>
            </select>

            {/* Top-K Select */}
            <select
              value={topK}
              onChange={(e) => onTopKChange(Number(e.target.value))}
              className="rounded-lg border border-border bg-surface px-2.5 py-2.5 text-xs font-medium text-text-primary focus:border-primary focus:outline-none transition-colors h-10"
            >
              <option value={3}>Top 3</option>
              <option value={5}>Top 5</option>
              <option value={10}>Top 10</option>
              <option value={20}>Top 20</option>
            </select>

            <Button
              variant="primary"
              onClick={onSearch}
              disabled={isSearching || !searchPrompt.trim()}
              className="gap-2 text-xs px-4 h-10 shrink-0 font-medium"
            >
              <Sparkles size={13} className={isSearching ? "animate-spin" : ""} />
              <span>{isSearching ? "Searching..." : "Search"}</span>
            </Button>
          </div>
        </div>

        {/* Quick Sample Prompts */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-3xs text-text-tertiary mr-1">Quick prompts:</span>
          {SAMPLE_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => {
                onSearchPromptChange(prompt);
              }}
              className="rounded-md border border-border/80 bg-surface-hover/60 px-2 py-1 text-3xs text-text-secondary hover:border-primary-border hover:text-primary transition-colors text-left"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Lower: Search Results View */}
      {isSearching ? (
        <div className="p-8 text-center space-y-3">
          <div className="inline-flex size-10 items-center justify-center rounded-full bg-primary-light text-primary animate-spin">
            <Sparkles size={18} />
          </div>
          <p className="text-xs text-text-secondary">Generating query embedding and querying pgvector index...</p>
        </div>
      ) : searchResults && searchResults.length > 0 ? (
        <div className="space-y-4">
          {/* Metadata bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 text-3xs font-mono text-text-tertiary">
            <div className="flex items-center gap-3">
              <span className="text-text-secondary font-medium">
                Retrieved {searchResults.length} matching rows
              </span>
              {searchMeta && (
                <>
                  <span>•</span>
                  <span>Latency: {searchMeta.executionTimeMs}ms</span>
                  <span>•</span>
                  <span>Model: {searchMeta.model}</span>
                  {searchMeta.index_accelerated !== undefined && (
                    <>
                      <span>•</span>
                      {searchMeta.index_accelerated ? (
                        <span className="inline-flex items-center gap-1 rounded bg-success/15 px-1.5 py-0.5 text-3xs font-medium text-success">
                          <CheckCircle2 size={10} /> HNSW Accelerated
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 rounded bg-warning/15 px-1.5 py-0.5 text-3xs font-medium text-warning"
                          title={searchMeta.index_warning || "Exact sequential scan used"}
                        >
                          <AlertCircle size={10} /> Exact Scan
                        </span>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
            <span className="text-text-tertiary">Sorted by highest similarity score</span>
          </div>

          {/* Results List */}
          <div className="space-y-3">
            {searchResults.map((item, idx) => {
              const isExpanded = expandedRowIndex === idx;
              const similarityScore =
                item.score !== null && item.score !== undefined
                  ? (item.score * 100).toFixed(1)
                  : ((1 - (item.distance ?? 0)) * 100).toFixed(1);

              const otherFields = Object.entries(item.metadata || {}).filter(
                ([k]) => !k.toLowerCase().includes("embedding") && !k.toLowerCase().includes("vector")
              );

              return (
                <div
                  key={idx}
                  className="rounded-lg border border-border bg-bg-app/40 p-4 transition-all hover:border-border-hover space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-6 items-center justify-center rounded-full bg-surface border border-border text-3xs font-bold text-text-primary font-mono">
                        #{idx + 1}
                      </span>
                      <span className="font-mono text-xs font-semibold text-text-primary">
                        ID: {item.record_id}
                      </span>
                      <span className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-3xs text-text-secondary">
                        {activeRelation?.relation_name}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-0.5 font-mono text-2xs font-semibold text-text-primary">
                        <Activity size={10} className="text-primary" />
                        <span>{similarityScore}% Match</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedRowIndex(isExpanded ? null : idx)}
                        className="rounded p-1 text-text-tertiary hover:text-text-primary transition-colors cursor-pointer"
                        title={isExpanded ? "Collapse details" : "Expand details"}
                      >
                        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </button>
                    </div>
                  </div>

                  {/* Main Content Snippet */}
                  {item.content && (
                    <div className="rounded-md bg-surface p-3 border border-border/60 text-xs text-text-primary leading-relaxed font-sans">
                      {item.content}
                    </div>
                  )}

                  {/* Key Fields Grid */}
                  {otherFields.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {otherFields.slice(0, isExpanded ? otherFields.length : 4).map(([k, v]) => (
                        <div
                          key={k}
                          className="flex items-center gap-1.5 rounded border border-border/60 bg-surface px-2 py-1 text-3xs font-mono"
                        >
                          <span className="text-text-tertiary">{k}:</span>
                          <span className="font-medium text-text-primary truncate max-w-cell-id">
                            {String(v ?? "NULL")}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Expanded Metadata Attributes */}
                  {isExpanded && (
                    <div className="pt-2 border-t border-border/60 space-y-1.5">
                      <span className="text-3xs font-mono uppercase tracking-wider text-text-tertiary block">
                        Raw Record Attributes
                      </span>
                      <pre className="max-h-40 overflow-x-auto rounded bg-surface p-2 font-mono text-3xs text-text-secondary border border-border/60">
                        {JSON.stringify(item.metadata, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : searchResults && searchResults.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-12 px-6 text-center space-y-2">
          <p className="text-xs font-semibold text-text-primary">No matching vectors found.</p>
          <p className="text-3xs text-text-tertiary">
            Try adjusting your query phrasing or selecting a different distance metric.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border py-16 px-6 text-center space-y-3">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary-light text-primary">
            <Search size={20} />
          </div>
          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-text-primary">Semantic Similarity Search</h4>
            <p className="text-xs text-text-secondary max-w-md mx-auto">
              Type a natural language query above to retrieve matching embeddings from <code className="font-mono text-text-primary font-semibold">{activeRelation?.relation_schema}.{activeRelation?.relation_name}</code>.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
