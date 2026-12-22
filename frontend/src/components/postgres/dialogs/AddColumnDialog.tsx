"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { pgAddColumn, describePgError } from "@/lib/pgApi";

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
  { value: "vector", label: "vector (pgvector embedding)" },
];

export function AddColumnDialog({
  schema,
  table,
  isOpen,
  onClose,
  onSuccess,
}: {
  schema: string;
  table: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [name, setName] = useState("");
  const [dataType, setDataType] = useState("varchar");
  const [vectorDimensions, setVectorDimensions] = useState(1536);
  const [description, setDescription] = useState("");
  const [nullable, setNullable] = useState(true);
  const [defaultValue, setDefaultValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Column name is required");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const finalType = dataType === "vector" ? `vector(${vectorDimensions || 1536})` : dataType;
      await pgAddColumn(schema, table, {
        name: name.trim().toLowerCase(),
        data_type: finalType,
        nullable,
        default: defaultValue.trim() || undefined,
        description: description.trim() || undefined,
      });
      setName("");
      setDataType("varchar");
      setVectorDimensions(1536);
      setDescription("");
      setNullable(true);
      setDefaultValue("");
      onSuccess();
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Add Column to ${schema}.${table}`} size="md">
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
            placeholder="e.g. status, phone_number, embedding"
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

        {dataType === "vector" && (
          <FormField label="Vector Dimensions (1 - 2000)" required>
            <Input
              type="number"
              min={1}
              max={2000}
              value={vectorDimensions}
              onChange={(e) => setVectorDimensions(Number(e.target.value))}
              placeholder="1536"
            />
            <p className="mt-1 text-3xs text-text-secondary">
              Must match your embedding model dimensions (e.g. 1536 for OpenAI / Gemini text-embedding models).
            </p>
          </FormField>
        )}

        <FormField label="Column Description (COMMENT)">
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={dataType === "vector" ? "e.g. Embedding of title + content; model=text-embedding-3-small" : "Business meaning or context of this column"}
          />
          <p className="mt-0.5 text-3xs text-text-secondary">
            Stored as a PostgreSQL COMMENT ON COLUMN for catalog documentation and semantic AI search.
          </p>
        </FormField>

        <div className="flex items-center gap-2 pt-1">
          <input
            type="checkbox"
            id="add-col-nullable"
            checked={nullable}
            onChange={(e) => setNullable(e.target.checked)}
            className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
          />
          <label htmlFor="add-col-nullable" className="text-xs font-medium text-text-primary">
            Allow NULL values (Nullable)
          </label>
        </div>

        {!nullable && (
          <div className="rounded border border-amber-200 bg-amber-50 p-2 text-2xs text-amber-800">
            <strong>Note:</strong> If the table contains existing rows, a <code>NOT NULL</code> column requires a <strong>Default Value</strong> (e.g. <code>&apos;&apos;</code>, <code>0</code>, or <code>&apos;N/A&apos;</code>).
          </div>
        )}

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
            {loading ? "Adding..." : "Add Column"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
