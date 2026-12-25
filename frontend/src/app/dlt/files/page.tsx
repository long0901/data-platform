"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderInput, RefreshCw, PanelLeft } from "lucide-react";
import { useTreePanelCollapse } from "@/shared/lib/persistence";
import { IngestionSidebar, type ConnectionGroup } from "@/features/ingestion/components/IngestionSidebar";
import { IngestionHeader } from "@/features/ingestion/components/IngestionHeader";
import { FileIngestionTabs, type FileIngestionTabKey } from "@/features/ingestion/components/FileIngestionTabs";
import LineageGraph, { type LineageData, type LineageNode, type LineageEdge } from "@/components/LineageGraph";
import { SourceFormModal } from "@/features/ingestion/components/SourceFormDialog";
import { SourceRunConfirmModal } from "@/features/ingestion/components/SourceRunConfirmDialog";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { FileDropzone } from "@/components/ui/FileDropzone";
import { LandingUploadModal } from "@/features/ingestion/components/LandingUploadModal";
import { useToast } from "@/components/ui/overlays/Toast";
import {
  onSpotlightLandingFile,
  onInspectFileProfile,
  onPrefillFileSource,
} from "@/lib/platformCopilotBus";
import {
  apiGet,
  apiGetDagRuns,
  apiGetFileImportLogs,
  apiListLandingFiles,
  apiGetLandingFilePreview,
  apiGetIngestionStatus,
  apiGetRecentDagRuns,
  apiGetSourceDetail,
  apiRunSource,
  apiDirectFileImport,
  apiDeleteLandingFile,
  type FileImportLogItem,
  type LandingFileInfo,
  type SourceRuntimeStatus,
  type InspectUploadResponse,
  type DagRunRecord,
  ApiError,
} from "@/lib/api";

interface FileItemInfo {
  id: string;
  name: string;
  filePath?: string;
  format: string;
  sizeFormatted?: string;
  sourceName?: string | null;
  destTable?: string | null;
  writeDisposition?: "merge" | "append" | "replace" | null;
  primaryKey?: string | string[] | null;
  status?: string;
  uploadedAt?: string;
}

function describeTriggerError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.status) {
      case 404:
        return "No compiled DAG found — Apply bundle in the Workspace page before running.";
      case 409:
        return "A run is already in progress for this DAG.";
      case 502:
        return "Unable to connect to Airflow REST API — verify Airflow services are running.";
    }
  }
  return e instanceof Error ? e.message : String(e);
}

function checkRunMatchesFile(
  r: DagRunRecord,
  file: FileItemInfo,
  matchedSourceName?: string | null
): boolean {
  const conf = ((r as any).conf || {}) as any;
  const fileName = file.name.toLowerCase();
  const filePath = (file.filePath || file.name).toLowerCase();
  const baseName = file.name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
  const fileDest = (file.destTable || baseName).toLowerCase();
  const sourceName = (file.sourceName || matchedSourceName || "").toLowerCase();

  const confFile = String(conf?.file || "").toLowerCase();
  const confPath = String(conf?.file_path || "").toLowerCase();
  const confTable = String(conf?.table || "").toLowerCase();
  const confDest = String(conf?.dest_table || "").toLowerCase();
  const confSource = String(conf?.source || "").toLowerCase();

  // 1. Khớp file hoặc file_path
  if (confFile && (confFile === fileName || confFile === filePath || confFile === baseName)) return true;
  if (confPath && (confPath === fileName || confPath === filePath || confPath === baseName)) return true;

  // 2. Khớp destination table
  if (confDest && (confDest === fileDest || confDest === baseName)) return true;
  if (confTable && (confTable === fileDest || confTable === baseName || confTable === fileName)) return true;

  // 3. Khớp source identifier
  if (sourceName && confSource && confSource === sourceName) return true;
  if (confSource && (confSource === fileName || confSource === baseName || confSource === fileDest)) return true;

  return false;
}

function FileIngestionStudioInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const fileParam = searchParams.get("file");
  const tabParam = (searchParams.get("tab") as FileIngestionTabKey) || "overview";
  const expandParam = searchParams.get("expand");

  const [selectedFileName, setSelectedFileName] = useState<string | null>(fileParam || null);
  const [activeTab, setActiveTab] = useState<FileIngestionTabKey>(tabParam);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(expandParam || null);
  const [showLineage, setShowLineage] = useState(true);
  const [isLineageExpanded, setIsLineageExpanded] = useState(false);
  const { isCollapsed: isSidebarCollapsed, toggleCollapse: toggleSidebarCollapse } =
    useTreePanelCollapse("dp_dlt_files_sidebar_collapsed");

  // Modals state
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isLandingUploadOpen, setIsLandingUploadOpen] = useState(false);
  const [confirmingRun, setConfirmingRun] = useState<{ isTest: boolean } | null>(null);
  const [isDeletingFile, setIsDeletingFile] = useState(false);
  const [isActionRunning, setIsActionRunning] = useState(false);
  const isTriggeringRef = useRef(false);
  const [runCooldown, setRunCooldown] = useState<number>(0);
  const [prefillSourceData, setPrefillSourceData] = useState<{
    name: string;
    pipeline?: string;
    spec?: any;
  } | null>(null);

  // Rate Limiting Cooldown Timer (đếm ngược mỗi 1s khi kích hoạt trigger run)
  useEffect(() => {
    if (runCooldown <= 0) return;
    const timer = setInterval(() => {
      setRunCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [runCooldown]);

  useEffect(() => {
    if (fileParam) {
      setSelectedFileName(fileParam);
    }
  }, [fileParam]);

  useEffect(() => {
    if (tabParam && ["overview", "preview", "execution", "packages"].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  useEffect(() => {
    if (expandParam) {
      setExpandedRunId(expandParam);
    }
  }, [expandParam]);

  // 1. Fetch File Import Logs
  const {
    data: logsData,
    isLoading: isLogsLoading,
    refetch: refetchLogs,
  } = useQuery({
    queryKey: ["dlt", "files", "logs"],
    queryFn: () => apiGetFileImportLogs(),
    refetchInterval: 15000,
  });

  // 2. Fetch Landing Directory Files
  const {
    data: landingFilesData,
    isLoading: isLandingLoading,
    refetch: refetchLanding,
  } = useQuery({
    queryKey: ["dlt", "files", "landing"],
    queryFn: () => apiListLandingFiles(),
    refetchInterval: 15000,
  });

  // 3. Fetch Ingestion Sources Status
  const {
    data: statusData,
    isLoading: isStatusLoading,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: ["dlt", "status"],
    queryFn: () => apiGetIngestionStatus(),
    refetchInterval: 15000,
  });

  // 4a. Fetch Recent Dag Runs for Run History
  const {
    data: recentRunsData,
    isLoading: isRecentRunsLoading,
    refetch: refetchRecentRuns,
  } = useQuery({
    queryKey: ["dlt", "recent-runs"],
    queryFn: () => apiGetRecentDagRuns(50),
    refetchInterval: 10000,
  });

  // 4b. Fetch DAG runs for adhoc_ingest (nơi thực thi Live Run & Test Mock của file)
  const {
    data: adhocRunsData,
    isLoading: isAdhocRunsLoading,
    refetch: refetchAdhocRuns,
  } = useQuery({
    queryKey: ["airflow", "dag_runs", "adhoc_ingest"],
    queryFn: () => apiGetDagRuns("adhoc_ingest", 50),
    refetchInterval: 8000,
  });

  // 5. Fetch Global Lineage for downstream graph resolution
  const { data: lineageData } = useQuery({
    queryKey: ["lineage"],
    queryFn: ({ signal }) => apiGet<LineageData>("/api/workspace/lineage", signal).catch(() => null),
  });

  // Combine logs and physical files into unified catalog list
  const catalogFiles: FileItemInfo[] = useMemo(() => {
    const map = new Map<string, FileItemInfo>();

    // Add files recorded in import logs (ưu tiên bản ghi mới nhất, giữ lại primaryKey/destTable nếu đã cấu hình)
    (logsData?.logs || []).forEach((log) => {
      if (log.filename.startsWith(".")) return;
      const prev = map.get(log.filename);
      const logTime = log.imported_at || log.uploaded_at || "";
      const prevTime = prev?.uploadedAt || "";
      const isNewer = !prev || logTime >= prevTime;
      const logWd =
        log.write_disposition === "merge" ||
        log.write_disposition === "append" ||
        log.write_disposition === "replace"
          ? log.write_disposition
          : null;
      const logPk =
        Array.isArray(log.primary_key)
          ? log.primary_key.length > 0
            ? log.primary_key
            : null
          : typeof log.primary_key === "string" && log.primary_key.trim()
            ? log.primary_key.trim()
            : null;

      if (isNewer) {
        map.set(log.filename, {
          id: log.id || log.filename,
          name: log.filename,
          filePath: log.file_path || prev?.filePath || log.filename,
          format: log.format || prev?.format || (log.filename.endsWith(".parquet") ? "PARQUET" : "CSV"),
          sizeFormatted: log.size_formatted || prev?.sizeFormatted || "0 B",
          sourceName: log.source_name || prev?.sourceName || null,
          destTable: log.dest_table || prev?.destTable || null,
          writeDisposition: logWd || prev?.writeDisposition || null,
          primaryKey: logPk || prev?.primaryKey || null,
          status: log.status || prev?.status,
          uploadedAt: logTime || prevTime,
        });
      } else if (prev) {
        map.set(log.filename, {
          ...prev,
          sourceName: prev.sourceName || log.source_name || null,
          destTable: prev.destTable || log.dest_table || null,
          writeDisposition: prev.writeDisposition || logWd || null,
          primaryKey: prev.primaryKey || logPk || null,
        });
      }
    });

    // Merge physical files from landing directory
    (landingFilesData?.files || []).forEach((file: LandingFileInfo) => {
      if (file.filename.startsWith(".")) return;
      const existing = map.get(file.filename);
      if (existing) {
        if (!existing.sizeFormatted || existing.sizeFormatted === "0 B") {
          existing.sizeFormatted = file.size_formatted;
        }
      } else {
        const destGuess = file.filename.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_");
        const matchedSrc = (statusData?.sources || []).find(
          (s) => s.dest_table === destGuess || s.name === destGuess || s.table === file.filename
        );

        map.set(file.filename, {
          id: file.filename,
          name: file.filename,
          filePath: file.path || file.filename,
          format: file.format.toUpperCase(),
          sizeFormatted: file.size_formatted,
          sourceName: matchedSrc?.name || null,
          destTable: matchedSrc?.dest_table || destGuess,
          status: "landing",
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [logsData, landingFilesData, statusData]);

  // Selected file (kết hợp cả state trực tiếp và query param để không bị trễ)
  const selectedFile = useMemo(() => {
    if (!catalogFiles || catalogFiles.length === 0) return null;
    const targetName = selectedFileName || fileParam;
    if (targetName) {
      const found = catalogFiles.find((f) => f.name === targetName);
      if (found) return found;
    }
    return null;
  }, [catalogFiles, selectedFileName, fileParam]);

  // Tìm configured source tương ứng (nếu có)
  const matchedSource = useMemo(() => {
    if (!selectedFile) return null;
    const dest =
      selectedFile.destTable ||
      selectedFile.name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_");
    return (
      (statusData?.sources || []).find(
        (s) =>
          s.name === selectedFile.name ||
          s.name === selectedFile.sourceName ||
          s.dest_table === dest
      ) || null
    );
  }, [selectedFile, statusData]);

  // Adapter chuẩn biến selectedFile thành SourceRuntimeStatus để dùng trực tiếp IngestionHeader
  const selectedSourceStatus: SourceRuntimeStatus | null = useMemo(() => {
    if (!selectedFile) return null;
    const dest =
      selectedFile.destTable ||
      selectedFile.name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_");

    return {
      name: selectedFile.name,
      table: selectedFile.filePath || selectedFile.name,
      dest_table: dest,
      source_type: selectedFile.format.toLowerCase(),
      connection: {
        name: selectedFile.destTable ? "Configured" : "Landing",
        type: "file",
        is_multi_entity: false,
      },
      task_state: (matchedSource?.task_state as any) || (selectedFile.destTable ? "ready" : "not_run"),
      dag_id: matchedSource?.dag_id || "adhoc_ingest",
      primary_key:
        (Array.isArray(matchedSource?.primary_key)
          ? matchedSource.primary_key.length > 0
            ? matchedSource.primary_key
            : null
          : matchedSource?.primary_key || null) ||
        selectedFile.primaryKey ||
        [],
      write_disposition: matchedSource?.write_disposition || selectedFile.writeDisposition || "merge",
      raw_table: matchedSource?.raw_table || { exists: false, row_count: 0 },
      spec: matchedSource?.spec || {},
    };
  }, [selectedFile, matchedSource]);

  // Handle URL sync & selection
  const handleSelectFile = useCallback(
    (fileName: string) => {
      setSelectedFileName(fileName);
      router.replace(`/dlt/files?file=${encodeURIComponent(fileName)}&tab=${activeTab}`, {
        scroll: false,
      });
    },
    [router, activeTab]
  );

  // Xử lý khi click vào 1 run ở Sidebar footer (luôn ở lại trang /dlt/files và mở Execution & Logs)
  const handleSelectSidebarRun = useCallback(
    (run: { dag_id: string; dag_run_id: string }) => {
      // 1. Tìm run trong adhoc runs hoặc recent runs
      const foundRun =
        (adhocRunsData?.dag_runs || []).find((r) => r.dag_run_id === run.dag_run_id) ||
        (recentRunsData?.dag_runs || []).find((r) => r.dag_run_id === run.dag_run_id);

      let targetFile: FileItemInfo | null = null;
      if (foundRun) {
        targetFile =
          catalogFiles.find((f) => checkRunMatchesFile(foundRun, f, matchedSource?.name)) || null;
      }

      // 2. Fallback: Nếu không xác định được file cụ thể từ conf, chọn file hiện tại hoặc file đầu tiên
      if (!targetFile) {
        targetFile = selectedFile || catalogFiles[0] || null;
      }

      if (targetFile) {
        setSelectedFileName(targetFile.name);
        setActiveTab("execution");
        setExpandedRunId(run.dag_run_id);
        router.replace(
          `/dlt/files?file=${encodeURIComponent(targetFile.name)}&tab=execution&expand=${encodeURIComponent(run.dag_run_id)}`,
          { scroll: false }
        );
      }
    },
    [adhocRunsData, recentRunsData, catalogFiles, selectedFile, matchedSource, router]
  );

  const handleTabChange = useCallback(
    (newTab: FileIngestionTabKey) => {
      setActiveTab(newTab);
      if (selectedFile) {
        router.replace(
          `/dlt/files?file=${encodeURIComponent(selectedFile.name)}&tab=${newTab}`,
          { scroll: false }
        );
      }
    },
    [router, selectedFile]
  );

  // Lắng nghe sự kiện từ Copilot Event Bus với Fail-Fast Entity Guardrail
  useEffect(() => {
    // 1. Spotlight Landing File
    const unbindSpotlight = onSpotlightLandingFile((payload) => {
      const fName = payload.fileName;
      const targetTab = (payload.targetTab as FileIngestionTabKey) || "overview";

      if (catalogFiles.length > 0) {
        const found = catalogFiles.find((f) => f.name.toLowerCase() === fName.toLowerCase());
        if (!found) {
          showToast(`Notice: Landing file '${fName}' does not exist in landing zone.`, "error");
          return;
        }
        handleSelectFile(found.name);
      } else {
        handleSelectFile(fName);
      }

      if (targetTab && ["overview", "preview", "execution", "packages"].includes(targetTab)) {
        setActiveTab(targetTab);
      }
    });

    // 2. Inspect File Profile
    const unbindInspect = onInspectFileProfile((payload) => {
      const fName = payload.fileName;
      if (catalogFiles.length > 0) {
        const found = catalogFiles.find((f) => f.name.toLowerCase() === fName.toLowerCase());
        if (!found) {
          showToast(`Notice: Landing file '${fName}' does not exist in landing zone.`, "error");
          return;
        }
        handleSelectFile(found.name);
      } else {
        handleSelectFile(fName);
      }
      setActiveTab("preview");
    });

    // 3. Pre-fill Filesystem Source Form
    const unbindPrefill = onPrefillFileSource((payload) => {
      setPrefillSourceData({
        name: payload.sourceName || "new_file_source",
        spec: {
          source_type: "filesystem",
          file_glob: payload.fileGlob || "*.csv",
          dest_table: payload.destTable || "raw_landing_data",
          write_disposition: payload.writeDisposition || "append",
        },
      });
      setIsUploadModalOpen(true);
    });

    return () => {
      unbindSpotlight();
      unbindInspect();
      unbindPrefill();
    };
  }, [catalogFiles, handleSelectFile, showToast]);

  // Preview file content query
  const {
    data: previewData,
    isLoading: isPreviewLoading,
    error: previewError,
    refetch: refetchPreview,
  } = useQuery({
    queryKey: ["dlt", "files", "preview", selectedFile?.name],
    queryFn: () => (selectedFile ? apiGetLandingFilePreview(selectedFile.name) : null),
    enabled: Boolean(selectedFile),
  });

  // Batch DAG runs for the configured pipeline of this source (if any)
  const {
    data: batchDagRunsData,
    isLoading: isBatchRunsLoading,
    refetch: refetchBatchRuns,
  } = useQuery({
    queryKey: ["airflow", "dag_runs", matchedSource?.dag_id],
    queryFn: () =>
      matchedSource?.dag_id ? apiGetDagRuns(matchedSource.dag_id, 50) : null,
    enabled: Boolean(matchedSource?.dag_id && matchedSource.dag_id !== "adhoc_ingest"),
    refetchInterval: 8000,
  });

  // Fetch Source Detail nếu có matchedSource để lấy loads (_dlt_loads)
  const {
    data: sourceDetail,
    isLoading: isDetailLoading,
    refetch: refetchDetail,
  } = useQuery({
    queryKey: ["dlt", "source-detail", matchedSource?.name],
    queryFn: () => (matchedSource?.name ? apiGetSourceDetail(matchedSource.name) : null),
    enabled: Boolean(matchedSource?.name),
  });

  // Calculate execution runs for selected file
  const fileExecutionRuns = useMemo(() => {
    if (!selectedFile) return [];
    const runs: DagRunRecord[] = [];
    const seen = new Set<string>();
    const targetSource = matchedSource?.name || selectedFile.sourceName;

    // 1. Lọc từ adhoc_ingest (Live Run hoặc Test Run)
    (adhocRunsData?.dag_runs || []).forEach((r) => {
      if (checkRunMatchesFile(r, selectedFile, targetSource)) {
        if (!seen.has(r.dag_run_id)) {
          seen.add(r.dag_run_id);
          runs.push(r);
        }
      }
    });

    // 2. Lọc từ batch DAG riêng của source (nếu có)
    (batchDagRunsData?.dag_runs || []).forEach((r) => {
      if (!seen.has(r.dag_run_id)) {
        seen.add(r.dag_run_id);
        runs.push(r);
      }
    });

    // 3. Lọc từ recentRunsData
    (recentRunsData?.dag_runs || []).forEach((r) => {
      const isBatchMatch = matchedSource?.dag_id && r.dag_id === matchedSource.dag_id;
      if (checkRunMatchesFile(r, selectedFile, targetSource) || isBatchMatch) {
        if (!seen.has(r.dag_run_id)) {
          seen.add(r.dag_run_id);
          runs.push(r);
        }
      }
    });

    // Sắp xếp thời gian mới nhất lên đầu
    runs.sort((a, b) => {
      const tA = new Date(a.start_date || a.logical_date || 0).getTime();
      const tB = new Date(b.start_date || b.logical_date || 0).getTime();
      return tB - tA;
    });

    // Đảm bảo run được chọn từ sidebar (nếu có) luôn xuất hiện trong bảng
    if (expandedRunId && !runs.some((r) => r.dag_run_id === expandedRunId)) {
      const foundInRecent = (recentRunsData?.dag_runs || []).find((r) => r.dag_run_id === expandedRunId);
      const foundInAdhoc = (adhocRunsData?.dag_runs || []).find((r) => r.dag_run_id === expandedRunId);
      const match = foundInAdhoc || foundInRecent;
      if (match) {
        runs.unshift(match);
      }
    }

    return runs;
  }, [selectedFile, matchedSource, adhocRunsData, batchDagRunsData, recentRunsData, expandedRunId]);

  // Build status runs map for sidebar - CHỈ DÙNG DỮ LIỆU THẬT, TUYỆT ĐỐI KHÔNG DÙNG MOCK DATA
  const fileRunsMap = useMemo(() => {
    const map: Record<string, { id: string; state: string; date?: string; duration?: number | null }[]> = {};
    catalogFiles.forEach((file) => {
      const runsForThisFile: { id: string; state: string; date?: string; duration?: number | null }[] = [];
      const targetSource = file.sourceName;

      // 1. Duyệt qua adhoc runs
      (adhocRunsData?.dag_runs || []).forEach((r) => {
        if (checkRunMatchesFile(r, file, targetSource)) {
          runsForThisFile.push({
            id: r.dag_run_id,
            state: r.state,
            date: r.start_date || undefined,
            duration: r.duration,
          });
        }
      });

      // 2. Duyệt qua recent batch runs
      (recentRunsData?.dag_runs || []).forEach((r) => {
        if (checkRunMatchesFile(r, file, targetSource)) {
          runsForThisFile.push({
            id: r.dag_run_id,
            state: r.state,
            date: r.start_date || undefined,
            duration: r.duration,
          });
        }
      });

      // Sắp xếp các chấm theo thứ tự mới nhất và lấy tối đa 8 chấm
      map[file.name] = runsForThisFile.slice(0, 8);
    });
    return map;
  }, [catalogFiles, adhocRunsData, recentRunsData]);

  // Tổng hợp DAG runs CHỈ thuộc về File Ingestion cho Sidebar footer (100% real Airflow runs)
  const combinedFileRuns = useMemo(() => {
    const seen = new Set<string>();
    const list: DagRunRecord[] = [];

    // 1. Lọc từ adhocRunsData: Chỉ lấy các runs thuộc về File Ingestion
    (adhocRunsData?.dag_runs || []).forEach((r) => {
      const conf = ((r as any).conf || {}) as any;
      const isFileImport = Boolean(conf?.file_import || conf?.file_path || conf?.file);
      const matchesAnyCatalogFile = catalogFiles.some((file) =>
        checkRunMatchesFile(r, file, file.sourceName)
      );

      if (isFileImport || matchesAnyCatalogFile) {
        if (!seen.has(r.dag_run_id)) {
          seen.add(r.dag_run_id);
          list.push(r);
        }
      }
    });

    // 2. Lấy từ batch DAG của file (nếu có file nào được gán vào batch pipeline riêng)
    const fileDagIds = new Set<string>();
    catalogFiles.forEach((file) => {
      const matched = (statusData?.sources || []).find(
        (s) => s.name === file.name || s.name === file.sourceName || (file.destTable && s.dest_table === file.destTable)
      );
      if (matched?.dag_id && matched.dag_id !== "adhoc_ingest") {
        fileDagIds.add(matched.dag_id);
      }
    });

    fileDagIds.forEach((dagId) => {
      (recentRunsData?.dag_runs || []).forEach((r) => {
        if (r.dag_id === dagId && !seen.has(r.dag_run_id)) {
          seen.add(r.dag_run_id);
          list.push(r);
        }
      });
    });

    list.sort((a, b) => {
      const tA = new Date(a.start_date || a.logical_date || 0).getTime();
      const tB = new Date(b.start_date || b.logical_date || 0).getTime();
      return tB - tA;
    });
    return list.slice(0, 50);
  }, [adhocRunsData, catalogFiles, statusData, recentRunsData]);

  // Gom nhóm các file thành connectionGroups theo chuẩn của IngestionSidebar
  const connectionGroups: ConnectionGroup[] = useMemo(() => {
    const configuredSources: SourceRuntimeStatus[] = [];
    const landingSources: SourceRuntimeStatus[] = [];

    catalogFiles.forEach((file) => {
      const dest =
        file.destTable ||
        file.name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_");
      const matched = (statusData?.sources || []).find(
        (s) =>
          s.name === file.name ||
          s.name === file.sourceName ||
          s.dest_table === dest
      );

      const statusItem: SourceRuntimeStatus = {
        name: file.name,
        table: file.filePath || file.name,
        dest_table: dest,
        source_type: file.format.toLowerCase(),
        connection: {
          name: file.destTable ? "CONFIGURED_SOURCES" : "LANDING_FILES",
          type: "file",
          is_multi_entity: false,
        },
        task_state: (matched?.task_state as any) || "success",
        dag_id: matched?.dag_id || "adhoc_ingest",
        primary_key: matched?.primary_key || [],
        write_disposition: matched?.write_disposition || "merge",
        raw_table: matched?.raw_table || { exists: true, row_count: 0 },
        spec: matched?.spec || {},
      };

      if (file.destTable || file.sourceName) {
        configuredSources.push(statusItem);
      } else {
        landingSources.push(statusItem);
      }
    });

    const groups: ConnectionGroup[] = [];
    if (configuredSources.length > 0) {
      groups.push({
        name: "CONFIGURED_SOURCES",
        type: "file",
        isMultiEntity: false,
        sources: configuredSources,
      });
    }
    if (landingSources.length > 0) {
      groups.push({
        name: "LANDING_FILES",
        type: "file",
        isMultiEntity: false,
        sources: landingSources,
      });
    }
    return groups;
  }, [catalogFiles, statusData]);

  // Lineage Graph resolution
  const fileLineageData: LineageData = useMemo(() => {
    if (!selectedFile) {
      return { nodes: [], edges: [], origin: "manifest" };
    }

    const fileName = selectedFile.name;
    const destTable = selectedFile.destTable || fileName.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_");
    const sourceName = selectedFile.sourceName || matchedSource?.name;

    const fileNodeId = `file.${fileName}`;
    const rawTableId = `raw.${destTable}`;

    const nodes: LineageNode[] = [
      {
        id: fileNodeId,
        label: fileName,
        layer: "landing",
        resource_type: "source",
      },
      {
        id: rawTableId,
        label: `raw.${destTable}`,
        layer: "raw",
        resource_type: "model",
      },
    ];

    const edges: LineageEdge[] = [];

    if (sourceName) {
      const sourceNodeId = `source.${sourceName}`;
      nodes.push({
        id: sourceNodeId,
        label: `dlt: ${sourceName}`,
        layer: "raw",
        resource_type: "source",
      });
      edges.push({ source: fileNodeId, target: sourceNodeId });
      edges.push({ source: sourceNodeId, target: rawTableId });
    } else {
      edges.push({ source: fileNodeId, target: rawTableId });
    }

    // Connect downstream models from global lineage if available
    if (lineageData?.nodes && lineageData?.edges) {
      const visited = new Set<string>([rawTableId]);
      const queue = [rawTableId];

      while (queue.length > 0) {
        const curr = queue.shift()!;
        lineageData.edges
          .filter((e) => e.source === curr)
          .forEach((edge) => {
            if (!visited.has(edge.target)) {
              visited.add(edge.target);
              queue.push(edge.target);
              const targetNode = lineageData.nodes.find((n) => n.id === edge.target);
              if (targetNode) {
                nodes.push(targetNode);
              }
              edges.push(edge);
            }
          });
      }
    }

    return { nodes, edges, origin: "manifest" };
  }, [selectedFile, matchedSource, lineageData]);

  // Ingestion actions
  const handleTriggerConfirm = async (withDbt: boolean, isTest: boolean) => {
    if (isTriggeringRef.current) return;
    if (runCooldown > 0) {
      showToast(
        `Rate limit active: Please wait ${runCooldown}s before triggering another run to avoid overloading Airflow!`,
        "warning"
      );
      return;
    }
    const sourceName = matchedSource?.name;
    const hasDirectConfig = Boolean(
      selectedFile?.destTable && selectedFile?.status && selectedFile.status !== "landing"
    );
    if (!sourceName && !hasDirectConfig) {
      showToast("Source is not configured yet. Please configure destination mapping first.", "warning");
      setConfirmingRun(null);
      setIsUploadModalOpen(true);
      return;
    }

    isTriggeringRef.current = true;
    setIsActionRunning(true);
    try {
      if (sourceName) {
        await apiRunSource(sourceName, { test: isTest, with_dbt: withDbt });
      } else if (selectedFile?.destTable) {
        const wd = selectedFile.writeDisposition || "merge";
        const pk = Array.isArray(selectedFile.primaryKey)
          ? selectedFile.primaryKey.join(", ")
          : selectedFile.primaryKey || "";
        if (wd === "merge" && !pk.trim()) {
          showToast("Primary Key is required when Write Disposition is 'merge'. Please specify a Primary Key column.", "warning");
          setIsUploadModalOpen(true);
          return;
        }
        await apiDirectFileImport({
          file_path: selectedFile.filePath || selectedFile.name,
          dest_table: selectedFile.destTable,
          write_disposition: wd,
          primary_key: pk || undefined,
          with_dbt: isTest ? false : withDbt,
          test: isTest,
        });
      }
      // Bật 10s cooldown rate limiting để chống spam click Airflow
      setRunCooldown(10);
      showToast(
        isTest
          ? `Smoke test started into raw_smoke.${selectedFile?.destTable}`
          : `Production ingestion started for raw.${selectedFile?.destTable}`,
        "success"
      );
      setConfirmingRun(null);
      refetchRecentRuns();
      refetchAdhocRuns();
      refetchBatchRuns();
      refetchLogs();
    } catch (e: unknown) {
      showToast(describeTriggerError(e), "error");
    } finally {
      isTriggeringRef.current = false;
      setIsActionRunning(false);
    }
  };

  const handleDeleteFile = async () => {
    if (!selectedFile) return;
    try {
      await apiDeleteLandingFile(selectedFile.filePath || selectedFile.name);
      showToast(`File '${selectedFile.name}' was successfully deleted.`, "success");
      setIsDeletingFile(false);

      const params = new URLSearchParams(searchParams.toString());
      params.delete("file");
      router.push(`/dlt/files?${params.toString()}`);

      refetchLogs();
      refetchLanding();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleRefreshAll = () => {
    refetchLogs();
    refetchLanding();
    refetchStatus();
    refetchRecentRuns();
    refetchAdhocRuns();
    refetchBatchRuns();
    if (selectedFile) refetchPreview();
  };

  return (
    <div className="flex h-screen-minus-topbar overflow-hidden bg-bg-app">
      {/* 1. LEFT MASTER SIDEBAR (DÙNG CHUNG TRỰC TIẾP IngestionSidebar CỦA DLT) */}
      <IngestionSidebar
        connectionGroups={connectionGroups}
        selectedSourceName={selectedFile?.name || selectedFileName || null}
        onSelectSource={handleSelectFile}
        onNewSource={() => setIsLandingUploadOpen(true)}
        onGroupAdd={(groupName) => {
          if (groupName === "LANDING_FILES") {
            setIsLandingUploadOpen(true);
          }
        }}
        onRefresh={handleRefreshAll}
        isLoading={isLogsLoading || isLandingLoading}
        recentRuns={combinedFileRuns}
        recentRunsLoading={isRecentRunsLoading || isAdhocRunsLoading}
        onRefetchRuns={() => {
          refetchRecentRuns();
          refetchAdhocRuns();
        }}
        sourceRunsMap={fileRunsMap}
        allRuns={combinedFileRuns}
        selectedRunId={expandedRunId}
        onSelectRun={handleSelectSidebarRun}
        title="File Ingestion"
        sectionTitle="FILES CATALOG"
        newButtonLabel="Upload"
        searchPlaceholder="Search files, tables..."
        emptyMessage="No files found in landing directory"
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapse}
      />

      {/* 2. RIGHT DETAIL STUDIO PANEL (Giống 100% /dlt) */}
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-6">
        {isSidebarCollapsed && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn-dlt-files-expand-sidebar"
              onClick={toggleSidebarCollapse}
              title="Expand files catalog"
              aria-label="Expand files catalog"
              className="hidden md:flex size-7 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-light transition-colors cursor-pointer"
            >
              <PanelLeft size={16} />
            </button>
            <span className="text-xs text-text-secondary font-mono">Files Catalog</span>
          </div>
        )}
        <FileDropzone
          availableSources={(statusData?.sources || []).filter((source) => source.source_type === "filesystem")}
          onUploadSuccess={(sourceName) => {
            handleRefreshAll();
            if (sourceName) router.push(`/dlt/files?source=${encodeURIComponent(sourceName)}`);
          }}
        />
        {selectedSourceStatus && selectedFile ? (
          <>
            {/* LINEAGE GRAPH CONTAINER (Bo góc rounded-2xl chuẩn dlt) */}
            {showLineage && (
              <div className="rounded-2xl border border-border bg-surface overflow-hidden shadow-xs">
                <LineageGraph
                  data={fileLineageData}
                  height={isLineageExpanded ? 500 : 320}
                  isExpanded={isLineageExpanded}
                  onToggleExpand={() => setIsLineageExpanded((p) => !p)}
                  selectedNodeId={`raw.${selectedSourceStatus.dest_table}`}
                  activeRunTitle={`Data Flow for raw.${selectedSourceStatus.dest_table}`}
                />
              </div>
            )}

            {/* HEADER CONTROLS & ACTIONS (DÙNG TRỰC TIẾP IngestionHeader CHUẨN CỦA DLT) */}
            <IngestionHeader
              source={selectedSourceStatus}
              showLineage={showLineage}
              onToggleLineage={() => setShowLineage((p) => !p)}
              onTestRun={() => {
                if (runCooldown > 0) {
                  showToast(`Rate limit active: Please wait ${runCooldown}s before running a test!`, "warning");
                  return;
                }
                const hasConfig = Boolean(
                  matchedSource?.name ||
                    selectedFile?.sourceName ||
                    (selectedFile?.destTable && selectedFile?.status && selectedFile.status !== "landing")
                );
                if (!hasConfig) {
                  showToast("Source is not configured yet. Please configure destination mapping first.", "warning");
                  setIsUploadModalOpen(true);
                  return;
                }
                setConfirmingRun({ isTest: true });
              }}
              onTriggerRun={() => {
                if (runCooldown > 0) {
                  showToast(`Rate limit active: Please wait ${runCooldown}s before triggering a new run!`, "warning");
                  return;
                }
                const hasConfig = Boolean(
                  matchedSource?.name ||
                    selectedFile?.sourceName ||
                    (selectedFile?.destTable && selectedFile?.status && selectedFile.status !== "landing")
                );
                if (!hasConfig) {
                  showToast("Source is not configured yet. Please configure destination mapping first.", "warning");
                  setIsUploadModalOpen(true);
                  return;
                }
                setConfirmingRun({ isTest: false });
              }}
              onEdit={() => setIsUploadModalOpen(true)}
              onDelete={() => setIsDeletingFile(true)}
              isRunning={isActionRunning}
              cooldownSeconds={runCooldown}
            />

            {/* 5 DETAIL TABS (ĐỒNG BỘ 100% CẤU TRÚC IngestionTabs) */}
            <FileIngestionTabs
              activeTab={activeTab}
              onTabChange={handleTabChange}
              fileName={selectedFile.name}
              fileLog={logsData?.logs?.find((l) => l.filename === selectedFile.name) || null}
              previewData={previewData || null}
              previewLoading={isPreviewLoading}
              previewError={previewError instanceof Error ? previewError.message : null}
              sourceStatus={selectedSourceStatus}
              runs={fileExecutionRuns}
              runsLoading={isRecentRunsLoading || isAdhocRunsLoading || isBatchRunsLoading}
              onRefreshPreview={() => refetchPreview()}
              onRefreshRuns={() => {
                refetchRecentRuns();
                refetchAdhocRuns();
                refetchBatchRuns();
              }}
              onTriggerRun={() => setConfirmingRun({ isTest: false })}
              onEditConfig={() => setIsUploadModalOpen(true)}
              expandedRunId={expandedRunId}
              onToggleExpandRun={(id) => setExpandedRunId((prev) => (prev === id ? null : id))}
              loads={sourceDetail?.loads || []}
              isLoadingLoads={isDetailLoading}
              onRefreshLoads={() => refetchDetail()}
            />
          </>
        ) : (
          /* EMPTY STATE (Đồng bộ 100% với /dlt) */
          <div className="flex h-full min-h-empty-state flex-col items-center justify-center text-center p-8">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-surface border border-border shadow-xs mb-4">
              <FolderInput size={28} className="text-primary" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-text-primary mb-1">
              File Ingestion Studio
            </h1>
            <p className="text-xs text-text-secondary max-w-sm mb-4">
              Manage flat file ingestion pipelines and sync CSV, Parquet, or JSONL landing files into your Data Warehouse.
            </p>
            <p className="text-2xs text-text-disabled">
              Select a file from the catalog on the left to begin.
            </p>
          </div>
        )}
      </main>

      {/* MODALS */}
      {isUploadModalOpen && (
        <SourceFormModal
          isOpen={isUploadModalOpen}
          defaultType="filesystem"
          onClose={() => {
            setIsUploadModalOpen(false);
            setPrefillSourceData(null);
          }}
          initialData={
            prefillSourceData ||
            (matchedSource
              ? {
                name: matchedSource.name,
                pipeline: matchedSource.dag_id || undefined,
                spec: matchedSource,
              }
              : null)
          }
          presetFromFile={
            !prefillSourceData && selectedFile
              ? {
                filename: selectedFile.filePath || selectedFile.name,
                format: selectedFile.format.toLowerCase(),
                dest_table: matchedSource?.dest_table || selectedFile.destTable || null,
                write_disposition:
                  matchedSource?.write_disposition || selectedFile.writeDisposition || null,
                primary_key: Array.isArray(matchedSource?.primary_key)
                  ? matchedSource.primary_key.join(", ")
                  : matchedSource?.primary_key ||
                    (Array.isArray(selectedFile.primaryKey)
                      ? selectedFile.primaryKey.join(", ")
                      : selectedFile.primaryKey) ||
                    null,
              }
              : null
          }
          onSuccess={() => {
            setIsUploadModalOpen(false);
            setPrefillSourceData(null);
            queryClient.invalidateQueries({ queryKey: ["dlt"] });
            refetchStatus();
            refetchLogs();
            refetchLanding();
          }}
        />
      )}

      {confirmingRun && selectedSourceStatus && (
        <SourceRunConfirmModal
          isOpen={Boolean(confirmingRun)}
          onClose={() => setConfirmingRun(null)}
          isTriggering={isActionRunning}
          source={{
            name: selectedSourceStatus.name,
            table: selectedSourceStatus.table,
            dest_table: selectedSourceStatus.dest_table,
            source_type: selectedSourceStatus.source_type,
            write_disposition: selectedSourceStatus.write_disposition,
            connection: typeof selectedSourceStatus.connection === "object" ? selectedSourceStatus.connection : { name: selectedSourceStatus.connection },
          }}
          onConfirm={async (withDbt) => handleTriggerConfirm(withDbt, confirmingRun.isTest)}
        />
      )}

      {isDeletingFile && selectedFile && (
        <ConfirmDangerDialog
          isOpen={isDeletingFile}
          title="Delete Landing File"
          description={`Are you sure you want to delete file '${selectedFile.name}'? This action cannot be undone.`}
          confirmLabel="Delete File"
          onConfirm={handleDeleteFile}
          onClose={() => setIsDeletingFile(false)}
        />
      )}
      {/* LANDING ZONE DIRECT UPLOAD MODAL */}
      <LandingUploadModal
        isOpen={isLandingUploadOpen}
        onClose={() => setIsLandingUploadOpen(false)}
        onSuccess={() => {
          setIsLandingUploadOpen(false);
          handleRefreshAll();
        }}
      />
    </div>
  );
}

export default function FileIngestionPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen-minus-topbar items-center justify-center bg-bg-app text-xs text-text-secondary">
          <RefreshCw className="size-4 animate-spin text-primary mr-2" />
          Loading File Ingestion Studio...
        </div>
      }
    >
      <FileIngestionStudioInner />
    </Suspense>
  );
}
