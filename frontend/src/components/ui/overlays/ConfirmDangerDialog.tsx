"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Modal } from "./Modal";
import { Button } from "../Button";
import { Input } from "../Input";
import { FormField } from "../FormField";

export interface ConfirmDangerProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (options?: { cascade?: boolean }) => void | Promise<void>;
  title: string;
  description: string;
  expectedInput?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  submittingLabel?: string;
  showCascade?: boolean;
  cascadeLabel?: string;
  error?: string;
}

export function ConfirmDangerDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  expectedInput,
  confirmLabel = "Confirm & Delete",
  cancelLabel = "Cancel",
  submittingLabel = "Processing...",
  showCascade = false,
  cascadeLabel = "CASCADE: Drop all dependent tables, views, and constraints.",
  error,
}: ConfirmDangerProps) {
  const [inputValue, setInputValue] = useState("");
  const [cascade, setCascade] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const isMatch = expectedInput ? inputValue.trim() === expectedInput.trim() : true;

  const handleConfirm = async () => {
    if (isMatch && !submitting) {
      try {
        setSubmitting(true);
        await onConfirm({ cascade });
        setInputValue("");
        setCascade(false);
        onClose();
      } finally {
        setSubmitting(false);
      }
    }
  };

  const handleClose = () => {
    if (!submitting) {
      setInputValue("");
      setCascade(false);
      onClose();
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title={title} size="md">
      <div className="flex flex-col gap-4">
        {error && (
          <div className="rounded border border-danger/30 bg-red-50 p-2.5 text-xs text-danger">
            {error}
          </div>
        )}

        <div className="flex items-start gap-2.5 text-xs text-text-secondary">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
          <div className="space-y-1">{description}</div>
        </div>

        {showCascade && (
          <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2.5">
            <input
              type="checkbox"
              id="confirm-cascade-checkbox"
              checked={cascade}
              onChange={(e) => setCascade(e.target.checked)}
              disabled={submitting}
              className="mt-0.5 h-4 w-4 rounded border-border text-danger focus:ring-danger"
            />
            <label htmlFor="confirm-cascade-checkbox" className="text-xs text-amber-900">
              <span className="font-semibold">{cascadeLabel}</span>
            </label>
          </div>
        )}

        {expectedInput && (
          <FormField label={`Type "${expectedInput}" to confirm`} required>
            <Input
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={expectedInput}
              disabled={submitting}
            />
          </FormField>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-border">
          <Button variant="secondary" onClick={handleClose} disabled={submitting}>
            {cancelLabel}
          </Button>
          <Button
            variant="danger"
            disabled={!isMatch || submitting}
            onClick={handleConfirm}
          >
            {submitting ? submittingLabel : confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
