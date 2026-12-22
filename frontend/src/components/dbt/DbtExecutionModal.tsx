"use client";

import { useState, useMemo, useEffect } from "react";
import {
  CheckSquare,
  Code2,
  Play,
  ShieldCheck,
  Search,
  Check,
  Sparkles,
  Table2,
  Eye,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  Terminal,
  Zap,
  Globe,
  Sliders,
  AlertCircle,
  ArrowRight,
  GitBranch,
  Ghost,
} from "lucide-react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import type { ModelSummaryItem, ModelRunAction, ModelRunOptions, ModelRunMode } from "@/lib/api";
import type { LineageData } from "@/components/LineageGraph";

export interface DbtExecutionModalProps {
  isOpen: boolean;
  onClose: () => void;
  action: ModelRunAction;
  currentModelName: string;
  models: ModelSummaryItem[];
  lineage?: LineageData;
  onRun: (options: ModelRunOptions) => void;
}

const ORDERED_LAYERS = ["staging", "dwh", "mart"];

function renderModelIcon(materialized?: string | null, layer?: string | null, size = 14) {
  const effectiveMat = materialized || (layer === "dwh" || layer === "mart" ? "table" : "view");
  if (effectiveMat === "incremental" || effectiveMat === "materialized_view") {
    return <Sparkles size={size} className="shrink-0 text-primary" aria-hidden="true" />;
  }
  if (effectiveMat === "table") {
    return <Table2 size={size} className="shrink-0 text-primary" aria-hidden="true" />;
  }
  if (effectiveMat === "ephemeral") {
    return <Ghost size={size} className="shrink-0 text-primary" aria-hidden="true" />;
  }
  return <Eye size={size} className="shrink-0 text-primary" aria-hidden="true" />;
}

export function DbtExecutionModal({
  isOpen,
  onClose,
  action,
  currentModelName,
  models,
  lineage,
  onRun,
}: DbtExecutionModalProps) {
  const [selectedMode, setSelectedMode] = useState<ModelRunMode>("only");
  const [customTab, setCustomTab] = useState<"checklist" | "syntax">("checklist");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedModels, setSelectedModels] = useState<string[]>(
    currentModelName ? [currentModelName] : []
  );
  const [customSyntax, setCustomSyntax] = useState("");

  // Sync current model when modal opens
  useEffect(() => {
    if (isOpen) {
      setSelectedMode("only");
      setSelectedModels(currentModelName ? [currentModelName] : []);
      setCustomSyntax(currentModelName ? `+${currentModelName}+` : "");
    }
  }, [isOpen, currentModelName]);

  // Current model object details
  const currentModelObj = useMemo(() => {
    return models.find((m) => m.name === currentModelName);
  }, [models, currentModelName]);

  // Upstream / Downstream calculation helper
  const { upstreamModels, downstreamModels } = useMemo(() => {
    if (!lineage?.edges || !currentModelName) {
      return { upstreamModels: [], downstreamModels: [] };
    }
    const validModelNames = new Set(models.map((m) => m.name));
    const up: string[] = [];
    const down: string[] = [];

    // Upstream BFS
    const upQueue = [currentModelName];
    const upVisited = new Set<string>();
    while (upQueue.length > 0) {
      const curr = upQueue.shift()!;
      lineage.edges.forEach((edge) => {
        if (edge.target === curr && !upVisited.has(edge.source)) {
          upVisited.add(edge.source);
          if (validModelNames.has(edge.source)) {
            up.push(edge.source);
          }
          upQueue.push(edge.source);
        }
      });
    }

    // Downstream BFS
    const downQueue = [currentModelName];
    const downVisited = new Set<string>();
    while (downQueue.length > 0) {
      const curr = downQueue.shift()!;
      lineage.edges.forEach((edge) => {
        if (edge.source === curr && !downVisited.has(edge.target)) {
          downVisited.add(edge.target);
          if (validModelNames.has(edge.target)) {
            down.push(edge.target);
          }
          downQueue.push(edge.target);
        }
      });
    }

    return { upstreamModels: up, downstreamModels: down };
  }, [lineage, currentModelName, models]);

  // Smart Dependency Warning: Detect unselected direct parents of selected models
  const missingUpstreams = useMemo(() => {
    if (!lineage?.edges || selectedMode !== "custom" || customTab !== "checklist") {
      return [];
    }
    const validModelNames = new Set(models.map((m) => m.name));
    const missing = new Set<string>();
    selectedModels.forEach((m) => {
      lineage.edges.forEach((edge) => {
        if (edge.target === m && validModelNames.has(edge.source)) {
          if (!selectedModels.includes(edge.source)) {
            missing.add(edge.source);
          }
        }
      });
    });
    return Array.from(missing);
  }, [lineage, selectedMode, customTab, selectedModels, models]);

  // Group filtered models by layer
  const q = searchQuery.trim().toLowerCase();
  const filteredModels = useMemo(() => {
    if (!q) return models;
    return models.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        (m.layer && m.layer.toLowerCase().includes(q))
    );
  }, [models, q]);

  const groupedModels = useMemo(() => {
    const groups: Record<string, ModelSummaryItem[]> = {};
    filteredModels.forEach((m) => {
      const layer = m.layer || "other";
      if (!groups[layer]) groups[layer] = [];
      groups[layer].push(m);
    });

    const orderedKeys = [
      ...ORDERED_LAYERS.filter((l) => groups[l] && groups[l].length > 0),
      ...Object.keys(groups).filter(
        (l) => !ORDERED_LAYERS.includes(l) && groups[l] && groups[l].length > 0
      ),
    ];

    return orderedKeys.map((k) => ({
      layer: k,
      items: groups[k],
    }));
  }, [filteredModels]);

  const toggleModel = (name: string) => {
    setSelectedModels((prev) =>
      prev.includes(name) ? prev.filter((m) => m !== name) : [...prev, name]
    );
  };

  const handleSelectAll = () => {
    setSelectedModels(models.map((m) => m.name));
  };

  const handleClearAll = () => {
    setSelectedModels([]);
  };

  const handleSelectUpstream = () => {
    setSelectedModels((prev) => {
      const s = new Set([...prev, currentModelName, ...upstreamModels]);
      return Array.from(s);
    });
  };

  const handleSelectDownstream = () => {
    setSelectedModels((prev) => {
      const s = new Set([...prev, currentModelName, ...downstreamModels]);
      return Array.from(s);
    });
  };

  const handleAddMissingUpstream = () => {
    setSelectedModels((prev) => Array.from(new Set([...prev, ...missingUpstreams])));
  };

  // Preview generated dbt command
  const previewDbtCommand = useMemo(() => {
    if (selectedMode === "only") {
      return `dbt ${action} --select ${currentModelName}`;
    }
    if (selectedMode === "all") {
      return `dbt ${action}`;
    }
    if (customTab === "syntax") {
      return `dbt ${action} --select ${customSyntax || currentModelName}`;
    }
    return `dbt ${action} --select ${selectedModels.join(" ") || currentModelName}`;
  }, [selectedMode, action, currentModelName, customTab, customSyntax, selectedModels]);

  const isExecutable = useMemo(() => {
    if (selectedMode === "only" || selectedMode === "all") return true;
    if (customTab === "syntax") return Boolean(customSyntax.trim());
    return selectedModels.length > 0;
  }, [selectedMode, customTab, customSyntax, selectedModels]);

  const handleExecute = () => {
    if (!isExecutable) return;

    if (selectedMode === "only") {
      onRun({ mode: "only" });
    } else if (selectedMode === "all") {
      onRun({ mode: "all" });
    } else {
      if (customTab === "syntax") {
        onRun({ mode: "custom", selectExpr: customSyntax.trim() });
      } else {
        onRun({ mode: "custom", models: selectedModels });
      }
    }
    onClose();
  };

  // Handle Enter key for fast execution
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && isExecutable && !(e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault();
      handleExecute();
    }
  };

  const handleModeKeyDown = (e: React.KeyboardEvent, mode: ModelRunMode) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      setSelectedMode(mode);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="xl"
      title={
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            {action === "build" ? <Play size={15} /> : <ShieldCheck size={15} />}
          </div>
          <span className="font-semibold text-base text-text-primary">
            Execute dbt {action === "build" ? "Build" : "Test"}: <code className="font-mono text-primary">{currentModelName}</code>
          </span>
        </div>
      }
    >
      <form className="flex flex-col gap-5 w-full">
        {/* 2-Column Responsive Workspace Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN: Scope Selection (5 cols) */}
          <div className="lg:col-span-5 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-text-secondary flex items-center gap-1.5">
              <Layers size={13} className="text-primary" />
              <span>Select Execution Scope</span>
            </div>

            <div className="space-y-2.5">
              {/* Mode 1: This Model Only */}
              <div
                data-testid="mode-only"
                role="button"
                tabIndex={0}
                aria-pressed={selectedMode === "only"}
                onClick={() => setSelectedMode("only")}
                onKeyDown={(e) => handleModeKeyDown(e, "only")}
                className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-all ${selectedMode === "only"
                    ? "border-primary bg-primary-light/40 shadow-xs ring-1 ring-primary/20"
                    : "border-border bg-surface hover:bg-bg hover:border-border-hover"
                  }`}
              >
                  <input
                    id="dbt-mode-only"
                  type="radio"
                  name="run_mode"
                  checked={selectedMode === "only"}
                  onChange={() => setSelectedMode("only")}
                  className="mt-1 size-4 text-primary focus:ring-primary"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Zap size={14} className="text-primary shrink-0" />
                      <span className="font-semibold text-sm text-text-primary truncate">
                        This Model Only
                      </span>
                    </div>
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary shrink-0">
                      Default
                    </span>
                  </div>
                  <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                    Compile and {action === "build" ? "build" : "test"} <code className="font-mono text-text-primary">{currentModelName}</code> only.
                  </p>
                </div>
              </div>

              {/* Mode 2: All Project Models */}
              <div
                data-testid="mode-all"
                role="button"
                tabIndex={0}
                aria-pressed={selectedMode === "all"}
                onClick={() => setSelectedMode("all")}
                onKeyDown={(e) => handleModeKeyDown(e, "all")}
                className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-all ${selectedMode === "all"
                    ? "border-primary bg-primary-light/40 shadow-xs ring-1 ring-primary/20"
                    : "border-border bg-surface hover:bg-bg hover:border-border-hover"
                  }`}
              >
                  <input
                    id="dbt-mode-all"
                  type="radio"
                  name="run_mode"
                  checked={selectedMode === "all"}
                  onChange={() => setSelectedMode("all")}
                  className="mt-1 size-4 text-primary focus:ring-primary"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Globe size={14} className="text-success shrink-0" />
                    <span className="font-semibold text-sm text-text-primary">
                      All Project Models
                    </span>
                  </div>
                  <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                    Execute all <b>{models.length}</b> models across Staging → DWH → Mart sequentially.
                  </p>
                </div>
              </div>

              {/* Mode 3: Custom Selection */}
              <div
                data-testid="mode-custom"
                role="button"
                tabIndex={0}
                aria-pressed={selectedMode === "custom"}
                onClick={() => setSelectedMode("custom")}
                onKeyDown={(e) => handleModeKeyDown(e, "custom")}
                className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-all ${selectedMode === "custom"
                    ? "border-primary bg-primary-light/40 shadow-xs ring-1 ring-primary/20"
                    : "border-border bg-surface hover:bg-bg hover:border-border-border"
                  }`}
              >
                  <input
                    id="dbt-mode-custom"
                  type="radio"
                  name="run_mode"
                  checked={selectedMode === "custom"}
                  onChange={() => setSelectedMode("custom")}
                  className="mt-1 size-4 text-primary focus:ring-primary"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Sliders size={14} className="text-primary shrink-0" />
                    <span className="font-semibold text-sm text-text-primary">
                      Custom Selection / Selector
                    </span>
                  </div>
                  <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                    Select specific models visually or specify custom dbt node selector (<code className="font-mono">+model</code>, <code className="font-mono">tag:...</code>).
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Interactive Configuration / Overview Panel (7 cols) */}
          <div className="lg:col-span-7">
            {/* Context A: Single Model Overview */}
            {selectedMode === "only" && (
              <div className="rounded-xl border border-border bg-surface p-4 space-y-3.5 h-full flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-border pb-2.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-text-secondary">
                      Execution Scope Summary
                    </span>
                    <span className="text-xs font-mono font-medium text-text-primary">
                      1 target model
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between p-3 rounded-xl bg-bg/60 border border-border">
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-8 items-center justify-center rounded-lg bg-surface border border-border">
                          {renderModelIcon(currentModelObj?.materialized, currentModelObj?.layer, 16)}
                        </div>
                        <div>
                          <p className="text-sm font-mono font-semibold text-text-primary">
                            {currentModelName}
                          </p>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-2xs font-mono font-semibold uppercase px-1.5 py-0.5 rounded bg-surface border border-border text-text-secondary">
                              layer: {currentModelObj?.layer || "dwh"}
                            </span>
                            <span className="text-2xs font-mono font-semibold uppercase px-1.5 py-0.5 rounded bg-surface border border-border text-text-secondary">
                              {currentModelObj?.materialized || "view"}
                            </span>
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-primary bg-primary/10 px-2.5 py-1 rounded-full border border-primary/20">
                        Selected Target
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-xs text-text-secondary">
                      <div className="rounded-xl border border-border bg-surface p-3 space-y-1">
                        <span className="text-2xs uppercase font-bold tracking-wider text-text-secondary">Upstream Dependencies</span>
                        <p className="text-sm font-semibold text-text-primary">
                          {upstreamModels.length} parent models
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-surface p-3 space-y-1">
                        <span className="text-2xs uppercase font-bold tracking-wider text-text-secondary">Downstream Dependents</span>
                        <p className="text-sm font-semibold text-text-primary">
                          {downstreamModels.length} child models
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="text-xs text-text-secondary bg-primary-light/30 border border-primary/20 rounded-lg p-3 flex items-start gap-2">
                  <Zap size={14} className="text-primary shrink-0 mt-0.5" />
                  <span>
                    Fastest execution mode. Runs only <code className="font-mono font-semibold text-text-primary">{currentModelName}</code> without rebuilding existing parent tables.
                  </span>
                </div>
              </div>
            )}

            {/* Context B: All Models Overview */}
            {selectedMode === "all" && (
              <div className="rounded-xl border border-border bg-surface p-4 space-y-3.5 h-full flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-border pb-2.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-text-secondary">
                      Full Workspace Pipeline
                    </span>
                    <span className="text-xs font-mono font-medium text-text-primary">
                      {models.length} models total
                    </span>
                  </div>

                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {ORDERED_LAYERS.map((layer) => {
                      const layerModels = models.filter((m) => (m.layer || "other") === layer);
                      if (layerModels.length === 0) return null;
                      return (
                        <div key={layer} className="rounded-lg border border-border bg-bg/50 p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-2xs font-bold uppercase tracking-wider text-text-secondary">
                              {layer} ({layerModels.length})
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {layerModels.map((m) => (
                              <span
                                key={m.name}
                                className="inline-flex items-center gap-1 text-xs font-mono bg-surface border border-border px-2 py-0.5 rounded-md text-text-primary"
                              >
                                {renderModelIcon(m.materialized, m.layer, 12)}
                                <span>{m.name}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="text-xs text-text-secondary bg-success/10 border border-success/20 rounded-lg p-3 flex items-start gap-2">
                  <Globe size={14} className="text-success shrink-0 mt-0.5" />
                  <span>
                    Executes full project DAG in topological order: <b>Staging</b> → <b>DWH</b> → <b>Mart</b>. Guarantees end-to-end data freshness.
                  </span>
                </div>
              </div>
            )}

            {/* Context C: Custom Workspace (Checklist or Selector) */}
            {selectedMode === "custom" && (
              <div className="rounded-xl border border-border bg-surface p-4 space-y-3 animate-in fade-in duration-150">
                {/* Sub-tabs */}
                <div className="flex items-center justify-between border-b border-border pb-2.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCustomTab("checklist")}
                      className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg transition-colors ${customTab === "checklist"
                          ? "bg-primary-light text-primary border border-primary/30"
                          : "text-text-secondary hover:bg-bg hover:text-text-primary"
                        }`}
                    >
                      <CheckSquare size={13} />
                      <span>Visual Checklist</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomTab("syntax")}
                      className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg transition-colors ${customTab === "syntax"
                          ? "bg-primary-light text-primary border border-primary/30"
                          : "text-text-secondary hover:bg-bg hover:text-text-primary"
                        }`}
                    >
                      <Code2 size={13} />
                      <span>Advanced dbt Selector</span>
                    </button>
                  </div>

                  <span className="text-xs font-medium text-text-secondary">
                    {customTab === "checklist" && (
                      <span>Selected: <b className="text-primary font-mono">{selectedModels.length}</b>/{models.length}</span>
                    )}
                  </span>
                </div>

                {/* Custom Tab 1: Visual Checklist */}
                {customTab === "checklist" && (
                  <div className="space-y-3">
                    {/* Search and Quick Filters */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <div className="relative flex-1">
                        <Search
                          size={13}
                          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
                        />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Filter models by name or layer..."
                          className="w-full rounded-lg border border-border bg-surface py-1.5 pl-8 pr-2.5 text-xs text-text-primary placeholder:text-text-disabled focus:border-primary focus:outline-none"
                        />
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={handleSelectAll}
                          className="rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-bg"
                        >
                          All
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAll}
                          className="rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-bg"
                        >
                          Clear
                        </button>
                        {upstreamModels.length > 0 && (
                          <button
                            type="button"
                            onClick={handleSelectUpstream}
                            className="flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-text-secondary hover:text-primary hover:border-primary hover:bg-primary-light/30"
                            title="Select current model and all upstream parents"
                          >
                            <ArrowUpRight size={12} />
                            <span>+ Upstream</span>
                          </button>
                        )}
                        {downstreamModels.length > 0 && (
                          <button
                            type="button"
                            onClick={handleSelectDownstream}
                            className="flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs font-medium text-text-secondary hover:text-primary hover:border-primary hover:bg-primary-light/30"
                            title="Select current model and all downstream dependents"
                          >
                            <ArrowDownRight size={12} />
                            <span>+ Downstream</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Smart Dependency Helper Banner */}
                    {missingUpstreams.length > 0 && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning animate-in fade-in">
                        <div className="flex items-center gap-2 min-w-0">
                          <AlertCircle size={14} className="shrink-0" />
                          <span className="truncate">
                            <b>{missingUpstreams.length}</b> upstream parent{missingUpstreams.length > 1 ? "s" : ""} unselected (<code className="font-mono text-text-primary">{missingUpstreams.join(", ")}</code>).
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleAddMissingUpstream}
                          className="shrink-0 font-semibold underline hover:text-warning-dark cursor-pointer text-xs"
                        >
                          + Add Missing Parents
                        </button>
                      </div>
                    )}

                    {/* 2-Column Models List */}
                    <div className="max-h-52 overflow-y-auto rounded-lg border border-border bg-bg/40 p-2.5 space-y-3">
                      {groupedModels.length === 0 ? (
                        <div className="p-4 text-center text-xs text-text-secondary">
                          No models matching filter
                        </div>
                      ) : (
                        groupedModels.map(({ layer, items }) => (
                          <div key={layer} className="space-y-1.5">
                            <div className="text-2xs font-bold uppercase tracking-wider text-text-secondary px-1">
                              {layer} ({items.length})
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {items.map((m) => {
                                const isChecked = selectedModels.includes(m.name);
                                return (
                                  <label
                                    key={m.name}
                                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer border ${isChecked
                                        ? "bg-primary-light/60 border-primary/40 text-text-primary"
                                        : "bg-surface border-border hover:bg-surface-hover text-text-secondary"
                                      }`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={() => toggleModel(m.name)}
                                        className="size-3.5 rounded border-border text-primary focus:ring-primary"
                                      />
                                      {renderModelIcon(m.materialized, m.layer, 13)}
                                      <span className="font-mono truncate font-medium text-xs">
                                        {m.name}
                                      </span>
                                    </div>
                                    <span className="text-2xs uppercase font-mono text-text-secondary shrink-0">
                                      {m.materialized || "view"}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* Custom Tab 2: Syntax */}
                {customTab === "syntax" && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label htmlFor="dbt-custom-syntax" className="text-xs font-semibold text-text-secondary">
                        Custom dbt Node Selector Expression
                      </label>
                      <input
                        id="dbt-custom-syntax"
                        type="text"
                        onKeyDown={handleKeyDown}
                        value={customSyntax}
                        onChange={(e) => setCustomSyntax(e.target.value)}
                        placeholder={`e.g. +${currentModelName}+ or tag:finance`}
                        className="w-full rounded-lg border border-border bg-surface py-2 px-3 font-mono text-xs text-text-primary placeholder:text-text-disabled focus:border-primary focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-2xs uppercase font-bold text-text-secondary">
                        Quick Expression Presets:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCustomSyntax(currentModelName)}
                          className="rounded-md border border-border bg-surface px-2 py-1 font-mono text-xs text-text-secondary hover:text-primary hover:border-primary"
                        >
                          {currentModelName}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomSyntax(`+${currentModelName}`)}
                          className="rounded-md border border-border bg-surface px-2 py-1 font-mono text-xs text-text-secondary hover:text-primary hover:border-primary"
                        >
                          +{currentModelName} (Upstream)
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomSyntax(`${currentModelName}+`)}
                          className="rounded-md border border-border bg-surface px-2 py-1 font-mono text-xs text-text-secondary hover:text-primary hover:border-primary"
                        >
                          {currentModelName}+ (Downstream)
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomSyntax(`+${currentModelName}+`)}
                          className="rounded-md border border-border bg-surface px-2 py-1 font-mono text-xs text-text-secondary hover:text-primary hover:border-primary"
                        >
                          +{currentModelName}+ (All Linked)
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Command Preview Box (Full Width) */}
        <div className="flex items-center gap-2.5 rounded-xl border border-border bg-bg-app px-3.5 py-2.5 text-xs text-text-secondary">
          <Terminal size={15} className="text-primary shrink-0" />
          <span className="font-semibold text-text-primary shrink-0">dbt command:</span>
          <code className="font-mono text-primary font-semibold truncate">{previewDbtCommand}</code>
        </div>

        {/* Modal Actions Footer */}
        <div className="flex items-center justify-between border-t border-border pt-3.5">
          <div className="text-xs text-text-secondary flex items-center gap-1.5">
            <GitBranch size={13} className="text-primary" />
            <span>Airflow DAG: <b className="font-mono text-text-primary">adhoc_dbt</b></span>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Cancel (Esc)
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleExecute}
              disabled={!isExecutable}
              className="gap-1.5"
            >
              {action === "build" ? <Play size={13} /> : <ShieldCheck size={13} />}
              <span>{action === "build" ? "Start Build" : "Run Tests"}</span>
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
