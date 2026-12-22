"use client";

import { useState } from "react";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { pgDropColumn, describePgError } from "@/lib/pgApi";

export function DropColumnDialog({
  schema,
  table,
  columnName,
  isOpen,
  onClose,
  onSuccess,
}: {
  schema: string;
  table: string;
  columnName: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [error, setError] = useState("");

  const handleConfirm = async (options?: { cascade?: boolean }) => {
    setError("");
    try {
      await pgDropColumn(schema, table, columnName, options?.cascade ?? false);
      onSuccess();
      onClose();
    } catch (err) {
      setError(describePgError(err));
      throw err; // keep modal open if error
    }
  };

  return (
    <ConfirmDangerDialog
      isOpen={isOpen}
      onClose={() => {
        setError("");
        onClose();
      }}
      onConfirm={handleConfirm}
      title={`Drop Column "${columnName}"`}
      description={`Are you sure you want to drop column "${columnName}" from table ${schema}.${table}? This action cannot be undone and all data in this column will be permanently deleted.`}
      expectedInput={columnName}
      confirmLabel="Drop Column"
      submittingLabel="Dropping..."
      showCascade={true}
      cascadeLabel="CASCADE: Drop dependent objects (e.g. views, constraints)"
      error={error}
    />
  );
}
