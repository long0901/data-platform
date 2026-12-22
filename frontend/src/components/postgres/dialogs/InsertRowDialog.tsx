"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { pgColumns, pgInsertRow, describePgError } from "@/lib/pgApi";

export function InsertRowDialog({
  isOpen,
  schema,
  table,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  schema: string;
  table: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const queryClient = useQueryClient();
  const [formValues, setFormValues] = useState<Record<string, any>>({});
  const [nullFlags, setNullFlags] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const { data: columns = [] } = useQuery({
    queryKey: ["pg", "columns", schema, table],
    queryFn: ({ signal }) => pgColumns(schema, table, signal),
    enabled: isOpen,
  });

  const handleClose = () => {
    setFormValues({});
    setNullFlags({});
    setError("");
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    const payload: Record<string, any> = {};
    for (const col of columns) {
      if (nullFlags[col.name]) {
        payload[col.name] = null;
      } else if (formValues[col.name] !== undefined && formValues[col.name] !== "") {
        payload[col.name] = formValues[col.name];
      }
    }

    try {
      await pgInsertRow(schema, table, payload);
      queryClient.invalidateQueries({ queryKey: ["pg", "preview", schema, table] });
      queryClient.invalidateQueries({ queryKey: ["pg", "overview", schema, table] });
      setFormValues({});
      setNullFlags({});
      onSuccess();
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title={`Insert Row into "${schema}.${table}"`} size="md">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && <div className="text-xs text-danger">{error}</div>}

        <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
          {columns.map((col) => (
            <FormField
              key={col.name}
              label={`${col.name} (${col.data_type})`}
              required={!col.nullable && !col.default}
            >
              <div className="flex items-center gap-2">
                {col.data_type === "boolean" ? (
                  <select
                    disabled={nullFlags[col.name]}
                    value={formValues[col.name] ?? ""}
                    onChange={(e) =>
                      setFormValues({ ...formValues, [col.name]: e.target.value === "true" })
                    }
                    className="h-10 flex-1 rounded-md border border-border bg-surface px-3 text-sm"
                  >
                    <option value="">(Default / Unset)</option>
                    <option value="true">true</option>
                    <option value="false">false</option>
                  </select>
                ) : (
                  <Input
                    disabled={nullFlags[col.name]}
                    value={formValues[col.name] ?? ""}
                    onChange={(e) => setFormValues({ ...formValues, [col.name]: e.target.value })}
                    placeholder={col.default ? `Default: ${col.default}` : "Enter value..."}
                  />
                )}
                {col.nullable && (
                  <label className="flex items-center gap-1 text-xs text-text-secondary">
                    <input
                      type="checkbox"
                      checked={!!nullFlags[col.name]}
                      onChange={(e) =>
                        setNullFlags({ ...nullFlags, [col.name]: e.target.checked })
                      }
                      className="size-4"
                    />
                    <span>NULL</span>
                  </label>
                )}
              </div>
            </FormField>
          ))}
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={handleClose} type="button">
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={loading}>
            {loading ? "Inserting..." : "Insert Row"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
