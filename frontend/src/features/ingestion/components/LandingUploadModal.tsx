"use client";

import React, { useRef, useState } from "react";
import { UploadCloud, FileText, CheckCircle2, X, AlertCircle } from "lucide-react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { apiUploadLandingFile } from "@/lib/api";
import { useToast } from "@/components/ui/overlays/Toast";

interface LandingUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function LandingUploadModal({
  isOpen,
  onClose,
  onSuccess,
}: LandingUploadModalProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { showToast } = useToast();

  const handleFilesAdded = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMessage(null);

    const validFiles: File[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = file.name.split(".").pop()?.toLowerCase();
      if (["csv", "parquet", "jsonl", "json"].includes(ext || "")) {
        validFiles.push(file);
      } else {
        setErrorMessage(`Format '.${ext}' is not supported. Only CSV, Parquet, and JSONL files are allowed.`);
      }
    }

    setSelectedFiles((prev) => {
      const existingNames = new Set(prev.map((f) => f.name));
      const newUnique = validFiles.filter((f) => !existingNames.has(f.name));
      return [...prev, ...newUnique];
    });
  };

  const removeFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpload = async () => {
    if (selectedFiles.length === 0) return;
    setIsUploading(true);
    setErrorMessage(null);

    try {
      for (const file of selectedFiles) {
        await apiUploadLandingFile(file);
      }
      showToast(`Successfully uploaded ${selectedFiles.length} file(s) to Landing Zone!`, "success");
      setSelectedFiles([]);
      onSuccess();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(msg);
      showToast(msg, "error");
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isUploading) {
          setSelectedFiles([]);
          setErrorMessage(null);
          onClose();
        }
      }}
      title="Upload Files to Landing Zone"
      size="lg"
    >
      <div className="space-y-4">
        <p className="text-xs text-text-secondary">
          Store raw flat files into the Landing Zone (<code className="font-mono text-primary font-medium">landing/</code>). You can configure destination mappings and downstream transformations later.
        </p>

        {/* Dropzone Area */}
        <label
          htmlFor="landing-upload-input"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFilesAdded(e.dataTransfer.files);
          }}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition-colors ${
            isDragging
              ? "border-primary bg-primary/10"
              : "border-border hover:border-primary/60 hover:bg-bg/50"
          }`}
        >
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary mb-3">
            <UploadCloud className="size-6" />
          </div>
          <span className="text-sm font-semibold text-text-primary">
            Drag and drop files here, or browse
          </span>
          <span className="mt-1 text-xs text-text-secondary">
            Supported formats: <strong className="text-text-primary">.csv</strong>,{" "}
            <strong className="text-text-primary">.parquet</strong>,{" "}
            <strong className="text-text-primary">.jsonl</strong> (Max 500MB per file)
          </span>

          <input
            id="landing-upload-input"
            ref={fileInputRef}
            type="file"
            multiple
            accept=".csv,.parquet,.jsonl,.json"
            onChange={(e) => {
              handleFilesAdded(e.target.files);
              if (fileInputRef.current) fileInputRef.current.value = "";
            }}
            className="hidden"
          />
        </label>

        {/* Error Alert */}
        {errorMessage && (
          <div className="flex items-center gap-2 rounded-lg bg-danger/10 border border-danger/20 p-3 text-xs text-danger">
            <AlertCircle className="size-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Selected Files List */}
        {selectedFiles.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-text-secondary uppercase tracking-wider">
              <span>Selected Files ({selectedFiles.length})</span>
              <button
                type="button"
                onClick={() => setSelectedFiles([])}
                className="text-text-disabled hover:text-danger text-2xs cursor-pointer"
              >
                Clear all
              </button>
            </div>
            <ul className="max-h-48 overflow-y-auto space-y-1.5 divide-y divide-border rounded-lg border border-border bg-surface p-2">
              {selectedFiles.map((file, idx) => (
                <li
                  key={`${file.name}-${idx}`}
                  className="flex items-center justify-between py-1.5 px-2 text-xs hover:bg-bg/50 rounded"
                >
                  <div className="flex items-center gap-2 truncate min-w-0">
                    <FileText className="size-4 text-primary shrink-0" />
                    <span className="font-mono text-text-primary truncate font-medium">{file.name}</span>
                    <span className="text-3xs text-text-disabled shrink-0 font-mono">
                      ({(file.size / 1024).toFixed(1)} KB)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    disabled={isUploading}
                    className="text-text-disabled hover:text-danger p-1 cursor-pointer disabled:opacity-50"
                  >
                    <X className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <Button
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={isUploading}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleUpload}
            disabled={isUploading || selectedFiles.length === 0}
            className="flex items-center gap-1.5"
          >
            {isUploading ? (
              <>
                <span className="size-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span>Uploading...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="size-4" />
                <span>Upload {selectedFiles.length > 0 ? `(${selectedFiles.length})` : ""}</span>
              </>
            )}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
