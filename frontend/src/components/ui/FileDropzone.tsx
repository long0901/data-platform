"use client";

import React, { useRef, useState } from "react";
import { apiUploadLandingFile } from "@/lib/api";
import { useToast } from "@/components/ui/overlays/Toast";

interface TargetSourceOption {
  name: string;
  file_glob?: string;
  dest_table?: string;
}

interface FileDropzoneProps {
  availableSources?: TargetSourceOption[];
  onUploadSuccess: (sourceName?: string) => void;
}

export function FileDropzone({
  availableSources = [],
  onUploadSuccess,
}: FileDropzoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selectedSource, setSelectedSource] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { showToast } = useToast();

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        await apiUploadLandingFile(file, selectedSource || undefined);
      }
      const targetMsg = selectedSource ? ` for source '${selectedSource}'` : "";
      showToast(`Uploaded ${files.length} file(s) to Landing Zone${targetMsg}`, "success");
      onUploadSuccess(selectedSource || undefined);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={`rounded-lg border-2 border-dashed bg-surface p-6 transition-colors ${
        isDragging
          ? "border-primary bg-primary-light"
          : "border-border-subtle hover:border-border"
      }`}
    >
      <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
        <div className="flex items-center gap-4">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-light text-primary">
            <svg
              className="size-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
              />
            </svg>
          </div>
          <div>
            <h3 className="text-base font-semibold text-text-primary">
              Upload Data Files (CSV, Parquet, JSONL)
            </h3>
            <p className="text-xs text-text-secondary">
              Drag and drop files here to upload to the Landing Zone for dlt ingestion
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {availableSources.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="target-source-select" className="text-xs font-medium text-text-secondary whitespace-nowrap">
                Target Source:
              </label>
              <select
                id="target-source-select"
                value={selectedSource}
                onChange={(e) => setSelectedSource(e.target.value)}
                className="rounded-md border border-border bg-bg-surface px-2.5 py-1.5 text-xs text-text-primary focus:border-primary focus:outline-none cursor-pointer"
              >
                <option value="">Auto-detect / Root</option>
                {availableSources.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name} ({s.file_glob || "*.csv"})
                  </option>
                ))}
              </select>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".csv,.parquet,.jsonl,.json"
            onChange={(e) => handleFiles(e.target.files)}
            className="hidden"
          />

          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-primary-hover focus:outline-none disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {uploading ? (
              <>
                <svg
                  className="size-4 animate-spin text-white"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8v8H4z"
                  />
                </svg>
                <span>Uploading...</span>
              </>
            ) : (
              <>
                <svg
                  className="size-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 4v16m8-8H4"
                  />
                </svg>
                <span>Choose files to upload</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
