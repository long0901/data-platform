"use client";

import { useCallback, useEffect, useState, useMemo, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Database,
  ArrowLeft,
  Play,
  Code2,
  Trash2,
  Edit3,
  ExternalLink,
  Clock,
  AlertCircle,
  Copy,
  Check,
  FileCode,
  Layers,
  RefreshCw,
  Terminal,
  Activity,
  Table as TableIcon,
  FlaskConical,
  CheckCircle2,
  ChevronDown,
} from "lucide-react";
import ExecutionRunsDrawer from "@/components/ExecutionRunsDrawer";
import RunTerminal from "@/components/RunTerminal";
import {
  apiGetSourceDetail,
  apiGetCompiledSource,
  apiGetDbtResults,
  apiRunSource,
  apiTriggerRun,
  apiRunLogs,
  apiDeleteSourcePlan,
  apiApply,
  ApiError,
  type SourceDetailResponse,
  type CompiledSourceResponse,
  type DbtNodeResult,
} from "@/lib/api";

import { pgPreview, type PgPreview } from "@/lib/pgApi";
import { PageContainer } from "@/components/ui/PageContainer";
import { StatCard } from "@/components/ui/StatCard";
import { SectionTableCard } from "@/components/ui/data/SectionTableCard";
import { StatusBadge, type BadgeStatus } from "@/components/ui/StatusBadge";
import { Tabs } from "@/components/ui/Tabs";
import { SourceFormModal } from "@/features/ingestion/components/SourceFormDialog";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { Button } from "@/components/ui/Button";
import { DropdownMenu } from "@/components/ui/overlays/DropdownMenu";
import { useToast } from "@/components/ui/overlays/Toast";
import { DataTablePreview } from "@/components/ui/data/DataTablePreview";
import { GenericDataTable, type ColumnDef } from "@/components/ui/data/GenericDataTable";
import { LoadPackageDetailModal, type LoadPackageItem } from "@/components/ui/overlays/LoadPackageDetailModal";
import { SourceRunConfirmModal } from "@/features/ingestion/components/SourceRunConfirmDialog";

function getTaskStatusBadge(state: string): { status: BadgeStatus; label: string } {
  switch (state) {
    case "success":
      return { status: "success", label: "Success" };
    case "running":
      return { status: "info", label: "Running" };
    case "failed":
      return { status: "danger", label: "Failed" };
    case "queued":
      return { status: "warning", label: "Queued" };
    case "paused":
      return { status: "default", label: "Paused" };
    case "not_run":
      return { status: "default", label: "Not Run" };
    default:
      return { status: "default", label: "Ready" };
  }
}

function formatIsoTime(isoStr?: string | null): string {
  if (!isoStr) return "Not Ingested";
  try {
    const d = new Date(isoStr);
    return `${d.toLocaleTimeString("en-US", { hour12: false })} ${d.toLocaleDateString("en-US")}`;
  } catch {
    return isoStr;
  }
}

export default function SourceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ source: string }>;
  searchParams?: Promise<{ tab?: string; run_id?: string }>;
}) {
  const resolvedParams = use(params);
  const resolvedSearchParams = searchParams ? use(searchParams) : undefined;
  const sourceName = decodeURIComponent(resolvedParams.source);
  const router = useRouter();
  const { showToast } = useToast();

  const [detail, setDetail] = useState<SourceDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Tabs
  const [activeTab, setActiveTab] = useState<string>(resolvedSearchParams?.tab || "loads");

  // Code Tab state
  const [codeSubTab, setCodeSubTab] = useState<"spec" | "python">("spec");
  const [compiledData, setCompiledData] = useState<CompiledSourceResponse | null>(null);
  const [compiledLoading, setCompiledLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  // RAW Data Preview state
  const [dataPreview, setDataPreview] = useState<PgPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLimit, setPreviewLimit] = useState<number>(50);

  // Test Run Sandbox Tab state
  const [testRunInfo, setTestRunInfo] = useState<{
    dag_id: string;
    dag_run_id: string;
    task_id: string;
    state: string;
  } | null>(
    resolvedSearchParams?.tab === "test_run" && resolvedSearchParams?.run_id
      ? {
          dag_id: "adhoc_ingest",
          dag_run_id: resolvedSearchParams.run_id,
          task_id: "dlt_ingest",
          state: "running",
        }
      : null
  );
  const [smokePreviewData, setSmokePreviewData] = useState<PgPreview | null>(null);
  const [smokePreviewLoading, setSmokePreviewLoading] = useState<boolean>(false);
  const [smokePreviewError, setSmokePreviewError] = useState<string | null>(null);
  const [smokePreviewLimit, setSmokePreviewLimit] = useState<number>(50);
  const [showTestTerminalLogs, setShowTestTerminalLogs] = useState<boolean>(false);

  // Production Run Tab state
  const [prodRunInfo, setProdRunInfo] = useState<{
    dag_id: string;
    dag_run_id: string;
    task_id: string;
    state: string;
  } | null>(
    resolvedSearchParams?.tab === "live_run" && resolvedSearchParams?.run_id
      ? {
          dag_id: "adhoc_ingest",
          dag_run_id: resolvedSearchParams.run_id,
          task_id: "dlt_ingest",
          state: "running",
        }
      : null
  );
  const [showProdTerminalLogs, setShowProdTerminalLogs] = useState<boolean>(false);
  const [isDownstreamOpen, setIsDownstreamOpen] = useState<boolean>(false);
  const [selectedLoadPackage, setSelectedLoadPackage] = useState<LoadPackageItem | null>(null);

  // Actions & ExecutionRunsDrawer
  const [drawerState, setDrawerState] = useState<{
    isOpen: boolean;
    runId: string;
    type: "logs" | "dbt";
    activeTask?: string;
    state?: string;
  } | null>(null);
  const [isTriggering, setIsTriggering] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  // Delete flow
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [planToDelete, setPlanToDelete] = useState<any | null>(null);

  const fetchDetail = useCallback(async () => {
    try {
      const data = await apiGetSourceDetail(sourceName);
      setDetail(data);
      setError(null);
    } catch (err: any) {
      console.error("Failed to fetch source detail:", err);
      setError(err instanceof Error ? err.message : "Unable to load Ingestion Source details");
    } finally {
      setLoading(false);
    }
  }, [sourceName]);

  const fetchPreviewData = useCallback((limitToUse = previewLimit) => {
    if (!detail) return;
    setPreviewLoading(true);
    const dest = detail.source.dest_table || detail.source.table || sourceName;
    pgPreview("raw", dest, limitToUse)
      .then((res) => {
        setDataPreview(res);
        setPreviewError(null);
      })
      .catch((err) => {
        console.error("Failed to load RAW data preview:", err);
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("does not exist") || msg.includes("not found")) {
          setDataPreview({ columns: [], rows: [], truncated: false });
          setPreviewError(null);
        } else {
          setPreviewError(msg);
        }
      })
      .finally(() => {
        setPreviewLoading(false);
      });
  }, [detail, previewLimit, sourceName]);

  const fetchSmokePreviewData = useCallback((limitToUse = smokePreviewLimit) => {
    if (!detail) return;
    setSmokePreviewLoading(true);
    const dest = detail.source.dest_table || detail.source.table || sourceName;
    pgPreview("raw_smoke", dest, limitToUse)
      .then((res) => {
        setSmokePreviewData(res);
        setSmokePreviewError(null);
      })
      .catch((err) => {
        console.error("Failed to load smoke preview:", err);
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("does not exist") || msg.includes("not found")) {
          setSmokePreviewData({ columns: [], rows: [], truncated: false });
          setSmokePreviewError(null);
        } else {
          setSmokePreviewError(msg);
        }
      })
      .finally(() => {
        setSmokePreviewLoading(false);
      });
  }, [detail, smokePreviewLimit, sourceName]);

  useEffect(() => {
    let isMounted = true;
    apiGetSourceDetail(sourceName)
      .then((data) => {
        if (isMounted) {
          setDetail(data);
          setError(null);
        }
      })
      .catch((err: any) => {
        if (isMounted) {
          console.error("Failed to fetch source detail:", err);
          setError(err instanceof Error ? err.message : "Unable to load Ingestion Source details");
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [sourceName]);

  // Load Compiled Python when Code tab is activated
  useEffect(() => {
    if (activeTab === "code" && !compiledData) {
      let isMounted = true;
      apiGetCompiledSource(sourceName)
        .then((res) => {
          if (isMounted) setCompiledData(res);
        })
        .catch((err) => console.error("Failed to load compiled source:", err))
        .finally(() => {
          if (isMounted) setCompiledLoading(false);
        });

      return () => {
        isMounted = false;
      };
    }
  }, [activeTab, sourceName, compiledData]);



  // Load Production RAW Data Preview when live_run tab is activated
  useEffect(() => {
    if (activeTab === "live_run" && detail) {
      fetchPreviewData(previewLimit);
    }
  }, [activeTab, detail, fetchPreviewData, previewLimit]);

  // Load Smoke Data Preview when test_run tab is activated
  useEffect(() => {
    if (activeTab === "test_run" && detail) {
      fetchSmokePreviewData(smokePreviewLimit);
    }
  }, [activeTab, detail, fetchSmokePreviewData, smokePreviewLimit]);

  // Polling for Test Run state changes even when Terminal Logs is hidden
  useEffect(() => {
    if (!testRunInfo || testRunInfo.state !== "running") return;
    let cancelled = false;
    const interval = setInterval(async () => {
      try {
        const r = await apiRunLogs(testRunInfo.dag_id, testRunInfo.dag_run_id, testRunInfo.task_id, 0);
        if (cancelled) return;
        if (r.state === "success" || r.state === "failed") {
          setTestRunInfo((prev) => prev ? { ...prev, state: r.state } : null);
          if (r.state === "success") {
            showToast(`Smoke test completed! Sample data loaded into raw_smoke.${detail?.source?.dest_table || sourceName}`, "success");
            fetchSmokePreviewData();
            fetchDetail();
          } else if (r.state === "failed") {
            showToast(`Smoke test failed! Please check execution logs.`, "error");
          }
        }
      } catch (e) {
        console.error("Failed to poll test run state:", e);
      }
    }, 2000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [testRunInfo, detail, fetchDetail, fetchSmokePreviewData, showToast, sourceName]);

  // Polling for Production Run state changes even when Terminal Logs is hidden
  useEffect(() => {
    if (!prodRunInfo || prodRunInfo.state !== "running") return;
    let cancelled = false;
    const interval = setInterval(async () => {
      try {
        const r = await apiRunLogs(prodRunInfo.dag_id, prodRunInfo.dag_run_id, prodRunInfo.task_id, 0);
        if (cancelled) return;
        if (r.state === "success" || r.state === "failed") {
          setProdRunInfo((prev) => prev ? { ...prev, state: r.state } : null);
          if (r.state === "success") {
            showToast(`Data successfully ingested into raw.${detail?.source?.dest_table || sourceName}!`, "success");
            fetchPreviewData();
            fetchDetail();
          } else if (r.state === "failed") {
            showToast(`Ingestion into raw.${detail?.source?.dest_table || sourceName} failed! Please check execution logs.`, "error");
          }
        }
      } catch (e) {
        console.error("Failed to poll production run state:", e);
      }
    }, 2000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [prodRunInfo, detail, fetchDetail, fetchPreviewData, showToast, sourceName]);

  const isRunningOrQueued =
    isTriggering ||
    drawerState?.state === "running" ||
    testRunInfo?.state === "running" ||
    prodRunInfo?.state === "running" ||
    detail?.kpi?.task_state === "running" ||
    detail?.kpi?.task_state === "queued" ||
    detail?.runs?.[0]?.state === "running" ||
    detail?.runs?.[0]?.state === "queued";

  useEffect(() => {
    if (!isRunningOrQueued) return;
    const interval = setInterval(() => {
      fetchDetail();
      if (activeTab === "test_run") {
        fetchSmokePreviewData(smokePreviewLimit);
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [isRunningOrQueued, activeTab, fetchDetail, fetchSmokePreviewData, smokePreviewLimit]);

  const handleExecuteTestRun = async () => {
    if (!detail) return;
    setIsTriggering(true);
    try {
      const res = await apiRunSource(sourceName, { test: true });
      setTestRunInfo({
        dag_id: res.dag_id,
        dag_run_id: res.dag_run_id,
        task_id: res.task_id,
        state: "running",
      });
      setActiveTab("test_run");
      showToast(`Triggering Smoke Test for '${sourceName}' -> raw_smoke.${detail.source.dest_table}`, "info");
      fetchDetail();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Unable to trigger Test Run", "error");
    } finally {
      setIsTriggering(false);
    }
  };

  const [isRunConfirmOpen, setIsRunConfirmOpen] = useState(false);

  const handleExecuteProdRun = () => {
    setIsRunConfirmOpen(true);
  };

  const handleConfirmProdRun = async (withDbt: boolean) => {
    if (!detail) return;
    setIsTriggering(true);
    try {
      const res = await apiRunSource(sourceName, { test: false, with_dbt: withDbt });
      setProdRunInfo({
        dag_id: res.dag_id,
        dag_run_id: res.dag_run_id,
        task_id: "dlt_ingest",
        state: "running",
      });
      setActiveTab("live_run");
      const actionText = withDbt ? "with downstream dbt build" : "(ingest only)";
      showToast(`Triggering Production Ingest for '${sourceName}' -> raw.${detail.source.dest_table} ${actionText}`, "info");
      setIsRunConfirmOpen(false);
      fetchDetail();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Unable to trigger Production Run", "error");
    } finally {
      setIsTriggering(false);
    }
  };

  const [isForceDeleteOpen, setIsForceDeleteOpen] = useState(false);

  const handleOpenDelete = async () => {
    try {
      const plan = await apiDeleteSourcePlan(sourceName);
      setPlanToDelete(plan);
      setIsDeleteDialogOpen(true);
    } catch (err: any) {
      showToast(
        err instanceof Error ? err.message : "Unable to create source deletion plan",
        "error"
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!planToDelete?.plan_id) return;
    try {
      await apiApply(planToDelete.plan_id, false);
      showToast(`Source ${sourceName} removed from workspace!`, "success");
      setIsDeleteDialogOpen(false);
      router.push("/dlt");
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 423) {
        setIsDeleteDialogOpen(false);
        setIsForceDeleteOpen(true);
      } else {
        showToast(
          err instanceof Error ? err.message : "Error applying delete plan",
          "error"
        );
      }
    }
  };

  const handleForceDelete = async () => {
    if (!planToDelete?.plan_id) return;
    try {
      await apiApply(planToDelete.plan_id, true);
      showToast(`Source ${sourceName} force-deleted from workspace!`, "success");
      setIsForceDeleteOpen(false);
      router.push("/dlt");
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : "Error applying force delete plan",
        "error"
      );
    }
  };

  const handleCopyCode = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const tabList = useMemo(() => {
    const list = [
      { id: "test_run", label: "Test Run (Smoke)" },
      { id: "live_run", label: "Live Run" },
      { id: "loads", label: "Load Packages" },
      { id: "columns", label: "Column Structure" },
      { id: "evolution", label: "Schema Evolution" },
      { id: "code", label: "Compiled Source Code" },
    ];
    if (detail?.source.source_type === "filesystem") {
      list.push({ id: "files", label: "Files" });
    }
    return list;
  }, [detail?.source.source_type]);

  if (loading) {
    return (
      <PageContainer>
        <div className="flex h-64 items-center justify-center">
          <div className="flex items-center gap-3 text-text-secondary text-sm">
            <RefreshCw className="h-5 w-5 animate-spin text-primary" />
            Loading details for Ingestion Source {sourceName}...
          </div>
        </div>
      </PageContainer>
    );
  }

  if (error || !detail) {
    return (
      <PageContainer>
        <div className="mb-4">
          <Link
            href="/dlt"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-primary transition-colors"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Ingestion Sources
          </Link>
        </div>
        <div className="rounded-xl border border-danger/20 bg-danger/5 p-6 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-danger mb-2" />
          <h2 className="text-base font-semibold text-text-primary">Ingestion Source Not Found</h2>
          <p className="mt-1 text-xs text-text-secondary">{error || `Source '${sourceName}' does not exist in the current workspace.`}</p>
          <div className="mt-4">
            <Button variant="secondary" onClick={() => router.push("/dlt")}>
              Return to Ingestion Hub
            </Button>
          </div>
        </div>
      </PageContainer>
    );
  }

  const { source, kpi, schema, loads, files } = detail;
  const statusInfo = getTaskStatusBadge(kpi.task_state);

  // Tab 1 Column Definitions
  const loadsColumns: ColumnDef<(typeof detail.loads)[0]>[] = [
    {
      header: "Load ID",
      accessorKey: "load_id",
      className: "font-mono font-bold text-text-primary text-xs",
    },
    {
      header: "Ingestion Timestamp",
      cell: (ld) => (
        <span className="text-text-secondary">
          {formatIsoTime(ld.inserted_at)}
        </span>
      ),
    },
    {
      header: "Rows Ingested",
      cell: (ld) => (
        <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
          {typeof ld.rows === "number" && ld.rows > 0
            ? `+${ld.rows.toLocaleString("en-US")}`
            : ld.rows === 0
            ? "0 (Incremental / Upsert)"
            : "—"}
        </span>
      ),
    },
    {
      header: "Duration",
      cell: (ld) => (
        <span className="font-mono text-xs text-text-muted">
          {(ld as any).elapsed_seconds != null ? `${(ld as any).elapsed_seconds.toFixed(2)}s` : "—"}
        </span>
      ),
    },
    {
      header: "dlt Schema",
      accessorKey: "schema_name",
      className: "font-mono text-text-secondary",
    },
    {
      header: "Status",
      cell: (ld) => (
        <StatusBadge status={ld.status === 0 ? "success" : "danger"} label={ld.status_label} />
      ),
    },
    {
      header: "Action",
      cell: (ld) => (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setSelectedLoadPackage(ld as any)}
          className="text-xs py-1 px-2.5 flex items-center gap-1.5"
        >
          <Activity className="h-3 w-3 text-brand" />
          <span>View Details</span>
        </Button>
      ),
    },
  ];

  // Tab 2 Column Definitions
  const structureColumns: ColumnDef<(typeof detail.schema.columns)[0]>[] = [
    {
      header: "Column Name",
      cell: (col) => (
        <div className="flex items-center gap-1.5 font-mono font-bold text-text-primary">
          <span>{col.name}</span>
          {col.name === detail?.source.primary_key && (
            <span className="rounded-xs bg-warning-light px-1 py-0.2 text-3xs font-semibold text-warning">
              PK
            </span>
          )}
          {col.name === detail?.source.incremental_key && (
            <span className="rounded-xs bg-info-light px-1 py-0.2 text-3xs font-semibold text-info">
              CURSOR
            </span>
          )}
        </div>
      ),
    },
    {
      header: "Data Type",
      accessorKey: "data_type",
      className: "font-mono text-text-secondary",
    },
    {
      header: "Nullable",
      cell: (col) =>
        col.is_nullable === "NO" ? (
          <span className="text-text-primary font-medium">Required</span>
        ) : (
          <span className="text-text-secondary">Optional (NULL)</span>
        ),
    },
    {
      header: "Classification",
      cell: (col) =>
        col.is_system ? (
          <span className="inline-flex items-center rounded-xs bg-purple-500/10 px-1.5 py-0.5 text-2xs font-medium text-purple-600 dark:text-purple-400">
            dlt System Column
          </span>
        ) : (
          <span className="text-text-secondary">Source Data</span>
        ),
    },
  ];

  // Tab 3 Evolution Column Definitions
  const evolutionColumns: ColumnDef<(typeof detail.schema.versions)[0]>[] = [
    {
      header: "Schema Version",
      cell: (v) => <span className="font-mono font-bold text-primary">v{v.version}</span>,
    },
    {
      header: "Schema Name",
      accessorKey: "schema_name",
      className: "font-mono text-text-secondary text-xs",
    },
    {
      header: "Applied Timestamp",
      cell: (v) => (
        <span className="text-text-secondary">
          {formatIsoTime(v.inserted_at)}
        </span>
      ),
    },
  ];

  // Tab 5 Files Column Definitions
  const filesColumns: ColumnDef<(typeof detail.files)[0]>[] = [
    {
      header: "File Name / Path",
      accessorKey: "_file_name",
      className: "font-mono font-medium text-text-primary text-xs",
    },
    {
      header: "Rows Parsed",
      cell: (f) => (
        <span className="font-bold text-text-primary font-mono">
          +{f.rows.toLocaleString("en-US")}
        </span>
      ),
    },
  ];

  return (
    <PageContainer>
      {/* Breadcrumb & Global Action Header */}
      <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Link
          href="/dlt"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-primary transition-colors"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Ingestion Sources
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            onClick={handleExecuteProdRun}
            disabled={isTriggering || prodRunInfo?.state === "running"}
            title={`Ingest live data into raw.${source.dest_table} and trigger downstream transforms.`}
            className="text-xs"
          >
            <Play className={`mr-1.5 h-3.5 w-3.5 fill-current ${prodRunInfo?.state === "running" ? "animate-spin" : ""}`} />
            {prodRunInfo?.state === "running" ? "Ingesting..." : "Run"}
          </Button>

          <Button
            variant="secondary"
            onClick={handleExecuteTestRun}
            disabled={isTriggering || testRunInfo?.state === "running"}
            title="Ingest ~100 sample records into raw_smoke schema (sandbox isolation)."
            className="text-xs"
          >
            <FlaskConical className={`mr-1.5 h-3.5 w-3.5 ${testRunInfo?.state === "running" ? "animate-spin text-info" : "text-text-secondary"}`} />
            {testRunInfo?.state === "running" ? "Testing..." : "Test Run"}
          </Button>

          <DropdownMenu
            items={[
              {
                label: "Edit Source",
                icon: <Edit3 size={14} aria-hidden="true" />,
                onClick: () => setIsEditModalOpen(true),
              },
              {
                label: "Delete Source",
                icon: <Trash2 size={14} aria-hidden="true" />,
                onClick: handleOpenDelete,
                danger: true,
              },
            ]}
            variant="secondary"
            ariaLabel="More source actions"
          />
        </div>
      </div>

      {/* Page Header */}
      <div className="mb-6 rounded-xl border border-border bg-surface p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-bg text-text-secondary font-bold">
                <Database className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-bold text-text-primary tracking-tight font-mono">{source.name}</h1>
                  <span className="inline-flex items-center rounded-full bg-surface-subtle border border-border px-2 py-0.5 text-2xs font-semibold text-text-secondary uppercase">
                    {source.source_type}
                  </span>
                  <StatusBadge status={statusInfo.status} label={statusInfo.label} />
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary mt-1">
                  <span>Connection: <strong className="text-text-primary">{source.connection.name}</strong></span>
                  <span>
                    DAG Assignment:{" "}
                    {source.dag_id ? (
                      <Link
                        href="/pipelines"
                        className="text-primary hover:underline font-mono font-medium inline-flex items-center gap-1"
                        title="View DAG Runs & Logs in Pipelines Studio"
                      >
                        {source.dag_id}
                        <ExternalLink className="h-3 w-3 inline" />
                      </Link>
                    ) : (
                      <strong className="text-text-secondary font-mono">Unassigned</strong>
                    )}
                  </span>
                  <span>•</span>
                  <span>
                    RAW Table:{" "}
                    <Link
                      href={`/postgres?schema=raw&table=${encodeURIComponent(source.dest_table)}`}
                      className="text-primary hover:underline font-mono font-bold inline-flex items-center gap-0.5"
                      title="Open in Postgres Studio"
                    >
                      raw.{source.dest_table}
                      <ExternalLink className="h-3 w-3 inline ml-0.5" />
                    </Link>
                  </span>
                  {source.downstream_models && source.downstream_models.length > 0 && (
                    <>
                      <span>•</span>
                      <div className="relative inline-block">
                        <button
                          type="button"
                          onClick={() => setIsDownstreamOpen(!isDownstreamOpen)}
                          className="inline-flex items-center gap-1 rounded-md bg-primary/10 hover:bg-primary/20 text-primary px-2 py-0.5 font-medium transition-colors cursor-pointer text-xs"
                          title="Click to view and navigate to downstream dbt models"
                        >
                          <Layers className="h-3 w-3" />
                          <span>Downstream dbt:</span>
                          <strong className="font-mono font-bold">{source.downstream_models.length} model(s)</strong>
                          <ChevronDown className={`h-3 w-3 transition-transform ${isDownstreamOpen ? "rotate-180" : ""}`} />
                        </button>

                        {isDownstreamOpen && (
                          <>
                            <button
                              type="button"
                              aria-label="Close downstream models"
                              className="fixed inset-0 z-40"
                              onClick={() => setIsDownstreamOpen(false)}
                            />
                            <div className="absolute left-0 top-full mt-1.5 z-50 min-w-popover rounded-lg border border-border bg-surface p-1.5 shadow-lg animate-in fade-in zoom-in-95 duration-100">
                              <div className="px-2 py-1 text-3xs font-semibold text-text-muted uppercase tracking-wider border-b border-border mb-1 flex items-center justify-between">
                                <span>Downstream dbt Models</span>
                                <span className="font-mono">{source.downstream_models.length}</span>
                              </div>
                              <div className="flex flex-col gap-0.5 max-h-56 overflow-y-auto">
                                {source.downstream_models.map((modelName) => (
                                  <Link
                                    key={modelName}
                                    href={`/dbt?model=${encodeURIComponent(modelName)}`}
                                    onClick={() => setIsDownstreamOpen(false)}
                                    className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs font-mono text-text-primary hover:bg-primary/10 hover:text-primary transition-colors group"
                                  >
                                    <div className="flex items-center gap-1.5 truncate">
                                      <FileCode className="h-3.5 w-3.5 text-text-secondary group-hover:text-primary shrink-0" />
                                      <span className="truncate font-semibold">{modelName}</span>
                                    </div>
                                    <ExternalLink className="h-3 w-3 text-text-disabled group-hover:text-primary shrink-0" />
                                  </Link>
                                ))}
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Tabs Container */}
      <div className="space-y-4">
        <Tabs tabs={tabList} activeTab={activeTab} onChange={setActiveTab} />

        {/* TAB 0: TEST RUN (SMOKE SANDBOX) */}
        {activeTab === "test_run" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-bg text-text-secondary">
                  <FlaskConical className="size-4.5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-text-primary text-sm">
                      Smoke Test Ingestion (raw_smoke.{source.dest_table})
                    </h3>
                    <span className="rounded bg-warning-light px-2 py-0.5 text-2xs font-medium text-warning-dark border border-warning/30">
                      Sandbox Isolation
                    </span>
                  </div>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Ingest sample ~100 records into raw_smoke schema to test connectivity, schema contract, and data quality without affecting production.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowTestTerminalLogs(!showTestTerminalLogs)}
                  className="gap-1.5 text-xs"
                >
                  <Terminal className="size-3.5" />
                  <span>{showTestTerminalLogs ? "Hide Terminal Logs" : "Show Terminal Logs"}</span>
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleExecuteTestRun}
                  disabled={isTriggering || testRunInfo?.state === "running"}
                  className="gap-1.5 text-xs"
                >
                  <Play className={`size-3.5 fill-current ${testRunInfo?.state === "running" ? "animate-spin" : ""}`} />
                  <span>{testRunInfo?.state === "running" ? "Testing..." : "Run Smoke Test"}</span>
                </Button>
              </div>
            </div>

            {/* Test Run Terminal Stream - Only shown when user clicks Show Terminal Logs */}
            {showTestTerminalLogs && testRunInfo && (
              <div className="rounded-xl border border-border bg-surface p-4 shadow-xs">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
                    <Terminal className="size-4 text-primary" />
                    <span>Live Test Execution Logs (DAG: {testRunInfo.dag_id})</span>
                  </div>
                  <span className="text-xs font-mono text-text-secondary">Run: {testRunInfo.dag_run_id}</span>
                </div>
                <div className="min-h-preview-sm">
                  <RunTerminal
                    dagId={testRunInfo.dag_id}
                    runId={testRunInfo.dag_run_id}
                    taskId={testRunInfo.task_id}
                    fillHeight={true}
                    onStateChange={(state) => {
                      setTestRunInfo((prev) => prev ? { ...prev, state } : null);
                      if (state === "success") {
                        showToast(`Smoke test completed! Sample data loaded into raw_smoke.${source.dest_table}`, "success");
                        fetchSmokePreviewData();
                        fetchDetail();
                      } else if (state === "failed") {
                        showToast(`Smoke test failed! Please check execution logs.`, "error");
                      }
                    }}
                  />
                </div>
              </div>
            )}

            {/* Smoke Data Preview Table */}
            <DataTablePreview
              tableName={`Sample Data Preview (raw_smoke.${source.dest_table})`}
              columns={smokePreviewData?.columns || []}
              rows={smokePreviewData?.rows || []}
              totalRows={smokePreviewData?.rows?.length || undefined}
              loading={smokePreviewLoading || testRunInfo?.state === "running"}
              error={smokePreviewError}
              emptyMessage="No smoke test data available in raw_smoke yet. Click 'Run Smoke Test' above to ingest ~100 sample rows."
              limit={smokePreviewLimit}
              onLimitChange={(newLimit) => {
                setSmokePreviewLimit(newLimit);
                fetchSmokePreviewData(newLimit);
              }}
              limitOptions={[50, 100, 200, 500]}
              onRefresh={() => fetchSmokePreviewData(smokePreviewLimit)}
            />
          </div>
        )}

        {/* TAB 0.5: LIVE RUN LOGS (PRODUCTION) */}
        {activeTab === "live_run" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-bg text-text-secondary">
                  <Play className="size-4.5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-text-primary text-sm">
                      Production Ingestion Logs (raw.{source.dest_table})
                    </h3>
                    <StatusBadge status={statusInfo.status} label={statusInfo.label} />
                  </div>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Ingest production records into raw.{source.dest_table} and trigger downstream dbt models.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowProdTerminalLogs(!showProdTerminalLogs)}
                  className="gap-1.5 text-xs"
                >
                  <Terminal className="size-3.5" />
                  <span>{showProdTerminalLogs ? "Hide Terminal Logs" : "Show Terminal Logs"}</span>
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleExecuteProdRun}
                  disabled={isTriggering || prodRunInfo?.state === "running"}
                  className="gap-1.5 text-xs"
                >
                  <Play className={`size-3.5 fill-current ${prodRunInfo?.state === "running" ? "animate-spin" : ""}`} />
                  <span>{prodRunInfo?.state === "running" ? "Ingesting..." : "Run Production Ingest"}</span>
                </Button>
              </div>
            </div>

            {/* Production Terminal Stream - Always available or toggled */}
            {showProdTerminalLogs && (
              <div className="rounded-xl border border-border bg-surface p-4 shadow-xs">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
                    <Terminal className="size-4 text-primary" />
                    <span>
                      Live Task Execution Logs (DAG: {prodRunInfo?.dag_id || source.dag_id || "adhoc_ingest"})
                    </span>
                  </div>
                  {prodRunInfo?.dag_run_id && (
                    <span className="text-xs font-mono text-text-secondary">Run: {prodRunInfo.dag_run_id}</span>
                  )}
                </div>
                <div className="min-h-preview-md">
                  {prodRunInfo?.dag_run_id || detail.runs?.[0]?.dag_run_id ? (
                    <RunTerminal
                      dagId={prodRunInfo?.dag_id || source.dag_id || "adhoc_ingest"}
                      runId={prodRunInfo?.dag_run_id || detail.runs?.[0]?.dag_run_id || ""}
                      taskId="dlt_ingest"
                      fillHeight={true}
                      onStateChange={(state) => {
                        setProdRunInfo((prev) => prev ? { ...prev, state } : null);
                        if (state === "success") {
                          showToast(`Data successfully ingested into raw.${source.dest_table}!`, "success");
                          fetchPreviewData();
                          fetchDetail();
                        } else if (state === "failed") {
                          showToast(`Ingestion into raw.${source.dest_table} failed!`, "error");
                        }
                      }}
                    />
                  ) : (
                    <div className="flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-bg/50 text-center p-6">
                      <Terminal className="size-8 text-text-disabled mb-2" />
                      <p className="text-xs text-text-secondary font-medium">No live execution history recorded for this source yet.</p>
                      <p className="text-2xs text-text-disabled mt-1">Click &quot;Run Production Ingest&quot; above to start live data ingestion.</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Production RAW Data Preview Table */}
            <DataTablePreview
              tableName={`Production Data Preview (raw.${source.dest_table})`}
              columns={dataPreview?.columns || []}
              rows={dataPreview?.rows || []}
              totalRows={detail?.kpi?.total_rows || undefined}
              loading={previewLoading || prodRunInfo?.state === "running"}
              error={previewError}
              emptyMessage="raw table has no data yet. Click 'Run Production Ingest' above to ingest data."
              limit={previewLimit}
              onLimitChange={(newLimit) => {
                setPreviewLimit(newLimit);
                fetchPreviewData(newLimit);
              }}
              limitOptions={[50, 100, 200, 500]}
              onRefresh={() => fetchPreviewData(previewLimit)}
              actions={
                <Link
                  href={`/postgres?schema=raw&table=${encodeURIComponent(source.dest_table)}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-xs font-medium text-text-secondary hover:text-primary hover:border-primary/40 transition-colors shadow-2xs h-8"
                  title="Open in Postgres Studio"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">Postgres Studio</span>
                </Link>
              }
            />
          </div>
        )}

        {/* TAB 1: LOAD PACKAGES */}
        {activeTab === "loads" && (
          <GenericDataTable
            title="dlt Ingestion Load Packages (_dlt_loads)"
            columns={loadsColumns}
            data={loads}
            emptyMessage="No load history recorded for this source yet."
            searchPlaceholder="Search loads..."
            initialLimit={50}
            limitOptions={[50, 100, 200, 500]}
            onRefresh={fetchDetail}
          />
        )}

        {/* TAB 2: COLUMN STRUCTURE */}
        {activeTab === "columns" && (
          <GenericDataTable
            title={`RAW Table Column Structure (raw.${source.dest_table})`}
            columns={structureColumns}
            data={schema.columns}
            emptyMessage="RAW table has not been created or has no columns. Trigger a Test Run to let dlt generate the schema."
            searchPlaceholder="Filter columns..."
            initialLimit={50}
            limitOptions={[50, 100, 200, 500]}
            onRefresh={fetchDetail}
          />
        )}

        {/* TAB 3: SCHEMA EVOLUTION */}
        {activeTab === "evolution" && (
          <GenericDataTable
            title="Schema Evolution History (_dlt_version)"
            columns={evolutionColumns}
            data={schema.versions}
            emptyMessage="No schema version history recorded yet."
            searchPlaceholder="Search versions..."
            initialLimit={50}
            limitOptions={[50, 100, 200, 500]}
            onRefresh={fetchDetail}
          />
        )}



        {/* TAB 4: CODE */}
        {activeTab === "code" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1 rounded-lg border border-border bg-surface-hover/60 p-1">
                <button
                  type="button"
                  onClick={() => setCodeSubTab("spec")}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                    codeSubTab === "spec"
                      ? "bg-surface text-text-primary shadow-xs font-semibold"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  <FileCode className="inline-block mr-1.5 h-3.5 w-3.5" /> Spec YAML
                </button>
                <button
                  type="button"
                  onClick={() => setCodeSubTab("python")}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                    codeSubTab === "python"
                      ? "bg-surface text-text-primary shadow-xs font-semibold"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  <Code2 className="inline-block mr-1.5 h-3.5 w-3.5 text-primary" /> Python (compiled)
                </button>
              </div>

              <Button
                variant="secondary"
                onClick={() =>
                  handleCopyCode(
                    codeSubTab === "spec"
                      ? JSON.stringify(source.spec, null, 2)
                      : compiledData?.code || ""
                  )
                }
                className="text-xs"
              >
                {copied ? <Check className="mr-1.5 h-3.5 w-3.5 text-success" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy Code"}
              </Button>
            </div>

            {codeSubTab === "spec" ? (
              <div className="rounded-xl border border-border bg-surface p-4 font-mono text-xs overflow-x-auto shadow-xs">
                <pre className="text-text-primary">{JSON.stringify(source.spec, null, 2)}</pre>
              </div>
            ) : compiledLoading ? (
              <div className="flex h-48 items-center justify-center rounded-xl border border-border bg-surface">
                <div className="flex items-center gap-2 text-xs text-text-secondary">
                  <RefreshCw className="h-4 w-4 animate-spin text-primary" /> Loading compiled Python code...
                </div>
              </div>
            ) : compiledData ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-neutral-800 bg-neutral-900 p-4 text-xs font-mono text-neutral-200 overflow-x-auto shadow-xs">
                  <pre>{compiledData.code}</pre>
                </div>
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-text-secondary flex items-start gap-2.5">
                  <Code2 className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-text-primary">Python Code-First:</strong> The source code above is automatically compiled from Spec YAML by the platform and executed on <code>airflow-worker</code>. You can inspect it or develop Custom Python Sources for complex requirements.
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-border bg-surface p-8 text-center text-xs text-text-secondary">
                Compiled source code unavailable.
              </div>
            )}
          </div>
        )}

        {/* TAB 5: FILES (Filesystem only) */}
        {activeTab === "files" && (
          <GenericDataTable
            title="Statistics of Files Ingested into RAW"
            columns={filesColumns}
            data={files}
            emptyMessage="No ingested files recorded in RAW table yet."
            searchPlaceholder="Search files..."
            initialLimit={50}
            limitOptions={[50, 100, 200, 500]}
            onRefresh={fetchDetail}
          />
        )}
      </div>

      {/* EDIT SOURCE SPEC MODAL */}
      <SourceFormModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        onSuccess={() => {
          setIsEditModalOpen(false);
          fetchDetail();
          showToast("Source updated successfully", "success");
        }}
        initialData={{
          name: source.name,
          spec: source.spec,
        }}
      />

      {/* DANGER CONFIRM MODAL FOR DELETE */}
      <ConfirmDangerDialog
        isOpen={isDeleteDialogOpen}
        onClose={() => setIsDeleteDialogOpen(false)}
        onConfirm={handleConfirmDelete}
        title="Delete Ingestion Source"
        expectedInput={sourceName}
        description={`Are you sure you want to remove source '${sourceName}' from the workspace? This will remove the source from all Airflow DAGs and apply the change immediately. Raw data in PostgreSQL will be safely retained.`}
      />

      {/* FORCE DELETE DIALOG WHEN RUNS ACTIVE */}
      <ConfirmDangerDialog
        isOpen={isForceDeleteOpen}
        onClose={() => setIsForceDeleteOpen(false)}
        onConfirm={handleForceDelete}
        title="Force Delete Ingestion Source"
        confirmLabel="Force Delete"
        description="Airflow is currently running executions involving this source or DAG. Forcing deletion will update the workspace bundle immediately, but active execution tasks may be interrupted."
      />

      {/* LOAD PACKAGE DETAIL MODAL */}
      <LoadPackageDetailModal
        isOpen={Boolean(selectedLoadPackage)}
        onClose={() => setSelectedLoadPackage(null)}
        loadPackage={selectedLoadPackage}
        sourceName={sourceName}
        destTable={source.dest_table}
      />

      {/* RUN CONFIRMATION MODAL WITH MANIFEST-DRIVEN DOWNSTREAM PREVIEW */}
      <SourceRunConfirmModal
        isOpen={isRunConfirmOpen}
        onClose={() => setIsRunConfirmOpen(false)}
        source={detail?.source ?? null}
        onConfirm={handleConfirmProdRun}
        isTriggering={isTriggering}
      />
    </PageContainer>
  );
}
