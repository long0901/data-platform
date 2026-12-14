"use client";

import React from "react";
import { RotateCcw } from "lucide-react";

export interface UnsavedChangesDialogProps {
  isOpen: boolean;
  filePath: string | null;
  onContinueEditing: () => void;
  onDiscard: () => void;
  onSaveAndProceed: () => Promise<void> | void;
}

export function UnsavedChangesDialog({
  isOpen,
  filePath,
  onContinueEditing,
  onDiscard,
  onSaveAndProceed,
}: UnsavedChangesDialogProps) {
  if (!isOpen) return null;

  return (
    <div
      id="workspace-unsaved-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150"
    >
      <div className="relative w-full max-w-md rounded-xl border border-warning/30 bg-surface p-5 shadow-xl space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-warning/10 text-warning">
            <RotateCcw size={18} />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-text-primary">
              Unsaved Changes Warning
            </h3>
            <p className="text-xs text-text-secondary leading-normal">
              File <strong className="font-mono text-text-primary">{filePath}</strong> contains modifications that have not been captured in a Plan. Navigating away will permanently discard these local edits.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-end gap-2 pt-2 border-t border-border">
          <button
            type="button"
            id="btn-unsaved-keep-editing"
            onClick={onContinueEditing}
            className="w-full sm:w-auto rounded-md border border-border px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
          >
            Keep Editing
          </button>
          <button
            type="button"
            id="btn-unsaved-discard"
            onClick={onDiscard}
            className="w-full sm:w-auto rounded-md bg-error/10 border border-error/30 px-3 py-1.5 text-xs font-medium text-error hover:bg-error/20 transition-colors cursor-pointer"
          >
            Discard &amp; Switch
          </button>
          <button
            type="button"
            id="btn-unsaved-save"
            onClick={onSaveAndProceed}
            className="w-full sm:w-auto rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary/90 shadow-2xs transition-colors cursor-pointer"
          >
            Save Plan &amp; Switch
          </button>
        </div>
      </div>
    </div>
  );
}
