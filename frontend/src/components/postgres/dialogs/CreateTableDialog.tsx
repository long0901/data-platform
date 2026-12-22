import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Key, Plus, Trash2, MessageSquare } from "lucide-react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { FormField } from "@/components/ui/FormField";
import { pgCreateTable, describePgError } from "@/lib/pgApi";

const ALLOWED_TYPES = [
  "text",
  "varchar",
  "integer",
  "bigint",
  "numeric",
  "double precision",
  "boolean",
  "date",
  "timestamp",
  "timestamptz",
  "jsonb",
  "uuid",
  "vector",
];

interface ColumnState {
  name: string;
  data_type: string;
  nullable: boolean;
  primary_key: boolean;
  description: string;
  vector_dimensions?: number;
  is_custom_dim?: boolean;
}

export function CreateTableDialog({
  isOpen,
  schema,
  initialTableName,
  initialDescription,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  schema: string;
  initialTableName?: string;
  initialDescription?: string;
  onClose: () => void;
  onSuccess: (tableName: string) => void;
}) {
  const queryClient = useQueryClient();
  const [tableName, setTableName] = useState(initialTableName || "");
  const [tableDescription, setTableDescription] = useState(initialDescription || "");
  const [columns, setColumns] = useState<ColumnState[]>([
    { name: "id", data_type: "bigint", nullable: false, primary_key: true, description: "Unique record identifier" },
  ]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isOpen) {
      if (initialTableName !== undefined) setTableName(initialTableName);
      if (initialDescription !== undefined) setTableDescription(initialDescription);
    }
  }, [isOpen, initialTableName, initialDescription]);

  const addColumn = () => {
    setColumns([...columns, { name: "", data_type: "text", nullable: true, primary_key: false, description: "" }]);
  };

  const removeColumn = (index: number) => {
    if (columns.length === 1) return;
    setColumns(columns.filter((_, idx) => idx !== index));
  };

  const updateColumn = (index: number, patch: Partial<ColumnState>) => {
    setColumns(columns.map((c, idx) => (idx === index ? { ...c, ...patch } : c)));
  };

  const hasVector = columns.some((column) => column.data_type === "vector");

  const handleTypeChange = (idx: number, newType: string) => {
    if (newType === "vector") {
      updateColumn(idx, {
        data_type: newType,
        vector_dimensions: columns[idx].vector_dimensions || 1536,
        is_custom_dim: false,
        nullable: true,
      });
    } else {
      updateColumn(idx, {
        data_type: newType,
        vector_dimensions: undefined,
        is_custom_dim: false,
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableName.trim()) return;
    setLoading(true);
    setError("");

    if (hasVector) {
      const missing: string[] = [];
      if (!tableDescription.trim()) {
        missing.push("Table description");
      }
      columns.forEach((col, idx) => {
        if (!col.description.trim()) {
          missing.push(`Column '${col.name || `#${idx + 1}`}'`);
        }
      });
      if (missing.length > 0) {
        setLoading(false);
        setError(`Vector tables require semantic descriptions for the table and all columns so similarity search has reliable context. Missing: ${missing.join(", ")}`);
        return;
      }
    }

    try {
      await pgCreateTable(
        schema,
        tableName.trim(),
        columns.map(({ vector_dimensions, description, ...column }) => ({
          ...column,
          description: description?.trim() || undefined,
          data_type: column.data_type === "vector" ? `vector(${vector_dimensions || 1536})` : column.data_type,
        })),
        tableDescription.trim() || undefined
      );
      queryClient.invalidateQueries({ queryKey: ["pg", "tables", schema] });
      setTableName("");
      setTableDescription("");
      onSuccess(tableName.trim());
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Create Table in schema "${schema}"`} size="2xl">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Table Name" required error={error}>
          <Input
            value={tableName}
            onChange={(e) => setTableName(e.target.value.toLowerCase())}
            placeholder="e.g. monthly_reports"
            pattern="^[a-z_][a-z0-9_]*$"
          />
        </FormField>

        <FormField
          label={
            <span>
              Table description {hasVector && <span className="text-danger">*</span>}
            </span>
          }
        >
          <textarea
            value={tableDescription}
            onChange={(e) => setTableDescription(e.target.value)}
            placeholder="What does one row represent? Which business questions should this table answer?"
            rows={2}
            className={`w-full rounded-md bg-surface px-3 py-2 text-sm text-text-primary outline-none transition-all ${
              hasVector && !tableDescription.trim() && error
                ? "border-2 border-danger focus:ring-1 focus:ring-danger"
                : "border border-border focus:border-primary focus:ring-1 focus:ring-primary"
            }`}
          />
          <p className="text-2xs text-text-secondary">Stored as a PostgreSQL COMMENT on the table.</p>
        </FormField>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-sm font-medium text-text-primary">Columns</span>
              <p className="text-2xs text-text-secondary">Define columns and optional semantic descriptions (COMMENT ON COLUMN).</p>
            </div>
            <Button variant="secondary" size="sm" type="button" onClick={addColumn} className="gap-1 text-xs">
              <Plus size={13} />
              <span>Add Column</span>
            </Button>
          </div>

          {/* Table Header */}
          <div className="grid grid-cols-table-definition items-center gap-2.5 px-2 text-2xs font-semibold uppercase tracking-wider text-text-tertiary">
            <span>Column Name *</span>
            <span>Data Type</span>
            <span>Dimensions</span>
            <span className="text-center">PK</span>
            <span className="text-center">Null</span>
            <span>
              Column Description (COMMENT) {hasVector && <span className="text-danger">*</span>}
            </span>
            <span></span>
          </div>

          {/* Columns Rows */}
          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {columns.map((col, idx) => (
              <div
                key={idx}
                className="grid grid-cols-table-definition items-center gap-2.5 rounded-lg border border-border/80 bg-surface px-2 py-1.5 transition-all hover:border-border-strong hover:shadow-2xs"
              >
                {/* 1. Column Name */}
                <Input
                  value={col.name}
                  onChange={(e) => updateColumn(idx, { name: e.target.value.toLowerCase() })}
                  placeholder="column_name"
                  className="h-8 text-xs font-mono font-medium"
                  required
                />

                {/* 2. Data Type */}
                <select
                  value={col.data_type}
                  onChange={(e) => handleTypeChange(idx, e.target.value)}
                  className="h-8 w-full rounded-md border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary font-mono"
                >
                  {ALLOWED_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>

                {/* 3. Dimensions */}
                {col.data_type === "vector" ? (
                  col.is_custom_dim ? (
                    <div className="flex items-center gap-1 w-full">
                      <input
                        type="number"
                        min={1}
                        max={2000}
                        value={col.vector_dimensions || 1536}
                        onChange={(e) => updateColumn(idx, { vector_dimensions: Number(e.target.value) })}
                        placeholder="1536"
                        className="h-8 w-full rounded-md border border-border bg-surface px-2 text-xs font-mono text-center text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                      />
                      <button
                        type="button"
                        onClick={() => updateColumn(idx, { is_custom_dim: false, vector_dimensions: 1536 })}
                        title="Back to presets"
                        className="flex h-8 w-6 shrink-0 items-center justify-center rounded text-2xs text-text-tertiary hover:bg-surface-hover hover:text-text-primary"
                      >
                        ↺
                      </button>
                    </div>
                  ) : (
                    <select
                      value={String(col.vector_dimensions || 1536)}
                      onChange={(e) => {
                        if (e.target.value === "custom") {
                          updateColumn(idx, { is_custom_dim: true });
                        } else {
                          const dim = Number(e.target.value);
                          updateColumn(idx, { vector_dimensions: dim, is_custom_dim: false });
                        }
                      }}
                      className="h-8 w-full rounded-md border border-border bg-surface px-2 text-xs text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary font-mono"
                    >
                      <option value="1536">1536 (OpenAI)</option>
                      <option value="768">768 (Gemini)</option>
                      <option value="384">384 (MiniLM)</option>
                      <option value="custom">Custom</option>
                    </select>
                  )
                ) : (
                  <div className="flex h-8 items-center justify-center text-xs text-text-tertiary select-none">—</div>
                )}

                {/* 3. PK */}
                <div className="flex justify-center">
                  <label htmlFor={`primary-key-${idx}`} aria-label={`Primary key for column ${col.name || idx + 1}`} className="flex items-center justify-center size-7 rounded hover:bg-warning-light/40 cursor-pointer select-none" title="Primary Key">
                    <input
                      id={`primary-key-${idx}`}
                      type="checkbox"
                      checked={col.primary_key}
                      onChange={(e) =>
                        updateColumn(idx, {
                          primary_key: e.target.checked,
                          nullable: e.target.checked ? false : col.nullable,
                        })
                      }
                      className="rounded border-border text-warning focus:ring-warning size-3.5 cursor-pointer"
                    />
                  </label>
                </div>

                {/* 4. Nullable */}
                <div className="flex justify-center">
                  <label htmlFor={`nullable-${idx}`} aria-label={`Nullable column ${col.name || idx + 1}`} className="flex items-center justify-center size-7 rounded hover:bg-surface-hover cursor-pointer select-none" title="Nullable">
                    <input
                      id={`nullable-${idx}`}
                      type="checkbox"
                      checked={col.nullable}
                      disabled={col.primary_key}
                      onChange={(e) => updateColumn(idx, { nullable: e.target.checked })}
                      className="rounded border-border text-primary focus:ring-primary size-3.5 disabled:opacity-30 cursor-pointer"
                    />
                  </label>
                </div>

                {/* 5. Description */}
                <Input
                  value={col.description}
                  onChange={(e) => updateColumn(idx, { description: e.target.value })}
                  placeholder={
                    col.data_type === "vector"
                      ? "Embedding meaning & model..."
                      : "Business meaning (e.g. Unique identifier, customer email)..."
                  }
                  className={`h-8 text-2xs placeholder:text-text-tertiary transition-all ${
                    hasVector && !col.description.trim() && error
                      ? "border-2 border-danger focus:ring-1 focus:ring-danger"
                      : ""
                  }`}
                />

                {/* 6. Remove Action */}
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => removeColumn(idx)}
                    disabled={columns.length === 1}
                    className="flex size-8 items-center justify-center rounded-md text-text-secondary hover:bg-danger-light hover:text-danger transition-colors disabled:opacity-20 disabled:hover:bg-transparent disabled:hover:text-text-secondary disabled:cursor-not-allowed shrink-0"
                    title={columns.length === 1 ? "Table must have at least 1 column" : "Remove column"}
                    aria-label="Remove column"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={loading || !tableName.trim()}>
            {loading ? "Creating..." : "Create Table"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}


