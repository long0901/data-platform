"use client";

import { useState, useEffect } from "react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { PgColumn, pgCreateIndex, describePgError } from "@/lib/pgApi";

const INDEX_METHODS = [
  { value: "btree", label: "BTREE — Standard (Equality =, Ranges < >, Sorting ORDER BY)" },
  { value: "hnsw", label: "HNSW — Fast Approximate Vector Search (AI Embeddings)" },
  { value: "gin", label: "GIN — JSONB document search, Array membership, Full-Text" },
  { value: "brin", label: "BRIN — Block Range Index (Large Time-series / Sequential Data)" },
  { value: "hash", label: "HASH — Direct exact equality (=) lookups" },
  { value: "gist", label: "GIST — Generalized Search Tree (Geometric, Range types)" },
];

const VECTOR_OPCLASSES = [
  { value: "vector_cosine_ops", label: "Cosine Distance (<=>) — Default for Semantic Search" },
  { value: "vector_l2_ops", label: "Euclidean L2 Distance (<->)" },
  { value: "vector_ip_ops", label: "Inner Product (<#>)" },
];

export function AddIndexDialog({
  schema,
  table,
  columns,
  isOpen,
  onClose,
  onSuccess,
}: {
  schema: string;
  table: string;
  columns: PgColumn[];
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [indexName, setIndexName] = useState("");
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [method, setMethod] = useState("btree");
  const [isUnique, setIsUnique] = useState(false);
  const [opclass, setOpclass] = useState("vector_cosine_ops");
  const [isCustomName, setIsCustomName] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Initialize defaults when modal opens
  useEffect(() => {
    if (isOpen) {
      const defaultCol = columns[0]?.name || "";
      const isVec = columns[0]?.data_type?.toLowerCase().includes("vector");
      setSelectedColumns(defaultCol ? [defaultCol] : []);
      setMethod(isVec ? "hnsw" : "btree");
      setIsUnique(false);
      setOpclass("vector_cosine_ops");
      setIsCustomName(false);
      setError("");
      if (defaultCol) {
        setIndexName(`idx_${table}_${defaultCol}`.toLowerCase());
      }
    }
  }, [isOpen, table, columns]);

  // Auto-generate name when columns or method change if user hasn't edited name manually
  const handleColumnToggle = (colName: string) => {
    let nextCols: string[];
    if (selectedColumns.includes(colName)) {
      nextCols = selectedColumns.filter((c) => c !== colName);
    } else {
      nextCols = [...selectedColumns, colName];
    }
    setSelectedColumns(nextCols);

    if (!isCustomName) {
      const suffix = nextCols.length > 0 ? nextCols.join("_") : "col";
      setIndexName(`idx_${table}_${suffix}`.toLowerCase());
    }
  };

  const handleMethodChange = (newMethod: string) => {
    setMethod(newMethod);
    if (["hnsw", "ivfflat", "brin", "gin"].includes(newMethod)) {
      setIsUnique(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedColumns.length === 0) {
      setError("Please select at least one column to index.");
      return;
    }
    if (!indexName.trim()) {
      setError("Index name is required.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      await pgCreateIndex(schema, table, {
        index_name: indexName.trim().toLowerCase(),
        columns: selectedColumns,
        method,
        is_unique: isUnique,
        opclass: method === "hnsw" ? opclass : undefined,
      });
      onSuccess();
      onClose();
    } catch (err) {
      setError(describePgError(err));
    } finally {
      setLoading(false);
    }
  };

  const supportsUnique = !["hnsw", "ivfflat", "brin", "gin"].includes(method);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Create Index on ${schema}.${table}`}
      size="md"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <div className="rounded-md border border-danger/30 bg-danger-light/30 p-2.5 text-xs text-danger">
            {error}
          </div>
        )}

        <FormField label="Index Name" required>
          <Input
            value={indexName}
            onChange={(e) => {
              setIndexName(e.target.value);
              setIsCustomName(true);
            }}
            placeholder={`e.g. idx_${table}_column`}
          />
        </FormField>

        <FormField label="Index Method (Algorithm)" required>
          <select
            value={method}
            onChange={(e) => handleMethodChange(e.target.value)}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-none transition-colors"
          >
            {INDEX_METHODS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </FormField>

        {method === "hnsw" && (
          <FormField label="Distance Metric (Vector Opclass)" required>
            <select
              value={opclass}
              onChange={(e) => setOpclass(e.target.value)}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-none transition-colors"
            >
              {VECTOR_OPCLASSES.map((op) => (
                <option key={op.value} value={op.value}>
                  {op.label}
                </option>
              ))}
            </select>
          </FormField>
        )}

        <FormField label="Target Columns" required>
          <div className="max-h-48 overflow-y-auto rounded-md border border-border bg-bg-app/40 p-2 space-y-1">
            {columns.length === 0 ? (
              <p className="text-xs text-text-tertiary p-2">No columns available.</p>
            ) : (
              columns.map((c) => {
                const checked = selectedColumns.includes(c.name);
                return (
                  <label
                    key={c.name}
                    htmlFor={`index-column-${c.name}`}
                    className={`flex items-center justify-between rounded px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                      checked ? "bg-surface font-medium text-text-primary shadow-2xs" : "hover:bg-surface/50 text-text-secondary"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        id={`index-column-${c.name}`}
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleColumnToggle(c.name)}
                        className="rounded border-border text-primary focus:ring-0"
                      />
                      <span className="font-mono">{c.name}</span>
                    </div>
                    <span className="font-mono text-3xs text-text-tertiary">{c.data_type}</span>
                  </label>
                );
              })
            )}
          </div>
          <span className="text-3xs text-text-tertiary mt-1 block">
            Select one or more columns to create a composite or single index.
          </span>
        </FormField>

        {supportsUnique && (
          <div className="rounded-lg border border-border bg-surface p-3">
            <label htmlFor="index-unique" aria-label="Create a unique index" className="flex items-start gap-2.5 cursor-pointer">
              <input
                id="index-unique"
                type="checkbox"
                checked={isUnique}
                onChange={(e) => setIsUnique(e.target.checked)}
                className="mt-0.5 rounded border-border text-primary focus:ring-0"
              />
              <div>
                <span className="text-xs font-semibold text-text-primary block">
                  UNIQUE Index
                </span>
                <span className="text-3xs text-text-secondary">
                  Enforces uniqueness across the indexed column values.
                </span>
              </div>
            </label>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-border mt-2">
          <Button variant="secondary" size="sm" type="button" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" disabled={loading || selectedColumns.length === 0}>
            {loading ? "Creating..." : "Create Index"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
