"use client";

import React, { useState } from "react";
import { Sliders, Check, ArrowRight, ShieldAlert, KeyRound, Clock, Layers, AlertCircle, ShieldCheck } from "lucide-react";
import type { MetadataProfileSummary } from "@/lib/api";
import {
  profileIngestionMetadata,
  type IngestionColumnStats,
} from "@/features/ingestion/api/aiGatewayApi";

interface SmartProfileCardProps {
  schemaName: string;
  tableName: string;
  totalRows: number;
  columnStats: IngestionColumnStats[];
  onApplyProfile: (config: {
    primaryKey?: string;
    incrementalKey?: string;
    writeDisposition?: "append" | "replace" | "merge";
  }) => void;
  className?: string;
}

export function SmartProfileCard({
  schemaName,
  tableName,
  totalRows,
  columnStats,
  onApplyProfile,
  className = "",
}: SmartProfileCardProps) {
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState<MetadataProfileSummary | null>(null);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runSmartProfile = async () => {
    setLoading(true);
    setError(null);
    setApplied(false);
    try {
      const res = await profileIngestionMetadata({
        schemaName,
        tableName,
        totalRows,
        columnStats,
      });
      setProfile(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to analyze column metadata");
    } finally {
      setLoading(false);
    }
  };

  const handleApply = () => {
    if (!profile) return;
    onApplyProfile({
      primaryKey: profile.recommended_primary_key || undefined,
      incrementalKey: profile.recommended_cursor || undefined,
      writeDisposition: profile.recommended_disposition,
    });
    setApplied(true);
  };

  return (
    <div className={`rounded-lg border border-border bg-surface p-3 text-xs shadow-2xs ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-md bg-primary-light text-primary border border-primary-border">
            <Sliders size={15} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="font-semibold text-text-primary text-xs">
                Metadata Profiler
              </h4>
              <span className="flex items-center gap-1 rounded bg-success-light px-1.5 py-0.5 text-3xs font-medium text-success border border-success-border">
                <ShieldCheck size={11} />
                Metadata-Only
              </span>
            </div>
            <p className="text-2xs text-text-secondary">
              Suggest Primary Key, Cursor, and PII checks from column distribution statistics
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={runSmartProfile}
          disabled={loading || columnStats.length === 0}
          className="flex items-center gap-1.5 rounded-md bg-surface hover:bg-surface-hover px-2.5 py-1 text-xs font-medium text-text-primary border border-border transition-colors disabled:opacity-40 cursor-pointer shadow-2xs"
        >
          <Sliders size={13} className={loading ? "animate-spin text-primary" : "text-text-secondary"} />
          {loading ? "Scanning..." : "Scan Column Metadata"}
        </button>
      </div>

      {error && (
        <div className="mt-2 text-2xs text-danger flex items-center gap-1">
          <AlertCircle size={13} />
          <span>{error}</span>
        </div>
      )}

      {profile && (
        <div className="mt-2.5 space-y-2 border-t border-border pt-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div className="rounded-md bg-bg p-2 border border-border">
              <span className="text-3xs text-text-secondary flex items-center gap-1 mb-0.5">
                <KeyRound size={12} className="text-text-muted" />
                Primary Key:
              </span>
              <span className="font-mono font-medium text-text-primary">
                {profile.recommended_primary_key || "(None)"}
              </span>
            </div>

            <div className="rounded-md bg-bg p-2 border border-border">
              <span className="text-3xs text-text-secondary flex items-center gap-1 mb-0.5">
                <Clock size={12} className="text-text-muted" />
                Incremental Cursor:
              </span>
              <span className="font-mono font-medium text-text-primary">
                {profile.recommended_cursor || "(None)"}
              </span>
            </div>

            <div className="rounded-md bg-bg p-2 border border-border">
              <span className="text-3xs text-text-secondary flex items-center gap-1 mb-0.5">
                <Layers size={12} className="text-text-muted" />
                Write Disposition:
              </span>
              <span className="font-mono font-medium text-primary uppercase">
                {profile.recommended_disposition}
              </span>
            </div>
          </div>

          {profile.reasoning && (
            <p className="text-2xs text-text-secondary bg-bg p-2 rounded-md border border-border leading-relaxed">
              💡 {profile.reasoning}
            </p>
          )}

          {profile.pii_flags && profile.pii_flags.length > 0 && (
            <div className="rounded-md bg-warning-light/30 p-2 border border-warning-border space-y-1">
              <div className="flex items-center gap-1.5 text-2xs font-medium text-warning-dark">
                <ShieldAlert size={13} className="text-warning shrink-0" />
                <span>Sensitive Data Warning (PII Detected):</span>
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-3xs text-text-secondary">
                {profile.pii_flags.map((w, idx) => (
                  <li key={idx}>
                    <strong className="text-text-primary font-mono">{w.column}</strong> ({w.pii_type}): {w.suggestion}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={handleApply}
              disabled={applied}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer shadow-2xs ${
                applied
                  ? "bg-success-light text-success border border-success-border"
                  : "bg-primary hover:bg-primary/90 text-white"
              }`}
            >
              {applied ? (
                <>
                  <Check size={13} />
                  Configuration Applied
                </>
              ) : (
                <>
                  <ArrowRight size={13} />
                  Apply Configuration
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
