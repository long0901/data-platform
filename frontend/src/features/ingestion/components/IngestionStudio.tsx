"use client";

import React, { useCallback, useEffect, useMemo, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  RefreshCw,
  Database,
  PanelLeft,
} from "lucide-react";
import { useTreePanelCollapse } from "@/shared/lib/persistence";
import { Button } from "@/components/ui/Button";
import { IngestionSidebar, type ConnectionGroup } from "@/features/ingestion/components/IngestionSidebar";
import { IngestionHeader } from "@/features/ingestion/components/IngestionHeader";
import { IngestionTabs, type IngestionTabKey } from "@/features/ingestion/components/IngestionTabs";
import LineageGraph, { type LineageData } from "@/components/LineageGraph";
import { SourceFormModal } from "@/features/ingestion/components/SourceFormDialog";
import { SourceRunConfirmModal } from "@/features/ingestion/components/SourceRunConfirmDialog";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { useToast } from "@/components/ui/overlays/Toast";
import {
  onSpotlightSource,
  onPrefillSourceForm,
  onTriggerSourceTest,
} from "@/lib/platformCopilotBus";
import { SourceDeletePlanReviewDialog } from "@/features/ingestion/components/SourceDeletePlanReviewDialog";
import { ConnectionFormDialog } from "@/features/ingestion/components/ConnectionFormDialog";
import {
  apiGet,
  apiGetIngestionStatus,
  apiGetSourceDetail,
  apiGetCompiledSource,
  apiGetWorkspaceFile,
  apiRunSource,
  apiDeleteSourcePlan,
  apiApply,
  apiListConnections,
  apiDeleteConnection,
  type ConnectionItem,
  type PlanResult,
  type SourceRuntimeStatus,
  ApiError,
} from "@/lib/api";
import { useIngestionActivity } from "@/features/ingestion/hooks/useIngestionActivity";
import { toIngestionActivityView } from "@/features/ingestion/model/sourcePresentation";

export async function applySourceDelete(
  queryClient: Pick<QueryClient, "invalidateQueries">,
  planId: string,
  force: boolean,
) {
  await apiApply(planId, force);
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["dlt"] }),
    queryClient.invalidateQueries({
      queryKey: ["ingestion", "activity"],
    }),
  ]);
}

export async function createSourceDeleteRequest(sourceName: string) {
  const plan = await apiDeleteSourcePlan(sourceName);
  return { sourceName, plan };
}

export function IngestionStudioInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const sourceParam = searchParams.get("source");
  const tabParam = (searchParams.get("tab") as IngestionTabKey) || "overview";
  const expandParam = searchParams.get("expand");

  // Active Tab
  const [activeTab, setActiveTab] = useState<IngestionTabKey>(tabParam);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(expandParam || null);
  const { isCollapsed: isSidebarCollapsed, toggleCollapse: toggleSidebarCollapse } =
    useTreePanelCollapse("dp_dlt_sidebar_collapsed");

  useEffect(() => {
    if (tabParam && ["overview", "preview", "yaml", "execution", "packages"].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  useEffect(() => {
    if (expandParam) {
      setExpandedRunId(expandParam);
    }
  }, [expandParam]);

  // Lineage toggles
  const [showLineage, setShowLineage] = useState(true);
  const [isLineageExpanded, setIsLineageExpanded] = useState(false);

  // Modal states
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [defaultSourceConnection, setDefaultSourceConnection] = useState<string | undefined>(undefined);
  const [editingSourceData, setEditingSourceData] = useState<{
    name: string;
    pipeline?: string;
    spec?: any;
    isClone?: boolean;
  } | null>(null);

  const [isConnModalOpen, setIsConnModalOpen] = useState(false);
  const [editingConnection, setEditingConnection] = useState<ConnectionItem | null>(null);
  const [deletingConnectionName, setDeletingConnectionName] = useState<string | null>(null);

  const [confirmingRun, setConfirmingRun] = useState<{
    source: SourceRuntimeStatus;
    isTest: boolean;
  } | null>(null);

  const [deletingSourceName, setDeletingSourceName] = useState<string | null>(null);
  const [deleteRequest, setDeleteRequest] = useState<{
    sourceName: string;
    plan: PlanResult;
  } | null>(null);
  const [isDeleteApplyConfirmOpen, setIsDeleteApplyConfirmOpen] = useState(false);
  const [isForceDeleteConfirmOpen, setIsForceDeleteConfirmOpen] = useState(false);
  const [isActionRunning, setIsActionRunning] = useState(false);
  const [runCooldown, setRunCooldown] = useState<number>(0);

  // Rate Limiting Cooldown Timer (đếm ngược mỗi 1s khi kích hoạt trigger run)
  useEffect(() => {
    if (runCooldown <= 0) return;
    const timer = setInterval(() => {
      setRunCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [runCooldown]);

  // 1. Fetch Ingestion Status (Danh sách sources)
  const {
    data: statusData,
    isLoading: isStatusLoading,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: ["dlt", "status"],
    queryFn: () => apiGetIngestionStatus(),
    refetchInterval: 15000,
  });

  // Database Sources chỉ hiển thị các nguồn CSDL quan hệ (PostgreSQL, MySQL, MSSQL...), loại trừ filesystem/landing
  const allSources = useMemo(() => {
    return (statusData?.sources || []).filter((s) => {
      const connName = (typeof s.connection === "object" ? s.connection?.name : s.connection || "").toLowerCase();
      const sType = (s.source_type || "").toLowerCase();
      return connName !== "landing" && sType !== "filesystem" && sType !== "file";
    });
  }, [statusData]);

  const {
    data: connectionsData,
    refetch: refetchConnections,
  } = useQuery({
    queryKey: ["connections"],
    queryFn: () => apiListConnections(),
  });

  const connectionItems = useMemo(() => connectionsData?.items ?? [], [connectionsData]);

  // Gom nhóm các sources theo Connection (hiển thị cả connection mới tạo chưa có table source nào)
  const connectionGroups = useMemo(() => {
    const groupsMap = new Map<string, ConnectionGroup>();
    connectionItems.forEach((conn) => {
      groupsMap.set(conn.name, {
        name: conn.name,
        type: conn.db_type || "database",
        isMultiEntity: false,
        sources: [],
        managed: conn.managed,
        dbType: conn.db_type,
        host: conn.host,
        database: conn.database,
      });
    });
    allSources.forEach((s) => {
      const connName = typeof s.connection === "object" ? s.connection?.name : s.connection || s.source_type || "default";
      const connType = typeof s.connection === "object" ? s.connection?.type : s.source_type;
      const isMulti = typeof s.connection === "object" ? Boolean(s.connection?.is_multi_entity) : false;

      if (!groupsMap.has(connName)) {
        groupsMap.set(connName, {
          name: connName,
          type: connType || "database",
          isMultiEntity: isMulti,
          sources: [],
        });
      }
      const existing = groupsMap.get(connName)!;
      if (isMulti) existing.isMultiEntity = true;
      existing.sources.push(s);
    });
    return Array.from(groupsMap.values());
  }, [allSources, connectionItems]);

  // Nếu URL nhận sourceParam là một file/landing source, tự động chuyển hướng sang /dlt/files
  useEffect(() => {
    if (!sourceParam || !statusData?.sources) return;
    const matched = statusData.sources.find((s) => s.name === sourceParam);
    if (matched) {
      const connName = (typeof matched.connection === "object" ? matched.connection?.name : matched.connection || "").toLowerCase();
      const sType = (matched.source_type || "").toLowerCase();
      if (connName === "landing" || sType === "filesystem" || sType === "file") {
        router.replace(`/dlt/files?file=${encodeURIComponent(matched.table || matched.name)}`);
      }
    }
  }, [sourceParam, statusData, router]);

  // Xác định selected source (không tự load khi mới vào trang)
  const selectedSource = useMemo(() => {
    if (!allSources || allSources.length === 0) return null;
    if (sourceParam) {
      const found = allSources.find((s) => s.name === sourceParam);
      if (found) return found;
    }
    return null;
  }, [allSources, sourceParam]);

  const {
    data: activityData,
    isLoading: isActivityLoading,
    isError: isActivityError,
    error: activityError,
    refetch: refetchActivity,
  } = useIngestionActivity(selectedSource?.name ?? null);

  const activityView = useMemo(
    () => (activityData ? toIngestionActivityView(activityData) : null),
    [activityData]
  );

  const selectedSourceActivity = useMemo(
    () => activityData?.sources.find((source) => source.name === selectedSource?.name) ?? null,
    [activityData, selectedSource?.name]
  );

  const displayedSource = useMemo(
    () =>
      selectedSource && selectedSourceActivity
        ? { ...selectedSource, task_state: selectedSourceActivity.task_state }
        : selectedSource,
    [selectedSource, selectedSourceActivity]
  );

  const isUrlSelectedSourceMissing = Boolean(
    sourceParam &&
      activityData &&
      !activityData.sources.some((source) => source.name === sourceParam)
  );

  // Chỉ tải lineage khi graph thực sự hiển thị cho một source.
  const { data: lineageData } = useQuery({
    queryKey: ["dbt", "lineage"],
    queryFn: ({ signal }) => apiGet<LineageData>("/api/workspace/lineage", signal),
    enabled: Boolean(selectedSource && showLineage),
  });

  // Đồng bộ URL khi chọn source
  const handleSelectSource = useCallback(
    (name: string) => {
      router.replace(`/dlt?source=${encodeURIComponent(name)}&tab=${activeTab}`, {
        scroll: false,
      });
    },
    [router, activeTab]
  );


  const handleTabChange = useCallback(
    (newTab: IngestionTabKey) => {
      setActiveTab(newTab);
      if (selectedSource) {
        router.replace(
          `/dlt?source=${encodeURIComponent(selectedSource.name)}&tab=${newTab}`,
          { scroll: false }
        );
      }
    },
    [router, selectedSource]
  );

  // Lắng nghe sự kiện từ Copilot Event Bus với Fail-Fast Entity Guardrail & Cooldown Timer
  useEffect(() => {
    // 1. Spotlight Source
    const unbindSpotlight = onSpotlightSource((payload) => {
      const srcName = payload.sourceName;
      const targetTab = (payload.targetTab as IngestionTabKey) || "overview";

      if (allSources.length > 0) {
        const found = allSources.find((s) => s.name.toLowerCase() === srcName.toLowerCase());
        if (!found) {
          showToast(`Notice: Source '${srcName}' does not exist in bundle.`, "error");
          return;
        }
        handleSelectSource(found.name);
      } else {
        handleSelectSource(srcName);
      }

      if (targetTab && ["overview", "preview", "yaml", "execution", "packages"].includes(targetTab)) {
        setActiveTab(targetTab);
      }
    });

    // 2. Pre-fill Source Form
    const unbindPrefill = onPrefillSourceForm((payload) => {
      setEditingSourceData({
        name: payload.sourceName || "new_source",
        spec: {
          source_type: payload.sourceType || "postgres",
          connection: payload.connectionName,
          write_disposition: payload.writeDisposition || "append",
        },
      });
      setIsFormModalOpen(true);
    });

    // 3. Trigger Source Smoke Test (with Fail-Fast Non-Existent Entity Guardrail)
    const unbindTrigger = onTriggerSourceTest((payload) => {
      const srcName = payload.sourceName;
      if (!srcName) return;

      const found = allSources.find((s) => s.name.toLowerCase() === srcName.toLowerCase());
      if (!found) {
        showToast(`Notice: Source '${srcName}' does not exist in bundle.`, "error");
        return; // Fail-fast safe abort! Never apply to previously selected source!
      }

      // Check rate-limiting cooldown timer
      if (runCooldown > 0) {
        showToast(`Please wait ${runCooldown}s before triggering another test run.`, "error");
        return;
      }

      // Select target source first
      handleSelectSource(found.name);

      // Open confirm modal for test run
      setConfirmingRun({
        source: found,
        isTest: true,
      });
    });

    return () => {
      unbindSpotlight();
      unbindPrefill();
      unbindTrigger();
    };
  }, [allSources, handleSelectSource, runCooldown, showToast]);

  // 4. Fetch chi tiết source; YAML chỉ tải khi tab Source YAML đang hiển thị.
  const {
    data: sourceDetail,
    isLoading: isDetailLoading,
    refetch: refetchDetail,
  } = useQuery({
    queryKey: ["dlt", "source-detail", selectedSource?.name],
    queryFn: () => (selectedSource ? apiGetSourceDetail(selectedSource.name) : null),
    enabled: Boolean(selectedSource),
  });

  const { data: compiledSource } = useQuery({
    queryKey: ["dlt", "source-compiled", selectedSource?.name],
    queryFn: () => (selectedSource ? apiGetCompiledSource(selectedSource.name) : null),
    enabled: Boolean(selectedSource && activeTab === "yaml"),
  });

  const { data: sourceYamlData } = useQuery({
    queryKey: ["workspace", "file", `ingestion/${selectedSource?.name}.yaml`],
    queryFn: () =>
      selectedSource ? apiGetWorkspaceFile(`ingestion/${selectedSource.name}.yaml`) : null,
    enabled: Boolean(selectedSource && activeTab === "yaml"),
  });

  const handleSelectSidebarRun = useCallback(
    (run: { dag_id: string; dag_run_id: string }) => {
      const attributedRun = activityData?.recent_runs.find(
        (candidate) =>
          candidate.dag_id === run.dag_id && candidate.dag_run_id === run.dag_run_id
      );
      let targetSource: SourceRuntimeStatus | undefined = attributedRun
        ? allSources.find((source) => source.name === attributedRun.source_name)
        : undefined;
      if (!targetSource) {
        targetSource = selectedSource || allSources[0];
      }

      if (targetSource) {
        handleSelectSource(targetSource.name);
        setActiveTab("execution");
        setExpandedRunId(run.dag_run_id);
        router.replace(
          `/dlt?source=${encodeURIComponent(targetSource.name)}&tab=execution&expand=${encodeURIComponent(run.dag_run_id)}`,
          { scroll: false }
        );
      }
    },
    [activityData?.recent_runs, allSources, selectedSource, handleSelectSource, router]
  );

  // 5. Tính toán Lineage Subgraph cho Source đang chọn
  const sourceLineageData: LineageData = useMemo(() => {
    if (!lineageData || !lineageData.nodes) {
      return { nodes: [], edges: [], origin: "manifest" };
    }
    if (!selectedSource) {
      return lineageData;
    }

    const sourceName = selectedSource.name;
    const destTable = selectedSource.dest_table;

    // Tìm các node xuất phát (Source database hoặc raw table)
    const startNodeIds = new Set<string>();
    lineageData.nodes.forEach((n) => {
      if (
        n.id === `source.${sourceName}` ||
        n.id === `raw.${destTable}` ||
        n.id === sourceName ||
        n.id === destTable ||
        (n.label && (n.label.includes(sourceName) || n.label.includes(destTable)))
      ) {
        startNodeIds.add(n.id);
      }
    });

    if (startNodeIds.size === 0) {
      return lineageData;
    }

    const includedNodeIds = new Set<string>(startNodeIds);

    const outgoingEdges = new Map<string, LineageData["edges"]>();
    const incomingEdges = new Map<string, LineageData["edges"]>();
    lineageData.edges.forEach((edge) => {
      const outgoing = outgoingEdges.get(edge.source) || [];
      outgoing.push(edge);
      outgoingEdges.set(edge.source, outgoing);

      const incoming = incomingEdges.get(edge.target) || [];
      incoming.push(edge);
      incomingEdges.set(edge.target, incoming);
    });

    // Traversal Downstream
    const queue = Array.from(startNodeIds);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const outgoing = outgoingEdges.get(curr) || [];
      outgoing.forEach((edge) => {
        if (!includedNodeIds.has(edge.target)) {
          includedNodeIds.add(edge.target);
          queue.push(edge.target);
        }
      });
    }

    // Traversal Upstream (nếu startNode là raw.* thì tìm thêm source.* upstream)
    startNodeIds.forEach((id) => {
      const incoming = incomingEdges.get(id) || [];
      incoming.forEach((edge) => {
        includedNodeIds.add(edge.source);
      });
    });

    const subNodes = lineageData.nodes.filter((n) => includedNodeIds.has(n.id));
    const subEdges = lineageData.edges.filter(
      (e) => includedNodeIds.has(e.source) && includedNodeIds.has(e.target)
    );

    return {
      nodes: subNodes,
      edges: subEdges,
      origin: lineageData.origin,
    };
  }, [lineageData, selectedSource]);

  // Xử lý Run Source
  const handleTriggerConfirm = async (runConf: { test: boolean; with_dbt: boolean }) => {
    if (!selectedSource) return;
    if (runCooldown > 0) {
      showToast(
        `Rate limit active: Please wait ${runCooldown}s before triggering another run to avoid overloading Airflow!`,
        "warning"
      );
      return;
    }
    setIsActionRunning(true);
    try {
      const res = await apiRunSource(selectedSource.name, {
        test: runConf.test,
        with_dbt: runConf.with_dbt,
      });
      // Bật 10s cooldown rate limiting để chống spam click Airflow
      setRunCooldown(10);
      showToast(
        runConf.test
          ? `Smoke test started! Ingesting sample rows into raw_smoke.${selectedSource.dest_table}...`
          : `Production ingestion started for raw.${selectedSource.dest_table}!`,
        "success"
      );
      // Điều hướng ngay sang tab Execution & tự bung inline log của run vừa trigger
      if (res.dag_run_id) {
        setActiveTab("execution");
        setExpandedRunId(res.dag_run_id);
        router.replace(
          `/dlt?source=${encodeURIComponent(selectedSource.name)}&tab=execution&expand=${encodeURIComponent(res.dag_run_id)}`,
          { scroll: false }
        );
      }
      refetchStatus();
      refetchActivity();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setIsActionRunning(false);
      setConfirmingRun(null);
    }
  };

  // Xử lý Xóa Source
  const handleConfirmDelete = async () => {
    if (!deletingSourceName) return;
    setIsActionRunning(true);
    try {
      const request = await createSourceDeleteRequest(deletingSourceName);
      setDeleteRequest(request);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
      setDeletingSourceName(null);
    } finally {
      setIsActionRunning(false);
    }
  };

  const handleApplyDelete = async (force: boolean) => {
    if (!deleteRequest?.plan.plan_id) return;
    setIsActionRunning(true);
    try {
      await applySourceDelete(queryClient, deleteRequest.plan.plan_id, force);
      showToast(
        force
          ? "Source force-deleted successfully!"
          : `Source '${deleteRequest.sourceName}' successfully deleted!`,
        "success"
      );
      refetchStatus();
      setIsForceDeleteConfirmOpen(false);
      setIsDeleteApplyConfirmOpen(false);
      setDeleteRequest(null);
      setDeletingSourceName(null);
    } catch (err: unknown) {
      if (!force && err instanceof ApiError && err.status === 423) {
        setIsForceDeleteConfirmOpen(true);
        return;
      }
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setIsActionRunning(false);
    }
  };

  return (
    <div className="flex h-screen-minus-topbar overflow-hidden bg-bg-app">
      {/* 1. LEFT MASTER SIDEBAR */}
      <IngestionSidebar
        connectionGroups={connectionGroups}
        selectedSourceName={selectedSource?.name || null}
        onSelectSource={handleSelectSource}
        onNewSource={() => {
          setEditingSourceData(null);
          setDefaultSourceConnection(undefined);
          setIsFormModalOpen(true);
        }}
        onNewConnection={() => {
          setEditingConnection(null);
          setIsConnModalOpen(true);
        }}
        onEditConnection={(connName) => {
          const found = connectionItems.find((c) => c.name === connName) ?? null;
          if (found) {
            setEditingConnection(found);
            setIsConnModalOpen(true);
          }
        }}
        onDeleteConnection={(connName) => {
          setDeletingConnectionName(connName);
        }}
        onAddSourceForConnection={(connName) => {
          setEditingSourceData(null);
          setDefaultSourceConnection(connName);
          setIsFormModalOpen(true);
        }}
        onRefresh={() => {
          refetchStatus();
          refetchConnections();
          refetchActivity();
        }}
        isLoading={isStatusLoading || isActivityLoading}
        recentRuns={activityView?.recentRuns || []}
        recentRunsLoading={isActivityLoading}
        onRefetchRuns={() => refetchActivity()}
        sourceRunsMap={activityView?.sourceStatusHistory || {}}
        allRuns={activityView?.recentRuns || []}
        selectedRunId={expandedRunId}
        onSelectRun={handleSelectSidebarRun}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapse}
      />

      {/* 2. RIGHT DETAIL STUDIO PANEL */}
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-6">
        {isSidebarCollapsed && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn-dlt-expand-sidebar"
              onClick={toggleSidebarCollapse}
              title="Expand sources catalog"
              aria-label="Expand sources catalog"
              className="hidden md:flex size-7 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-light transition-colors cursor-pointer"
            >
              <PanelLeft size={16} />
            </button>
            <span className="text-xs text-text-secondary font-mono">Ingestion Sources</span>
          </div>
        )}
        {isActivityError ? (
          <div className="flex h-full min-h-empty-state flex-col items-center justify-center p-8 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl border border-danger/30 bg-danger/10 shadow-xs mb-4">
              <Database size={28} className="text-danger" />
            </div>
            <h3 className="mb-1 text-base font-semibold text-text-primary">
              Could not load ingestion activity
            </h3>
            <p className="mb-4 max-w-sm text-xs text-text-secondary">
              {activityError instanceof Error
                ? activityError.message
                : "The ingestion activity service is unavailable."}
            </p>
            <Button variant="secondary" size="sm" onClick={() => refetchActivity()}>
              <RefreshCw size={13} className="mr-1.5" />
              Retry activity
            </Button>
          </div>
        ) : isUrlSelectedSourceMissing ? (
          <div className="flex h-full min-h-empty-state flex-col items-center justify-center p-8 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl border border-border bg-surface shadow-xs mb-4">
              <Database size={28} className="text-text-disabled" />
            </div>
            <h3 className="mb-1 text-base font-semibold text-text-primary">
              Source no longer exists
            </h3>
            <p className="mb-4 max-w-sm text-xs text-text-secondary">
              The selected source <code className="font-mono">{sourceParam}</code> is no longer available in the ingestion catalog.
            </p>
            <Link
              href="/dlt"
              className="inline-flex h-8 min-w-target-sm items-center justify-center rounded-md border border-border bg-surface px-3 text-xs font-medium text-text-primary shadow-sm transition-colors hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              Return to catalog
            </Link>
          </div>
        ) : selectedSource ? (
          <>
            {/* LINEAGE GRAPH CONTAINER */}
            {showLineage && (
              <div className="rounded-2xl border border-border bg-surface overflow-hidden shadow-xs">
                <LineageGraph
                  data={sourceLineageData}
                  height={isLineageExpanded ? 500 : 320}
                  isExpanded={isLineageExpanded}
                  onToggleExpand={() => setIsLineageExpanded((p) => !p)}
                  selectedNodeId={`raw.${selectedSource.dest_table}`}
                  activeRunTitle={`Data Flow for raw.${selectedSource.dest_table}`}
                />
              </div>
            )}

            {/* HEADER CONTROLS & ACTIONS */}
            <IngestionHeader
              source={displayedSource || selectedSource}
              connection={selectedSourceActivity?.connection}
              kpi={sourceDetail?.kpi}
              showLineage={showLineage}
              onToggleLineage={() => setShowLineage((p) => !p)}
              onTestRun={() => {
                if (activityData?.execution_policy.can_run === false) {
                  showToast(
                    activityData.execution_policy.reason || "This source cannot run right now.",
                    "warning"
                  );
                  return;
                }
                if (runCooldown > 0) {
                  showToast(
                    `Rate limit active: Please wait ${runCooldown}s before running a test!`,
                    "warning"
                  );
                  return;
                }
                setConfirmingRun({ source: selectedSource, isTest: true });
              }}
              onTriggerRun={() => {
                if (activityData?.execution_policy.can_run === false) {
                  showToast(
                    activityData.execution_policy.reason || "This source cannot run right now.",
                    "warning"
                  );
                  return;
                }
                if (runCooldown > 0) {
                  showToast(
                    `Rate limit active: Please wait ${runCooldown}s before triggering a new run!`,
                    "warning"
                  );
                  return;
                }
                setConfirmingRun({ source: selectedSource, isTest: false });
              }}
              onEdit={() => {
                setEditingSourceData({
                  name: selectedSource.name,
                  pipeline: selectedSource.dag_id || undefined,
                  spec: selectedSource,
                });
                setIsFormModalOpen(true);
              }}
              onDelete={() => setDeletingSourceName(selectedSource.name)}
              isRunning={isActionRunning || isActivityLoading}
              cooldownSeconds={runCooldown}
              executionPolicy={activityData?.execution_policy}
            />

            {/* 4 DETAIL TABS */}
            <IngestionTabs
              sourceName={selectedSource.name}
              selectedSource={selectedSource}
              connection={selectedSourceActivity?.connection}
              sourceDetail={sourceDetail || null}
              compiledSource={compiledSource || null}
              sourceYaml={sourceYamlData?.content || null}
              activeTab={activeTab}
              onTabChange={handleTabChange}
              isLoadingDetail={isDetailLoading}
              onRefreshDetail={() => refetchDetail()}
              executionRuns={activityView?.selectedSourceRuns || []}
              isLoadingRuns={isActivityLoading}
              onRefreshRuns={() => refetchActivity()}
              expandedRunId={expandedRunId}
              onToggleExpandRun={(id) => setExpandedRunId((prev) => (prev === id ? null : id))}
            />
          </>
        ) : (
          <div className="flex h-full min-h-empty-state flex-col items-center justify-center text-center p-8">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-surface border border-border shadow-xs mb-4">
              <Database size={28} className="text-primary" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-text-primary mb-1">
              dlt Ingestion Studio
            </h1>
            <p className="text-xs text-text-secondary max-w-sm mb-4">
              Manage data ingestion pipelines and sync raw tables from MySQL, MS SQL, or PostgreSQL into your Data Warehouse.
            </p>
            <p className="text-2xs text-text-disabled">
              Select a database source from the catalog on the left to begin.
            </p>
          </div>
        )}
      </main>

      {/* DRAWERS & MODALS */}


      {/* 1. Connection Form Modal (Create / Edit / Test) */}
      <ConnectionFormDialog
        isOpen={isConnModalOpen}
        onClose={() => setIsConnModalOpen(false)}
        initialData={editingConnection}
        existingNames={connectionItems.map((c) => c.name)}
        onSuccess={() => {
          refetchConnections();
          queryClient.invalidateQueries({ queryKey: ["connections"] });
        }}
      />

      {/* 1b. Confirm Delete Connection Dialog */}
      {deletingConnectionName && (
        <ConfirmDangerDialog
          isOpen={Boolean(deletingConnectionName)}
          title="Delete Database Connection"
          description={`Are you sure you want to delete connection '${deletingConnectionName}'? You must remove any table sources referencing it first.`}
          confirmLabel="Delete Connection"
          submittingLabel="Deleting..."
          onClose={() => setDeletingConnectionName(null)}
          onConfirm={async () => {
            try {
              await apiDeleteConnection(deletingConnectionName);
              showToast(`Connection '${deletingConnectionName}' deleted.`, "success");
              setDeletingConnectionName(null);
              refetchConnections();
              queryClient.invalidateQueries({ queryKey: ["connections"] });
            } catch (err: unknown) {
              showToast(err instanceof Error ? err.message : String(err), "error");
            }
          }}
        />
      )}

      {/* 2. Source Form Modal (Create / Edit) */}
      {isFormModalOpen && (
        <SourceFormModal
          isOpen={isFormModalOpen}
          onClose={() => {
            setIsFormModalOpen(false);
            setDefaultSourceConnection(undefined);
          }}
          defaultConnection={defaultSourceConnection}
          initialData={editingSourceData}
          onSuccess={() => {
            setIsFormModalOpen(false);
            setDefaultSourceConnection(undefined);
            refetchStatus();
            refetchConnections();
          }}
        />
      )}

      {/* 3. Source Run Confirm Modal (Smoke / Prod) */}
      {confirmingRun && (
        <SourceRunConfirmModal
          isOpen={Boolean(confirmingRun)}
          onClose={() => setConfirmingRun(null)}
          source={{
            name: confirmingRun.source.name,
            table: confirmingRun.source.table,
            dest_table: confirmingRun.source.dest_table,
            connection: typeof confirmingRun.source.connection === "object" ? confirmingRun.source.connection : { name: confirmingRun.source.connection },
          }}
          onConfirm={async (withDbt) =>
            handleTriggerConfirm({
              test: confirmingRun.isTest,
              with_dbt: withDbt,
            })
          }
        />
      )}

      {/* 4. Confirm Delete Dialog */}
      {deletingSourceName && !deleteRequest && (
        <ConfirmDangerDialog
          isOpen={Boolean(deletingSourceName)}
          title="Delete Database Source"
          description={`Are you sure you want to delete source '${deletingSourceName}'? This will remove its YAML spec through a declarative Plan/Apply.`}
          confirmLabel="Delete Source"
          onConfirm={handleConfirmDelete}
          onClose={() => setDeletingSourceName(null)}
        />
      )}

      {/* 5. Review Delete Plan */}
      {deleteRequest && (
        <SourceDeletePlanReviewDialog
          plan={deleteRequest.plan}
          onApply={() => setIsDeleteApplyConfirmOpen(true)}
          onClose={() => {
            setDeleteRequest(null);
            setDeletingSourceName(null);
          }}
        />
      )}

      {/* 6. Confirm Reviewed Delete Plan */}
      {isDeleteApplyConfirmOpen && (
        <ConfirmDangerDialog
          isOpen={isDeleteApplyConfirmOpen}
          title="Apply source deletion?"
          description="Applying this reviewed plan removes the source definition from the declarative workspace."
          confirmLabel="Apply deletion"
          onConfirm={() => handleApplyDelete(false)}
          onClose={() => setIsDeleteApplyConfirmOpen(false)}
        />
      )}

      {/* 7. Force Delete Dialog (Lock Conflict 423) */}
      {isForceDeleteConfirmOpen && (
        <ConfirmDangerDialog
          isOpen={isForceDeleteConfirmOpen}
          title="Force source deletion?"
          description="The workspace lock indicates another operation is active or pending. Force applying can override that lock and conflict with in-flight workspace changes."
          confirmLabel="Force Delete"
          onConfirm={() => handleApplyDelete(true)}
          onClose={() => {
            setIsForceDeleteConfirmOpen(false);
          }}
        />
      )}
    </div>
  );
}
