"use client";

import { useState, useEffect } from "react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PgColumn, pgAlterColumn, describePgError, shortPgType } from "@/lib/pgApi";

const COLUMN_DATA_TYPES = [
  { value: "varchar", label: "varchar (variable text)" },
  { value: "text", label: "text (unlimited text)" },
  { value: "integer", label: "integer (int4 - 32-bit)" },
  { value: "bigint", label: "bigint (int8 - 64-bit)" },
  { value: "smallint", label: "smallint (int2 - 16-bit)" },
  { value: "numeric", label: "numeric (arbitrary precision)" },
  { value: "double precision", label: "double precision (float8)" },
  { value: "real", label: "real (float4)" },
  { value: "boolean", label: "boolean (bool)" },
  { value: "timestamp", label: "timestamp (without time zone)" },
  { value: "timestamptz", label: "timestamptz (with time zone)" },
  { value: "date", label: "date" },
  { value: "time", label: "time" },
  { value: "json", label: "json" },
  { value: "jsonb", label: "jsonb (binary JSON)" },
  { value: "uuid", label: "uuid" },
  { value: "bytea", label: "bytea (binary)" },
];

export function EditColumnDialog({
  schema,
  table,
  column,
  isOpen,
  onClose,
  onSuccess,
}: {
  schema: string;
  table: string;
  column: PgColumn | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [name, setName] = useState("");
  const [dataType, setDataType] = useState("varchar");
  const [description, setDescription] = useState("");
  const [nullable, setNullable] = useState(true);
  const [defaultValue, setDefaultValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (column) {
      setName(column.name);
      const normalizedType = shortPgType(column.data_type);
      setDataType(normalizedType || "varchar");
      setDescription(column.description || "");
      setNullable(column.nullable);
      setDefaultValue(column.default || "");
      setError("");
    }
  }, [column]);

  if (!column) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Column name is required");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const patch: {
        new_name?: string;
        data_type?: string;
        nullable?: boolean;
        default?: string;
        description?: string | null;
      } = {};

      if (name.trim().toLowerCase() !== column.name) {
        patch.new_name = name.trim().toLowerCase();
      }

      if (dataType !== shortPgType(column.data_type)) {
        patch.data_type = dataType;
      }

      if (nullable !== column.nullable) {
        patch.nullable = nullable;
      }

      if (defaultValue.trim() !== (column.default || "")) {
        patch.default = defaultValue.trim();
      }

      if (description.trim() !== (column.description || "")) {
        patch.description = description.trim() || null;
      }

      await pgAlterColumn(schema, table, column.name, patch);
      onSuccess();
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Edit Column: ${column.name}`} size="md">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <div className="rounded border border-danger/30 bg-red-50 p-2.5 text-xs text-danger">
            {error}
          </div>
        )}

        <FormField label="Column Name" required>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Column name"
          />
        </FormField>

        <FormField label="Data Type" required>
          <select
            value={dataType}
            onChange={(e) => setDataType(e.target.value)}
            className="w-full rounded border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-none"
          >
            {COLUMN_DATA_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label="Column Description (COMMENT)">
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Business meaning or semantic context"
          />
          <p className="mt-0.5 text-3xs text-text-secondary">
            Stored as PostgreSQL COMMENT ON COLUMN for catalog documentation and semantic AI search.
          </p>
        </FormField>

        <div className="flex items-center gap-2 pt-1">
          <input
            type="checkbox"
            id="edit-col-nullable"
            checked={nullable}
            onChange={(e) => setNullable(e.target.checked)}
            className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
          />
          <label htmlFor="edit-col-nullable" className="text-xs font-medium text-text-primary">
            Allow NULL values (Nullable)
          </label>
        </div>

        <FormField label="Default Value">
          <Input
            value={defaultValue}
            onChange={(e) => setDefaultValue(e.target.value)}
            placeholder="e.g. 'active', 0, now()"
          />
        </FormField>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
          <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={loading}>
            {loading ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

