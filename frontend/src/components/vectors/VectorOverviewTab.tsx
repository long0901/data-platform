"use client";

import { CheckCircle2, AlertCircle, RefreshCw, Sparkles, Layers, Sliders, Database, Key } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { VectorProfile } from "@/lib/api";
import { PgVectorRelation } from "@/lib/pgApi";

export function VectorOverviewTab({
  activeRelation,
  matchingProfile,
  profileStatus,
  isSyncing,
  onSync,
  onOpenWizard,
}: {
  activeRelation: PgVectorRelation | null;
  matchingProfile: VectorProfile | undefined;
  profileStatus: any;
  isSyncing: boolean;
  onSync: () => void;
  onOpenWizard: () => void;
}) {
  const coveragePct = profileStatus?.coverage_pct ?? 0;
  const embeddedRows = profileStatus?.embedded_rows ?? 0;
  const totalRows = profileStatus?.total_rows ?? 0;

  return (
    <div className="space-y-6">
      {/* 1. Embedding Coverage & Sync Status Banner */}
      <div className="rounded-xl border border-border bg-bg-app/40 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-lg bg-surface border border-border text-primary shadow-2xs">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-semibold text-text-primary uppercase tracking-wider">
                  Vector Embedding Coverage
                </h3>
                {matchingProfile ? (
                  <span className="inline-flex items-center gap-1 rounded bg-success/15 px-2 py-0.5 font-mono text-3xs font-medium text-success">
                    <CheckCircle2 size={10} /> Synchronized
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded bg-warning/15 px-2 py-0.5 font-mono text-3xs font-medium text-warning">
                    <AlertCircle size={10} /> Profile Not Configured
                  </span>
                )}
              </div>
              <p className="text-2xs text-text-secondary mt-0.5">
                Tracks synchronized vector embeddings in PostgreSQL against total relation rows.
              </p>
            </div>
          </div>

          {!matchingProfile && (
            <Button
              variant="primary"
              size="sm"
              onClick={onOpenWizard}
              className="gap-1.5 text-xs h-8"
            >
              <Sliders size={12} />
              <span>Enable Auto-Sync</span>
            </Button>
          )}
        </div>

        {/* Coverage Progress Bar */}
        <div className="space-y-2 pt-1">
          <div className="flex justify-between text-xs font-mono">
            <span className="text-text-secondary font-medium">
              {embeddedRows.toLocaleString()} of {totalRows.toLocaleString()} rows embedded
            </span>
            <span className="font-semibold text-text-primary">{coveragePct}%</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface border border-border/80">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                coveragePct >= 100 ? "bg-success" : coveragePct > 0 ? "bg-primary" : "bg-text-tertiary"
              }`}
              style={{ width: `${Math.min(100, Math.max(0, coveragePct))}%` }}
            />
          </div>
        </div>
      </div>

      {/* 2. Technical Specifications (2 Columns) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Model Architecture */}
        <div className="rounded-xl border border-border bg-bg-app/40 p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-text-primary uppercase tracking-wider">
            <Layers className="h-3.5 w-3.5 text-primary" />
            <span>Model &amp; Embedding Architecture</span>
          </div>

          <div className="space-y-2 text-xs font-mono">
            <div className="flex justify-between py-1.5 border-b border-border/60">
              <span className="text-text-secondary">Embedding Model</span>
              <span className="font-semibold text-text-primary">
                {matchingProfile?.spec?.embedding_model || "all-MiniLM-L6-v2"}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-border/60">
              <span className="text-text-secondary">Vector Dimensions</span>
              <span className="font-semibold text-text-primary">
                {activeRelation?.dimensions || matchingProfile?.spec?.dimensions || 384}d
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-border/60">
              <span className="text-text-secondary">Vector Type</span>
              <span className="font-semibold text-text-primary uppercase">
                {matchingProfile?.spec?.vector_type || "vector"}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-border/60">
              <span className="text-text-secondary">Distance Metric</span>
              <span className="font-semibold text-text-primary capitalize">
                {matchingProfile?.spec?.distance_metric || "Cosine (<=>)"}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-text-secondary">Index Acceleration</span>
              <span className="font-semibold text-text-primary">
                {activeRelation?.access_method ? `${activeRelation.access_method.toUpperCase()} (Accelerated)` : "HNSW (pgvector)"}
              </span>
            </div>
          </div>
        </div>

        {/* Target Relation Mapping */}
        <div className="rounded-xl border border-border bg-bg-app/40 p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-text-primary uppercase tracking-wider">
            <Database className="h-3.5 w-3.5 text-primary" />
            <span>Target Relation Mapping</span>
          </div>

          <div className="space-y-2 text-xs font-mono">
            <div className="flex justify-between py-1.5 border-b border-border/60">
              <span className="text-text-secondary">Target Relation</span>
              <span className="font-semibold text-text-primary">
                {activeRelation ? `${activeRelation.relation_schema}.${activeRelation.relation_name}` : "—"}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-border/60">
              <span className="text-text-secondary">Primary Key</span>
              <span className="font-semibold text-text-primary">
                {activeRelation?.id_column || matchingProfile?.spec?.primary_key || "id"}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-border/60">
              <span className="text-text-secondary">Embedding Column</span>
              <span className="font-semibold text-text-primary">
                {activeRelation?.embedding_column || "embedding"}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-border/60">
              <span className="text-text-secondary">Content Hash Column</span>
              <span className="font-semibold text-text-primary">
                {matchingProfile?.spec?.sync?.content_hash_column || "embedding_content_hash"}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-text-secondary">Content Columns</span>
              <span className="font-semibold text-text-primary truncate max-w-label-md" title={matchingProfile?.spec?.content_columns?.join(", ")}>
                {matchingProfile?.spec?.content_columns?.join(", ") || "All text fields"}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
