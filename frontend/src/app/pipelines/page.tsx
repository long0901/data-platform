"use client";

import { useCallback, useEffect, useMemo, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Database,
  Layers,
  Network,
  Pencil,
  Play,
  Pause,
  Plus,
  RefreshCw,
  Trash2,
  GitBranch,
  Search,
  Sparkles,
  Bell,
  Save,
  RotateCcw,
  FileCode,
  ChevronDown,
  ChevronRight,
  Square,
  History,
  ExternalLink,
  Loader2,
  PanelLeft,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { DropdownMenu } from "@/components/ui/overlays/DropdownMenu";
import { Tabs } from "@/components/ui/Tabs";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { PipelineFormModal, type PipelineSourceOption } from "@/features/pipelines/components/PipelineFormDialog";
import { GenericDataTable, type ColumnDef } from "@/components/ui/data/GenericDataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { StatusHistoryDots, type StatusRunItem } from "@/components/ui/StatusHistoryDots";
import { useToast } from "@/components/ui/overlays/Toast";
import { runtimeConfig } from "@/shared/config/runtime";
import { useKeyboardShortcut } from "@/shared/lib/keyboard";
import { formatRelativeTime } from "@/lib/format";
import { useTreePanelCollapse } from "@/shared/lib/persistence";
import LineageGraph, { type LineageData, type NodeRunStatus } from "@/components/LineageGraph";
import { LazyMonaco } from "@/components/LazyMonaco";
import {
  apiApply,
  apiDeleteAirflowDag,
  apiDeleteDagPlan,
  apiGet,
  apiGetDagDocs,
  apiGetDagRuns,
  apiGetRecentDagRuns,
  apiGetIngestionStatus,
  apiPauseDag,
  apiStopDagRun,
  apiTriggerDagRun,
  apiUpsertDagPlan,
  type DagDoc,
  type DagRecord,
  ApiError,
} from "@/lib/api";
import {
  onSpotlightPipelineDag,
  onDiagnosePipelineRun,
  onPrefillPipelineForm,
  onTriggerDagRun,
} from "@/lib/platformCopilotBus";

type TabKey = "composition" | "schedule" | "yaml" | "runs";

import {
  formatScheduleBadge,
  formatSpecAsYaml,
  parseYamlOrJsonSpec,
} from "@/features/pipelines/lib/pipelineHelpers";
import { PipelineScheduleTab } from "@/features/pipelines/components/PipelineScheduleTab";
import { PipelineRunsTab } from "@/features/pipelines/components/PipelineRunsTab";

function PipelinesPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlDag = searchParams.get("dag") || searchParams.get("pipeline");
  const urlTab = searchParams.get("tab") as TabKey;
  const urlExpand = searchParams.get("expand");
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDagId, setSelectedDagId] = useState<string | null>(urlDag);
  const [activeTab, setActiveTab] = useState<TabKey>(urlTab || "composition");
  const [expandedRunId, setExpandedRunId] = useState<string | null>(urlExpand || null);
  const { isCollapsed: isSidebarCollapsed, toggleCollapse: toggleSidebarCollapse } =
    useTreePanelCollapse("dp_pipelines_sidebar_collapsed");

  const handleSelectDag = useCallback((dagId: string) => {
    setSelectedDagId(dagId);
    const params = new URLSearchParams(searchParams.toString());
    params.set("dag", dagId);
    params.delete("expand");
    router.replace(`/pipelines?${params.toString()}`, { scroll: false });
  }, [router, searchParams]);

  useEffect(() => {
    if (urlDag) setSelectedDagId(urlDag);
  }, [urlDag]);

  useEffect(() => {
    if (urlTab && ["composition", "schedule", "yaml", "runs"].includes(urlTab)) {
      setActiveTab(urlTab);
    }
  }, [urlTab]);

  useEffect(() => {
    if (urlExpand) {
      setExpandedRunId(urlExpand);
    }
  }, [urlExpand]);

  // Lineage Graph State
  const [showLineage, setShowLineage] = useState(true);
  const [isLineageExpanded, setIsLineageExpanded] = useState(false);
  const [selectedLineageNodeId, setSelectedLineageNodeId] = useState<string | null>(null);
  const [nodeStatuses, setNodeStatuses] = useState<Record<string, NodeRunStatus>>({});
  const [activeRunTitle, setActiveRunTitle] = useState<string>("");
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [triggeredRunId, setTriggeredRunId] = useState<string | null>(null);

  // Sidebar Group collapse state
  const [activeGroupExpanded, setActiveGroupExpanded] = useState(true);
  const [pausedGroupExpanded, setPausedGroupExpanded] = useState(true);
  const [historyExpanded, setHistoryExpanded] = useState(true);

  // Resizable Sidebar State (Drag to expand/collapse)
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("pipelines_sidebar_width");
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= 220 && parsed <= 600) {
          setSidebarWidth(parsed);
        }
      }
    } catch {
      // ignore storage access errors
    }
  }, []);

  const handleStartResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingSidebar(true);
    const startX = e.clientX;
    const startWidth = sidebarWidth;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const currentX = moveEvent.clientX;
      const newWidth = Math.max(220, Math.min(600, startWidth + (currentX - startX)));
      setSidebarWidth(newWidth);
    };

    const onMouseUp = (upEvent: MouseEvent) => {
      const finalX = upEvent.clientX;
      const finalWidth = Math.max(220, Math.min(600, startWidth + (finalX - startX)));
      setSidebarWidth(finalWidth);
      setIsResizingSidebar(false);
      try {
        localStorage.setItem("pipelines_sidebar_width", String(finalWidth));
      } catch {}
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, [sidebarWidth]);

  const handleResetSidebarWidth = useCallback(() => {
    setSidebarWidth(280);
    try {
      localStorage.setItem("pipelines_sidebar_width", "280");
    } catch {}
  }, []);

  // YAML Editor State
  const [editedYaml, setEditedYaml] = useState<string>("");
  const [isSavingYaml, setIsSavingYaml] = useState(false);

  // Modals & Dialogs State
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<DagDoc | null>(null);
  const [triggerConfirm, setTriggerConfirm] = useState(false);
  const [stopConfirm, setStopConfirm] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [deleteForceConfirm, setDeleteForceConfirm] = useState<{ docName: string; planId: string } | null>(null);

  // 1. Fetch Airflow DAGs
  const {
    data: airflowDagsData,
    isLoading: dagsLoading,
    refetch: refetchAirflowDags,
  } = useQuery({
    queryKey: ["airflow", "dags"],
    queryFn: () => apiGet<{ dags: DagRecord[] }>("/api/dags"),
  });

  const dags = useMemo(() => airflowDagsData?.dags || [], [airflowDagsData]);

  // A bare /pipelines route should open a useful pipeline view instead of
  // leaving the main workspace empty. Deep links still win when provided.
  useEffect(() => {
    if (!selectedDagId && !urlDag && dags.length > 0) {
      const firstDagId = dags[0].dag_id;
      setSelectedDagId(firstDagId);
      const params = new URLSearchParams(searchParams.toString());
      params.set("dag", firstDagId);
      router.replace(`/pipelines?${params.toString()}`, { scroll: false });
    }
  }, [dags, router, searchParams, selectedDagId, urlDag]);

  // 2. Fetch Workspace DAG Docs
  const {
    data: dagDocsData,
    isLoading: docsLoading,
    refetch: refetchDagDocs,
  } = useQuery({
    queryKey: ["workspace", "dags"],
    queryFn: () => apiGetDagDocs(),
  });

  const dagDocs = useMemo(() => dagDocsData?.dags || [], [dagDocsData]);

  // 3. Fetch Ingestion Sources
  const { data: sourcesData } = useQuery({
    queryKey: ["workspace", "sources"],
    queryFn: () => apiGetIngestionStatus(),
  });

  const sourceOptions: PipelineSourceOption[] = useMemo(() => {
    if (!sourcesData?.sources) return [];
    const inDags: Record<string, string[]> = {};
    for (const doc of dagDocs) {
      const srcs = Array.isArray(doc.spec?.dlt_sources) ? (doc.spec.dlt_sources as string[]) : [];
      for (const s of srcs) {
        if (!inDags[s]) inDags[s] = [];
        inDags[s].push(doc.name);
      }
    }
    return sourcesData.sources.map((s) => ({
      name: s.name,
      dest_table: s.dest_table,
      downstream_models: s.downstream_models,
      downstream_selector: s.downstream_selector,
      claimedBy: inDags[s.name]?.length ? inDags[s.name].join(", ") : null,
    }));
  }, [sourcesData, dagDocs]);

  // 4. Fetch Full Lineage
  const { data: lineage } = useQuery({
    queryKey: ["dbt", "lineage"],
    queryFn: ({ signal }) => apiGet<LineageData>("/api/workspace/lineage", signal),
  });

  // 5. Fetch Recent Runs (Up to 50 runs for the sidebar history)
  const {
    data: recentRunsData,
    isLoading: recentRunsLoading,
    refetch: refetchRecentRuns,
  } = useQuery({
    queryKey: ["runs", "recent"],
    queryFn: () => apiGetRecentDagRuns(50),
    refetchInterval: 8000,
  });
  const recentRuns = useMemo(() => recentRunsData?.dag_runs || [], [recentRunsData]);

  const runsByDagId = useMemo(() => {
    const map = new Map<string, StatusRunItem[]>();
    recentRuns.forEach((r) => {
      if (!r.dag_id) return;
      const list = map.get(r.dag_id) || [];
      list.push({
        id: r.dag_run_id,
        state: r.state,
        date: r.start_date || r.logical_date,
        duration: r.duration,
      });
      map.set(r.dag_id, list);
    });
    return map;
  }, [recentRuns]);

  // Selected DAG & Doc mapping
  const docMap = useMemo(() => {
    const m = new Map<string, DagDoc>();
    for (const d of dagDocs) {
      const dagId = (d.spec?.dag_id as string | undefined) ?? d.name;
      m.set(dagId, d);
    }
    return m;
  }, [dagDocs]);


  const selectedDag = useMemo(() => {
    if (!selectedDagId) return null;
    return dags.find((d) => d.dag_id === selectedDagId) || null;
  }, [selectedDagId, dags]);

  const selectedDoc = useMemo(() => {
    if (!selectedDagId) return null;
    return docMap.get(selectedDagId) || dagDocs.find((d) => d.name === selectedDagId) || null;
  }, [selectedDagId, docMap, dagDocs]);

  // Lắng nghe sự kiện từ Copilot Event Bus với Fail-Fast Entity Guardrail
  useEffect(() => {
    // 1. Spotlight Pipeline DAG
    const unbindSpotlight = onSpotlightPipelineDag((payload) => {
      const dagId = payload.dagId;
      if (!dagId) return;

      if (dags.length > 0 || dagDocs.length > 0) {
        const foundDag = dags.find((d) => d.dag_id.toLowerCase() === dagId.toLowerCase());
        const foundDoc = dagDocs.find((doc) => doc.name.toLowerCase() === dagId.toLowerCase());
        if (!foundDag && !foundDoc) {
          showToast(`Notice: Pipeline DAG '${dagId}' does not exist in bundle.`, "error");
          return;
        }
        const resolvedId = foundDag?.dag_id || foundDoc?.name || dagId;
        handleSelectDag(resolvedId);
      } else {
        handleSelectDag(dagId);
      }

      const targetTab = payload.targetTab as TabKey;
      if (["composition", "schedule", "yaml", "runs"].includes(targetTab)) {
        setActiveTab(targetTab);
      }
      showToast(`Focused pipeline DAG '${dagId}' in Pipelines Studio.`, "info");
    });

    // 2. Diagnose Pipeline Run
    const unbindDiagnose = onDiagnosePipelineRun((payload) => {
      const dagId = payload.dagId;
      if (!dagId) return;

      if (dags.length > 0 || dagDocs.length > 0) {
        const foundDag = dags.find((d) => d.dag_id.toLowerCase() === dagId.toLowerCase());
        const foundDoc = dagDocs.find((doc) => doc.name.toLowerCase() === dagId.toLowerCase());
        if (!foundDag && !foundDoc) {
          showToast(`Notice: Pipeline DAG '${dagId}' does not exist in bundle.`, "error");
          return;
        }
        const resolvedId = foundDag?.dag_id || foundDoc?.name || dagId;
        handleSelectDag(resolvedId);
      } else {
        handleSelectDag(dagId);
      }

      setActiveTab("runs");
      showToast(`Opened task diagnostics and execution logs for '${dagId}'.`, "info");
    });

    // 3. Pre-fill Pipeline Form Modal (DRAFT)
    const unbindPrefill = onPrefillPipelineForm((payload) => {
      const pName = payload.name || "new_pipeline";
      setEditingDoc({
        name: pName,
        path: `pipelines/${pName}.yaml`,
        spec: {
          schedule: payload.schedule || "0 2 * * *",
          catchup: payload.catchup ?? false,
          dlt_sources: payload.dltSources || [],
          dbt_selector: payload.dbtModels?.join(" ") || "",
        },
      });
      setBuilderOpen(true);
      showToast(`Pre-filled pipeline specification for '${pName}'.`, "info");
    });

    // 4. Trigger Pipeline Run (MUTATE - Opens Confirm Modal)
    const unbindTrigger = onTriggerDagRun((payload) => {
      const dagId = payload.dagId;
      if (!dagId) return;

      if (dags.length > 0 || dagDocs.length > 0) {
        const foundDag = dags.find((d) => d.dag_id.toLowerCase() === dagId.toLowerCase());
        const foundDoc = dagDocs.find((doc) => doc.name.toLowerCase() === dagId.toLowerCase());
        if (!foundDag && !foundDoc) {
          showToast(`Notice: Pipeline DAG '${dagId}' does not exist in bundle.`, "error");
          return;
        }
        const resolvedId = foundDag?.dag_id || foundDoc?.name || dagId;
        handleSelectDag(resolvedId);
      } else {
        handleSelectDag(dagId);
      }

      setTriggerConfirm(true);
      showToast(`Review execution parameters for DAG '${dagId}' before running.`, "info");
    });

    return () => {
      unbindSpotlight();
      unbindDiagnose();
      unbindPrefill();
      unbindTrigger();
    };
  }, [dags, dagDocs, handleSelectDag, showToast]);

  // Sources attached to selected pipeline
  const docSources = useMemo<string[]>(() => {
    if (!selectedDoc?.spec?.dlt_sources || !Array.isArray(selectedDoc.spec.dlt_sources)) return [];
    return selectedDoc.spec.dlt_sources as string[];
  }, [selectedDoc]);

  const selector = (selectedDoc?.spec?.dbt_selector as string | undefined) ?? null;
  const refreshTargets = useMemo<string[]>(() => (
    Array.isArray(selectedDoc?.spec?.refresh_targets)
      ? selectedDoc.spec.refresh_targets.filter((target): target is string => typeof target === "string")
      : []
  ), [selectedDoc]);
  const isIngestionOnly = Boolean(selectedDoc?.spec?.no_dbt);
  const executionFlow = isIngestionOnly
    ? "[dlt_sources] >> refresh_notify"
    : refreshTargets.length > 0
      ? "dbt_build (upstream of refresh targets) >> refresh_notify"
      : "[dlt_sources] >> dbt_build >> refresh_notify";

  // Sync edited YAML when selected pipeline changes
  useEffect(() => {
    if (selectedDoc) {
      setEditedYaml(formatSpecAsYaml(selectedDoc.name, selectedDoc.spec));
    } else if (selectedDag) {
      setEditedYaml(formatSpecAsYaml(selectedDag.dag_id, { schedule: selectedDag.timetable_summary || "@daily" }));
    }
  }, [selectedDoc, selectedDag]);

  // Compute Subgraph for the selected pipeline (Bidirectional: downstream from sources, upstream to refresh targets)
  const pipelineLineageData: LineageData = useMemo(() => {
    if (!lineage || !lineage.nodes) {
      return { nodes: [], edges: [], origin: "manifest" };
    }

    const hasSources = docSources.length > 0;
    const hasTargets = refreshTargets.length > 0;
    const sourceDestTables = new Set(
      sourceOptions
        .filter((source) => docSources.includes(source.name))
        .map((source) => source.dest_table),
    );

    // If neither sources nor targets specified, show all lineage
    if (!hasSources && !hasTargets) {
      return lineage;
    }

    const includedNodeIds = new Set<string>();

    // 1. Downstream traversal from docSources
    if (hasSources) {
      const sourceNodeIds = new Set<string>();
      lineage.nodes.forEach((n) => {
        if (n.layer === "raw" || n.layer === "ingestion" || n.resource_type === "source") {
          const parts = n.id.split(".");
          const rawName = parts.length > 1 ? parts[1] : parts[0];
          if (
            docSources.some((ds) => n.id.includes(ds) || rawName === ds || n.id === `raw.${ds}`) ||
            sourceDestTables.has(rawName) ||
            sourceDestTables.has(n.id)
          ) {
            sourceNodeIds.add(n.id);
          }
        }
      });

      sourceNodeIds.forEach((id) => includedNodeIds.add(id));
      const queue = Array.from(sourceNodeIds);
      while (queue.length > 0) {
        const curr = queue.shift()!;
        const outgoingEdges = lineage.edges.filter((e) => e.source === curr);
        outgoingEdges.forEach((edge) => {
          if (!includedNodeIds.has(edge.target)) {
            includedNodeIds.add(edge.target);
            queue.push(edge.target);
          }
        });
      }
    }

    // 2. Upstream traversal from refreshTargets
    if (hasTargets) {
      const targetNodeIds = new Set<string>();
      lineage.nodes.forEach((n) => {
        const parts = n.id.split(".");
        const shortName = parts.length > 1 ? parts[parts.length - 1] : parts[0];
        if (
          refreshTargets.includes(n.id) ||
          (n.label && refreshTargets.includes(n.label)) ||
          refreshTargets.includes(shortName)
        ) {
          targetNodeIds.add(n.id);
        }
      });

      targetNodeIds.forEach((id) => includedNodeIds.add(id));
      const queue = Array.from(targetNodeIds);
      while (queue.length > 0) {
        const curr = queue.shift()!;
        const incomingEdges = lineage.edges.filter((e) => e.target === curr);
        incomingEdges.forEach((edge) => {
          if (!includedNodeIds.has(edge.source)) {
            includedNodeIds.add(edge.source);
            queue.push(edge.source);
          }
        });
      }
    }

    const filteredNodes = lineage.nodes.filter((n) => includedNodeIds.has(n.id));
    const filteredEdges = lineage.edges.filter(
      (e) => includedNodeIds.has(e.source) && includedNodeIds.has(e.target)
    );

    return {
      nodes: filteredNodes.length > 0 ? filteredNodes : lineage.nodes,
      edges: filteredEdges.length > 0 ? filteredEdges : lineage.edges,
      origin: lineage.origin,
    };
  }, [lineage, docSources, refreshTargets, sourceOptions]);

  // Keep the shared lineage interaction consistent with DLT/dbt: focus the
  // first source node by default, while allowing users to click any node.
  const effectiveLineageNodeId = useMemo(() => {
    if (selectedLineageNodeId && pipelineLineageData.nodes.some((n) => n.id === selectedLineageNodeId)) {
      return selectedLineageNodeId;
    }
    const sourceNode = pipelineLineageData.nodes.find(
      (n) => n.layer === "raw" || n.layer === "ingestion" || n.resource_type === "source",
    );
    return sourceNode?.id ?? pipelineLineageData.nodes[0]?.id ?? null;
  }, [pipelineLineageData.nodes, selectedLineageNodeId]);

  useEffect(() => {
    if (!selectedLineageNodeId && effectiveLineageNodeId) {
      setSelectedLineageNodeId(effectiveLineageNodeId);
    }
  }, [effectiveLineageNodeId, selectedLineageNodeId]);

  // Detect upstream raw dependencies consumed by refresh-only pipelines
  const detectedUpstreamSources = useMemo(() => {
    if (docSources.length > 0 || refreshTargets.length === 0) return [];
    const rawItems: { name: string; dest_table: string; downstream_models: string[] }[] = [];
    const seen = new Set<string>();
    pipelineLineageData.nodes.forEach((n) => {
      if (n.layer === "raw" || n.layer === "ingestion" || n.resource_type === "source") {
        const parts = n.id.split(".");
        const tName = parts.length > 1 ? parts[1] : parts[0];
        if (tName && !seen.has(tName)) {
          seen.add(tName);
          const matchedOpt = sourceOptions.find((o) => o.dest_table === tName || o.name === tName);
          rawItems.push({
            name: matchedOpt?.name || tName,
            dest_table: tName,
            downstream_models: matchedOpt?.downstream_models ?? [],
          });
        }
      }
    });
    return rawItems;
  }, [docSources, refreshTargets, pipelineLineageData.nodes, sourceOptions]);

  // Tasks for Live terminal
  const availableTerminalTasks = useMemo<string[]>(() => {
    const tasks = docSources.map((s) => `dlt_${s}`);
    if (!isIngestionOnly) {
      tasks.push("dbt_build");
    }
    return tasks.length > 0 ? tasks : ["dlt_source", "dbt_build"];
  }, [docSources, isIngestionOnly]);

  // Fetch DAG Runs for the selected pipeline
  const { data: runsData, refetch: refetchDagRuns } = useQuery({
    queryKey: ["airflow", "dag_runs", selectedDagId],
    queryFn: () => (selectedDagId ? apiGetDagRuns(selectedDagId, 15) : null),
    enabled: Boolean(selectedDagId),
    refetchInterval: (query) => {
      const hasActive = query.state.data?.dag_runs?.some(
        (r) => r.state === "running" || r.state === "queued"
      );
      return hasActive ? 2500 : 15000;
    },
  });

  const latestRun = useMemo(() => {
    return runsData?.dag_runs?.[0] || null;
  }, [runsData]);

  const activeRunId = useMemo(() => {
    if (triggeredRunId) return triggeredRunId;
    if (latestRun?.state === "running" || latestRun?.state === "queued") {
      return latestRun.dag_run_id;
    }
    return null;
  }, [triggeredRunId, latestRun]);

  const currentRunId = activeRunId || latestRun?.dag_run_id || null;

  // Live Nodes Status Query for granular step-by-step progress on Lineage Graph
  const isDagActive = Boolean(
    triggeredRunId ||
    latestRun?.state === "running" ||
    latestRun?.state === "queued" ||
    runningAction === "trigger"
  );

  const { data: liveNodesData } = useQuery({
    queryKey: ["dag", "nodes-status", selectedDagId, currentRunId],
    queryFn: ({ signal }) =>
      currentRunId
        ? apiGet<{
            dag_id: string;
            dag_run_id: string;
            dag_state: string;
            nodes: Record<string, NodeRunStatus>;
            tasks: Array<{ task_id: string; state: string }>;
          }>(
            `/api/dags/${selectedDagId}/runs/${currentRunId}/nodes-status`,
            signal
          )
        : null,
    enabled: Boolean(selectedDagId && currentRunId),
    refetchInterval: isDagActive ? 1200 : false,
  });

  // Sync nodeStatuses and activeRunTitle with the latest DAG Run and live nodes data
  useEffect(() => {
    if (!currentRunId && !latestRun) {
      setNodeStatuses({});
      setActiveRunTitle("");
      return;
    }

    if (liveNodesData?.nodes && Object.keys(liveNodesData.nodes).length > 0) {
      setNodeStatuses(liveNodesData.nodes);
      if (liveNodesData.dag_state === "running") {
        setActiveRunTitle(`Airflow DAG: ${selectedDagId} (running)`);
      } else if (liveNodesData.dag_state === "queued") {
        setActiveRunTitle(`Airflow DAG: ${selectedDagId} (queued)`);
      } else {
        setActiveRunTitle("");
        if (triggeredRunId && (liveNodesData.dag_state === "success" || liveNodesData.dag_state === "failed")) {
          setTriggeredRunId(null);
          refetchDagRuns();
        }
      }
      return;
    }

    const targetNodes = pipelineLineageData.nodes.map((n) => n.id);
    const updated: Record<string, NodeRunStatus> = {};

    if (latestRun?.state === "running" || triggeredRunId) {
      targetNodes.forEach((nodeId, idx) => {
        updated[nodeId] = idx === 0 ? "running" : "queued";
      });
      setNodeStatuses(updated);
      setActiveRunTitle(`Airflow DAG: ${selectedDagId} (running)`);
    } else if (latestRun?.state === "queued") {
      targetNodes.forEach((nodeId) => {
        updated[nodeId] = "queued";
      });
      setNodeStatuses(updated);
      setActiveRunTitle(`Airflow DAG: ${selectedDagId} (queued)`);
    } else if (latestRun?.state === "success") {
      targetNodes.forEach((nodeId) => {
        updated[nodeId] = "success";
      });
      setNodeStatuses(updated);
      setActiveRunTitle("");
    } else if (latestRun?.state === "failed") {
      targetNodes.forEach((nodeId) => {
        updated[nodeId] = "failed";
      });
      setNodeStatuses(updated);
      setActiveRunTitle("");
    }
  }, [latestRun, selectedDagId, liveNodesData, pipelineLineageData.nodes, currentRunId, triggeredRunId, refetchDagRuns]);

  // Refresh handler
  const handleRefresh = useCallback(() => {
    refetchAirflowDags();
    refetchDagDocs();
    refetchDagRuns();
    refetchRecentRuns();
    queryClient.invalidateQueries({ queryKey: ["airflow"] });
    queryClient.invalidateQueries({ queryKey: ["workspace"] });
    queryClient.invalidateQueries({ queryKey: ["dbt"] });
    queryClient.invalidateQueries({ queryKey: ["dag", "nodes-status"] });
    queryClient.invalidateQueries({ queryKey: ["runs", "recent"] });
  }, [refetchAirflowDags, refetchDagDocs, refetchDagRuns, refetchRecentRuns, queryClient]);

  // Trigger Execution handler
  const handleTrigger = async () => {
    if (!selectedDagId) return;
    setRunningAction("trigger");
    try {
      // If the DAG is currently paused, auto-unpause it so Airflow Scheduler executes immediately
      if (selectedDag?.is_paused) {
        await apiPauseDag(selectedDagId, false);
        refetchAirflowDags();
      }

      const res = await apiTriggerDagRun(selectedDagId, false);
      setTriggeredRunId(res.dag_run_id);
      showToast(`Triggered pipeline "${selectedDagId}" — dag_run_id: ${res.dag_run_id}`, "success");

      // Auto show lineage graph and set initial progression
      setShowLineage(true);
      setActiveRunTitle(`Airflow DAG: ${selectedDagId} in progress`);

      const targetNodes = pipelineLineageData.nodes.map((n) => n.id);
      const newStatuses: Record<string, NodeRunStatus> = {};
      targetNodes.forEach((nodeId, idx) => {
        newStatuses[nodeId] = idx === 0 ? "running" : "queued";
      });
      setNodeStatuses(newStatuses);

      // Refresh runs list immediately and sync sidebar history
      refetchDagRuns();
      refetchRecentRuns();
      queryClient.invalidateQueries({ queryKey: ["runs", "recent"] });
      queryClient.invalidateQueries({ queryKey: ["airflow", "dag_runs"] });
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setRunningAction(null);
      setTriggerConfirm(false);
    }
  };

  // Stop Run handler
  const handleStopRun = async () => {
    const runIdToStop = stopConfirm || activeRunId;
    if (!selectedDagId || !runIdToStop) return;
    setRunningAction("stop");
    try {
      await apiStopDagRun(selectedDagId, runIdToStop);
      showToast(`Stopped pipeline "${selectedDagId}" (Run: ${runIdToStop}).`, "success");
      setTriggeredRunId(null);
      setActiveRunTitle("");
      setNodeStatuses((prev) => {
        const next = { ...prev };
        Object.keys(next).forEach((k) => {
          if (next[k] === "running" || next[k] === "queued") {
            next[k] = "failed";
          }
        });
        return next;
      });
      handleRefresh();
      refetchDagRuns();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setRunningAction(null);
      setStopConfirm(null);
    }
  };

  // Pause / Resume handler
  const handleTogglePause = async () => {
    if (!selectedDagId || !selectedDag) return;
    const nextPaused = !selectedDag.is_paused;
    try {
      await apiPauseDag(selectedDagId, nextPaused);
      showToast(nextPaused ? `Paused pipeline "${selectedDagId}".` : `Resumed pipeline "${selectedDagId}".`, "success");
      handleRefresh();
      refetchDagRuns();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  // Direct YAML Save & Apply Handler
  const handleSaveYaml = async () => {
    if (!selectedDagId) return;
    setIsSavingYaml(true);
    try {
      const parsedSpec = parseYamlOrJsonSpec(editedYaml);
      const planRes = await apiUpsertDagPlan({ name: selectedDagId, spec: parsedSpec });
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
        showToast(`Pipeline '${selectedDagId}' configuration saved successfully!`, "success");
        handleRefresh();
      } else {
        showToast(`Save failed: ${JSON.stringify(applyRes)}`, "error");
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setIsSavingYaml(false);
    }
  };

  // Direct Schedule Update Handler
  const handleUpdateSchedule = async (newSchedule: string, startDate?: string, catchup?: boolean) => {
    if (!selectedDagId) return;
    try {
      const currentSpec: Record<string, unknown> = selectedDoc?.spec ? { ...selectedDoc.spec } : {};
      currentSpec.schedule = newSchedule;
      if (startDate) {
        currentSpec.start_date = startDate;
      } else {
        delete currentSpec.start_date;
      }
      currentSpec.catchup = Boolean(catchup);

      const planRes = await apiUpsertDagPlan({ name: selectedDagId, spec: currentSpec });
      if (planRes.errors && planRes.errors.length > 0) {
        showToast(`Schedule validation error: ${planRes.errors.join("; ")}`, "error");
        return;
      }
      if (!planRes.plan_id) {
        showToast("No plan ID returned from server", "error");
        return;
      }
      const applyRes = await apiApply(planRes.plan_id, true);
      if (applyRes.status === "applied") {
        showToast(`Updated schedule for pipeline "${selectedDagId}" to "${newSchedule}".`, "success");
        handleRefresh();
      } else {
        showToast(`Schedule update failed: ${JSON.stringify(applyRes)}`, "error");
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  // Delete handler
  const handleDelete = async () => {
    if (!deleteConfirm) return;
    const dagToDelete = deleteConfirm;
    try {
      const plan = await apiDeleteDagPlan(dagToDelete);
      if (plan.errors && plan.errors.length > 0) {
        showToast(`Delete plan failed: ${plan.errors.join("; ")}`, "error");
        return;
      }
      if (!plan.plan_id) {
        showToast("Delete plan did not return a valid plan_id", "error");
        return;
      }
      try {
        const res = await apiApply(plan.plan_id, false);
        if (res.status === "applied") {
          showToast(`Pipeline DAG "${dagToDelete}" removed from workspace.`, "success");
          setSelectedDagId((current) => (current === dagToDelete ? null : current));

          // Optimistically evict from React Query caches immediately (0ms UI latency)
          queryClient.setQueryData<{ dags: DagRecord[] }>(["airflow", "dags"], (old) => {
            if (!old) return { dags: [] };
            return { ...old, dags: old.dags.filter((d) => d.dag_id !== dagToDelete) };
          });
          queryClient.setQueryData<{ dags: DagDoc[] }>(["workspace", "dags"], (old) => {
            if (!old) return { dags: [] };
            return { ...old, dags: old.dags.filter((d) => d.name !== dagToDelete) };
          });

          // Delete from Airflow REST API in background
          apiDeleteAirflowDag(dagToDelete).catch(() => {});

          handleRefresh();
        } else {
          showToast(`Delete apply failed: ${res.errors?.join("; ") || "Unknown error"}`, "error");
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 423) {
          setDeleteForceConfirm({ docName: dagToDelete, planId: plan.plan_id });
          return;
        }
        throw err;
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setDeleteConfirm(null);
    }
  };

  useKeyboardShortcut("mod+s", (event) => {
    if (activeTab === "yaml" && selectedDagId) {
      event.preventDefault();
      void handleSaveYaml();
    }
  }, { ignoreEditable: false, preventDefault: false });

  // Filtered DAG lists
  const q = searchQuery.toLowerCase().trim();
  const allDagItems = useMemo(() => {
    const combined: Array<{
      dagId: string;
      docName?: string;
      isPaused: boolean;
      schedule: string;
      sourcesCount: number;
      sources: string[];
    }> = [];

    const airflowMap = new Map<string, DagRecord>();
    dags.forEach((d) => airflowMap.set(d.dag_id, d));

    // Only render pipelines defined in Workspace DAG docs (Single Source of Truth).
    // This guarantees that as soon as a pipeline is deleted from workspace,
    // it immediately disappears from the UI without waiting for Airflow scheduler's cleanup cycle.
    dagDocs.forEach((doc) => {
      const dagId = (doc.spec?.dag_id as string | undefined) ?? doc.name;
      const d = airflowMap.get(dagId) || airflowMap.get(doc.name);
      const srcs = Array.isArray(doc.spec?.dlt_sources) ? (doc.spec.dlt_sources as string[]) : [];
      combined.push({
        dagId: dagId,
        docName: doc.name,
        isPaused: d ? d.is_paused : false,
        schedule: d?.timetable_summary || d?.timetable_description || String(doc.spec?.schedule || "Manual"),
        sourcesCount: srcs.length,
        sources: srcs,
      });
    });

    return combined;
  }, [dags, dagDocs]);

  const filteredItems = useMemo(() => {
    if (!q) return allDagItems;
    return allDagItems.filter((item) => {
      const matchId = item.dagId.toLowerCase().includes(q);
      const matchDoc = item.docName ? item.docName.toLowerCase().includes(q) : false;
      const matchSchedule = item.schedule.toLowerCase().includes(q);
      const matchSources = item.sources.some((s) => s.toLowerCase().includes(q));
      return matchId || matchDoc || matchSchedule || matchSources;
    });
  }, [allDagItems, q]);

  const activeDags = useMemo(() => filteredItems.filter((i) => !i.isPaused), [filteredItems]);
  const pausedDags = useMemo(() => filteredItems.filter((i) => i.isPaused), [filteredItems]);

  const tabs = [
    { key: "composition", label: "Overview & Sources" },
    { key: "schedule", label: "Schedule & Timetable" },
    { key: "yaml", label: "Pipeline YAML" },
    { key: "runs", label: "Execution & Logs" },
  ];

  const currentYamlDefault = selectedDoc
    ? formatSpecAsYaml(selectedDoc.name, selectedDoc.spec)
    : selectedDag
    ? formatSpecAsYaml(selectedDag.dag_id, { schedule: selectedDag.timetable_summary || "@daily" })
    : "";

  return (
    <div className="flex h-screen-minus-topbar overflow-hidden bg-bg">
      {/* 1. LEFT SIDEBAR: Pipelines Tree + Run History Timeline (Resizable) */}
      <aside
        style={{ width: isSidebarCollapsed ? undefined : `${sidebarWidth}px` }}
        className={`shrink-0 border-r border-border bg-surface flex-col h-full select-none relative ${
          isSidebarCollapsed ? "hidden" : "hidden md:flex"
        } ${isResizingSidebar ? "transition-none" : "transition-width duration-75"}`}
      >
        {/* Top: Pipelines List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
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
              placeholder="Search pipelines..."
              className="w-full rounded-md border border-border bg-bg-app py-2 pl-8 pr-2.5 text-13 text-text-primary placeholder:text-text-disabled focus:border-primary focus:bg-surface focus:outline-none"
            />
          </div>

          {/* Section Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Network size={18} className="text-primary shrink-0" aria-hidden="true" />
              <span className="text-sm font-semibold text-text-primary whitespace-nowrap">Pipelines Studio</span>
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
                  className={dagsLoading ? "animate-spin" : ""}
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                id="btn-pipelines-collapse-sidebar"
                onClick={toggleSidebarCollapse}
                aria-label="Collapse pipelines catalog"
                title="Collapse pipelines catalog"
                className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
              >
                <PanelLeft size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Subheader PIPELINES */}
          <div className="mb-1.5 flex items-center justify-between border-b border-border px-2 pb-2">
            <span className="text-2xs font-bold uppercase tracking-wider text-text-secondary">
              PIPELINES
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingDoc(null);
                setBuilderOpen(true);
              }}
              className="flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-primary transition-colors cursor-pointer"
            >
              <Plus size={16} aria-hidden="true" />
              <span>New</span>
            </button>
          </div>

          {/* Pipeline Group Accordions */}
          <div className="space-y-3">
            {/* Group 1: ACTIVE PIPELINES */}
            {activeDags.length > 0 && (
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setActiveGroupExpanded((prev) => !prev)}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary hover:bg-bg/50 cursor-pointer"
                >
                  <div className="flex items-center gap-1.5">
                    {activeGroupExpanded || Boolean(q) ? <ChevronDown size={14} className="text-text-secondary shrink-0" /> : <ChevronRight size={14} className="text-text-secondary shrink-0" />}
                    <Layers size={14} className="text-text-secondary shrink-0" aria-hidden="true" />
                    <span>ACTIVE</span>
                  </div>
                  <span className="text-3xs font-mono font-normal text-text-disabled">
                    {activeDags.length}
                  </span>
                </button>

                {(activeGroupExpanded || Boolean(q)) && (
                  <ul className="space-y-0.5 pl-3">
                    {activeDags.map((item) => {
                      const isSelected = selectedDagId === item.dagId;
                      return (
                        <li key={item.dagId}>
                          <div
                            className={`group flex flex-col justify-center rounded-md py-1.5 pl-3 pr-2 transition-colors ${
                              isSelected
                                ? "bg-primary-light font-semibold text-primary"
                                : "text-text-primary hover:bg-bg"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectDag(item.dagId)}
                              className="flex w-full items-center gap-2 truncate text-left focus-visible:outline-none cursor-pointer"
                              title={item.dagId}
                            >
                              <Network
                                size={14}
                                className={`shrink-0 ${
                                  isSelected ? "text-primary" : "text-text-secondary"
                                }`}
                                aria-hidden="true"
                              />
                              <div className="flex items-center justify-between gap-1.5 min-w-0 flex-1">
                                <span
                                  className={`truncate text-13 font-normal ${
                                    isSelected ? "font-semibold text-primary" : "text-text-primary"
                                  }`}
                                >
                                  {item.dagId}
                                </span>
                                <span className="shrink-0 rounded bg-bg/80 px-1.5 py-0.2 font-mono text-3xs text-text-secondary border border-border">
                                  {formatScheduleBadge(item.schedule)}
                                </span>
                              </div>
                            </button>
                            <div className="mt-1 pl-5.5 flex items-center">
                              <StatusHistoryDots
                                runs={runsByDagId.get(item.dagId) || []}
                                limit={8}
                                size="sm"
                                onSelectRun={(runId) => {
                                  setSelectedDagId(item.dagId);
                                  setActiveTab("runs");
                                  if (runId && runId !== "latest") {
                                    setExpandedRunId(runId);
                                    router.replace(
                                      `/pipelines?dag=${encodeURIComponent(item.dagId)}&tab=runs&expand=${encodeURIComponent(runId)}`,
                                      { scroll: false }
                                    );
                                  }
                                }}
                              />
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {/* Group 2: PAUSED PIPELINES */}
            {pausedDags.length > 0 && (
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setPausedGroupExpanded((prev) => !prev)}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary hover:bg-bg/50 cursor-pointer"
                >
                  <div className="flex items-center gap-1.5">
                    {pausedGroupExpanded || Boolean(q) ? <ChevronDown size={14} className="text-text-secondary shrink-0" /> : <ChevronRight size={14} className="text-text-secondary shrink-0" />}
                    <Layers size={14} className="text-text-secondary shrink-0" aria-hidden="true" />
                    <span>PAUSED</span>
                  </div>
                  <span className="text-3xs font-mono font-normal text-text-disabled">
                    {pausedDags.length}
                  </span>
                </button>

                {(pausedGroupExpanded || Boolean(q)) && (
                  <ul className="space-y-0.5 pl-3">
                    {pausedDags.map((item) => {
                      const isSelected = selectedDagId === item.dagId;
                      return (
                        <li key={item.dagId}>
                          <div
                            className={`group flex flex-col justify-center rounded-md py-1.5 pl-3 pr-2 transition-colors ${
                              isSelected
                                ? "bg-primary-light font-semibold text-primary"
                                : "text-text-primary hover:bg-bg"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectDag(item.dagId)}
                              className="flex w-full items-center gap-2 truncate text-left focus-visible:outline-none cursor-pointer"
                              title={item.dagId}
                            >
                              <Network
                                size={14}
                                className={`shrink-0 ${
                                  isSelected ? "text-primary" : "text-text-secondary"
                                }`}
                                aria-hidden="true"
                              />
                              <div className="flex items-center justify-between gap-1.5 min-w-0 flex-1">
                                <span
                                  className={`truncate text-13 font-normal ${
                                    isSelected ? "font-semibold text-primary" : "text-text-primary"
                                  }`}
                                >
                                  {item.dagId}
                                </span>
                                <span className="shrink-0 rounded bg-bg/80 px-1.5 py-0.2 font-mono text-3xs text-text-secondary border border-border">
                                  {formatScheduleBadge(item.schedule)}
                                </span>
                              </div>
                            </button>
                            <div className="mt-1 pl-5.5 flex items-center">
                              <StatusHistoryDots
                                runs={runsByDagId.get(item.dagId) || []}
                                limit={8}
                                size="sm"
                                onSelectRun={(runId) => {
                                  setSelectedDagId(item.dagId);
                                  setActiveTab("runs");
                                  if (runId && runId !== "latest") {
                                    setExpandedRunId(runId);
                                    router.replace(
                                      `/pipelines?dag=${encodeURIComponent(item.dagId)}&tab=runs&expand=${encodeURIComponent(runId)}`,
                                      { scroll: false }
                                    );
                                  }
                                }}
                              />
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {filteredItems.length === 0 && (
              <div className="p-4 text-center text-xs text-text-secondary">
                No pipelines found
              </div>
            )}
          </div>
        </div>

        {/* Bottom: Run History Timeline (VS Code Git Graph Style, Max 50) */}
        <div className="border-t border-border flex flex-col shrink-0 bg-surface">
          {/* Header */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-border/70 bg-bg/40">
            <button
              type="button"
              onClick={() => setHistoryExpanded((p) => !p)}
              className="flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wider text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
            >
              {historyExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <History size={13} className="text-primary shrink-0" />
              <span>Run History</span>
              <span className="text-3xs font-mono font-normal px-1 py-0.2 rounded bg-bg text-text-secondary border border-border">
                {recentRuns.length}
              </span>
            </button>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => refetchRecentRuns()}
                aria-label="Refresh Runs"
                className="size-5 flex items-center justify-center rounded text-text-secondary hover:text-text-primary hover:bg-bg transition-colors cursor-pointer"
                title="Refresh Run History"
              >
                <RefreshCw size={11} className={recentRunsLoading ? "animate-spin" : ""} />
              </button>
              <a
                href={runtimeConfig.airflowUrl || undefined}
                target="_blank"
                rel="noreferrer"
                className="size-5 flex items-center justify-center rounded text-text-secondary hover:text-primary hover:bg-bg transition-colors"
                title="Open Airflow 3 Web UI (Full History)"
              >
                <ExternalLink size={11} />
              </a>
            </div>
          </div>

          {/* Timeline List (Max 50) */}
          {historyExpanded && (
            <div className="h-64 overflow-y-auto p-2 space-y-1">
              {recentRuns.length === 0 ? (
                <div className="py-8 text-center text-xs text-text-disabled">
                  No recent runs recorded
                </div>
              ) : (
                recentRuns.slice(0, 50).map((run, idx) => {
                  const isSelected = expandedRunId ? expandedRunId === run.dag_run_id : false;
                  const isSuccess = run.state === "success";
                  const isFailed = run.state === "failed";
                  const isRunning = run.state === "running";
                  const durationSec = run.duration ? `${Math.round(run.duration)}s` : null;
                  
                  // Compute time ago
                  const timeAgo = run.start_date ? formatRelativeTime(run.start_date) : "pending";

                  return (
                    <button
                      key={`${run.dag_id}-${run.dag_run_id}-${idx}`}
                      type="button"
                      onClick={() => {
                        if (run.dag_id) {
                          setSelectedDagId(run.dag_id);
                          setActiveTab("runs");
                          setExpandedRunId(run.dag_run_id);
                          router.replace(
                            `/pipelines?dag=${encodeURIComponent(run.dag_id)}&tab=runs&expand=${encodeURIComponent(run.dag_run_id)}`,
                            { scroll: false }
                          );
                        }
                      }}
                      className={`group flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-primary-light text-primary font-semibold"
                          : "hover:bg-bg text-text-primary"
                      }`}
                      title={`DAG: ${run.dag_id}\nRun ID: ${run.dag_run_id}\nState: ${run.state}`}
                    >
                      {/* Left: Pipeline Icon */}
                      <Network
                        size={14}
                        className={`shrink-0 ${
                          isSelected ? "text-primary" : "text-text-secondary group-hover:text-primary"
                        } transition-colors`}
                        aria-hidden="true"
                      />

                      {/* Middle: Name & Relative Time */}
                      <div className="min-w-0 flex-1">
                        <span className={`truncate text-xs block ${isSelected ? "font-semibold text-primary" : "font-normal text-text-primary"}`} title={run.dag_id}>
                          {run.dag_id}
                        </span>
                        <div className="flex items-center gap-1.5 text-3xs text-text-disabled font-mono mt-0.5">
                          <span>{timeAgo}</span>
                          {durationSec && (
                            <>
                              <span>•</span>
                              <span>{durationSec}</span>
                            </>
                          )}
                          {isRunning && (
                            <span className="text-primary font-semibold animate-pulse">• running</span>
                          )}
                          {isFailed && (
                            <span className="text-danger font-semibold">• failed</span>
                          )}
                        </div>
                      </div>

                      {/* Right: Visual Status Dot */}
                      <div className="shrink-0 flex items-center justify-center pl-1">
                        {isRunning ? (
                          <Loader2 size={12} className="animate-spin text-primary shrink-0" />
                        ) : isSuccess ? (
                          <span className="size-2 rounded-full bg-success shrink-0" title="Success" />
                        ) : isFailed ? (
                          <span className="size-2 rounded-full bg-danger shrink-0" title="Failed" />
                        ) : (
                          <span className="size-2 rounded-full bg-warning shrink-0" title="Queued" />
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}

          {/* Footer note */}
          <div className="px-3 py-1.5 border-t border-border/60 bg-bg/30 flex items-center justify-between text-3xs text-text-disabled font-mono">
            <span>Showing max 50 runs</span>
            <a
              href={runtimeConfig.airflowUrl || undefined}
              target="_blank"
              rel="noreferrer"
              className="hover:text-primary transition-colors flex items-center gap-0.5 text-text-secondary"
            >
              <span>Airflow 3</span>
              <ExternalLink size={9} />
            </a>
          </div>
        </div>

        {/* Resize Handle on the right edge */}
        <button
          type="button"
          aria-label="Resize sidebar"
          onMouseDown={handleStartResize}
          onDoubleClick={handleResetSidebarWidth}
          className="group/resizer absolute -right-1.5 top-0 bottom-0 w-3 cursor-col-resize z-30 flex items-center justify-center border-0 bg-transparent p-0 hover:bg-primary/20 active:bg-primary/30 transition-colors select-none"
          title="Drag left/right to resize width (double-click to reset to 280px)"
        >
          <div className="h-8 w-1 rounded-full bg-border-hover group-hover/resizer:bg-primary group-hover/resizer:w-1.5 transition-all shadow-xs" />
        </button>
      </aside>

      {/* 2. RIGHT MAIN AREA: Lineage Graph + Detail Tabs */}
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-6">
        {selectedDagId ? (
          <>
            {/* LINEAGE GRAPH CONTAINER */}
            {showLineage && (
              <div className="rounded-2xl border border-border bg-surface overflow-hidden shadow-xs">
                <LineageGraph
                  data={pipelineLineageData}
                  selectedNodeId={effectiveLineageNodeId}
                  onSelectNode={setSelectedLineageNodeId}
                  height={isLineageExpanded ? 520 : 340}
                  isExpanded={isLineageExpanded}
                  onToggleExpand={() => setIsLineageExpanded((prev) => !prev)}
                  nodeStatuses={nodeStatuses}
                  activeRunTitle={activeRunTitle}
                  onRunBuild={handleTrigger}
                  runBuildLabel="Trigger Pipeline"
                  runningAction={runningAction}
                />
              </div>
            )}

            {/* PIPELINE DETAIL SECTION */}
            <div className="space-y-6">
            {/* Pipeline Detail Action Header */}
            <div className="flex flex-col gap-3.5 xl:flex-row xl:items-start xl:justify-between border-b border-border pb-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-3">
                  {isSidebarCollapsed && (
                    <button
                      type="button"
                      id="btn-pipelines-expand-sidebar"
                      onClick={toggleSidebarCollapse}
                      title="Expand pipelines catalog"
                      aria-label="Expand pipelines catalog"
                      className="hidden md:flex size-8 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-light transition-colors cursor-pointer shrink-0"
                    >
                      <PanelLeft size={16} />
                    </button>
                  )}
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/20">
                    <Network className="size-4" />
                  </div>
                  <h1 className="font-mono text-xl font-bold text-text-primary break-all">
                    {selectedDagId}
                  </h1>
                  <StatusBadge
                    status={selectedDag?.is_paused ? "warning" : "success"}
                    label={selectedDag?.is_paused ? "Paused" : "Active"}
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
                  <span>
                    Schedule:{" "}
                    <code className="font-mono text-primary font-semibold">
                      {String(selectedDag?.timetable_summary || selectedDoc?.spec?.schedule || "0 0 * * *")}
                    </code>
                  </span>
                  {selectedDoc && (
                    <span>
                      Managed by doc:{" "}
                      <span className="font-mono font-medium text-text-primary">{selectedDoc.name}</span>
                    </span>
                  )}
                  {docSources.length > 0 && (
                    <span>
                      Sources:{" "}
                      <span className="font-semibold text-text-primary">{docSources.length} sources</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Action Toolbar: Max 3 main actions + 3-dots Dropdown Menu */}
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

                {activeRunId ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setStopConfirm(activeRunId)}
                    disabled={runningAction === "stop"}
                    className="flex items-center gap-1.5"
                    title="Stop/cancel active run immediately"
                  >
                    <Square size={12} aria-hidden="true" className="fill-current" />
                    <span>{runningAction === "stop" ? "Stopping..." : "Stop Run"}</span>
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setTriggerConfirm(true)}
                    disabled={runningAction === "trigger"}
                    className="flex items-center gap-1.5"
                    title="Trigger pipeline execution right now"
                  >
                    <Play size={14} aria-hidden="true" className="fill-current" />
                    <span>Trigger Run</span>
                  </Button>
                )}

                {selectedDag && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleTogglePause}
                    className="flex items-center gap-1.5 text-text-secondary hover:text-text-primary"
                    title={selectedDag.is_paused ? "Resume scheduled automatic runs" : "Pause scheduled automatic runs (in-flight runs will finish)"}
                  >
                    {selectedDag.is_paused ? <Play size={14} /> : <Pause size={14} />}
                    <span>{selectedDag.is_paused ? "Resume Schedule" : "Pause Schedule"}</span>
                  </Button>
                )}

                {selectedDoc && (
                  <DropdownMenu
                    items={[
                      {
                        label: "Edit Pipeline",
                        icon: <Pencil size={14} aria-hidden="true" />,
                        onClick: () => {
                          setEditingDoc(selectedDoc);
                          setBuilderOpen(true);
                        },
                      },
                      {
                        label: "Delete Pipeline",
                        icon: <Trash2 size={14} aria-hidden="true" />,
                        onClick: () => setDeleteConfirm(selectedDoc.name),
                        danger: true,
                      },
                    ]}
                    variant="secondary"
                    ariaLabel="More pipeline actions"
                  />
                )}
              </div>
            </div>

            {/* Standard Underline Tabs Navigation */}
            <Tabs
              tabs={tabs.map((tab) => ({ id: tab.key, label: tab.label }))}
              activeTab={activeTab}
              onChange={(key) => setActiveTab(key as TabKey)}
              ariaLabel="Pipeline tabs"
            />

            {/* TAB 1: Composition & Sources */}
            {activeTab === "composition" && (
              <div className="space-y-6">
                {/* Visual Pipeline DAG Task Flow */}
                <div className="rounded-2xl border border-border bg-surface p-5 shadow-xs">
                  <div className="flex items-center justify-between border-b border-border pb-3 mb-4">
                    <div className="flex items-center gap-2">
                      <Network className="size-4 text-primary" />
                      <h2 className="text-sm font-semibold text-text-primary">
                        Orchestration Execution Flow (Airflow 3 LocalExecutor)
                      </h2>
                    </div>
                    <span className="font-mono text-2xs text-text-secondary">
                      {executionFlow}
                    </span>
                  </div>

                  <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                    {/* Step 1: Ingestion Layer / Upstream Dependencies */}
                    <div className="flex-1 rounded-xl border border-primary/20 bg-primary-light/30 p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Database className="size-4 text-primary" />
                          <span className="text-xs font-semibold text-text-primary">
                            {docSources.length > 0
                              ? "1. Ingestion Layer (dlt)"
                              : refreshTargets.length > 0
                                ? "1. Upstream Data Sources"
                                : "1. Ingestion Layer (dlt)"}
                          </span>
                        </div>
                        <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-3xs font-semibold text-primary">
                          {docSources.length > 0
                            ? `${docSources.length} ${docSources.length === 1 ? "source" : "sources"}`
                            : refreshTargets.length > 0
                              ? "Decoupled Ingestion"
                              : "0 sources"}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {docSources.length > 0 ? (
                          docSources.map((s) => (
                            <span
                              key={s}
                              className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 font-mono text-2xs text-text-secondary"
                            >
                              <Database className="size-2.5 text-primary" />
                              <span>dlt_{s}</span>
                            </span>
                          ))
                        ) : detectedUpstreamSources.length > 0 ? (
                          detectedUpstreamSources.map((s) => (
                            <span
                              key={s.dest_table}
                              className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 font-mono text-2xs text-text-secondary"
                            >
                              <Database className="size-2.5 text-primary" />
                              <span>raw.{s.dest_table}</span>
                            </span>
                          ))
                        ) : (
                          <span className="text-2xs text-text-secondary italic">No sources attached</span>
                        )}
                      </div>
                    </div>

                    {/* Step 2: Transformation Layer (Hidden when isIngestionOnly) */}
                    {!isIngestionOnly && (
                      <>
                        <div className="flex items-center justify-center text-text-disabled shrink-0 py-1 md:py-0">
                          <ArrowRight className="size-4 rotate-90 md:rotate-0" />
                        </div>

                        <div className="flex-1 rounded-xl border border-success/20 bg-success-light/30 p-3.5 space-y-2">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Sparkles className="size-4 text-success" />
                              <span className="text-xs font-semibold text-text-primary">
                                2. Transformation Layer (dbt)
                              </span>
                            </div>
                            <span className="rounded bg-success/10 px-1.5 py-0.5 font-mono text-3xs font-semibold text-success">
                              dbt build
                            </span>
                          </div>
                          <div className="text-2xs text-text-secondary">
                            <span className="font-mono text-text-primary">
                              task: <span className="font-semibold text-success">dbt_build</span> (
                              {refreshTargets.length > 0
                                ? `upstream of ${refreshTargets.join(", ")}`
                                : selector || "all models"})
                            </span>
                          </div>
                        </div>
                      </>
                    )}

                    <div className="flex items-center justify-center text-text-disabled shrink-0 py-1 md:py-0">
                      <ArrowRight className="size-4 rotate-90 md:rotate-0" />
                    </div>

                    {/* Final Step: Notification Layer */}
                    <div className="flex-1 rounded-xl border border-border bg-surface-light p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Bell className="size-4 text-warning" />
                          <span className="text-xs font-semibold text-text-primary">
                            {isIngestionOnly ? "2. Notification & Refresh" : "3. Notification & Refresh"}
                          </span>
                        </div>
                        <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-3xs text-text-secondary border border-border">
                          all_done
                        </span>
                      </div>
                      <div className="text-2xs text-text-secondary">
                        <span className="font-mono text-text-primary">
                          task: <span className="font-semibold">refresh_notify</span>
                        </span>{" "}
                        (trigger_rule=&quot;all_done&quot;)
                      </div>
                    </div>
                  </div>
                </div>

                {/* Sources Table */}
                {(() => {
                  const isRefreshOnlyWithTargets = docSources.length === 0 && refreshTargets.length > 0;
                  const displayItems = isRefreshOnlyWithTargets
                    ? detectedUpstreamSources
                    : docSources.map((sourceName) => {
                        const matchedOpt = sourceOptions.find((o) => o.name === sourceName);
                        return {
                          name: sourceName,
                          dest_table: matchedOpt?.dest_table || sourceName,
                          downstream_models: matchedOpt?.downstream_models ?? [],
                        };
                      });

                  const compositionColumns: ColumnDef<(typeof displayItems)[0]>[] = [
                    {
                      header: isRefreshOnlyWithTargets ? "Source Model / Table" : "Source Name",
                      cell: (s) => (
                        <Link
                          href={`/dlt/${encodeURIComponent(s.name)}`}
                          className="inline-flex items-center gap-1.5 font-mono font-medium text-primary hover:underline"
                        >
                          <Database className="size-3.5" />
                          <span>{s.name}</span>
                        </Link>
                      ),
                    },
                    {
                      header: "Destination RAW Table",
                      cell: (s) => <span className="font-mono text-text-secondary">raw.{s.dest_table}</span>,
                    },
                    {
                      header: isRefreshOnlyWithTargets ? "Decoupled Source Type" : "Downstream Models",
                      cell: (s) => {
                        if (isRefreshOnlyWithTargets) {
                          return (
                            <span className="rounded-md bg-primary-light/50 px-2 py-0.5 font-mono text-2xs text-primary border border-primary/20">
                              Decoupled Upstream
                            </span>
                          );
                        }
                        const count = s.downstream_models.length;
                        return (
                          <span className="rounded-md bg-surface-light px-2 py-0.5 font-mono text-2xs text-text-secondary border border-border">
                            {count} {count === 1 ? "model" : "models"}
                          </span>
                        );
                      },
                    },
                    {
                      header: "Action",
                      headerClassName: "text-right",
                      className: "text-right",
                      cell: (s) => (
                        <Link
                          href={`/dlt/${encodeURIComponent(s.name)}`}
                          className="inline-flex items-center gap-1 text-2xs font-medium text-text-secondary hover:text-primary transition-colors"
                        >
                          <span>View Source</span>
                          <ArrowRight className="size-3" />
                        </Link>
                      ),
                    },
                  ];

                  return (
                    <GenericDataTable
                      title={
                        isRefreshOnlyWithTargets
                          ? "Upstream Data Dependencies Consumed by this Pipeline (Decoupled)"
                          : "Ingestion Sources Attached to this Pipeline"
                      }
                      columns={compositionColumns}
                      data={displayItems}
                      emptyMessage={
                        isRefreshOnlyWithTargets
                          ? "No upstream raw dependencies detected."
                          : "No dlt sources attached to this pipeline definition."
                      }
                      searchPlaceholder="Search sources..."
                      initialLimit={50}
                    />
                  );
                })()}
              </div>
            )}

            {/* TAB 2: Schedule & Timetable */}
            {activeTab === "schedule" && (
              <PipelineScheduleTab
                selectedDag={selectedDag}
                selectedDoc={selectedDoc}
                onUpdateSchedule={handleUpdateSchedule}
                onTogglePause={handleTogglePause}
              />
            )}

            {/* TAB 3: Pipeline YAML Config */}
            {activeTab === "yaml" && (
              <div className="rounded-xl border border-border bg-surface shadow-xs overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-bg/50 px-4 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <FileCode size={14} className="text-primary" />
                    <span className="font-semibold text-text-primary">Source Pipeline YAML Template</span>
                    <span className="text-2xs text-text-secondary font-normal">
                      (Declarative pipeline bundle specification in workspace)
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {editedYaml !== currentYamlDefault && (
                      <span className="flex items-center gap-1 text-2xs font-semibold text-warning bg-warning/10 px-2 py-0.5 rounded border border-warning/30 animate-pulse">
                        <span className="size-1.5 rounded-full bg-warning" />
                        Unsaved changes
                      </span>
                    )}

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setEditedYaml(currentYamlDefault)}
                      disabled={isSavingYaml || editedYaml === currentYamlDefault}
                      className="h-7 text-xs gap-1"
                    >
                      <RotateCcw size={12} />
                      <span>Discard</span>
                    </Button>

                    <Button
                      variant={editedYaml !== currentYamlDefault ? "primary" : "secondary"}
                      size="sm"
                      onClick={handleSaveYaml}
                      disabled={isSavingYaml || editedYaml === currentYamlDefault}
                      className="h-7 text-xs gap-1 font-semibold"
                    >
                      <Save size={12} />
                      <span>{isSavingYaml ? "Saving..." : "Save Changes (Ctrl+S)"}</span>
                    </Button>
                  </div>
                </div>

                <LazyMonaco
                  value={editedYaml}
                  onChange={(val) => setEditedYaml(val || "")}
                  language="yaml"
                  height="460px"
                />
              </div>
            )}

            {/* TAB 3: Execution & Logs */}
            {activeTab === "runs" && (
              <PipelineRunsTab
                dagId={selectedDagId}
                tasks={availableTerminalTasks}
                expandedRunId={expandedRunId}
                onToggleExpandRun={(id) =>
                  setExpandedRunId((prev) => (prev === id ? null : id))
                }
              />
            )}
          </div>
        </>
      ) : (
          <div className="flex h-full min-h-empty-state flex-col items-center justify-center text-center p-8">
            {isSidebarCollapsed && (
              <div className="mb-4">
                <button
                  type="button"
                  id="btn-pipelines-expand-sidebar-empty"
                  onClick={toggleSidebarCollapse}
                  title="Expand pipelines catalog"
                  aria-label="Expand pipelines catalog"
                  className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text-secondary hover:text-text-primary hover:bg-surface-light transition-colors cursor-pointer"
                >
                  <PanelLeft size={14} />
                  <span>Show Pipelines</span>
                </button>
              </div>
            )}
            <div className="flex size-14 items-center justify-center rounded-2xl bg-surface border border-border shadow-xs mb-4">
              <Network size={28} className="text-primary" />
            </div>
            <h3 className="text-base font-semibold text-text-primary mb-1">
              Airflow Pipelines Studio
            </h3>
            <p className="text-xs text-text-secondary max-w-sm mb-4">
              Orchestrate batch data pipelines, manage execution schedules, and monitor DAG runs.
            </p>
            <p className="text-2xs text-text-disabled">
              Select a pipeline from the catalog on the left to begin.
            </p>
          </div>
        )}
      </main>

      {/* Confirmation & Form Modals */}
      <PipelineFormModal
        isOpen={builderOpen}
        onClose={() => setBuilderOpen(false)}
        onSuccess={handleRefresh}
        initialData={editingDoc}
        sources={sourceOptions}
      />

      <ConfirmDangerDialog
        isOpen={triggerConfirm}
        title={`Trigger Pipeline "${selectedDagId}"`}
        description={`This will execute pipeline "${selectedDagId}" RIGHT NOW via Airflow LocalExecutor and write real data to the warehouse.`}
        confirmLabel="Trigger Run"
        onConfirm={handleTrigger}
        onClose={() => setTriggerConfirm(false)}
      />

      <ConfirmDangerDialog
        isOpen={stopConfirm !== null}
        title={`Stop Pipeline Run "${selectedDagId}"`}
        description={`This will immediately abort and cancel execution run "${stopConfirm}". Active tasks will be terminated and queued steps will be skipped.`}
        confirmLabel="Stop Run"
        onConfirm={handleStopRun}
        onClose={() => setStopConfirm(null)}
      />

      <ConfirmDangerDialog
        isOpen={deleteConfirm !== null}
        title={`Delete Pipeline DAG "${deleteConfirm}"`}
        description="This removes the pipeline DAG definition from the workspace bundle. Ingestion sources, dbt models, and all RAW data remain intact."
        confirmLabel="Confirm & Delete"
        expectedInput={deleteConfirm ?? undefined}
        onConfirm={handleDelete}
        onClose={() => setDeleteConfirm(null)}
      />

      {deleteForceConfirm && (
        <ConfirmDangerDialog
          isOpen={true}
          title={`Force Delete DAG "${deleteForceConfirm.docName}"`}
          description="Airflow is currently running executions for this DAG. Force deleting will remove it immediately from workspace."
          confirmLabel="Force Delete"
          expectedInput={deleteForceConfirm.docName}
          onConfirm={async () => {
            const docName = deleteForceConfirm.docName;
            const res = await apiApply(deleteForceConfirm.planId, true);
            if (res.status === "applied") {
              showToast(`Pipeline DAG "${docName}" force removed.`, "success");
              setSelectedDagId((current) => (current === docName ? null : current));

              // Optimistically evict from React Query caches immediately
              queryClient.setQueryData<{ dags: DagRecord[] }>(["airflow", "dags"], (old) => {
                if (!old) return { dags: [] };
                return { ...old, dags: old.dags.filter((d) => d.dag_id !== docName) };
              });
              queryClient.setQueryData<{ dags: DagDoc[] }>(["workspace", "dags"], (old) => {
                if (!old) return { dags: [] };
                return { ...old, dags: old.dags.filter((d) => d.name !== docName) };
              });

              apiDeleteAirflowDag(docName).catch(() => {});
              handleRefresh();
            }
            setDeleteForceConfirm(null);
          }}
          onClose={() => setDeleteForceConfirm(null)}
        />
      )}


    </div>
  );
}

// Human-readable Cron Description Helper (100% English)

export default function PipelinesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-64 items-center justify-center">
          <RefreshCw className="size-6 animate-spin text-primary" />
        </div>
      }
    >
      <PipelinesPageContent />
    </Suspense>
  );
}
