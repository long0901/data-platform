"use client";

import { useRef, useState } from "react";
import { FileArchive, Upload } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { getWorkspaceSummaryItems } from "../model/workspacePresentation";
import type { WorkspaceTreeResponse } from "../model/workspaceTypes";

interface WorkspaceOverviewProps {
  stats: WorkspaceTreeResponse["stats"] | undefined;
  uploadFile: File | null;
  planning: boolean;
  onFileSelected: (file: File | null) => void;
  onReviewChanges: () => void;
}

export function WorkspaceOverview({
  stats,
  uploadFile,
  planning,
  onFileSelected,
  onReviewChanges,
}: WorkspaceOverviewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const summaryItems = getWorkspaceSummaryItems(stats ?? {
    dags: 0, sources: 0, models: 0, seeds: 0, other: 0,
    total_files: 0, total_bytes: 0,
  });

  const selectFile = (file: File | null) => {
    if (!file) return;
    onFileSelected(file);
  };

  return (
    <section aria-labelledby="workspace-overview-heading" className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-secondary" aria-label="Bundle summary">
        <span id="workspace-overview-heading" className="font-semibold text-text-primary">Bundle summary</span>
        <span aria-hidden="true">·</span>
        <span>{summaryItems.length ? summaryItems.map((item) => item.label).join(" · ") : "Empty bundle"}</span>
      </div>

      <div className="rounded-xl border border-border bg-surface p-5 shadow-xs space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-text-primary">Upload workspace bundle</h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            Upload a ZIP archive containing declarative configuration files. Review every change before applying it.
          </p>
        </div>

        <label
          htmlFor="workspace-bundle-upload"
          onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => { event.preventDefault(); setIsDragging(false); selectFile(event.dataTransfer.files[0] ?? null); }}
          className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
            isDragging ? "border-primary bg-primary-light/40" : "border-border bg-bg-app hover:border-text-secondary"
          }`}
        >
          <input
            ref={inputRef}
            id="workspace-bundle-upload"
            aria-label="Upload workspace bundle"
            type="file"
            accept=".zip"
            className="sr-only"
            onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
          />
          {uploadFile ? (
            <>
              <FileArchive size={22} className="text-primary" aria-hidden="true" />
              <span className="font-mono text-sm font-semibold text-text-primary">{uploadFile.name}</span>
              <span className="text-xs text-text-secondary">Ready for review</span>
            </>
          ) : (
            <>
              <Upload size={22} className="text-text-secondary" aria-hidden="true" />
              <span className="text-xs font-semibold text-text-primary">Drop a workspace ZIP here, or browse</span>
              <span className="text-3xs text-text-secondary">Standard ZIP bundle under 50MB</span>
            </>
          )}
        </label>

        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" onClick={onReviewChanges} disabled={!uploadFile || planning} className="gap-1 text-xs">
            <span>{planning ? "Reviewing changes…" : "Review changes"}</span>
          </Button>
          {uploadFile && (
            <Button variant="secondary" size="sm" onClick={() => { onFileSelected(null); if (inputRef.current) inputRef.current.value = ""; }} className="text-xs">
              Clear file
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
