"use client";

// dbt Model CRUD — form -> Plan diff review -> Apply (pattern PipelineFormModal).
// Transform được chọn vào DAG qua tags + dbt_selector, nên form này là nơi gắn tag.

import { useMemo, useState } from "react";
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Database, Plus, ShieldCheck, Trash2, Zap } from "lucide-react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/overlays/Toast";
import { apiApply, apiUpsertModelPlan, type PlanResult, ApiError } from "@/lib/api";
import {
  validateModelForm,
  type IndexFormItem,
  type TestRuleItem,
} from "../lib/modelValidation";

export interface ModelDoc {
  name: string;
  spec: Record<string, unknown> | null;
}

interface ModelFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialData?: ModelDoc | null;
  /** Bảng raw sẵn có (dest_table các dlt source) để hint cú pháp source() */
  rawTables?: string[];
  /** Danh sách tên model đã tồn tại để chặn trùng khi tạo mới */
  existingModelNames?: string[];
}

const LAYERS = ["staging", "dwh", "mart"] as const;
const INDEX_TYPES = ["btree", "hash", "gin", "gist", "brin"] as const;

export function ModelFormModal(props: ModelFormModalProps) {
  if (!props.isOpen) return null;
  const modalKey = props.initialData?.name ? `edit_${props.initialData.name}` : "new_model";
  return <ModelFormModalContent key={modalKey} {...props} />;
}

function ModelFormModalContent({
  isOpen, onClose, onSuccess, initialData, rawTables = [], existingModelNames = [],
}: ModelFormModalProps) {
  const { showToast } = useToast();
  const isEdit = Boolean(initialData);
  const initialSpec = initialData?.spec ?? {};

  const [step, setStep] = useState<"form" | "review">("form");
  const [name, setName] = useState(initialData?.name ?? "");
  const [layer, setLayer] = useState<string>(
    typeof initialSpec.layer === "string" ? initialSpec.layer : "staging",
  );
  const [tagsStr, setTagsStr] = useState(
    Array.isArray(initialSpec.tags) ? (initialSpec.tags as string[]).join(", ") : "",
  );
  const [sql, setSql] = useState(typeof initialSpec.sql === "string" ? initialSpec.sql : "");
  const [materialized, setMaterialized] = useState<string>(
    typeof initialSpec.materialized === "string" ? initialSpec.materialized : "",
  );
  const [uniqueKey, setUniqueKey] = useState<string>(
    typeof initialSpec.unique_key === "string"
      ? initialSpec.unique_key
      : Array.isArray(initialSpec.unique_key)
      ? (initialSpec.unique_key as string[]).join(", ")
      : "",
  );
  const [incrementalStrategy, setIncrementalStrategy] = useState<string>(
    typeof initialSpec.incremental_strategy === "string" ? initialSpec.incremental_strategy : "merge",
  );
  const [onSchemaChange, setOnSchemaChange] = useState<string>(
    typeof initialSpec.on_schema_change === "string" ? initialSpec.on_schema_change : "append_new_columns",
  );

  // Data Tests UI state
  const [testRules, setTestRules] = useState<TestRuleItem[]>(() => {
    if (initialSpec.tests && typeof initialSpec.tests === "object") {
      const rules: TestRuleItem[] = [];
      for (const [col, tList] of Object.entries(initialSpec.tests as Record<string, any[]>)) {
        let notNull = false;
        let unique = false;
        let acceptedValues = "";
        if (Array.isArray(tList)) {
          tList.forEach((t) => {
            if (t === "not_null") notNull = true;
            if (t === "unique") unique = true;
            if (typeof t === "object" && t.accepted_values?.values) {
              acceptedValues = t.accepted_values.values.join(", ");
            }
          });
        }
        rules.push({ column: col, notNull, unique, acceptedValues });
      }
      return rules;
    }
    return [];
  });

  const [rls, setRls] = useState<boolean>(initialSpec.rls === true);
  const [indexes, setIndexes] = useState<IndexFormItem[]>(() => {
    if (Array.isArray(initialSpec.indexes)) {
      return (initialSpec.indexes as any[]).map((idx) => ({
        columns: Array.isArray(idx.columns) ? idx.columns.join(", ") : String(idx.columns || ""),
        unique: Boolean(idx.unique),
        type: idx.type || "btree",
      }));
    }
    return [];
  });
  const [planResult, setPlanResult] = useState<PlanResult | null>(null);
  const [planning, setPlanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [lockedReason, setLockedReason] = useState<string | null>(null);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);

  const handleAddIndex = () => {
    setIndexes([...indexes, { columns: "", unique: false, type: "btree" }]);
  };

  const handleRemoveIndex = (idx: number) => {
    setIndexes(indexes.filter((_, i) => i !== idx));
  };

  const handleUpdateIndex = (idx: number, patch: Partial<IndexFormItem>) => {
    setIndexes(indexes.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleAddTestRule = () => {
    setTestRules([...testRules, { column: "", notNull: true, unique: false, acceptedValues: "" }]);
  };

  const handleRemoveTestRule = (idx: number) => {
    setTestRules(testRules.filter((_, i) => i !== idx));
  };

  const handleUpdateTestRule = (idx: number, patch: Partial<TestRuleItem>) => {
    setTestRules(testRules.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const isTableOrIncremental = layer === "dwh" || layer === "mart" || materialized === "table" || materialized === "incremental";
  const isIncremental = materialized === "incremental";
  const trimmedName = name.trim();

  const validation = useMemo(
    () =>
      validateModelForm({
        isEdit,
        name,
        layer,
        materialized,
        uniqueKey,
        incrementalStrategy,
        rls,
        sql,
        indexes,
        testRules,
        existingModelNames,
      }),
    [isEdit, name, layer, materialized, uniqueKey, incrementalStrategy, rls, sql, indexes, testRules, existingModelNames],
  );

  // Only show "required" error for untouched empty Name/SQL after user submits,
  // while showing format/duplicate/column-mismatch errors immediately as they type.
  const visibleNameError =
    validation.nameError && (trimmedName.length > 0 || attemptedSubmit) ? validation.nameError : undefined;
  const visibleSqlError =
    validation.sqlError && (sql.trim().length > 0 || attemptedSubmit) ? validation.sqlError : undefined;
  const visibleUniqueKeyError =
    validation.uniqueKeyError && (uniqueKey.trim().length > 0 || attemptedSubmit)
      ? validation.uniqueKeyError
      : undefined;

  const handlePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    if (validation.hasErrors) {
      showToast(validation.firstError ?? "Please fix validation errors before previewing changes.", "error");
      return;
    }
    const spec: Record<string, unknown> = { layer, sql };
    const tags = tagsStr.split(",").map((t) => t.trim()).filter(Boolean);
    if (tags.length) spec.tags = tags;
    if (materialized) spec.materialized = materialized;
    if (isIncremental) {
      if (uniqueKey.trim()) {
        const ukCols = uniqueKey.split(",").map((c) => c.trim()).filter(Boolean);
        spec.unique_key = ukCols.length > 1 ? ukCols : ukCols[0];
      }
      if (incrementalStrategy) spec.incremental_strategy = incrementalStrategy;
      if (onSchemaChange) spec.on_schema_change = onSchemaChange;
    }
    if (isTableOrIncremental && rls && layer !== "staging") spec.rls = true;

    if (isTableOrIncremental && indexes.length > 0) {
      const formattedIndexes = indexes
        .map((idx) => ({
          columns: idx.columns.split(",").map((c) => c.trim()).filter(Boolean),
          unique: idx.unique,
          type: idx.type,
        }))
        .filter((idx) => idx.columns.length > 0);
      if (formattedIndexes.length > 0) {
        spec.indexes = formattedIndexes;
      }
    }

    if (testRules.length > 0) {
      const testsObj: Record<string, any[]> = {};
      testRules.forEach((rule) => {
        const col = rule.column.trim();
        if (!col) return;
        const list: any[] = [];
        if (rule.notNull) list.push("not_null");
        if (rule.unique) list.push("unique");
        if (rule.acceptedValues.trim()) {
          const vals = rule.acceptedValues.split(",").map((v) => v.trim()).filter(Boolean);
          if (vals.length > 0) {
            list.push({ accepted_values: { values: vals } });
          }
        }
        if (list.length > 0) {
          testsObj[col] = list;
        }
      });
      if (Object.keys(testsObj).length > 0) {
        spec.tests = testsObj;
      }
    }

    setPlanning(true);
    setLockedReason(null);
    try {
      const res = await apiUpsertModelPlan({ name: name.trim(), spec });
      if (res.errors && res.errors.length > 0) {
        showToast(`Configuration error: ${res.errors.join("; ")}`, "error");
        return;
      }
      setPlanResult(res);
      setStep("review");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setPlanning(false);
    }
  };

  const handleApplyPlan = async (force = false) => {
    if (!planResult?.plan_id) return;
    setApplying(true);
    try {
      const res = await apiApply(planResult.plan_id, force);
      if (res.status === "applied") {
        showToast(`Model '${name}' successfully applied to workspace!`, "success");
        onSuccess();
        onClose();
      } else {
        showToast(`Apply failed: ${JSON.stringify(res)}`, "error");
      }
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 423) {
        setLockedReason("Airflow DAG is currently running active tasks. You can choose Force Apply to override immediately.");
      }
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setApplying(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={step === "form" ? (isEdit ? "Edit dbt Model" : "Create dbt Model") : "Workspace Plan Diff Review"}
      size="lg"
    >
      {step === "form" && (
        <form onSubmit={handlePlan} className="space-y-4">
          <div className="grid grid-cols-3 gap-4">
            <FormField
              label="Model Name"
              required
              error={visibleNameError}
            >
              <Input
                id="model-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. stg_shop_orders"
                disabled={isEdit}
                className="font-mono"
              />
            </FormField>
            <FormField label="Layer" required>
              <select
                id="model-layer-select"
                className="h-10 w-full rounded-md border border-border bg-surface px-3 text-sm text-text-primary"
                value={layer}
                onChange={(e) => setLayer(e.target.value)}
              >
                {LAYERS.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Materialized">
              <select
                className="h-10 w-full rounded-md border border-border bg-surface px-3 text-sm text-text-primary"
                value={materialized}
                onChange={(e) => setMaterialized(e.target.value)}
              >
                <option value="">layer default</option>
                <option value="view">view</option>
                <option value="table">table</option>
                <option value="incremental">incremental</option>
                <option value="ephemeral">ephemeral</option>
              </select>
            </FormField>
          </div>

          {/* Incremental Settings */}
          {isIncremental && (
            <div className="rounded-lg border border-primary/20 bg-primary-light/30 p-3.5 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                <Database className="size-3.5" aria-hidden="true" />
                <span>Incremental Strategy Settings (dbt Core Native)</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <FormField
                  label="Unique Key"
                  required={incrementalStrategy !== "append"}
                  error={visibleUniqueKeyError}
                >
                  <Input
                    value={uniqueKey}
                    onChange={(e) => setUniqueKey(e.target.value)}
                    placeholder="e.g. order_id"
                    className={`font-mono text-xs ${visibleUniqueKeyError ? "border-danger focus:ring-danger" : ""}`}
                  />
                </FormField>
                <FormField label="Incremental Strategy">
                  <select
                    value={incrementalStrategy}
                    onChange={(e) => setIncrementalStrategy(e.target.value)}
                    className="h-10 w-full rounded-md border border-border bg-surface px-3 text-xs text-text-primary font-mono"
                  >
                    <option value="merge">merge (Postgres standard)</option>
                    <option value="delete+insert">delete+insert</option>
                    <option value="append">append</option>
                  </select>
                </FormField>
                <FormField label="On Schema Change">
                  <select
                    value={onSchemaChange}
                    onChange={(e) => setOnSchemaChange(e.target.value)}
                    className="h-10 w-full rounded-md border border-border bg-surface px-3 text-xs text-text-primary font-mono"
                  >
                    <option value="append_new_columns">append_new_columns</option>
                    <option value="sync_all_columns">sync_all_columns</option>
                    <option value="fail">fail</option>
                    <option value="ignore">ignore</option>
                  </select>
                </FormField>
              </div>
              <p className="text-2xs text-text-secondary">
                Requires Jinja block in SQL: <code className="font-mono">{"{% if is_incremental() %} where ... {% endif %}"}</code>
              </p>
            </div>
          )}

          {/* Data Tests Configuration */}
          <div className="rounded-lg border border-border bg-surface-light p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
                <span>dbt Generic Data Tests (schema.yml)</span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleAddTestRule}
                className="gap-1 text-2xs h-7"
              >
                <Plus className="size-3" aria-hidden="true" />
                <span>Add Test Rule</span>
              </Button>
            </div>

            {testRules.length === 0 ? (
              <p className="text-2xs text-text-secondary">
                No test rules configured yet. Add test rules (not_null, unique, accepted_values) for dbt to validate data quality automatically.
              </p>
            ) : (
              <div className="space-y-2">
                {testRules.map((rule, i) => {
                  const rowErr = validation.testRuleErrors[i];
                  return (
                    <div key={i} className="space-y-1">
                      <div
                        className={`flex flex-wrap items-center gap-2 rounded-md border bg-surface p-2 ${
                          rowErr ? "border-danger/70" : "border-border/80"
                        }`}
                      >
                        <div className="w-36">
                          <Input
                            value={rule.column}
                            onChange={(e) => handleUpdateTestRule(i, { column: e.target.value })}
                            placeholder="Column name (e.g. id)"
                            className={`font-mono text-xs h-7 ${rowErr ? "border-danger focus:ring-danger" : ""}`}
                          />
                        </div>
                        <label className="flex items-center gap-1 text-xs text-text-secondary cursor-pointer whitespace-nowrap px-1">
                          <input
                            type="checkbox"
                            checked={rule.notNull}
                            onChange={(e) => handleUpdateTestRule(i, { notNull: e.target.checked })}
                            className="rounded border-border text-primary focus:ring-primary size-3.5"
                          />
                          <span>Not Null</span>
                        </label>
                        <label className="flex items-center gap-1 text-xs text-text-secondary cursor-pointer whitespace-nowrap px-1">
                          <input
                            type="checkbox"
                            checked={rule.unique}
                            onChange={(e) => handleUpdateTestRule(i, { unique: e.target.checked })}
                            className="rounded border-border text-primary focus:ring-primary size-3.5"
                          />
                          <span>Unique</span>
                        </label>
                        <div className="flex-1 min-w-36">
                          <Input
                            value={rule.acceptedValues}
                            onChange={(e) => handleUpdateTestRule(i, { acceptedValues: e.target.value })}
                            placeholder="accepted_values (e.g. completed, pending)"
                            className="font-mono text-xs h-7"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveTestRule(i)}
                          className="text-text-secondary hover:text-danger p-1 transition-colors"
                          title="Remove test rule"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      {rowErr && (
                        <p className="flex items-center gap-1 text-2xs text-danger pl-1" role="alert">
                          <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
                          <span>{rowErr}</span>
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {isTableOrIncremental && (
            <div className="rounded-lg border border-border bg-surface-light p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                  <Zap className="size-3.5 text-primary" aria-hidden="true" />
                  <span>PostgreSQL Indexes (Power BI & Query Optimization)</span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleAddIndex}
                  className="gap-1 text-2xs h-7"
                >
                  <Plus className="size-3" aria-hidden="true" />
                  <span>Add Index</span>
                </Button>
              </div>

              {indexes.length === 0 ? (
                <p className="text-2xs text-text-secondary">
                  No indexes configured. Add indexes on foreign keys (e.g. <code className="font-mono">customer_id</code>) or date filters (e.g. <code className="font-mono">updated_at</code>) to accelerate queries.
                </p>
              ) : (
                <div className="space-y-2">
                  {indexes.map((idx, i) => {
                    const rowErr = validation.indexErrors[i];
                    return (
                      <div key={i} className="space-y-1">
                        <div className="flex items-center gap-2">
                          <div className="flex-1">
                            <Input
                              value={idx.columns}
                              onChange={(e) => handleUpdateIndex(i, { columns: e.target.value })}
                              placeholder="Columns (e.g. customer_id, updated_at)"
                              className={`font-mono text-xs h-8 ${rowErr ? "border-danger focus:ring-danger" : ""}`}
                            />
                          </div>
                          <select
                            className="h-8 rounded-md border border-border bg-surface px-2 text-xs text-text-primary font-mono"
                            value={idx.type}
                            onChange={(e) => handleUpdateIndex(i, { type: e.target.value as IndexFormItem["type"] })}
                          >
                            {INDEX_TYPES.map((t) => (
                              <option key={t} value={t}>{t}</option>
                            ))}
                          </select>
                          <label className="flex items-center gap-1.5 text-xs text-text-secondary cursor-pointer whitespace-nowrap px-1">
                            <input
                              type="checkbox"
                              checked={idx.unique}
                              onChange={(e) => handleUpdateIndex(i, { unique: e.target.checked })}
                              className="rounded border-border text-primary focus:ring-primary size-3.5"
                            />
                            <span>Unique</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => handleRemoveIndex(i)}
                            className="text-text-secondary hover:text-danger p-1 transition-colors"
                            title="Remove index"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        {rowErr && (
                          <p className="flex items-center gap-1 text-2xs text-danger pl-1" role="alert">
                            <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
                            <span>{rowErr}</span>
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {isTableOrIncremental && layer !== "staging" && (
            <div
              className={`rounded-lg border bg-surface-light p-3.5 space-y-2 ${
                validation.rlsError ? "border-danger/70" : "border-border"
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                  <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
                  <span>Row-Level Security (Multi-Entity RLS)</span>
                </div>
                <label className="flex items-center gap-1.5 text-xs text-text-primary font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    id="model-rls-toggle"
                    checked={rls}
                    onChange={(e) => setRls(e.target.checked)}
                    className="rounded border-border text-primary focus:ring-primary size-4"
                  />
                  <span>Enable RLS</span>
                </label>
              </div>
              <p className="text-2xs text-text-secondary">
                Isolates data per legal entity for BI viewers (<code className="font-mono">bi_user</code>) based on <code className="font-mono">dwh.dim_user_entity_access</code>. Model query must output an <code className="font-mono">entity_code</code> column.
              </p>
              {validation.rlsError && (
                <p className="flex items-center gap-1 text-2xs text-danger" role="alert">
                  <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
                  <span>{validation.rlsError}</span>
                </p>
              )}
            </div>
          )}

          {/* PII Masking Presets */}
          <div className="rounded-lg border border-primary/20 bg-primary-light/20 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
                <span>PII Data Masking Helpers (dbt Native Macros)</span>
              </div>
              <span className="text-3xs text-text-secondary">Click snippet to insert into SQL</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSql((prev) => prev ? `${prev}\n  {{ mask_email('email') }} AS email,` : "SELECT\n  id,\n  {{ mask_email('email') }} AS email\nFROM {{ source('raw', '...') }}")}
                className="flex items-center gap-1 rounded border border-primary/30 bg-surface px-2 py-1 text-2xs font-mono text-text-primary hover:border-primary hover:text-primary transition-colors cursor-pointer shadow-2xs"
                title="Insert {{ mask_email('email') }}"
              >
                <span>+ Email Mask</span>
              </button>
              <button
                type="button"
                onClick={() => setSql((prev) => prev ? `${prev}\n  {{ mask_phone('phone') }} AS phone,` : "SELECT\n  id,\n  {{ mask_phone('phone') }} AS phone\nFROM {{ source('raw', '...') }}")}
                className="flex items-center gap-1 rounded border border-primary/30 bg-surface px-2 py-1 text-2xs font-mono text-text-primary hover:border-primary hover:text-primary transition-colors cursor-pointer shadow-2xs"
                title="Insert {{ mask_phone('phone') }}"
              >
                <span>+ Phone Mask</span>
              </button>
              <button
                type="button"
                onClick={() => setSql((prev) => prev ? `${prev}\n  {{ mask_national_id('national_id') }} AS national_id,` : "SELECT\n  id,\n  {{ mask_national_id('national_id') }} AS national_id\nFROM {{ source('raw', '...') }}")}
                className="flex items-center gap-1 rounded border border-primary/30 bg-surface px-2 py-1 text-2xs font-mono text-text-primary hover:border-primary hover:text-primary transition-colors cursor-pointer shadow-2xs"
                title="Insert {{ mask_national_id('national_id') }}"
              >
                <span>+ National ID / CCCD</span>
              </button>
              <button
                type="button"
                onClick={() => setSql((prev) => prev ? `${prev}\n  {{ mask_credit_card('card_number') }} AS card_number,` : "SELECT\n  id,\n  {{ mask_credit_card('card_number') }} AS card_number\nFROM {{ source('raw', '...') }}")}
                className="flex items-center gap-1 rounded border border-primary/30 bg-surface px-2 py-1 text-2xs font-mono text-text-primary hover:border-primary hover:text-primary transition-colors cursor-pointer shadow-2xs"
                title="Insert {{ mask_credit_card('card_number') }}"
              >
                <span>+ Credit Card</span>
              </button>
              <button
                type="button"
                onClick={() => setSql((prev) => prev ? `${prev}\n  {{ mask_hash('customer_id') }} AS customer_id,` : "SELECT\n  id,\n  {{ mask_hash('customer_id') }} AS customer_id\nFROM {{ source('raw', '...') }}")}
                className="flex items-center gap-1 rounded border border-primary/30 bg-surface px-2 py-1 text-2xs font-mono text-text-primary hover:border-primary hover:text-primary transition-colors cursor-pointer shadow-2xs"
                title="Insert {{ mask_hash('customer_id') }}"
              >
                <span>+ MD5 Anonymize</span>
              </button>
            </div>
          </div>

          <FormField label="SQL" required error={visibleSqlError}>
            <textarea
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              rows={8}
              spellCheck={false}
              placeholder={"select\n    order_id,\n    amount,\n    updated_at\nfrom {{ source('raw', 'your_raw_table') }}"}
              className={`w-full rounded-md border bg-surface p-3 font-mono text-xs text-text-primary focus:outline-none focus:ring-2 ${
                visibleSqlError
                  ? "border-danger focus:ring-danger"
                  : "border-border focus:ring-primary"
              }`}
            />
          </FormField>
          <p className="text-2xs text-text-secondary">
            Reference RAW tables via <code className="font-mono">{"{{ source('raw', '<table>') }}"}</code>
            {rawTables.length > 0 && (
              <> — available: <span className="font-mono">{rawTables.join(", ")}</span></>
            )}
            . Reference other models via <code className="font-mono">{"{{ ref('model_name') }}"}</code>.
          </p>

          <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
            <Button variant="ghost" type="button" onClick={onClose} disabled={planning}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={planning || validation.hasErrors} className="gap-1.5">
              <Database className="size-3.5" aria-hidden="true" />
              <span>{planning ? "Planning..." : "Preview Changes (Plan)"}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </form>
      )}

      {step === "review" && planResult && (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-surface-light p-4">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <div className="font-mono text-xs font-semibold text-text-primary">
                  PLAN ID: <span className="text-primary">{planResult.plan_id}</span>
                </div>
                <p className="text-2xs text-text-secondary">
                  The following changes will be synchronized into Workspace Bundle & dbt project:
                </p>
              </div>
              <div className="flex items-center gap-2">
                {Boolean(planResult.summary.insert) && (
                  <StatusBadge status="success" label={`+${planResult.summary.insert} Added`} />
                )}
                {Boolean(planResult.summary.update) && (
                  <StatusBadge status="warning" label={`~${planResult.summary.update} Updated`} />
                )}
                {Boolean(planResult.summary.delete) && (
                  <StatusBadge status="danger" label={`-${planResult.summary.delete} Deleted`} />
                )}
              </div>
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto rounded-xl border border-border bg-surface">
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <thead className="text-2xs uppercase text-text-secondary select-none">
                <tr>
                  <th className="sticky top-0 z-20 bg-surface border-b border-border px-4 py-2 font-semibold shadow-2xs">Resource</th>
                  <th className="sticky top-0 z-20 bg-surface border-b border-border px-4 py-2 font-semibold shadow-2xs">Kind</th>
                  <th className="sticky top-0 z-20 bg-surface border-b border-border px-4 py-2 font-semibold shadow-2xs">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle bg-surface">
                {planResult.details.map((item) => (
                  <tr key={item.key} className="hover:bg-surface-hover">
                    <td className="px-4 py-2.5 font-mono font-medium text-text-primary">{item.name}</td>
                    <td className="px-4 py-2.5 text-text-secondary">{item.kind}</td>
                    <td className="px-4 py-2.5">
                      {item.action === "insert" && <StatusBadge status="success" label="INSERT" />}
                      {item.action === "update" && <StatusBadge status="warning" label="UPDATE" />}
                      {item.action === "delete" && <StatusBadge status="danger" label="DELETE" />}
                      {item.action === "no_change" && <StatusBadge status="info" label="NO-CHANGE" showDot={false} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {lockedReason && (
            <div className="flex items-center justify-between rounded-lg border border-warning bg-warning-light p-3 text-xs text-warning">
              <span>{lockedReason}</span>
              <Button variant="danger" size="sm" onClick={() => handleApplyPlan(true)} disabled={applying} className="text-2xs">
                Force Apply
              </Button>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-border pt-4">
            <Button variant="secondary" size="sm" onClick={() => setStep("form")} disabled={applying} className="gap-1.5">
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Back to Form</span>
            </Button>
            <div className="flex items-center gap-3">
              <Button variant="ghost" onClick={onClose} disabled={applying}>
                Close
              </Button>
              <Button variant="primary" onClick={() => handleApplyPlan(false)} disabled={applying} className="gap-1.5">
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                <span>{applying ? "Applying..." : "Confirm & Apply"}</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

export { ModelFormModal as ModelFormDialog };
export type { ModelFormModalProps as ModelFormDialogProps };
