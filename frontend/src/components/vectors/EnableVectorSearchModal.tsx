"use client";

import { useState, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Sparkles,
  Layers,
  Database,
  ArrowRight,
  ArrowLeft,
  Check,
  CheckCircle2,
  AlertCircle,
  FileCode,
  Sliders,
  Cpu,
  Key,
  Shield,
  Search,
  RefreshCw,
} from "lucide-react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/overlays/Toast";
import {
  apiListDiscoveredVectorRelations,
  apiGenerateVectorProfilePlan,
  apiSaveWorkspaceFilePlan,
  apiApply,
  DiscoveredVectorRelation,
  VectorProfileWizardPlanResult,
} from "@/lib/api";



export function EnableVectorSearchModal({
  isOpen,
  onClose,
  initialRelation,
  editProfile,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  initialRelation?: string;
  editProfile?: any;
  onSuccess?: () => void;
}) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const isEditMode = !!editProfile;
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedRelation, setSelectedRelation] = useState<string>(initialRelation || "");
  const [profileName, setProfileName] = useState<string>("");
  const [profileDesc, setProfileDesc] = useState<string>("");
  const [primaryKey, setPrimaryKey] = useState<string>("id");
  const [embeddingCol, setEmbeddingCol] = useState<string>("embedding");
  const [contentColumns, setContentColumns] = useState<string[]>([]);
  const [distanceMetric, setDistanceMetric] = useState<string>("cosine");
  const [embeddingModel, setEmbeddingModel] = useState<string>("text-embedding-3-small");
  const [dimensions, setDimensions] = useState<number>(1536);
  const [indexMethod, setIndexMethod] = useState<string>("hnsw");
  const [createIndex, setCreateIndex] = useState<boolean>(true);
  const [addColumnIfMissing, setAddColumnIfMissing] = useState<boolean>(true);

  const [isGeneratingPlan, setIsGeneratingPlan] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [planResult, setPlanResult] = useState<VectorProfileWizardPlanResult | null>(null);
  const [error, setError] = useState<string>("");

  const { data: discoveredData } = useQuery({
    queryKey: ["vectors", "discovered-relations"],
    queryFn: ({ signal }) => apiListDiscoveredVectorRelations(signal),
    enabled: isOpen,
  });

  const discoveredItems = useMemo(() => discoveredData?.items || [], [discoveredData?.items]);
  const currentRelationObj = useMemo(
    () => discoveredItems.find((item) => item.relation === selectedRelation),
    [discoveredItems, selectedRelation]
  );

  useEffect(() => {
    if (editProfile) {
      const spec = editProfile.spec || {};
      const meta = editProfile.metadata || {};
      setProfileName(editProfile.name || meta.name || "");
      setSelectedRelation(spec.relation || "");
      setProfileDesc(meta.description || editProfile.description || "");
      setPrimaryKey(spec.primary_key || "id");
      setEmbeddingCol(spec.embedding_column || "embedding");
      setContentColumns(spec.content_columns || []);
      setDistanceMetric(spec.distance_metric || "cosine");
      setEmbeddingModel(spec.embedding_model || "text-embedding-3-small");
      setDimensions(spec.dimensions || 1536);
      setIndexMethod(spec.index?.method || "hnsw");
    } else if (initialRelation && !selectedRelation) {
      setSelectedRelation(initialRelation);
    } else if (!selectedRelation && discoveredItems.length > 0) {
      setSelectedRelation(discoveredItems[0].relation);
    }
  }, [editProfile, initialRelation, selectedRelation, discoveredItems]);

  // When relation changes and not editing, auto-fill sensible defaults
  useEffect(() => {
    if (!editProfile && currentRelationObj) {
      const slug = `${currentRelationObj.table}_vector_profile`.toLowerCase().replace(/[^a-z0-9_]/g, "_");
      setProfileName(slug);
      setProfileDesc(
        currentRelationObj.description
          ? `Semantic search profile for ${currentRelationObj.relation}: ${currentRelationObj.description}`
          : `Semantic search vector profile for ${currentRelationObj.relation}`
      );

      const pkCol = currentRelationObj.columns.find((c) => c.is_primary_key);
      setPrimaryKey(pkCol ? pkCol.name : currentRelationObj.columns[0]?.name || "id");

      const existingVectorCol = currentRelationObj.vector_columns[0];
      if (existingVectorCol) {
        setEmbeddingCol(existingVectorCol.name);
      } else {
        setEmbeddingCol("embedding");
      }

      // Default content columns to text/varchar columns (excluding vector column)
      const textCols = currentRelationObj.columns
        .filter((c) => !c.data_type.toLowerCase().includes("vector") && c.name !== "embedding")
        .slice(0, 4)
        .map((c) => c.name);
      setContentColumns(textCols);
    }
  }, [editProfile, currentRelationObj]);

  const toggleContentColumn = (colName: string) => {
    setContentColumns((prev) =>
      prev.includes(colName) ? prev.filter((c) => c !== colName) : [...prev, colName]
    );
  };

  const handleNextToStep4 = async () => {
    if (!profileName.trim()) {
      setError("Profile name is required");
      return;
    }
    if (contentColumns.length === 0) {
      setError("Select at least one content column for generating embeddings");
      return;
    }

    setIsGeneratingPlan(true);
    setError("");
    try {
      const plan = await apiGenerateVectorProfilePlan({
        name: profileName.trim(),
        description: profileDesc.trim() || undefined,
        relation: selectedRelation,
        primary_key: primaryKey,
        embedding_column: embeddingCol,
        content_columns: contentColumns,
        result_columns: contentColumns,
        embedding_model: embeddingModel,
        dimensions: dimensions,
        distance_metric: distanceMetric,
        index_method: indexMethod,
        add_column_if_missing: addColumnIfMissing,
        create_index: createIndex,
      });
      setPlanResult(plan);
      setStep(4);
    } catch (err: any) {
      setError(err?.message || "Failed to generate vector profile plan");
    } finally {
      setIsGeneratingPlan(false);
    }
  };

  const handleSaveAndApply = async () => {
    if (!planResult) return;
    setIsSaving(true);
    setError("");

    try {
      if (planResult.plan_id) {
        const applyRes = await apiApply(planResult.plan_id, true);
        if (applyRes.errors && applyRes.errors.length > 0) {
          throw new Error(applyRes.errors.join(", "));
        }
      } else {
        const planRes = await apiSaveWorkspaceFilePlan(planResult.target_path, planResult.yaml_content);
        if (planRes?.plan_id) {
          const applyRes = await apiApply(planRes.plan_id, true);
          if (applyRes.errors && applyRes.errors.length > 0) {
            throw new Error(applyRes.errors.join(", "));
          }
        }
      }
      showToast(`Vector profile and migrations successfully applied!`, "success");
      queryClient.invalidateQueries({ queryKey: ["vectors"] });
      queryClient.invalidateQueries({ queryKey: ["pg"] });
      queryClient.invalidateQueries({ queryKey: ["workspace"] });
      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to save and apply vector profile");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditMode ? `Edit Vector Profile: ${profileName}` : "Enable Vector Search on Table (Dynamic Lifecycle)"}
      size="lg"
    >
      <div className="flex flex-col gap-5">
        {/* Step Indicator Header */}
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
            <div className="flex size-6 items-center justify-center rounded-full bg-primary text-white text-2xs font-bold">
              {step}
            </div>
            <span>
              {step === 1 && "Step 1: Select Relation & Identifier"}
              {step === 2 && "Step 2: Choose Content Columns for Embedding"}
              {step === 3 && "Step 3: Embedding Model & pgvector Index"}
              {step === 4 && "Step 4: Review Declarative Bundle & Plan"}
            </span>
          </div>
          <span className="text-3xs font-mono text-text-secondary uppercase tracking-wider">
            Step {step} of 4
          </span>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded border border-danger/30 bg-red-50 p-2.5 text-xs text-danger">
            <AlertCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* STEP 1: Target Relation & Profile Identification */}
        {step === 1 && (
          <div className="flex flex-col gap-4">
            <FormField label="Target PostgreSQL Table" required>
              <select
                value={selectedRelation}
                onChange={(e) => setSelectedRelation(e.target.value)}
                disabled={isEditMode}
                className="w-full rounded border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-none disabled:opacity-75 disabled:cursor-not-allowed"
              >
                {discoveredItems.map((item) => (
                  <option key={item.relation} value={item.relation}>
                    {item.relation} ({item.columns.length} cols
                    {item.has_vector_column ? ", vector ready" : ", no vector col"}
                    {item.is_configured ? " [configured]" : ""})
                  </option>
                ))}
              </select>
            </FormField>

            {currentRelationObj && (
              <div className="rounded-lg border border-border bg-surface-hover/40 p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between text-2xs text-text-secondary font-mono">
                  <span>Schema: {currentRelationObj.schema}</span>
                  <span>Type: {currentRelationObj.type}</span>
                  <span>
                    Status:{" "}
                    {currentRelationObj.has_vector_column ? (
                      <span className="text-success font-medium">pgvector Column Present</span>
                    ) : (
                      <span className="text-warning font-medium">Will add embedding column via DDL</span>
                    )}
                  </span>
                </div>
                {currentRelationObj.description && (
                  <p className="text-3xs text-text-secondary italic">
                    &ldquo;{currentRelationObj.description}&rdquo;
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Vector Profile Slug" required>
                <Input
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="e.g. mart_sales_profile"
                  disabled={isEditMode}
                />
              </FormField>
              <FormField label="Primary Key Column" required>
                <select
                  value={primaryKey}
                  onChange={(e) => setPrimaryKey(e.target.value)}
                  className="w-full rounded border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-none"
                >
                  {currentRelationObj?.columns.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.data_type}) {c.is_primary_key ? "[PK]" : ""}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>

            <FormField label="Embedding Column Name" required>
              <Input
                value={embeddingCol}
                onChange={(e) => setEmbeddingCol(e.target.value)}
                placeholder="embedding"
              />
              <p className="mt-1 text-3xs text-text-secondary">
                The pgvector column holding high-dimensional embeddings (e.g. vector(1536)).
              </p>
            </FormField>

            <FormField label="Profile Description">
              <Input
                value={profileDesc}
                onChange={(e) => setProfileDesc(e.target.value)}
                placeholder="What semantic queries does this vector profile serve?"
              />
            </FormField>
          </div>
        )}

        {/* STEP 2: Content Columns Selection */}
        {step === 2 && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-text-secondary">
                Select columns to concatenate into the embedded document text.
              </p>
              <span className="text-2xs font-mono text-primary">
                {contentColumns.length} selected
              </span>
            </div>

            <div className="max-h-60 overflow-y-auto rounded-lg border border-border bg-surface p-2 space-y-1">
              {currentRelationObj?.columns.map((col) => {
                const isSelected = contentColumns.includes(col.name);
                const isVector = col.data_type.toLowerCase().includes("vector");
                return (
                  <label
                    key={col.name}
                    className={`flex items-center justify-between p-2 rounded cursor-pointer text-xs transition-colors ${
                      isSelected
                        ? "bg-primary/10 text-primary font-medium"
                        : "hover:bg-surface-hover text-text-primary"
                    } ${isVector ? "opacity-40 cursor-not-allowed" : ""}`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={isVector}
                        onChange={() => toggleContentColumn(col.name)}
                        className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary"
                      />
                      <span className="font-mono">{col.name}</span>
                    </div>
                    <span className="text-3xs font-mono text-text-secondary uppercase">
                      {col.data_type}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="rounded border border-border bg-surface-hover/30 p-2.5 text-2xs text-text-secondary">
              <p className="font-semibold text-text-primary mb-1">Embedding Text Representation:</p>
              <p className="font-mono text-3xs text-primary truncate">
                {contentColumns.length > 0
                  ? contentColumns.map((c) => `{${c}}`).join(" · ")
                  : "No columns selected"}
              </p>
            </div>
          </div>
        )}

        {/* STEP 3: Embedding Model & Indexing */}
        {step === 3 && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField label="Embedding Model" required>
                <select
                  value={embeddingModel}
                  onChange={(e) => {
                    setEmbeddingModel(e.target.value);
                    if (e.target.value === "text-embedding-3-small") setDimensions(1536);
                    else if (e.target.value === "text-embedding-3-large") setDimensions(1536);
                  }}
                  className="w-full rounded border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-none"
                >
                  <option value="text-embedding-3-small">OpenAI text-embedding-3-small (1536 dims)</option>
                  <option value="text-embedding-3-large">OpenAI text-embedding-3-large (1536 dims)</option>
                  <option value="bge-m3">BGE-M3 Multilingual (1024 dims)</option>
                </select>
              </FormField>

              <FormField label="Distance Metric" required>
                <select
                  value={distanceMetric}
                  onChange={(e) => setDistanceMetric(e.target.value)}
                  className="w-full rounded border border-border bg-surface px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-none"
                >
                  <option value="cosine">Cosine Similarity (&lt;=&gt;) [Recommended]</option>
                  <option value="l2">Euclidean L2 Distance (&lt;-&gt;)</option>
                  <option value="ip">Inner Product / Dot (&lt;#&gt;)</option>
                </select>
              </FormField>
            </div>

            <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
                <Layers size={14} className="text-primary" />
                <span>PostgreSQL pgvector Indexing (HNSW)</span>
              </div>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createIndex}
                  onChange={(e) => setCreateIndex(e.target.checked)}
                  className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                />
                <span className="text-xs text-text-primary font-medium">
                  Create HNSW index (M=16, ef_construction=64) for sub-millisecond ANN search
                </span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={addColumnIfMissing}
                  onChange={(e) => setAddColumnIfMissing(e.target.checked)}
                  className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                />
                <span className="text-xs text-text-primary">
                  Automatically add <code className="font-mono text-primary">{embeddingCol} ai.vector({dimensions})</code> if not present
                </span>
              </label>
            </div>
          </div>
        )}

        {/* STEP 4: Review Declarative YAML Bundle & DDL */}
        {step === 4 && planResult && (
          <div className="flex flex-col gap-4">
            {planResult.plan_id && (
              <div className="rounded-lg border border-border bg-surface-hover/60 p-3 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-text-primary">Plan Review ID:</span>
                  <span className="font-mono text-primary font-medium">{planResult.plan_id}</span>
                </div>
                {planResult.plan_summary && (
                  <div className="flex items-center gap-2">
                    {Object.entries(planResult.plan_summary).map(([k, v]) => (
                      <span key={k} className="rounded bg-primary/10 px-2 py-0.5 text-2xs font-semibold uppercase text-primary">
                        {k}: {v}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
                <FileCode size={14} className="text-primary" />
                <span>Declarative Vector Profile Bundle: <code>{planResult.target_path}</code></span>
              </div>
              <pre className="rounded-lg border border-border bg-surface-hover/80 p-3 font-mono text-2xs text-text-primary overflow-x-auto max-h-44">
                {planResult.yaml_content}
              </pre>
            </div>

            {planResult.ddl_statements.length > 0 ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
                  <Database size={14} className="text-primary" />
                  <span>DDL Migration Statements ({planResult.ddl_statements.length})</span>
                </div>
                <pre className="rounded-lg border border-border bg-surface-hover/80 p-3 font-mono text-2xs text-text-primary overflow-x-auto max-h-32 text-warning">
                  {planResult.ddl_statements.join("\n\n")}
                </pre>
                <p className="text-2xs text-text-secondary">
                  * Data Platform will automatically execute these DDL migrations in PostgreSQL when you click Apply.
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-border bg-surface/50 p-2.5 text-xs text-text-secondary flex items-center gap-2">
                <CheckCircle2 size={14} className="text-success" />
                <span>Target table already has the vector column and index. No DDL migrations required.</span>
              </div>
            )}

            <div className="rounded-lg border border-success/30 bg-green-50/50 p-3 text-xs text-success flex items-start gap-2">
              <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
              <span>
                Ready to commit to workspace. Clicking <strong>{isEditMode ? "Save & Apply Changes" : "Save & Create Profile"}</strong> will apply the bundle to <code>workspace/{planResult.target_path}</code>.
              </span>
            </div>
          </div>
        )}

        {/* Footer Navigation Buttons */}
        <div className="flex items-center justify-between border-t border-border pt-4">
          {step > 1 ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setStep((s) => (s - 1) as any)}
              disabled={isGeneratingPlan || isSaving}
              className="gap-1.5"
            >
              <ArrowLeft size={13} />
              <span>Back</span>
            </Button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onClose}
              disabled={isGeneratingPlan || isSaving}
            >
              Cancel
            </Button>

            {step < 3 && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setStep((s) => (s + 1) as any)}
                className="gap-1.5"
              >
                <span>Continue</span>
                <ArrowRight size={13} />
              </Button>
            )}

            {step === 3 && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleNextToStep4}
                disabled={isGeneratingPlan}
                className="gap-1.5"
              >
                {isGeneratingPlan ? (
                  <RefreshCw size={13} className="animate-spin" />
                ) : (
                  <Sparkles size={13} />
                )}
                <span>Generate Declarative Plan</span>
              </Button>
            )}

            {step === 4 && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleSaveAndApply}
                disabled={isSaving}
                className="gap-1.5"
              >
                {isSaving ? (
                  <RefreshCw size={13} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={13} />
                )}
                <span>{isSaving ? "Applying..." : isEditMode ? "Save & Apply Changes" : "Save & Create Profile"}</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
