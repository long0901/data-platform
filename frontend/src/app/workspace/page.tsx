"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Save,
  RotateCcw,
  Download,
  RefreshCw,
  Copy,
  Check,
  Menu,
  Eye,
  Code,
  GitCompare,
  CheckCircle2,
  X,
  PanelLeft,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Tabs } from "@/components/ui/Tabs";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { LazyMonaco } from "@/components/LazyMonaco";
import { LazyMonacoDiff } from "@/components/LazyMonacoDiff";
import { MarkdownContent } from "@/components/ui/MarkdownContent";
import { useToast } from "@/components/ui/overlays/Toast";
import { formatBytes } from "@/lib/format";
import {
  apiApply,
  apiGet,
  apiPlan,
  apiRollback,
  ApiError,
  type PlanResult,
} from "@/lib/api";
import { createWorkspaceFilePlan, getWorkspaceFile, getWorkspaceTree } from "@/features/workspace/api/workspaceApi";
import { workspaceKeys } from "@/features/workspace/api/workspaceKeys";
import { useWorkspaceNavigation } from "@/features/workspace/hooks/useWorkspaceNavigation";
import { requiresDiscardConfirmation, type WorkspaceTab } from "@/features/workspace/model/workspaceNavigation";
import {
  DEFAULT_EXPANDED_GROUPS,
  getGroupForFilePath,
  groupWorkspaceFiles,
} from "@/features/workspace/model/workspaceFileGrouping";
import { getPlanChangeCount } from "@/features/workspace/model/workspacePresentation";
import type { WorkspaceHistoryItem } from "@/features/workspace/model/workspaceTypes";
import { WorkspaceNavigator } from "@/features/workspace/components/WorkspaceNavigator";
import { WorkspaceOverview } from "@/features/workspace/components/WorkspaceOverview";
import { WorkspacePlanReview } from "@/features/workspace/components/WorkspacePlanReview";
import { WorkspaceHistory } from "@/features/workspace/components/WorkspaceHistory";
import { UnsavedChangesDialog } from "@/features/workspace/components/UnsavedChangesDialog";
import { CreateResourceDialog } from "@/features/workspace/components/CreateResourceDialog";
import {
  type CreateResourcePrefill,
  onOpenCreateResourceModal,
  onSpotlightWorkspaceFile,
  registerWorkspaceDirtyChecker,
} from "@/features/workspace/lib/workspaceCopilotEvents";

type TabKey = WorkspaceTab;
type EditorViewMode = "code" | "diff";

function describeApplyError(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  if (e instanceof ApiError) {
    switch (e.status) {
      case 409:
        return "Workspace has changed since this plan was generated (stale plan). Please run Plan again and Apply.";
      case 423:
        return "An active DAG run is currently executing — Apply is temporarily locked, please retry after the run completes.";
      case 404:
        return "Plan not found (it may have expired). Please run Plan again.";
      case 400:
        return `Invalid bundle: ${message}`;
    }
  }
  return message;
}

function getFileLanguage(ext: string): string {
  switch (ext.toLowerCase()) {
    case "yaml":
    case "yml":
      return "yaml";
    case "sql":
      return "sql";
    case "json":
      return "json";
    case "py":
      return "python";
    case "csv":
      return "plaintext";
    case "md":
    case "markdown":
      return "markdown";
    default:
      return "plaintext";
  }
}

function getBaseName(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1];
}

const STORAGE_KEY_EXPANDED_GROUPS = "dp_workspace_tree_expanded_groups";
const STORAGE_KEY_SIDEBAR_COLLAPSED = "dp_workspace_sidebar_collapsed";

function WorkspacePageContent() {
  const { showToast } = useToast();
  const { tab: urlTab, file: urlFile, navigate } = useWorkspaceNavigation();
  const [activeTab, setActiveTab] = useState<TabKey>(urlTab);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(urlFile);
  const [discardTarget, setDiscardTarget] = useState<{ tab: TabKey; file: string | null } | null>(null);
  const [unsavedDialogOpen, setUnsavedDialogOpen] = useState(false);

  // AI Copilot & Resource Creation states
  const [isCreateResourceOpen, setIsCreateResourceOpen] = useState(false);
  const [createResourcePrefill, setCreateResourcePrefill] = useState<CreateResourcePrefill | null>(null);
  const [spotlightFilePath, setSpotlightFilePath] = useState<string | null>(null);

  // Editor states
  const [editorContent, setEditorContent] = useState<string>("");
  const [originalContent, setOriginalContent] = useState<string>("");
  const [isSavingFile, setIsSavingFile] = useState(false);
  const [copied, setCopied] = useState(false);
  const [markdownMode, setMarkdownMode] = useState<"preview" | "edit">("preview");
  const [viewMode, setViewMode] = useState<EditorViewMode>("code");

  // Plan & Apply states
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [planning, setPlanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyConfirmOpen, setApplyConfirmOpen] = useState(false);
  const [planResult, setPlanResult] = useState<PlanResult | null>(null);
  const [diffFilter, setDiffFilter] = useState<string>("ALL");

  // History states
  const [rollbackTarget, setRollbackTarget] = useState<string | null>(null);

  // Collapsible groups (collapsed by default, hydrated from localStorage on client)
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(DEFAULT_EXPANDED_GROUPS);
  const [isMobileNavigatorOpen, setIsMobileNavigatorOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  const planTokenRef = useRef(0);

  useEffect(() => {
    setActiveTab(urlTab);
    setSelectedFilePath(urlFile);
    setMarkdownMode("preview");
    setViewMode("code");
  }, [urlFile, urlTab]);

  // Query: Workspace Tree
  const {
    data: treeData,
    isLoading: treeLoading,
    refetch: refetchTree,
  } = useQuery({
    queryKey: workspaceKeys.tree(),
    queryFn: ({ signal }) => getWorkspaceTree(signal),
  });
  const { data: demoStatus } = useQuery({
    queryKey: ["demo", "status"],
    queryFn: () => apiGet<{ is_demo: boolean; status: string; seeded_file?: string }>("/api/demo/status"),
    refetchInterval: 5000,
  });

  // Query: Selected File Detail
  const {
    data: fileDetail,
    isLoading: fileLoading,
    refetch: refetchFile,
  } = useQuery({
    queryKey: workspaceKeys.file(selectedFilePath),
    queryFn: ({ signal }) => (selectedFilePath ? getWorkspaceFile(selectedFilePath, signal) : null),
    enabled: Boolean(selectedFilePath && activeTab === "overview"),
  });

  // Query: History
  const {
    data: historyData,
    isLoading: historyLoading,
    error: historyQueryError,
    refetch: refetchHistory,
  } = useQuery({
    queryKey: workspaceKeys.history(),
    queryFn: () => apiGet<{ items: WorkspaceHistoryItem[] }>("/api/history"),
    enabled: activeTab === "history",
  });

  // Sync editor content when fileDetail changes
  useEffect(() => {
    if (fileDetail?.content !== undefined) {
      setEditorContent(fileDetail.content);
      setOriginalContent(fileDetail.content);
    }
  }, [fileDetail]);

  // Hydrate sidebar collapse state safely on mount (do not auto-expand groups)
  useEffect(() => {
    try {
      // Clean up legacy expanded groups so groups never auto-expand on load
      localStorage.removeItem(STORAGE_KEY_EXPANDED_GROUPS);

      const savedCollapsed = localStorage.getItem(STORAGE_KEY_SIDEBAR_COLLAPSED);
      if (savedCollapsed !== null) {
        setIsSidebarCollapsed(savedCollapsed === "true");
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY_SIDEBAR_COLLAPSED, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Group files
  const groupedFiles = useMemo(() => {
    return groupWorkspaceFiles(treeData?.files || [], searchQuery);
  }, [treeData?.files, searchQuery]);

  const selectedFileItem = useMemo(() => {
    return treeData?.files.find((f) => f.path === selectedFilePath);
  }, [treeData?.files, selectedFilePath]);

  const isMarkdownFile = useMemo(() => {
    if (!selectedFilePath) return false;
    const lower = selectedFilePath.toLowerCase();
    const ext = selectedFileItem?.extension?.toLowerCase();
    return lower.endsWith(".md") || lower.endsWith(".markdown") || ext === "md" || ext === "markdown";
  }, [selectedFilePath, selectedFileItem]);

  // Save File and Generate Plan
  const handleSaveFile = useCallback(async () => {
    if (!selectedFilePath) return;
    setIsSavingFile(true);
    try {
      const res = await createWorkspaceFilePlan(selectedFilePath, editorContent);
      if (res.errors && res.errors.length > 0) {
        showToast(`Validation error: ${res.errors.join("; ")}`, "error");
        setPlanResult(res);
      } else if (res.plan_id) {
        setPlanResult(res);
        showToast(`Plan created for '${selectedFilePath}': ${res.plan_id}`, "success");
        // Plan created for this file: switch to Diff view so the user can inspect side-by-side
        setViewMode("diff");
      }
    } catch (err: unknown) {
      showToast(`Error saving file: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setIsSavingFile(false);
    }
  }, [editorContent, selectedFilePath, showToast]);

  // Plan .zip file
  const doPlan = async () => {
    if (!uploadFile) return;
    const token = ++planTokenRef.current;
    setPlanResult(null);
    setPlanning(true);
    try {
      const p = await apiPlan(uploadFile);
      if (planTokenRef.current !== token) return;
      setPlanResult(p);
      if (p.errors?.length) {
        showToast(`Plan failed — invalid bundle: ${p.errors.join("; ")}`, "error");
      } else {
        const warnSuffix = p.warnings?.length ? ` (${p.warnings.length} warnings)` : "";
        showToast(`Plan succeeded: ${p.plan_id}${warnSuffix}`, "success");
      }
    } catch (e) {
      if (planTokenRef.current !== token) return;
      setPlanResult(null);
      showToast(`Plan failed: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      if (planTokenRef.current === token) setPlanning(false);
    }
  };

  // Apply Plan
  const doApply = async () => {
    if (!planResult?.plan_id) return;
    const tokenAtApply = planTokenRef.current;
    setApplying(true);
    try {
      const r = await apiApply(planResult.plan_id);
      showToast(`Apply succeeded: ${r.status} (${r.apply_id ?? ""})`, "success");
      if (planTokenRef.current === tokenAtApply) setPlanResult(null);
      setOriginalContent(editorContent);
      setViewMode("code");
      await refetchTree();
      await refetchHistory();
      if (selectedFilePath) await refetchFile();
    } catch (e) {
      showToast(`Apply failed: ${describeApplyError(e)}`, "error");
    } finally {
      setApplying(false);
      setApplyConfirmOpen(false);
    }
  };

  // Rollback version
  const executeRollback = async () => {
    if (!rollbackTarget) return;
    try {
      const r = await apiRollback(rollbackTarget);
      showToast(`Rollback succeeded: ${r.status} -> ${r.apply_id}`, "success");
      setPlanResult(null);
      await refetchTree();
      await refetchHistory();
      if (selectedFilePath) await refetchFile();
    } catch (e) {
      showToast(`Rollback failed: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setRollbackTarget(null);
    }
  };

  const handleCopyContent = () => {
    if (!editorContent) return;
    navigator.clipboard.writeText(editorContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const canApply = Boolean(planResult?.plan_id && !planResult?.errors?.length && !applying && !planning);

  const filteredDiffDetails = !planResult?.details
    ? []
    : diffFilter === "ALL"
      ? planResult.details
      : planResult.details.filter((d) => d.action === diffFilter);

  const isFileDirty = useMemo(() => {
    return editorContent.replace(/\r\n/g, "\n") !== originalContent.replace(/\r\n/g, "\n");
  }, [editorContent, originalContent]);
  const runtimeFileChangeCount = planResult?.file_changes?.length ?? 0;
  const resourceChangeCount = getPlanChangeCount(planResult?.summary);

  const commitNavigation = useCallback((target: { tab: TabKey; file: string | null }) => {
    setActiveTab(target.tab);
    setSelectedFilePath(target.file);
    navigate(target);
  }, [navigate]);

  const requestNavigation = useCallback((target: { tab: TabKey; file: string | null }) => {
    if (target.tab === activeTab && target.file === selectedFilePath) return;
    if (requiresDiscardConfirmation(editorContent, originalContent, selectedFilePath)) {
      setDiscardTarget(target);
      setUnsavedDialogOpen(true);
      return;
    }
    commitNavigation(target);
  }, [activeTab, commitNavigation, editorContent, originalContent, selectedFilePath]);

  const handleOpenAddResource = (groupKey?: string) => {
    let prefillKind: CreateResourcePrefill["kind"] = "pipeline";
    if (groupKey === "transformation") prefillKind = "model";
    else if (groupKey === "ingestion") prefillKind = "source";
    else if (groupKey === "seeds") prefillKind = "seed";
    else if (groupKey === "pipelines") prefillKind = "pipeline";

    setCreateResourcePrefill({
      kind: prefillKind,
      name: "",
      layer: "staging",
    });
    setIsCreateResourceOpen(true);
  };

  const handleCreateResourceSubmit = async (newPath: string, initialCode: string) => {
    const groupKey = getGroupForFilePath(newPath);
    setExpandedGroups((prev) => ({ ...prev, [groupKey]: true }));

    setSelectedFilePath(newPath);
    setActiveTab("overview");
    setEditorContent(initialCode);
    setOriginalContent("");
    setViewMode("code");
    setSpotlightFilePath(newPath);
    setTimeout(() => setSpotlightFilePath(null), 3000);

    showToast(`Loaded template for '${newPath}' into Monaco Editor. Click 'Save Plan' to stage into Declarative Bundle.`, "success");
    commitNavigation({ tab: "overview", file: newPath });
  };

  // Register Centralized Dirty State Checker for Workspace
  useEffect(() => {
    registerWorkspaceDirtyChecker(() => ({
      isDirty: isFileDirty,
      filePath: selectedFilePath,
      message: selectedFilePath ? `File '${selectedFilePath}' contains unsaved modifications that have not been captured in a Plan.` : undefined,
      onSaveAndProceed: async () => {
        await handleSaveFile();
      },
      onDiscardAndProceed: () => {
        setEditorContent(originalContent);
        setViewMode("code");
      },
    }));
    return () => registerWorkspaceDirtyChecker(null);
  }, [handleSaveFile, isFileDirty, selectedFilePath, editorContent, originalContent]);

  // Listen to Copilot Spotlight File Events
  useEffect(() => {
    const unsub = onSpotlightWorkspaceFile((path) => {
      const groupKey = getGroupForFilePath(path);
      setExpandedGroups((prev) => ({ ...prev, [groupKey]: true }));
      setSpotlightFilePath(path);
      setTimeout(() => setSpotlightFilePath(null), 3000);

      requestNavigation({ tab: "overview", file: path });
    });
    return unsub;
  }, [activeTab, isFileDirty, requestNavigation, selectedFilePath]);

  // Listen to Copilot Open Create Resource Events
  useEffect(() => {
    const unsub = onOpenCreateResourceModal((prefill) => {
      setCreateResourcePrefill(prefill);
      setIsCreateResourceOpen(true);
    });
    return unsub;
  }, []);

  const tabs: { key: TabKey; label: string }[] = [
    {
      key: "overview",
      label: selectedFilePath
        ? `Editor: ${getBaseName(selectedFilePath)}`
        : planResult?.plan_id
        ? "Overview & Plan (Diff Ready)"
        : "Overview & Plan",
    },
    { key: "history", label: "History & rollback" },
  ];

  return (
    <div className="flex h-screen-minus-topbar overflow-hidden">
      <WorkspaceNavigator
        groups={groupedFiles}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        selectedFilePath={selectedFilePath}
        activeTab={activeTab}
        expandedGroups={expandedGroups}
        onToggleGroup={toggleGroup}
        onOpenOverview={() => requestNavigation({ tab: "overview", file: null })}
        onOpenFile={(file) => requestNavigation({ tab: "overview", file: file.path })}
        onRefresh={() => {
          refetchTree();
          refetchHistory();
          if (selectedFilePath) refetchFile();
        }}
        isRefreshing={treeLoading}
        isMobileNavigatorOpen={isMobileNavigatorOpen}
        onCloseMobileNavigator={() => setIsMobileNavigatorOpen(false)}
        activeApplyId={treeData?.active_apply_id}
        onAddResource={handleOpenAddResource}
        spotlightFilePath={spotlightFilePath}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapse}
      />

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col overflow-y-auto bg-bg-app p-4 md:p-6 space-y-4">
        {/* Header with Title, Breadcrumb and Action Toolbar */}
        {demoStatus?.is_demo && (
          <div className="flex items-center justify-between rounded-xl border border-primary/30 bg-primary-light px-4 py-3 text-xs">
            <div>
              <div className="font-semibold text-primary">Retail Analytics Demo</div>
              <div className="text-text-secondary">Status: {demoStatus.status}. Sample data for end-to-end exploration.</div>
            </div>
            <span className="rounded-full bg-surface px-2 py-1 font-mono text-2xs text-primary">demo</span>
          </div>
        )}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-text-primary flex items-center gap-2">
              {isSidebarCollapsed && (
                <button
                  type="button"
                  id="btn-workspace-expand-sidebar"
                  onClick={toggleSidebarCollapse}
                  title="Expand file tree"
                  aria-label="Expand file tree"
                  className="hidden md:flex size-7 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-light transition-colors cursor-pointer mr-1"
                >
                  <PanelLeft size={16} />
                </button>
              )}
              <span>Workspace Studio</span>
              <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-2xs text-text-secondary">
                Declarative Engine
              </span>
            </h1>
            <div className="mt-1 flex items-center gap-1.5 font-mono text-xs text-text-secondary">
              <button
                type="button"
                onClick={() => requestNavigation({ tab: "overview", file: null })}
                className="hover:text-primary transition-colors cursor-pointer"
              >
                bundle
              </button>
              <span>/</span>
              <span className="min-w-0 truncate text-text-primary font-medium">
                {selectedFilePath || "overview"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              className={`gap-1 text-xs ${isSidebarCollapsed ? "flex" : "md:hidden"}`}
              onClick={() => {
                if (typeof window !== "undefined" && window.innerWidth >= 768) {
                  setIsSidebarCollapsed(false);
                } else {
                  setIsMobileNavigatorOpen(true);
                }
              }}
              aria-label="Open bundle files"
            >
              <Menu size={13} aria-hidden="true" />
              <span>Bundle files</span>
            </Button>
            <a href="/api/export" download="workspace.zip">
              <Button
                variant="secondary"
                size="sm"
                className="gap-1 text-xs"
                title="Export entire current workspace bundle as .zip"
              >
                <Download size={13} aria-hidden="true" />
                <span className="hidden sm:inline">Export workspace</span>
              </Button>
            </a>
          </div>
        </div>

        {/* Underline Tabs Navigation */}
        <Tabs
          tabs={tabs.map((tab) => ({ id: tab.key, label: tab.label }))}
          activeTab={activeTab}
          onChange={(key) => requestNavigation({ tab: key as TabKey, file: selectedFilePath })}
          ariaLabel="Workspace tabs"
        />

        {/* TAB 1: Overview, Editor & Plan & Apply */}
        {activeTab === "overview" && (
          <div className="flex-1 flex flex-col min-h-0 space-y-4">
            {selectedFilePath ? (
              <div className="flex-1 flex flex-col min-h-0 space-y-3">
                {/* Editor Action Toolbar */}
                <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface p-3 shadow-xs sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex items-center gap-2 text-xs text-text-secondary">
                    <span className="truncate max-w-label-xs sm:max-w-label-md md:max-w-label-lg lg:max-w-label-xl font-mono font-semibold text-text-primary">
                      {selectedFilePath}
                    </span>
                    <span>·</span>
                    <span className="shrink-0">{formatBytes(selectedFileItem?.size ?? 0)}</span>
                    <span>·</span>
                    <span className="shrink-0 uppercase font-mono">
                      {selectedFileItem?.extension || "TEXT"}
                    </span>
                    {isFileDirty && (
                      <span className="shrink-0 rounded bg-warning/10 px-1.5 py-0.2 text-3xs font-semibold text-warning">
                        UNSAVED
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 overflow-x-auto">
                    {/* View Mode Toggle: Code vs Diff */}
                    <div className="flex items-center rounded-lg border border-border bg-bg-app p-0.5 shadow-2xs mr-1">
                      <button
                        type="button"
                        id="btn-view-code"
                        onClick={() => setViewMode("code")}
                        className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                          viewMode === "code"
                            ? "bg-surface text-primary shadow-2xs font-semibold"
                            : "text-text-secondary hover:text-text-primary"
                        }`}
                        title="Edit code in Monaco Editor"
                      >
                        <Code size={13} />
                        <span>Code</span>
                      </button>
                      <button
                        type="button"
                        id="btn-view-diff"
                        onClick={() => setViewMode("diff")}
                        className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                          viewMode === "diff"
                            ? "bg-surface text-primary shadow-2xs font-semibold"
                            : isFileDirty
                            ? "text-primary hover:text-primary font-medium"
                            : "text-text-secondary hover:text-text-primary"
                        }`}
                        title="View side-by-side diff comparison with disk"
                      >
                        <GitCompare size={13} />
                        <span>Diff</span>
                        {isFileDirty && (
                          <span className="size-1.5 rounded-full bg-warning" />
                        )}
                      </button>
                    </div>

                    {isMarkdownFile && (
                      <div className="flex items-center rounded-lg border border-border bg-bg-app p-0.5 mr-1 shadow-2xs">
                        <button
                          type="button"
                          id="btn-markdown-preview"
                          onClick={() => setMarkdownMode("preview")}
                          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                            markdownMode === "preview"
                              ? "bg-surface text-primary shadow-2xs font-semibold"
                              : "text-text-secondary hover:text-text-primary"
                          }`}
                          title="Show formatted Markdown preview"
                        >
                          <Eye size={13} />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          id="btn-markdown-edit"
                          onClick={() => setMarkdownMode("edit")}
                          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                            markdownMode === "edit"
                              ? "bg-surface text-primary shadow-2xs font-semibold"
                              : "text-text-secondary hover:text-text-primary"
                          }`}
                          title="Edit Markdown raw code"
                        >
                          <Code size={13} />
                          <span>Edit</span>
                        </button>
                      </div>
                    )}

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleCopyContent}
                      className="gap-1 text-xs"
                    >
                      {copied ? <Check size={13} className="text-success" /> : <Copy size={13} />}
                      <span>{copied ? "Copied!" : "Copy"}</span>
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setEditorContent(originalContent);
                        setViewMode("code");
                      }}
                      disabled={!isFileDirty || isSavingFile}
                      className="gap-1 text-xs"
                    >
                      <RotateCcw size={13} />
                      <span>Discard</span>
                    </Button>

                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleSaveFile}
                      disabled={!isFileDirty || isSavingFile}
                      className="gap-1 text-xs shrink-0"
                    >
                      <Save size={13} />
                      <span>
                        {isSavingFile ? (
                          "Planning..."
                        ) : (
                          <>
                            Save & Plan
                            <span className="hidden xl:inline"> Apply (Ctrl+S)</span>
                          </>
                        )}
                      </span>
                    </Button>
                  </div>
                </div>

                {/* In-Place Quick Plan Banner */}
                {planResult?.plan_id && (
                  <div
                    id="workspace-quick-plan-banner"
                    className="flex flex-col gap-2 rounded-xl border border-primary/30 bg-primary-light/40 p-3 shadow-xs sm:flex-row sm:items-center sm:justify-between animate-in fade-in duration-150"
                  >
                    <div className="flex items-center gap-2 text-xs">
                      <span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-primary shrink-0">
                        <CheckCircle2 size={15} />
                      </span>
                      <div>
                        <div className="font-semibold text-text-primary">
                          Plan ready: <code className="font-mono text-primary font-bold">{planResult.plan_id}</code>
                        </div>
                        <div className="text-2xs text-text-secondary">
                          Includes {resourceChangeCount} resource(s) and {runtimeFileChangeCount} changed file(s).
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-auto">
                      <Button
                        variant="primary"
                        size="sm"
                        id="btn-quick-apply"
                        onClick={() => setApplyConfirmOpen(true)}
                        disabled={!canApply || applying}
                        className="gap-1 text-xs shadow-xs"
                      >
                        <CheckCircle2 size={13} />
                        <span>{applying ? "Applying..." : "Apply Plan Now"}</span>
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        id="btn-view-plan-details"
                        onClick={() => commitNavigation({ tab: "overview", file: null })}
                        className="text-xs"
                      >
                        Review Plan Details
                      </Button>
                      <button
                        type="button"
                        onClick={() => setPlanResult(null)}
                        className="rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
                        title="Dismiss notification"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                )}

                {/* Monaco Editor / Diff Editor / Markdown Preview Container */}
                <div className="flex-1 min-h-empty-state w-full overflow-hidden rounded-xl border border-border bg-bg relative shadow-xs">
                  {fileLoading ? (
                    <div className="flex h-full items-center justify-center text-text-secondary text-xs gap-2">
                      <RefreshCw size={16} className="animate-spin text-primary" />
                      <span>Loading file content...</span>
                    </div>
                  ) : isMarkdownFile && markdownMode === "preview" ? (
                    <div className="h-full w-full overflow-y-auto bg-surface p-6 md:p-8">
                      {editorContent.trim() ? (
                        <div className="max-w-4xl mx-auto">
                          <MarkdownContent content={editorContent} variant="document" />
                        </div>
                      ) : (
                        <div className="flex h-full flex-col items-center justify-center text-text-secondary text-xs">
                          <span>This markdown file is empty.</span>
                          <Button
                            variant="secondary"
                            size="sm"
                            className="mt-3 text-xs gap-1.5"
                            onClick={() => setMarkdownMode("edit")}
                          >
                            <Code size={13} />
                            <span>Start writing in editor</span>
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : viewMode === "diff" ? (
                    <LazyMonacoDiff
                      original={originalContent}
                      modified={editorContent}
                      onChange={(val) => setEditorContent(val ?? "")}
                      language={getFileLanguage(selectedFileItem?.extension ?? (selectedFilePath?.endsWith(".md") ? "md" : "yaml"))}
                      height="100%"
                    />
                  ) : (
                    <LazyMonaco
                      value={editorContent}
                      onChange={(val) => setEditorContent(val ?? "")}
                      language={getFileLanguage(selectedFileItem?.extension ?? (selectedFilePath?.endsWith(".md") ? "md" : "yaml"))}
                      height="100%"
                    />
                  )}
                </div>
              </div>
            ) : (
              /* Overview & Plan Dashboard when no file is selected */
              <div className="space-y-5">
                <WorkspaceOverview
                  stats={treeData?.stats}
                  uploadFile={uploadFile}
                  planning={planning || applying}
                  onFileSelected={(file) => {
                    planTokenRef.current += 1;
                    setUploadFile(file);
                    setPlanResult(null);
                    setPlanning(false);
                  }}
                  onReviewChanges={doPlan}
                />

                <WorkspacePlanReview
                  planResult={planResult}
                  filteredDetails={filteredDiffDetails}
                  diffFilter={diffFilter}
                  canApply={canApply}
                  applying={applying}
                  onFilterChange={setDiffFilter}
                  onApply={() => setApplyConfirmOpen(true)}
                />
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Apply History & Rollback */}
        {activeTab === "history" && (
          <WorkspaceHistory
            items={historyData?.items}
            isLoading={historyLoading}
            error={historyQueryError}
            activeApplyId={treeData?.active_apply_id}
            onRollback={(applyId) => setRollbackTarget(applyId)}
          />
        )}
      </div>

      {/* Unsaved Changes Guardrail Dialog */}
      <UnsavedChangesDialog
        isOpen={unsavedDialogOpen}
        filePath={selectedFilePath}
        onContinueEditing={() => {
          setUnsavedDialogOpen(false);
          setDiscardTarget(null);
        }}
        onDiscard={() => {
          setUnsavedDialogOpen(false);
          setEditorContent(originalContent);
          setViewMode("code");
          if (discardTarget) commitNavigation(discardTarget);
          setDiscardTarget(null);
        }}
        onSaveAndProceed={async () => {
          setUnsavedDialogOpen(false);
          await handleSaveFile();
          if (discardTarget) commitNavigation(discardTarget);
          setDiscardTarget(null);
        }}
      />

      {/* Create Resource Dialog */}
      <CreateResourceDialog
        isOpen={isCreateResourceOpen}
        onClose={() => setIsCreateResourceOpen(false)}
        onSubmit={handleCreateResourceSubmit}
        prefill={createResourcePrefill}
      />

      {/* Confirmation Dialog: Apply Plan */}
      <ConfirmDangerDialog
        isOpen={applyConfirmOpen}
        onClose={() => setApplyConfirmOpen(false)}
        onConfirm={doApply}
        title="Confirm Workspace Apply"
        description={`Are you sure you want to apply Plan "${planResult?.plan_id}"? This will atomically update the active workspace bundle with ${resourceChangeCount} resource change(s) and ${runtimeFileChangeCount} runtime file change(s).`}
        confirmLabel="Confirm & Apply"
        cancelLabel="Cancel"
        submittingLabel="Applying..."
      />

      {/* Confirmation Dialog: Rollback */}
      <ConfirmDangerDialog
        isOpen={!!rollbackTarget}
        onClose={() => setRollbackTarget(null)}
        onConfirm={executeRollback}
        title="Confirm Workspace Rollback"
        description={`Are you sure you want to rollback the active workspace to snapshot "${rollbackTarget}"? This action will replace the active workspace bundle.`}
        confirmLabel="Confirm Rollback"
        cancelLabel="Cancel"
        submittingLabel="Rolling back..."
      />
    </div>
  );
}

export default function WorkspaceStudioPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen-minus-topbar items-center justify-center bg-bg-app">
          <div className="text-xs text-text-secondary">Loading Workspace Studio...</div>
        </div>
      }
    >
      <WorkspacePageContent />
    </Suspense>
  );
}
