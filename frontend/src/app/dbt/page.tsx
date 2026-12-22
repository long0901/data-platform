"use client";

import { useCallback, useEffect, useMemo, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useKeyboardShortcut } from "@/shared/lib/keyboard";
import {
  Code2,
  FileCode,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Table2,
  ShieldCheck,
  Eye,
  Layers,
  Sparkles,
  GitBranch,
  Ghost,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Database,
  ArrowRight,
  CheckCircle2,
  Link2,
  CheckSquare,
  Save,
  RotateCcw,
  Copy,
  PanelLeft,
} from "lucide-react";
import { useTreePanelCollapse } from "@/shared/lib/persistence";
import { useResizableSidebar } from "@/shared/lib/useResizableSidebar";
import { SidebarResizeHandle } from "@/components/layout/SidebarResizeHandle";
import { LazyMonaco } from "@/components/LazyMonaco";
import LineageGraph, { type LineageData } from "@/components/LineageGraph";
import {
  apiApply,
  apiDeleteModelPlan,
  apiGet,
  apiGetDagRuns,
  apiGetModels,
  apiGetModelDetail,
  apiGetModelCompiled,
  apiGetModelTests,
  apiRunModel,
  apiRunSource,
  apiRunLogs,
  apiUpsertModelPlan,
  apiGetWorkspaceFile,
  apiSaveWorkspaceFilePlan,
  type ModelSummaryItem,
  type ModelDetailItem,
  type ModelRunAction,
  type ModelRunOptions,
} from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { DropdownMenu } from "@/components/ui/overlays/DropdownMenu";
import { Tabs } from "@/components/ui/Tabs";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { ModelFormModal, type ModelDoc } from "@/features/transformations/components/ModelFormDialog";
import RunTerminal from "@/components/RunTerminal";
import { Modal } from "@/components/ui/overlays/Modal";
import { useToast } from "@/components/ui/overlays/Toast";
import { DbtDataPreviewGrid } from "@/components/dbt/DbtDataPreviewGrid";
import { DbtModelTestsTab } from "@/components/dbt/DbtModelTestsTab";
import { DbtJinjaToolbar } from "@/components/dbt/DbtJinjaToolbar";
import { DataTablePreview } from "@/components/ui/data/DataTablePreview";
import { DbtExecutionModal } from "@/components/dbt/DbtExecutionModal";
import { DbtModelLogsTab } from "@/components/dbt/DbtModelLogsTab";
import type { NodeRunStatus } from "@/components/LineageGraph";
import {
  onSpotlightModel,
  onPreviewModel,
  onPrefillDbtModel,
} from "@/lib/platformCopilotBus";

const ORDERED_LAYERS = ["staging", "dwh", "mart"];

type TabKey = "preview" | "sql" | "yaml" | "tests" | "logs";
type RawSourceTabKey = "preview" | "config" | "downstream";
type SelectionKind = "model" | "source";

interface ActiveRunInfo {
  dagId: string;
  runId: string;
  taskId: string;
  action: ModelRunAction | "ingest";
  modelName: string;
}

export interface RawSourceItem {
  id: string; // e.g. "raw.mysql_sales_orders"
  name: string; // e.g. "mysql_sales"
  destTable: string; // e.g. "mysql_sales_orders"
  sourceType: string;
  spec?: any;
}

function renderModelIcon(materialized?: string | null, layer?: string | null, isSelected?: boolean, size = 14) {
  const cls = `shrink-0 ${isSelected ? "text-primary" : "text-text-secondary"}`;
  const effectiveMat = materialized || (layer === "dwh" || layer === "mart" ? "table" : "view");
  if (effectiveMat === "incremental" || effectiveMat === "materialized_view") {
    return <Sparkles size={size} className={cls} aria-hidden="true" />;
  }
  if (effectiveMat === "table") {
    return <Table2 size={size} className={cls} aria-hidden="true" />;
  }
  if (effectiveMat === "ephemeral") {
    return <Ghost size={size} className={cls} aria-hidden="true" />;
  }
  return <Eye size={size} className={cls} aria-hidden="true" />;
}

function DbtPageContent() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const urlModel = searchParams.get("model");
  const urlTab = searchParams.get("tab") as TabKey | null;

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedKind, setSelectedKind] = useState<SelectionKind>("model");
  const [selectedId, setSelectedId] = useState<string | null>(urlModel);
  const [activeTab, setActiveTab] = useState<TabKey>(
    urlTab && ["preview", "sql", "yaml", "tests", "logs"].includes(urlTab) ? urlTab : "preview"
  );
  const [rawSourceTab, setRawSourceTab] = useState<RawSourceTabKey>("preview");
  const { isCollapsed: isSidebarCollapsed, toggleCollapse: toggleSidebarCollapse } =
    useTreePanelCollapse("dp_dbt_sidebar_collapsed");
  const { width: sidebarWidth, isResizing: isResizingSidebar, handleStartResize, handleResetWidth } =
    useResizableSidebar("dp_dbt_sidebar_width");

  const [showLineage, setShowLineage] = useState(true);
  const [isLineageExpanded, setIsLineageExpanded] = useState(false);
  const [rawSourcesExpanded, setRawSourcesExpanded] = useState(false);
  const [expandedLayers, setExpandedLayers] = useState<Record<string, boolean>>({
    staging: false,
    dwh: false,
    mart: false,
    other: false,
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<ModelDoc | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Terminal & Live Node Status Runner State
  const [activeRun, setActiveRun] = useState<ActiveRunInfo | null>(null);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [customRunAction, setCustomRunAction] = useState<ModelRunAction>("build");
  const [customRunModalOpen, setCustomRunModalOpen] = useState(false);
  const [isSavingSql, setIsSavingSql] = useState(false);

  // Direct SQL Save & Apply handler
  const handleSaveSql = async (andBuild = false) => {
    if (!selectedDetail) return;
    setIsSavingSql(true);
    try {
      const spec = { ...selectedDetail.spec, sql: editedSql };
      const planRes = await apiUpsertModelPlan({ name: selectedDetail.name, spec });
      if (planRes.errors && planRes.errors.length > 0) {
        showToast(`Configuration error: ${planRes.errors.join("; ")}`, "error");
        return;
      }
      if (!planRes.plan_id) {
        showToast("No plan ID returned from server", "error");
        return;
      }
      const applyRes = await apiApply(planRes.plan_id, true);
      if (applyRes.status === "applied") {
        showToast(`Model '${selectedDetail.name}' SQL saved successfully!`, "success");
        await Promise.all([
          refetchModels(),
          refetchSelectedDetail(),
          queryClient.invalidateQueries({ queryKey: ["dbt", "model", selectedModelName] }),
          queryClient.invalidateQueries({ queryKey: ["dbt", "lineage"] }),
          queryClient.invalidateQueries({ queryKey: ["workspace", "file", modelYamlPath] }),
        ]);
        if (andBuild) {
          handleExecuteAction("build", selectedDetail.name, { mode: "only" });
        }
      } else {
        showToast(`Save failed: ${JSON.stringify(applyRes)}`, "error");
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setIsSavingSql(false);
    }
  };

  const handleSaveYaml = async (andBuild = false) => {
    if (!modelYamlPath || !selectedDetail) return;
    setIsSavingYaml(true);
    try {
      const planRes = await apiSaveWorkspaceFilePlan(modelYamlPath, editedYaml);
      if (planRes.errors && planRes.errors.length > 0) {
        showToast(`Configuration error: ${planRes.errors.join("; ")}`, "error");
        return;
      }
      if (!planRes.plan_id) {
        showToast("No plan ID returned from server", "error");
        return;
      }
      const applyRes = await apiApply(planRes.plan_id, true);
      if (applyRes.status === "applied") {
        showToast(`Model '${selectedDetail.name}' YAML saved successfully!`, "success");
        await Promise.all([
          refetchModelYaml(),
          refetchModels(),
          queryClient.invalidateQueries({ queryKey: ["dbt", "model", selectedModelName] }),
          queryClient.invalidateQueries({ queryKey: ["dbt", "lineage"] }),
        ]);
        if (andBuild) {
          handleExecuteAction("build", selectedDetail.name, { mode: "only" });
        }
      } else {
        showToast(`Save failed: ${JSON.stringify(applyRes)}`, "error");
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setIsSavingYaml(false);
    }
  };

  const [nodeStatuses, setNodeStatuses] = useState<Record<string, NodeRunStatus>>({});
  const [activeRunDetails, setActiveRunDetails] = useState<
    Record<
      string,
      {
        dagId: string;
        runId: string;
        taskId: string;
        action: string;
        status?: NodeRunStatus;
        timestamp?: string;
      }
    >
  >({});
  const [activeRunTitle, setActiveRunTitle] = useState<string>("");

  // 1. Queries
  const {
    data: modelsData,
    isLoading: modelsLoading,
    error: modelsError,
    refetch: refetchModels,
    isFetching: modelsFetching,
  } = useQuery({
    queryKey: ["dbt", "models"],
    queryFn: () => apiGetModels(),
  });

  const models: ModelSummaryItem[] = useMemo(() => modelsData?.models || [], [modelsData]);

  const { data: lineage } = useQuery({
    queryKey: ["dbt", "lineage"],
    queryFn: ({ signal }) => apiGet<LineageData>("/api/workspace/lineage", signal),
  });

  const { data: sourcesData } = useQuery({
    queryKey: ["workspace", "sources"],
    queryFn: ({ signal }) =>
      apiGet<{ sources?: Array<{ name: string; spec: any; path?: string }>; items?: any[] }>(
        "/api/workspace/sources",
        signal
      ),
  });

  // 2. Fetch Active adhoc_dbt DAG Runs to maintain live status across page refreshes
  const { data: adhocRunsData, refetch: refetchAdhocRuns } = useQuery({
    queryKey: ["airflow", "dag_runs", "adhoc_dbt"],
    queryFn: () => apiGetDagRuns("adhoc_dbt", 5),
    refetchInterval: (query) => {
      const hasActive = query.state.data?.dag_runs?.some(
        (r) => r.state === "running" || r.state === "queued"
      );
      return hasActive ? 2500 : 30000;
    },
  });

  const latestAdhocRun = useMemo(() => {
    return adhocRunsData?.dag_runs?.[0] || null;
  }, [adhocRunsData]);

  // 3. Parse Raw Sources (from dlt sources + lineage raw nodes)
  const rawSources: RawSourceItem[] = useMemo(() => {
    const list: RawSourceItem[] = [];
    const srcList = sourcesData?.sources || sourcesData?.items || [];

    srcList.forEach((s) => {
      const dest = s.spec?.dest_table || s.name;
      const sType = s.spec?.source_type || s.spec?.connection || "dlt ingestion";
      list.push({
        id: `raw.${dest}`,
        name: s.name,
        destTable: dest,
        sourceType: sType,
        spec: s.spec,
      });
    });

    if (lineage?.nodes) {
      lineage.nodes.forEach((n) => {
        if (n.layer === "raw" || n.resource_type === "source") {
          const parts = n.id.split(".");
          const dest = parts.length > 1 ? parts[1] : parts[0];
          if (!list.some((item) => item.id === n.id || item.destTable === dest)) {
            list.push({
              id: n.id.startsWith("raw.") ? n.id : `raw.${n.id}`,
              name: dest,
              destTable: dest,
              sourceType: "raw table",
            });
          }
        }
      });
    }

    return list;
  }, [sourcesData, lineage]);


  // Selected Item references
  const selectedModelName = selectedKind === "model" ? selectedId : null;
  const selectedSeedName = null;

  const selectedSource = useMemo(() => {
    if (selectedKind !== "source" || !selectedId) return null;
    return (
      rawSources.find(
        (s) => s.id === selectedId || s.destTable === selectedId || s.name === selectedId
      ) || null
    );
  }, [selectedKind, selectedId, rawSources]);

  // Selected Model Detail
  const { data: selectedDetail, refetch: refetchSelectedDetail } = useQuery({
    queryKey: ["dbt", "model", selectedModelName],
    queryFn: ({ signal }) => (selectedModelName ? apiGetModelDetail(selectedModelName, signal) : null),
    enabled: Boolean(selectedModelName),
  });

  // Sync active status when an adhoc run is executing or finishes
  useEffect(() => {
    if (!latestAdhocRun) return;
    if (latestAdhocRun.state === "running" || latestAdhocRun.state === "queued") {
      setActiveRunTitle(`dbt execution in progress (${latestAdhocRun.state})`);
      if (selectedDetail?.name) {
        const modelKey = selectedDetail.name;
        setNodeStatuses((prev) => {
          // Do not overwrite a completed status from the live poller/terminal
          if (prev[modelKey] === "success" || prev[modelKey] === "failed") return prev;
          return {
            ...prev,
            [modelKey]: latestAdhocRun.state === "running" ? "running" : "queued",
          };
        });
      }
    } else if (latestAdhocRun.state === "success" || latestAdhocRun.state === "failed") {
      setActiveRunTitle("");
      if (selectedDetail?.name) {
        const modelKey = selectedDetail.name;
        const finalSt: NodeRunStatus = latestAdhocRun.state === "success" ? "success" : "failed";
        setNodeStatuses((prev) => {
          if (prev[modelKey] === "running" || prev[modelKey] === "queued") {
            return { ...prev, [modelKey]: finalSt };
          }
          return prev;
        });
      }
    }
  }, [latestAdhocRun, selectedDetail?.name]);



  // Lắng nghe sự kiện từ Copilot Event Bus với Fail-Fast Entity Guardrail
  useEffect(() => {
    // 1. Spotlight Model
    const unbindSpotlight = onSpotlightModel((payload) => {
      const modelName = payload.modelName;
      if (!modelName) return;

      if (models.length > 0) {
        const found = models.find((m) => m.name.toLowerCase() === modelName.toLowerCase());
        if (!found) {
          showToast(`Notice: Model '${modelName}' does not exist in manifest/bundle.`, "error");
          return;
        }
        setSelectedKind("model");
        setSelectedId(found.name);
        if (found.layer) {
          setExpandedLayers((prev) => ({ ...prev, [found.layer!]: true }));
        }
      } else {
        setSelectedKind("model");
        setSelectedId(modelName);
      }

      const targetTab = (payload.targetTab as TabKey) || "sql";
      if (["preview", "sql", "yaml", "tests", "logs"].includes(targetTab)) {
        setActiveTab(targetTab);
      }
      showToast(`Focused model '${modelName}' in dbt Studio.`, "info");
    });

    // 2. Safe Model Preview (5 rows via dbt show)
    const unbindPreview = onPreviewModel((payload) => {
      const modelName = payload.modelName;
      if (!modelName) return;

      if (models.length > 0) {
        const found = models.find((m) => m.name.toLowerCase() === modelName.toLowerCase());
        if (!found) {
          showToast(`Notice: Model '${modelName}' does not exist in manifest/bundle.`, "error");
          return;
        }
        setSelectedKind("model");
        setSelectedId(found.name);
        if (found.layer) {
          setExpandedLayers((prev) => ({ ...prev, [found.layer!]: true }));
        }
      } else {
        setSelectedKind("model");
        setSelectedId(modelName);
      }

      setActiveTab("preview");
      showToast(`Opening safe model preview for '${modelName}' (5 rows via dbt show)...`, "info");
    });

    // 3. Pre-fill dbt Model Form
    const unbindPrefill = onPrefillDbtModel((payload) => {
      const mName = payload.name || "new_model";
      const mLayer = payload.layer || "staging";
      const mMat = payload.materialized || (mLayer === "dwh" ? "table" : "view");

      setEditingModel({
        name: mName,
        spec: {
          layer: mLayer,
          materialized: mMat,
          unique_key: payload.uniqueKey || "",
          sql: payload.sql || "",
        },
      });
      setModalOpen(true);
      showToast(`Pre-filled dbt model form for '${mName}'.`, "info");
    });

    return () => {
      unbindSpotlight();
      unbindPreview();
      unbindPrefill();
    };
  }, [models, showToast]);

  // Tests query for Tests Tab
  const {
    data: testsData = null,
    isLoading: testsLoading,
    refetch: refetchTests,
  } = useQuery({
    queryKey: ["dbt", "tests", selectedModelName],
    queryFn: () => (selectedModelName ? apiGetModelTests(selectedModelName) : null),
    enabled: Boolean(selectedModelName && activeTab === "tests"),
  });

  // Raw Source Live Data Preview Query
  const {
    data: rawPreviewData,
    isLoading: rawPreviewLoading,
    refetch: refetchRawPreview,
  } = useQuery({
    queryKey: ["pg", "raw", selectedSource?.destTable, "preview"],
    queryFn: ({ signal }) =>
      selectedSource
        ? apiGet<{
          schema: string;
          table: string;
          columns: Array<{ name: string; type: string } | string>;
          rows: unknown[][];
          total_rows?: number;
        }>(`/api/pg/schemas/raw/tables/${selectedSource.destTable}/preview?limit=50`, signal)
        : null,
    enabled: Boolean(selectedKind === "source" && selectedSource?.destTable),
  });

  // Editable SQL state
  const [editedSql, setEditedSql] = useState<string>("");
  const savedSql = String(selectedDetail?.spec?.sql || selectedDetail?.spec?.raw_sql || "");
  const isSqlDirty =
    editedSql.replace(/\r\n/g, "\n").trimEnd() !== savedSql.replace(/\r\n/g, "\n").trimEnd();
  useEffect(() => {
    if (selectedDetail?.spec?.sql != null) {
      setEditedSql(selectedDetail.spec.sql);
    }
  }, [selectedDetail?.spec?.sql, selectedModelName]);

  // Model YAML query and state
  const modelYamlPath =
    selectedDetail?.path ||
    (selectedDetail?.name && selectedDetail?.layer
      ? `transformation/${selectedDetail.layer}/${selectedDetail.name}.yaml`
      : null);

  const {
    data: modelYamlData,
    isLoading: isModelYamlLoading,
    refetch: refetchModelYaml,
  } = useQuery({
    queryKey: ["workspace", "file", modelYamlPath],
    queryFn: ({ signal }) => (modelYamlPath ? apiGetWorkspaceFile(modelYamlPath, signal) : null),
    enabled: Boolean(modelYamlPath && activeTab === "yaml"),
  });

  const [editedYaml, setEditedYaml] = useState<string>("");
  const [isSavingYaml, setIsSavingYaml] = useState(false);

  useEffect(() => {
    if (modelYamlData?.content != null) {
      setEditedYaml(modelYamlData.content);
    }
  }, [modelYamlData?.content, selectedModelName]);

  const handleRefresh = () => {
    refetchModels();
    queryClient.invalidateQueries({ queryKey: ["dbt"] });
    queryClient.invalidateQueries({ queryKey: ["workspace"] });
    queryClient.invalidateQueries({ queryKey: ["pg"] });
    queryClient.invalidateQueries({ queryKey: ["model"] });
  };

  const handleExecuteAction = async (
    action: ModelRunAction,
    name: string,
    options?: ModelRunOptions
  ) => {
    setRunningAction(action);
    try {
      const res = await apiRunModel(name, action, options);

      // Determine all target models involved
      let targetModelNames: string[] = [name];
      if (options?.mode === "all") {
        targetModelNames = models.map((m) => m.name);
      } else if (options?.mode === "custom") {
        if (options.models && options.models.length > 0) {
          targetModelNames = options.models;
        } else {
          targetModelNames = [name];
        }
      }

      // Auto open lineage graph to show live execution
      setShowLineage(true);

      // Set initial live node statuses: single model is running; multi models first running rest queued
      const newStatuses: Record<string, NodeRunStatus> = {};
      const newDetails: Record<
        string,
        {
          dagId: string;
          runId: string;
          taskId: string;
          action: string;
          status?: NodeRunStatus;
          timestamp?: string;
        }
      > = {};
      const nowStr = new Date().toLocaleTimeString();

      targetModelNames.forEach((mName, idx) => {
        const initialSt: NodeRunStatus = targetModelNames.length === 1 ? "running" : idx === 0 ? "running" : "queued";
        newStatuses[mName] = initialSt;
        newDetails[mName] = {
          dagId: res.dag_id,
          runId: res.dag_run_id,
          taskId: res.task_id,
          action,
          status: initialSt,
          timestamp: nowStr,
        };
      });

      setNodeStatuses((prev) => ({ ...prev, ...newStatuses }));
      setActiveRunDetails((prev) => ({ ...prev, ...newDetails }));
      setActiveRunTitle(
        `dbt ${action.toUpperCase()}: ${targetModelNames.length === 1
          ? targetModelNames[0]
          : `${targetModelNames.length} models in progress`
        }`
      );

      showToast(
        action === "preview"
          ? `Previewing '${name}' — running SQL query (dbt show)`
          : action === "test"
            ? `Testing '${name}' — running dbt data quality tests`
            : `Building '${name}' — writing into warehouse`,
        "info",
      );

      // Background Polling Loop for live node status updates
      let pollOffset = 0;
      let hasMissingTableError = false;
      const pollTask = async () => {
        try {
          const logRes = await apiRunLogs(res.dag_id, res.dag_run_id, res.task_id, pollOffset);
          pollOffset = logRes.next_offset;

          const chunk = (logRes.error_summary || "") + (logRes.lines || []).join(" ");
          if (chunk.toLowerCase().includes("does not exist") || chunk.toLowerCase().includes("not found")) {
            hasMissingTableError = true;
          }

          if (logRes.state === "success" || logRes.state === "failed") {
            const finalStatus: NodeRunStatus = logRes.state === "success" ? "success" : "failed";
            setNodeStatuses((prev) => {
              const updated = { ...prev };
              targetModelNames.forEach((m) => {
                updated[m] = finalStatus;
              });
              return updated;
            });
            setActiveRunDetails((prev) => {
              const updated = { ...prev };
              targetModelNames.forEach((m) => {
                if (updated[m]) updated[m] = { ...updated[m], status: finalStatus };
              });
              return updated;
            });
            setActiveRunTitle("");
            let toastMsg = `dbt ${action.toUpperCase()} ${logRes.state === "success" ? "completed successfully!" : "failed!"}`;

            if (action === "test" && logRes.state === "failed") {
              if (hasMissingTableError) {
                toastMsg = "Table does not exist in the database yet. Please click 'Build This Model' before testing!";
              } else if (logRes.error_summary) {
                toastMsg = `dbt TEST failed: ${logRes.error_summary}`;
              }
            } else if (logRes.state === "failed" && logRes.error_summary) {
              toastMsg = `dbt ${action.toUpperCase()} failed: ${logRes.error_summary}`;
            }

            showToast(toastMsg, logRes.state === "success" ? "success" : "error");
            handleRefresh();
            return;
          }
          setTimeout(pollTask, 2000);
        } catch {
          setTimeout(pollTask, 3000);
        }
      };

      setTimeout(pollTask, 1500);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setRunningAction(null);
    }
  };

  const handleRunSourceIngest = async (sourceName: string) => {
    setRunningAction("ingest");
    try {
      const res = await apiRunSource(sourceName, { test: false, with_dbt: false });
      if (res?.dag_id) {
        setShowLineage(true);
        setNodeStatuses((prev) => ({ ...prev, [sourceName]: "running" }));
        setActiveRunTitle(`dlt Ingestion: ${sourceName}`);
        showToast(`Ingestion started for source ${sourceName}`, "info");

        let pollOffset = 0;
        const pollTask = async () => {
          try {
            const logRes = await apiRunLogs(res.dag_id, res.dag_run_id, "dlt_ingest", pollOffset);
            pollOffset = logRes.next_offset;
            if (logRes.state === "success" || logRes.state === "failed") {
              const finalStatus: NodeRunStatus = logRes.state === "success" ? "success" : "failed";
              setNodeStatuses((prev) => ({ ...prev, [sourceName]: finalStatus }));
              setActiveRunTitle("");
              showToast(
                `Ingestion ${logRes.state === "success" ? "completed successfully!" : "failed!"}`,
                logRes.state === "success" ? "success" : "error"
              );
              handleRefresh();
              return;
            }
            setTimeout(pollTask, 2000);
          } catch {
            setTimeout(pollTask, 3000);
          }
        };
        setTimeout(pollTask, 1500);
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setRunningAction(null);
    }
  };

  const handleDeleteModel = async (name: string) => {
    setIsDeleting(true);
    try {
      const plan = await apiDeleteModelPlan(name);
      if (plan.errors && plan.errors.length > 0) {
        showToast(`Delete failed: ${plan.errors.join("; ")}`, "error");
        return;
      }
      if (plan.plan_id) {
        const res = await apiApply(plan.plan_id);
        if (res.status === "applied") {
          showToast(`Model "${name}" deleted.`, "success");
          if (selectedId === name) {
            setSelectedId(null);
          }
          handleRefresh();
        }
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setIsDeleting(false);
      setDeleteConfirm(null);
    }
  };

  const handleInsertJinja = (snippet: string) => {
    setEditedSql((prev) => {
      if (!prev) return snippet;
      return `${prev}\n${snippet}`;
    });
    showToast("Inserted Jinja snippet into SQL Editor", "info");
  };

  // Downstream models calculation from Lineage Edges
  const rawDownstreamModels = useMemo(() => {
    if (!selectedSource || !lineage?.edges) return [];
    const sourceNodeId = selectedSource.id;
    const downstream: string[] = [];
    const queue = [sourceNodeId];
    const visited = new Set<string>();
    while (queue.length > 0) {
      const curr = queue.shift()!;
      lineage.edges.forEach((edge) => {
        if (edge.source === curr && !visited.has(edge.target)) {
          visited.add(edge.target);
          downstream.push(edge.target);
          queue.push(edge.target);
        }
      });
    }
    return downstream;
  }, [selectedSource, lineage]);

  // Filtering
  const q = searchQuery.trim().toLowerCase();

  const filteredRawSources = useMemo(() => {
    if (!q) return rawSources;
    return rawSources.filter(
      (s) =>
        s.id.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.destTable.toLowerCase().includes(q) ||
        s.sourceType.toLowerCase().includes(q)
    );
  }, [rawSources, q]);

  const filteredModels = useMemo(() => {
    if (!models) return [];
    if (!q) return models;
    return models.filter((m: ModelSummaryItem) => {
      const matchName = m.name.toLowerCase().includes(q);
      const matchLayer = m.layer && m.layer.toLowerCase().includes(q);
      return matchName || matchLayer;
    });
  }, [models, q]);

  // Group models by layer
  const groupedModels = useMemo(() => {
    const groups: Record<string, ModelSummaryItem[]> = {};
    filteredModels.forEach((m: ModelSummaryItem) => {
      const layer = m.layer || "other";
      if (!groups[layer]) groups[layer] = [];
      groups[layer].push(m);
    });

    const orderedKeys = [
      ...ORDERED_LAYERS,
      ...Object.keys(groups).filter((l) => !ORDERED_LAYERS.includes(l) && groups[l] && groups[l].length > 0),
    ];

    return orderedKeys.map((k) => ({
      layer: k,
      items: groups[k] || [],
    }));
  }, [filteredModels]);

  const toggleLayerExpand = (layer: string) => {
    setExpandedLayers((prev) => ({ ...prev, [layer]: !prev[layer] }));
  };

  const availableSources = useMemo(() => {
    return rawSources.map((s) => s.destTable);
  }, [rawSources]);

  const availableRefs = useMemo(() => {
    return models.map((m) => m.name);
  }, [models]);

  const tabs: { key: TabKey; label: string }[] = [
    { key: "preview", label: "Preview" },
    { key: "sql", label: "SQL Editor" },
    { key: "yaml", label: "Model YAML" },
    { key: "tests", label: "Schema & Tests" },
    { key: "logs", label: "Execution & Logs" },
  ];

  const rawSourceTabs: { key: RawSourceTabKey; label: string }[] = [
    { key: "preview", label: "Preview" },
    { key: "config", label: "Ingestion Config" },
    { key: "downstream", label: `Downstream Models (${rawDownstreamModels.length})` },
  ];

  useKeyboardShortcut("mod+s", (event) => {
    if (activeTab === "sql" && selectedDetail) {
      event.preventDefault();
      void handleSaveSql(false);
    } else if (activeTab === "yaml" && selectedDetail && modelYamlPath) {
      event.preventDefault();
      void handleSaveYaml(false);
    }
  }, { ignoreEditable: false, preventDefault: false });

  // Active node for Lineage Graph highlight
  const lineageSelectedNodeId = useMemo(() => {
    if (selectedKind === "source" && selectedSource) {
      return selectedSource.id;
    }
    return selectedModelName;
  }, [selectedKind, selectedSource, selectedModelName]);

  return (
    <div className="flex h-screen-minus-topbar overflow-hidden">
      {/* Left Tree Panel (Exact Postgres Style with RAW Sources & Models) */}
      <aside
        style={{ width: isSidebarCollapsed ? undefined : `${sidebarWidth}px` }}
        className={`shrink-0 border-r border-border bg-surface flex-col h-full select-none relative ${
          isSidebarCollapsed ? "hidden" : "hidden md:flex"
        } ${isResizingSidebar ? "transition-none" : "transition-width duration-75"}`}
      >
        <div className="flex flex-col gap-4 overflow-y-auto p-4 flex-1">
          {/* Search Box */}
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search models, sources..."
              className="w-full rounded-md border border-border bg-bg-app py-2 pl-8 pr-2.5 text-13 text-text-primary placeholder:text-text-disabled focus:border-primary focus:bg-surface focus:outline-none"
            />
          </div>

          {/* Section Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers size={18} className="text-primary shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold text-text-primary whitespace-nowrap">dbt Studio</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleRefresh}
                aria-label="Refresh"
                className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
              >
                <RefreshCw
                  size={14}
                  className={modelsFetching ? "animate-spin" : ""}
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                id="btn-dbt-collapse-sidebar"
                onClick={toggleSidebarCollapse}
                aria-label="Collapse models catalog"
                title="Collapse models catalog"
                className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
              >
                <PanelLeft size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Subheader MODELS & SOURCES with + New Model */}
          <div className="mb-1.5 flex items-center justify-between border-b border-border px-2 pb-2">
            <span className="text-2xs font-bold uppercase tracking-wider text-text-secondary">
              MODELS & SOURCES
            </span>
            <button
              type="button"
              id="dbt-new-button"
              onClick={() => {
                setEditingModel(null);
                setModalOpen(true);
              }}
              className="flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-primary transition-colors cursor-pointer"
            >
              <Plus size={16} aria-hidden="true" />
              <span>New</span>
            </button>
          </div>

          <div className="space-y-3">
            {/* 1. SOURCES Collapsible Group */}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => setRawSourcesExpanded((prev) => !prev)}
                className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary hover:bg-bg/50 cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  {rawSourcesExpanded || Boolean(searchQuery.trim()) ? <ChevronDown size={14} className="text-text-secondary shrink-0" /> : <ChevronRight size={14} className="text-text-secondary shrink-0" />}
                  <Layers size={14} className="text-text-secondary shrink-0" aria-hidden="true" />
                  <span>SOURCES</span>
                </div>
                <span className="text-3xs font-mono font-normal text-text-disabled">
                  {filteredRawSources.length}
                </span>
              </button>

              {(rawSourcesExpanded || Boolean(searchQuery.trim())) && (
                <ul className="space-y-0.5 pl-3">
                  {filteredRawSources.length === 0 ? (
                    <li className="px-2.5 py-1.5 text-xs text-text-disabled italic">No raw sources</li>
                  ) : (
                    filteredRawSources.map((src) => {
                      const isSelected =
                        selectedKind === "source" &&
                        (selectedId === src.id || selectedId === src.destTable);
                      return (
                        <li key={src.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedKind("source");
                              setSelectedId(src.id);
                            }}
                            className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-13 transition-colors ${
                              isSelected
                                ? "bg-primary-light font-semibold text-primary"
                                : "text-text-secondary hover:bg-bg hover:text-text-primary"
                            }`}
                          >
                            <Database
                              size={14}
                              className={`shrink-0 ${isSelected ? "text-primary" : "text-text-secondary"
                                }`}
                              aria-hidden="true"
                            />
                            <span className={`truncate font-normal ${isSelected ? "font-semibold text-primary" : "text-text-primary"}`}>{src.id}</span>
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              )}
            </div>

            {/* 2. MODELS Collapsible Groups (STAGING, DWH, MART) */}
            {modelsLoading && models.length === 0 ? (
              <div className="p-4 text-center text-xs text-text-secondary">Loading models...</div>
            ) : (
              groupedModels.map(({ layer, items }) => {
                const isExp = Boolean(searchQuery.trim()) ? true : (expandedLayers[layer] ?? false);
                return (
                  <div key={layer} className="space-y-0.5">
                    {/* Layer Header */}
                    <button
                      type="button"
                      onClick={() => toggleLayerExpand(layer)}
                      className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary hover:bg-bg/50 cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        {isExp ? <ChevronDown size={14} className="text-text-secondary shrink-0" /> : <ChevronRight size={14} className="text-text-secondary shrink-0" />}
                        <Layers size={14} className="text-text-secondary shrink-0" aria-hidden="true" />
                        <span className="uppercase">{layer}</span>
                      </div>
                      <span className="text-3xs font-mono font-normal text-text-disabled">
                        {items.length}
                      </span>
                    </button>

                    {/* Items */}
                    {isExp && (
                      <ul className="space-y-0.5 pl-3">
                        {items.length === 0 ? (
                          <li className="px-2.5 py-1.5 text-xs text-text-disabled italic">No models</li>
                        ) : (
                          items.map((m: ModelSummaryItem) => {
                            const isSelected = selectedKind === "model" && selectedId === m.name;
                            const mat = m.materialized || (layer === "dwh" || layer === "mart" ? "table" : "view");
                            return (
                              <li key={m.name}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedKind("model");
                                    setSelectedId(m.name);
                                  }}
                                  className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-13 transition-colors ${
                                    isSelected
                                      ? "bg-primary-light font-semibold text-primary"
                                      : "text-text-secondary hover:bg-bg hover:text-text-primary"
                                  }`}
                                >
                                  {renderModelIcon(mat, layer, isSelected, 14)}
                                  <span className={`truncate font-normal ${isSelected ? "font-semibold text-primary" : "text-text-primary"}`}>{m.name}</span>
                                </button>
                              </li>
                            );
                          })
                        )}
                      </ul>
                    )}
                  </div>
                );
              })
            )}

          </div>
        </div>
        <SidebarResizeHandle
          onMouseDown={handleStartResize}
          onDoubleClick={handleResetWidth}
        />
      </aside>

      {/* Main Content Area (Exact Postgres Style) */}
      <div className="flex flex-1 min-w-0 flex-col gap-5 overflow-y-auto overflow-x-hidden bg-bg-app p-4 sm:p-6">
        {isSidebarCollapsed && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn-dbt-expand-sidebar"
              onClick={toggleSidebarCollapse}
              title="Expand models catalog"
              aria-label="Expand models catalog"
              className="hidden md:flex size-7 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-light transition-colors cursor-pointer"
            >
              <PanelLeft size={16} />
            </button>
            <span className="text-xs text-text-secondary font-mono">Models & Sources</span>
          </div>
        )}
        {selectedId ? (
          <>
            {/* Top: Compact Lineage Graph with Toggle (Syncs 2-way with both Sources & Models) */}
            {showLineage && lineage && lineage.nodes.length > 0 && (
          <div className="space-y-1.5">
            <LineageGraph
              data={lineage}
              selectedNodeId={lineageSelectedNodeId}
              onSelectNode={(id) => {
                if (
                  id.startsWith("raw.") ||
                  rawSources.some((s) => s.id === id || s.destTable === id)
                ) {
                  setSelectedKind("source");
                  setSelectedId(id.startsWith("raw.") ? id : `raw.${id}`);
                } else {
                  setSelectedKind("model");
                  setSelectedId(id);
                }
              }}
              isExpanded={isLineageExpanded}
              onToggleExpand={() => setIsLineageExpanded((prev) => !prev)}
              nodeStatuses={nodeStatuses}
              activeRunTitle={activeRunTitle}
              onOpenLogs={() => setActiveTab("logs")}
              runningAction={runningAction}
            />
          </div>
        )}

        {/* View A: Selected RAW Source Details */}
        {selectedKind === "source" && selectedSource ? (
          <div className="space-y-4">
            {/* Header for Raw Source */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
              <div className="space-y-1">
                {/* Breadcrumb Header */}
                <div className="flex items-center gap-1.5 text-13 text-text-secondary">
                  <span>dbt</span>
                  <span>/</span>
                  <span className="text-text-secondary">raw</span>
                  <span>/</span>
                  <span className="font-semibold text-text-primary">
                    {selectedSource.destTable}
                  </span>
                </div>

                {/* Title Row */}
                <div className="flex items-center gap-2.5">
                  <Database size={18} className="shrink-0 text-primary" aria-hidden="true" />
                  <h1 className="text-xl font-bold tracking-tight text-text-primary font-mono break-all">
                    raw.{selectedSource.destTable}
                  </h1>
                  <span className="rounded border border-border bg-surface px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-text-secondary">
                    RAW SOURCE
                  </span>
                  <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-2xs text-text-secondary">
                    {selectedSource.sourceType}
                  </span>
                </div>
              </div>

              {/* Action Toolbar on Header */}
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowLineage((prev) => !prev)}
                  className="flex items-center gap-1.5 text-text-secondary"
                  title="Toggle Lineage Graph"
                >
                  <GitBranch size={14} aria-hidden="true" />
                  <span>{showLineage ? "Hide Lineage" : "Show Lineage"}</span>
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleRunSourceIngest(selectedSource.name)}
                  disabled={runningAction === "ingest"}
                  className="flex items-center gap-1.5"
                >
                  <Play size={14} aria-hidden="true" />
                  <span>Run Ingestion</span>
                </Button>
                {rawDownstreamModels.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleExecuteAction("build", rawDownstreamModels[0])}
                    className="flex items-center gap-1.5 text-text-secondary hover:text-text-primary"
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    <span>Build Downstream</span>
                  </Button>
                )}
              </div>
            </div>

            {/* Underline Tabs Navigation for Raw Source */}
            <Tabs tabs={rawSourceTabs.map((tab) => ({ id: tab.key, label: tab.label }))} activeTab={rawSourceTab} onChange={(key) => setRawSourceTab(key as RawSourceTabKey)} ariaLabel="Raw source tabs" />

            {/* Tab 1: Raw Preview */}
            {rawSourceTab === "preview" && (
              <div className="flex flex-col">
                <DataTablePreview
                  tableName={`raw.${selectedSource.destTable}`}
                  columns={
                    rawPreviewData?.columns?.map((c) => (typeof c === "string" ? c : c.name)) || []
                  }
                  rows={rawPreviewData?.rows || []}
                  totalRows={rawPreviewData?.total_rows}
                  loading={rawPreviewLoading}
                  onRefresh={() => refetchRawPreview()}
                  actions={
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleRunSourceIngest(selectedSource.name)}
                      className="gap-1 text-xs"
                    >
                      <Play size={13} aria-hidden="true" />
                      <span>Run Ingestion</span>
                    </Button>
                  }
                />
              </div>
            )}

            {/* Tab 2: Ingestion Config */}
            {rawSourceTab === "config" && (
              <div className="rounded-xl border border-border bg-surface shadow-xs p-5 space-y-4">
                <h3 className="text-sm font-semibold text-text-primary">
                  dlt Ingestion Source Configuration
                </h3>
                <div className="overflow-hidden rounded-lg border border-border">
                  <table className="w-full text-left text-xs">
                    <tbody>
                      <tr className="border-b border-border bg-bg/50">
                        <td className="px-4 py-2.5 font-medium text-text-secondary w-48">Source Name</td>
                        <td className="px-4 py-2.5 font-mono text-text-primary">{selectedSource.name}</td>
                      </tr>
                      <tr className="border-b border-border">
                        <td className="px-4 py-2.5 font-medium text-text-secondary">Destination Schema & Table</td>
                        <td className="px-4 py-2.5 font-mono text-primary font-semibold">
                          raw.{selectedSource.destTable}
                        </td>
                      </tr>
                      <tr className="border-b border-border bg-bg/50">
                        <td className="px-4 py-2.5 font-medium text-text-secondary">Source Type</td>
                        <td className="px-4 py-2.5 font-mono text-text-primary">{selectedSource.sourceType}</td>
                      </tr>
                      <tr className="border-b border-border">
                        <td className="px-4 py-2.5 font-medium text-text-secondary">Write Disposition</td>
                        <td className="px-4 py-2.5 font-mono text-text-primary">
                          {selectedSource.spec?.write_disposition || "merge"}
                        </td>
                      </tr>
                      <tr className="border-b border-border bg-bg/50">
                        <td className="px-4 py-2.5 font-medium text-text-secondary">Primary Key</td>
                        <td className="px-4 py-2.5 font-mono text-text-primary">
                          {selectedSource.spec?.primary_key || "None"}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-medium text-text-secondary">Incremental Cursor</td>
                        <td className="px-4 py-2.5 font-mono text-text-primary">
                          {selectedSource.spec?.incremental_key || "None (Full scan/append)"}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Tab 3: Downstream Models */}
            {rawSourceTab === "downstream" && (
              <div className="rounded-xl border border-border bg-surface shadow-xs p-5 space-y-4">
                <h3 className="text-sm font-semibold text-text-primary">
                  Direct Downstream Models (Staging Layer)
                </h3>
                <p className="text-xs text-text-secondary">
                  The following models read directly from{" "}
                  <code className="font-mono text-primary">{`source('raw', '${selectedSource.destTable}')`}</code>.
                </p>
                {rawDownstreamModels.length === 0 ? (
                  <div className="p-6 text-center text-xs text-text-secondary border border-dashed border-border rounded-lg">
                    No downstream dbt models currently read from this raw source table.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {rawDownstreamModels.map((mName) => {
                      const mDoc = models.find((m) => m.name === mName);
                      const layer = mDoc?.layer || "staging";
                      const mat = mDoc?.materialized || (layer === "dwh" || layer === "mart" ? "table" : "view");
                      return (
                        <div
                          key={mName}
                          className="flex items-center justify-between rounded-lg border border-border bg-bg/50 p-3 hover:border-primary/50 transition-colors"
                        >
                          <div className="flex items-center gap-2 truncate">
                            {renderModelIcon(mDoc?.materialized, layer, false, 16)}
                            <div className="truncate">
                              <p className="text-xs font-semibold font-mono text-text-primary truncate">
                                {mName}
                              </p>
                              <p className="text-3xs uppercase tracking-wider text-text-secondary">
                                {layer} • {mat}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedKind("model");
                              setSelectedId(mName);
                            }}
                            className="flex size-7 items-center justify-center rounded border border-border bg-surface text-text-secondary hover:text-primary hover:border-primary transition-colors cursor-pointer shadow-2xs"
                            title="View this model"
                          >
                            <ArrowRight size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : selectedKind === "model" && selectedDetail ? (
          /* View B: Selected dbt Model Details */
          <div className="space-y-4">
            {/* Header with Breadcrumb, Title and Action Toolbar */}
            <div className="flex flex-col gap-3.5 xl:flex-row xl:items-start xl:justify-between border-b border-border pb-4">
              <div className="min-w-0 flex-1 space-y-1">
                {/* Breadcrumb Header */}
                <div className="flex items-center gap-1.5 text-13 text-text-secondary">
                  <span>dbt</span>
                  <span>/</span>
                  <span className="text-text-secondary">
                    {selectedDetail.layer || "models"}
                  </span>
                  <span>/</span>
                  <span className="font-semibold text-text-primary">
                    {selectedDetail.name}
                  </span>
                </div>

                {/* Title Row */}
                <div className="flex flex-wrap items-center gap-2.5">
                  {renderModelIcon(selectedDetail.spec?.materialized, selectedDetail.layer, true, 18)}
                  <h1 className="text-xl font-bold tracking-tight text-text-primary font-mono break-all">
                    {selectedDetail.name}
                  </h1>
                  <span className="rounded border border-border bg-surface px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-text-secondary">
                    {selectedDetail.spec?.materialized ?? (selectedDetail.layer === "dwh" || selectedDetail.layer === "mart" ? "TABLE" : "VIEW")}
                  </span>
                  {Boolean(selectedDetail.spec?.unique_key) && (
                    <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-2xs text-text-secondary">
                      PK:{" "}
                      {Array.isArray(selectedDetail.spec?.unique_key)
                        ? (selectedDetail.spec?.unique_key as string[]).join(", ")
                        : String(selectedDetail.spec?.unique_key)}
                    </span>
                  )}
                </div>
              </div>

              {/* Action Toolbar on Header: Max 3 primary actions + 3-dots Dropdown Menu */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowLineage((prev) => !prev)}
                  className="flex items-center gap-1.5 text-text-secondary"
                  title="Toggle Lineage Graph"
                >
                  <GitBranch size={14} aria-hidden="true" />
                  <span>{showLineage ? "Hide Lineage" : "Show Lineage"}</span>
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleExecuteAction("test", selectedDetail.name, { mode: "only" })}
                  disabled={runningAction === "test"}
                  className="flex items-center gap-1.5 text-text-secondary hover:text-text-primary"
                  title="Run tests on this model only"
                >
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>Test This Model</span>
                </Button>

                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleExecuteAction("build", selectedDetail.name, { mode: "only" })}
                  disabled={runningAction === "build"}
                  className="flex items-center gap-1.5"
                  title="Build this model only"
                >
                  <Play size={14} aria-hidden="true" />
                  <span>Build This Model</span>
                </Button>

                <DropdownMenu
                  items={[
                    {
                      label: "Edit Model Config",
                      icon: <Pencil size={14} aria-hidden="true" />,
                      onClick: () => {
                        setEditingModel({
                          name: selectedDetail.name,
                          spec: selectedDetail.spec,
                        });
                        setModalOpen(true);
                      },
                    },
                    {
                      label: "Delete Model",
                      icon: <Trash2 size={14} aria-hidden="true" />,
                      onClick: () => setDeleteConfirm(selectedDetail.name),
                      danger: true,
                    },
                  ]}
                  variant="secondary"
                  ariaLabel="More model actions"
                />
              </div>
            </div>

            {/* Standard Underline Tabs Navigation */}
            <Tabs
              tabs={tabs.map((tab) => {
                const currentModelStatus = selectedDetail ? nodeStatuses[selectedDetail.name] : undefined;
                const isLogsTabWithStatus = tab.key === "logs" && Boolean(currentModelStatus);
                return {
                  id: tab.key,
                  label: tab.label,
                  badge: isLogsTabWithStatus ? (
                    <span
                      aria-label={`Model status: ${currentModelStatus}`}
                      className={`size-2 rounded-full ${currentModelStatus === "running" ? "bg-warning animate-ping" : currentModelStatus === "success" ? "bg-success" : currentModelStatus === "failed" ? "bg-danger" : "bg-warning"}`}
                    />
                  ) : undefined,
                };
              })}
              activeTab={activeTab}
              onChange={(key) => setActiveTab(key as TabKey)}
              ariaLabel="dbt model tabs"
            />

            {/* Tab 1: Preview */}
            {activeTab === "preview" && (
              <div className="flex flex-col">
                <DbtDataPreviewGrid
                  modelName={selectedDetail.name}
                  layer={selectedDetail.layer || "dwh"}
                  materialized={selectedDetail.spec?.materialized ?? "view"}
                />
              </div>
            )}

            {/* Tab 2: SQL Editor */}
            {activeTab === "sql" && (
              <div className="rounded-xl border border-border bg-surface shadow-xs overflow-hidden">
                {/* Header Action Bar with Save / Discard */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-bg/50 px-4 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <FileCode size={14} className="text-primary" />
                    <span className="font-semibold text-text-primary">Source Jinja SQL Template</span>
                    <span className="text-2xs text-text-secondary font-normal">
                      (Supports <code className="font-mono text-primary font-medium">ref()</code> and <code className="font-mono text-primary font-medium">source()</code> macros)
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {isSqlDirty && (
                      <span className="flex items-center gap-1 text-2xs font-semibold text-warning bg-warning/10 px-2 py-0.5 rounded border border-warning/30 animate-pulse">
                        <span className="size-1.5 rounded-full bg-warning" />
                        Unsaved changes
                      </span>
                    )}

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setEditedSql(savedSql)}
                      disabled={isSavingSql || !isSqlDirty}
                      className="h-7 text-xs gap-1"
                    >
                      <RotateCcw size={12} />
                      <span>Discard</span>
                    </Button>

                    <Button
                      variant={isSqlDirty ? "primary" : "secondary"}
                      size="sm"
                      onClick={() => handleSaveSql(false)}
                      disabled={isSavingSql || !isSqlDirty}
                      className="h-7 text-xs gap-1 font-semibold"
                    >
                      <Save size={12} />
                      <span>{isSavingSql ? "Saving..." : "Save Changes (Ctrl+S)"}</span>
                    </Button>
                  </div>
                </div>

                {/* Jinja Helper Toolbar */}
                <DbtJinjaToolbar
                  sources={availableSources}
                  models={availableRefs}
                  onInsertSnippet={handleInsertJinja}
                />
                <div className="border-t border-border">
                  <LazyMonaco
                    value={editedSql}
                    onChange={(val) => setEditedSql(val || "")}
                    language="sql"
                    height="500px"
                  />
                </div>
              </div>
            )}

            {/* Tab 3: Model YAML Editor */}
            {activeTab === "yaml" && (
              <div className="rounded-xl border border-border bg-surface shadow-xs overflow-hidden">
                {/* Header Action Bar with Save / Discard */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-bg/50 px-4 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <FileCode size={14} className="text-primary" />
                    <span className="font-semibold text-text-primary">Declarative YAML Spec</span>
                    {modelYamlPath && (
                      <span className="text-2xs font-mono text-text-secondary bg-bg px-2 py-0.5 rounded border border-border">
                        {modelYamlPath}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {modelYamlData?.content && editedYaml !== modelYamlData.content && (
                      <span className="flex items-center gap-1 text-2xs font-semibold text-warning bg-warning/10 px-2 py-0.5 rounded border border-warning/30 animate-pulse">
                        <span className="size-1.5 rounded-full bg-warning" />
                        Unsaved changes
                      </span>
                    )}

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setEditedYaml(modelYamlData?.content || "")}
                      disabled={isSavingYaml || !modelYamlData?.content || editedYaml === modelYamlData.content}
                      className="h-7 text-xs gap-1"
                    >
                      <RotateCcw size={12} />
                      <span>Discard</span>
                    </Button>

                    <Button
                      variant={modelYamlData?.content && editedYaml !== modelYamlData.content ? "primary" : "secondary"}
                      size="sm"
                      onClick={() => handleSaveYaml(false)}
                      disabled={isSavingYaml || !modelYamlData?.content || editedYaml === modelYamlData.content}
                      className="h-7 text-xs gap-1 font-semibold"
                    >
                      <Save size={12} />
                      <span>{isSavingYaml ? "Saving..." : "Save Changes (Ctrl+S)"}</span>
                    </Button>

                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleSaveYaml(true)}
                      disabled={isSavingYaml}
                      className="h-7 text-xs gap-1 font-semibold"
                    >
                      <Play size={12} />
                      <span>Save & Build</span>
                    </Button>
                  </div>
                </div>

                <div className="border-t border-border">
                  {isModelYamlLoading ? (
                    <div className="p-8 text-center text-xs text-text-secondary">
                      Loading model YAML configuration...
                    </div>
                  ) : (
                    <LazyMonaco
                      value={editedYaml || modelYamlData?.content || "# Loading YAML..."}
                      onChange={(val) => setEditedYaml(val || "")}
                      language="yaml"
                      height="500px"
                    />
                  )}
                </div>
              </div>
            )}

            {/* Tab 4: Schema & Tests */}
            {activeTab === "tests" && (
              <div className="rounded-xl border border-border bg-surface shadow-xs p-5">
                <DbtModelTestsTab
                  modelName={selectedDetail.name}
                  testsData={testsData}
                  loading={testsLoading}
                  runningTest={runningAction === "test"}
                  onRefresh={() => refetchTests()}
                  onRunTest={() => handleExecuteAction("test", selectedDetail.name)}
                  onEditModel={() => {
                    setEditingModel({
                      name: selectedDetail.name,
                      spec: selectedDetail.spec,
                    });
                    setModalOpen(true);
                  }}
                />
              </div>
            )}

            {/* Tab 5: Execution & Logs (Clean card, logs hidden by default) */}
            {activeTab === "logs" && (
              <DbtModelLogsTab
                modelName={selectedDetail.name}
                targetTable={`${selectedDetail.layer || "dwh"}.${selectedDetail.name}`}
                layer={selectedDetail.layer || "dwh"}
                materialized={selectedDetail.spec?.materialized ?? (selectedDetail.layer === "staging" ? "view" : "table")}
                runStatus={nodeStatuses[selectedDetail.name]}
                runInfo={activeRunDetails[selectedDetail.name]}
                onRefresh={handleRefresh}
                onRunAction={(act) => handleExecuteAction(act, selectedDetail.name)}
                onTerminalStateChange={(st) => {
                  setNodeStatuses((prev) => ({ ...prev, [selectedDetail.name]: st }));
                  setActiveRunTitle("");
                }}
              />
            )}
          </div>
        ) : null}
      </>
    ) : (
      <div className="flex h-full min-h-empty-state flex-col items-center justify-center text-center p-8">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-surface border border-border shadow-xs mb-4">
          <Layers size={28} className="text-primary" />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-text-primary mb-1">
          dbt Transformations & Models
        </h1>
        <p className="text-xs text-text-secondary max-w-sm mb-4">
          Browse declarative data models across staging, dwh, and mart layers, inspect SQL lineages, and trigger builds.
        </p>
        <p className="text-2xs text-text-disabled">
          Select a model, seed, or source from the catalog on the left to begin.
        </p>
      </div>
    )}
  </div>

      {/* Create / Edit Model Modal */}
      {modalOpen && (
        <ModelFormModal
          isOpen={modalOpen}
          onClose={() => {
            setModalOpen(false);
            setEditingModel(null);
          }}
          initialData={editingModel}
          existingModelNames={models.map((m) => m.name)}
          onSuccess={() => {
            setModalOpen(false);
            setEditingModel(null);
            handleRefresh();
          }}
        />
      )}

      {/* Delete Confirm Dialog */}
      {deleteConfirm && (
        <ConfirmDangerDialog
          isOpen={true}
          title={`Delete Model "${deleteConfirm}"`}
          description={`Are you sure you want to delete model "${deleteConfirm}"? This will remove its definition YAML and data/SQL files.`}
          expectedInput={deleteConfirm}
          confirmLabel={isDeleting ? "Deleting..." : "Delete Model"}
          onConfirm={() => handleDeleteModel(deleteConfirm)}
          onClose={() => setDeleteConfirm(null)}
        />
      )}

      {/* Unified dbt Execution Modal */}
      {customRunModalOpen && (
        <DbtExecutionModal
          isOpen={customRunModalOpen}
          onClose={() => setCustomRunModalOpen(false)}
          action={customRunAction}
          currentModelName={selectedDetail?.name || ""}
          models={models}
          lineage={lineage}
          onRun={(options: ModelRunOptions) => {
            handleExecuteAction(customRunAction, selectedDetail?.name || "", options);
          }}
        />
      )}
    </div>
  );
}

export default function DbtPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-text-secondary">Loading dbt Studio...</div>}>
      <DbtPageContent />
    </Suspense>
  );
}
