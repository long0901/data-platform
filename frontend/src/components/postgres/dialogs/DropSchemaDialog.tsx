"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Table2, Eye, ShieldAlert } from "lucide-react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { pgListTables, pgDropSchema, describePgError } from "@/lib/pgApi";

export function DropSchemaDialog({
  isOpen,
  schema,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  schema: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");

  const { data: tables = [], isLoading } = useQuery({
    queryKey: ["pg", "tables", schema],
    queryFn: () => pgListTables(schema),
    enabled: isOpen && !!schema,
  });

  const handleConfirm = async () => {
    setError("");
    try {
      await pgDropSchema(schema);
      queryClient.invalidateQueries({ queryKey: ["pg", "schemas"] });
      queryClient.invalidateQueries({ queryKey: ["pg", "tables", schema] });
      onSuccess();
      onClose();
    } catch (err) {
      setError(describePgError(err));
      throw err;
    }
  };

  const handleClose = () => {
    setError("");
    onClose();
  };

  if (!isOpen) return null;

  // Schema has tables or views inside -> Block deletion with safety guidance
  if (!isLoading && tables.length > 0) {
    return (
      <Modal isOpen={isOpen} onClose={handleClose} title={`Cannot Drop Schema "${schema}"`} size="md">
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
            <ShieldAlert size={20} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
            <div className="space-y-1 text-xs">
              <p className="font-semibold text-amber-950">Schema is not empty</p>
              <p>
                Schema <strong>&quot;{schema}&quot;</strong> currently contains{" "}
                <strong>{tables.length}</strong> {tables.length === 1 ? "object" : "objects"} (tables/views).
                To protect against accidental data loss, all tables and views must be deleted before this schema can be dropped.
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-2xs font-semibold uppercase tracking-wider text-text-muted">
              Remaining objects ({tables.length}):
            </p>
            <div className="max-h-40 overflow-y-auto rounded border border-border bg-background p-2 space-y-1 text-xs">
              {tables.map((tbl) => (
                <div key={tbl.name} className="flex items-center gap-2 text-text-secondary">
                  {tbl.type === "table" ? (
                    <Table2 size={13} className="shrink-0 text-primary" />
                  ) : (
                    <Eye size={13} className="shrink-0 text-purple-600" />
                  )}
                  <span className="font-mono text-text-primary">{tbl.name}</span>
                  <span className="text-2xs text-text-muted">({tbl.type})</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-border">
            <Button variant="secondary" onClick={handleClose}>
              Got It
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  // Schema is empty (0 tables/views) -> Standard ConfirmDangerDialog
  return (
    <ConfirmDangerDialog
      isOpen={isOpen}
      onClose={handleClose}
      onConfirm={handleConfirm}
      title={`Drop Schema "${schema}"`}
      description={`Schema "${schema}" is empty and will be permanently deleted from the database.`}
      expectedInput={schema}
      confirmLabel="Drop Schema"
      submittingLabel="Dropping..."
      showCascade={false}
      error={error}
    />
  );
}
