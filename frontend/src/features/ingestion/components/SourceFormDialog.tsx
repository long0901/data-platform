"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  Layers,
  Plus,
  Trash2,
  Tag,
  AlertTriangle,
  Play,
  ChevronDown,
  ChevronUp,
  Terminal as TerminalIcon,
  XCircle,
  Loader2,
  UploadCloud,
  FileText,
  FileCode,
  Sparkles,
  ArrowRight,
  Info,
} from "lucide-react";
import {
  apiApply,
  apiCreateSourcePlan,
  apiDirectFileImport,
  apiGetIngestionStatus,
  apiListConnections,
  apiTriggerPreflight,
  apiRunLogs,
  apiInspectUploadLandingFile,
  apiListLandingFiles,
  apiGetLandingFilePreview,
  apiRunSource,
  apiRecordFileImportLog,
  type PlanResult,
  type LandingFileInfo,
  type FileColumnInfo,
  ApiError,
} from "@/lib/api";
import { pgListTables, pgColumns, type PgColumn } from "@/lib/pgApi";
import RunTerminal from "@/components/RunTerminal";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/overlays/Modal";
import { SelectWithCustom } from "@/components/ui/SelectWithCustom";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/overlays/Toast";
import { ColumnMappingTable, type ColumnMappingItem } from "@/components/ui/data/ColumnMappingTable";

const FILE_FORMATS = ["csv", "parquet", "jsonl"] as const;
type FileFormat = (typeof FILE_FORMATS)[number];

export interface SourceFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (triggeredRun?: any) => void;
  defaultType?: "database" | "filesystem";
  defaultConnection?: string;
  initialData?: {
    name?: string;
    pipeline?: string;
    spec?: any;
    isClone?: boolean;
  } | null;
  presetFromFile?: {
    filename: string;
    format: string;
    dest_table?: string | null;
    write_disposition?: "merge" | "append" | "replace" | null;
    primary_key?: string | null;
    entity_code?: string | null;
    entity_column?: string | null;
  } | null;
}

type SourceType = "database" | "filesystem";

export function SourceFormModal(props: SourceFormModalProps) {
  if (!props.isOpen) return null;
  const modalKey = props.presetFromFile
    ? `file_${props.presetFromFile.filename}`
    : props.initialData?.name
    ? `${props.initialData.isClone ? "clone" : "edit"}_${props.initialData.name}`
    : `new_${props.defaultType || "source"}_${props.defaultConnection || ""}`;
  return <SourceFormModalContent key={modalKey} {...props} />;
}

export { SourceFormModal as SourceFormDialog };
export type { SourceFormModalProps as SourceFormDialogProps };

function getModelLayer(modelName: string): { label: string; bg: string; text: string; border: string } {
  if (modelName.startsWith("stg_") || modelName.includes("staging")) {
    return { label: "STAGING", bg: "bg-amber-50 dark:bg-amber-950/30", text: "text-amber-700 dark:text-amber-300", border: "border-amber-200 dark:border-amber-800" };
  }
  if (modelName.startsWith("fact_") || modelName.startsWith("dim_") || modelName.startsWith("dwh_")) {
    return { label: "DWH", bg: "bg-blue-50 dark:bg-blue-950/30", text: "text-blue-700 dark:text-blue-300", border: "border-blue-200 dark:border-blue-800" };
  }
  if (modelName.startsWith("mart_") || modelName.startsWith("rpt_")) {
    return { label: "MART", bg: "bg-purple-50 dark:bg-purple-950/30", text: "text-purple-700 dark:text-purple-300", border: "border-purple-200 dark:border-purple-800" };
  }
  return { label: "MODEL", bg: "bg-blue-50 dark:bg-blue-950/30", text: "text-blue-700 dark:text-blue-300", border: "border-blue-200 dark:border-blue-800" };
}

function SourceFormModalContent({
  isOpen,
  onClose,
  onSuccess,
  defaultType,
  defaultConnection,
  initialData,
  presetFromFile,
}: SourceFormModalProps) {
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<"form" | "review">("form");
  const [registryConnections, setRegistryConnections] = useState<string[]>([]);
  const [loadingConnections, setLoadingConnections] = useState(true);
  const [workspaceSources, setWorkspaceSources] = useState<any[]>([]);
  const [rawTables, setRawTables] = useState<string[]>([]);
  const [landingFilesList, setLandingFilesList] = useState<LandingFileInfo[]>([]);

  useEffect(() => {
    let active = true;
    apiListConnections()
      .then((res) => {
        if (active) setRegistryConnections(res.connections || []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingConnections(false);
      });

    apiGetIngestionStatus()
      .then((res) => {
        if (active) setWorkspaceSources(res.sources || []);
      })
      .catch(() => {});

    apiListLandingFiles()
      .then((res) => {
        if (active) setLandingFilesList(res.files || []);
      })
      .catch(() => {});

    pgListTables("raw")
      .then((tables) => {
        if (active && Array.isArray(tables)) {
          setRawTables(tables.map((t) => t.name).filter(Boolean));
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const [sourceType, setSourceType] = useState<SourceType>(() => {
    if (presetFromFile) return "filesystem";
    if (initialData?.spec?.source_type === "filesystem") return "filesystem";
    if (defaultType) return defaultType;
    return "database";
  });

  const [name, setName] = useState<string>(() => {
    if (presetFromFile) {
      return presetFromFile.filename.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_");
    }
    return initialData?.name || "";
  });

  const [writeDisposition, setWriteDisposition] = useState<"merge" | "append" | "replace">(() => {
    if (presetFromFile?.write_disposition) return presetFromFile.write_disposition;
    return (initialData?.spec?.write_disposition as "merge" | "append" | "replace") || "merge";
  });

  const [primaryKey, setPrimaryKey] = useState<string>(() => {
    if (presetFromFile?.primary_key !== undefined) return presetFromFile.primary_key || "";
    const pk = initialData?.spec?.primary_key;
    if (Array.isArray(pk)) return pk.join(", ");
    return pk ? String(pk) : "";
  });

  // Database fields
  const [connection, setConnection] = useState<string>(() => {
    return String(initialData?.spec?.connection || defaultConnection || "");
  });
  const [sourceSchema, setSourceSchema] = useState<string>(() => {
    return String(initialData?.spec?.source_schema || "");
  });
  const [table, setTable] = useState<string>(() => {
    return String(initialData?.spec?.table || "");
  });

  const [destTable, setDestTable] = useState<string>(() => {
    if (presetFromFile?.dest_table) return presetFromFile.dest_table;
    if (presetFromFile) {
      return presetFromFile.filename.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_");
    }
    return String(initialData?.spec?.dest_table || "");
  });

  // Dynamic columns for selected RAW table
  const [rawTableColumns, setRawTableColumns] = useState<PgColumn[]>([]);

  useEffect(() => {
    let active = true;
    const targetTable = destTable.trim() || table.trim() || name.trim();
    if (!targetTable) {
      setRawTableColumns([]);
      return;
    }
    pgColumns("raw", targetTable)
      .then((cols) => {
        if (active && Array.isArray(cols)) {
          setRawTableColumns(cols);
        }
      })
      .catch(() => {
        if (active) setRawTableColumns([]);
      });
    return () => {
      active = false;
    };
  }, [destTable, table, name]);

  const [incrementalKey, setIncrementalKey] = useState<string>(() => {
    return String(initialData?.spec?.incremental_key || "");
  });

  // Entity Tagging (Optional)
  const [entityCode, setEntityCode] = useState<string>(() => {
    if (presetFromFile?.entity_code) return presetFromFile.entity_code;
    return String(initialData?.spec?.entity_code || "");
  });
  const [entityColumn, setEntityColumn] = useState<string>(() => {
    if (presetFromFile?.entity_column) return presetFromFile.entity_column;
    return String(initialData?.spec?.entity_column || "");
  });

  // Real-time Shared Destination detection
  const conflictingSources = useMemo(() => {
    const target = (destTable.trim() || table.trim()).toLowerCase();
    if (!target) return [];
    return workspaceSources.filter((s) => {
      if (initialData?.name && s.name === initialData.name && !initialData.isClone) {
        return false;
      }
      const sDest = String(s.spec?.dest_table || s.spec?.table || s.name || "").toLowerCase();
      return sDest === target;
    });
  }, [destTable, table, workspaceSources, initialData]);

  // Filesystem Drag & Drop, Columns & Inspection state
  const [fileFormat, setFileFormat] = useState<FileFormat>(() => {
    if (presetFromFile) {
      const ext = presetFromFile.filename.split(".").pop()?.toLowerCase();
      if (ext === "parquet") return "parquet";
      if (ext === "jsonl" || ext === "ndjson") return "jsonl";
      return "csv";
    }
    return (FILE_FORMATS as readonly string[]).includes(String(initialData?.spec?.file_format))
      ? (initialData!.spec!.file_format as FileFormat)
      : "csv";
  });

  const [fileGlob, setFileGlob] = useState<string>(() => {
    if (presetFromFile) {
      return presetFromFile.filename;
    }
    return String(initialData?.spec?.file_glob || "");
  });

  const [uploadedFileName, setUploadedFileName] = useState<string>(() => {
    return presetFromFile?.filename || "";
  });
  const [uploadedFileSize, setUploadedFileSize] = useState<string>("");
  const [isUploadingInspect, setIsUploadingInspect] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [sourceColumns, setSourceColumns] = useState<ColumnMappingItem[]>([]);
  const [columnsMap, setColumnsMap] = useState<Record<string, string>>(() => {
    return (initialData?.spec?.columns_map as Record<string, string>) || {};
  });

  // Dynamic Options for Destination Table (Existing RAW Tables in Postgres)
  const destTableOptions = useMemo(() => {
    return rawTables
      .filter((t) => !t.startsWith("_dlt_"))
      .map((t) => ({
        label: `raw.${t} (Existing RAW Table)`,
        value: t,
      }));
  }, [rawTables]);

  const isExistingRawTable = useMemo(() => {
    const t = destTable.trim();
    if (!t) return false;
    return rawTables.includes(t);
  }, [destTable, rawTables]);

  // Columns for selected existing RAW table
  const existingTableColumnOptions = useMemo(() => {
    return rawTableColumns
      .filter((c) => !c.name.startsWith("_dlt_"))
      .map((c) => ({
        label: `${c.name} (${c.data_type})`,
        value: c.name,
      }));
  }, [rawTableColumns]);

  // Step 5: Downstream dbt Execution Options
  const [runDownstreamDbt, setRunDownstreamDbt] = useState(true);
  const [saveAndRunLoading, setSaveAndRunLoading] = useState(false);

  // Cảnh báo khi glob trỏ tới .xlsx/.xls
  const isExcelGlob = /\.xlsx?($|[,\s])/i.test(fileGlob);

  // Review step state
  const [planning, setPlanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [planResult, setPlanResult] = useState<PlanResult | null>(null);
  const [lockedReason, setLockedReason] = useState<string | null>(null);

  // Preflight state
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightStatus, setPreflightStatus] = useState<"idle" | "running" | "success" | "failed">("idle");
  const [showPreflightLogs, setShowPreflightLogs] = useState(false);
  const [preflightRun, setPreflightRun] = useState<{
    dag_id: string;
    dag_run_id: string;
    taskId: string;
  } | null>(null);

  // Poll Preflight DAG Execution Status & Logs
  useEffect(() => {
    if (!preflightRun || preflightStatus !== "running") return;
    let isCancelled = false;
    let offset = 0;
    const currentRun = preflightRun;

    const interval = setInterval(async () => {
      try {
        const res = await apiRunLogs(
          currentRun.dag_id,
          currentRun.dag_run_id,
          currentRun.taskId,
          offset
        );
        if (isCancelled) return;
        offset = res.next_offset;

        if (res.state === "success") {
          setPreflightStatus("success");
          setPreflightLoading(false);
          showToast("Preflight check passed successfully!", "success");
          clearInterval(interval);
        } else if (res.state === "failed") {
          setPreflightStatus("failed");
          setPreflightLoading(false);
          showToast("Preflight check failed", "error");
          clearInterval(interval);
        }
      } catch {
        // Retry polling on temporary network hiccups
      }
    }, 1500);

    const timeout = setTimeout(() => {
      if (!isCancelled && preflightStatus === "running") {
        setPreflightStatus("failed");
        setPreflightLoading(false);
        showToast("Preflight check timed out", "error");
        clearInterval(interval);
      }
    }, 45000);

    return () => {
      isCancelled = true;
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [preflightRun, preflightStatus, showToast]);

  // Handle Drag & Drop File Upload
  const handleFileProcess = async (file: File) => {
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext === "xlsx" || ext === "xls") {
      showToast("Excel (.xlsx) is not supported. Please export to CSV (.csv) or Parquet (.parquet).", "error");
      return;
    }
    if (!["csv", "parquet", "jsonl", "ndjson"].includes(ext || "")) {
      showToast("Only CSV (.csv), Parquet (.parquet), or JSONL (.jsonl) files are supported", "error");
      return;
    }

    setIsUploadingInspect(true);
    try {
      const res = await apiInspectUploadLandingFile(file);
      if (!res.success) {
        throw new Error("Unable to inspect file");
      }
      setUploadedFileName(res.file.filename);
      setUploadedFileSize(res.file.size_formatted);
      setFileGlob(res.file.filename);
      
      const detectedFmt = (res.format.toLowerCase() === "parquet" ? "parquet" : res.format.toLowerCase() === "jsonl" ? "jsonl" : "csv") as FileFormat;
      setFileFormat(detectedFmt);
      setSourceColumns(res.columns || []);

      const baseName = res.file.filename.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_");
      if (!name) {
        setName(baseName);
      }

      showToast(`Recognized file '${res.file.filename}' (${res.columns.length} columns)`, "success");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setIsUploadingInspect(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileProcess(e.dataTransfer.files[0]);
    }
  };

  const handleSelectLandingFile = async (f: LandingFileInfo) => {
    setUploadedFileName(f.filename);
    setUploadedFileSize(f.size_formatted);
    setFileGlob(f.path);
    const ext = f.filename.split(".").pop()?.toLowerCase();
    const detectedFmt = (ext === "parquet" ? "parquet" : ext === "jsonl" ? "jsonl" : "csv") as FileFormat;
    setFileFormat(detectedFmt);
    const baseName = f.filename.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_]/g, "_");
    if (!name) setName(baseName);
    if (!destTable && f.dest_table) setDestTable(f.dest_table);

    try {
      const res = await apiGetLandingFilePreview(f.path);
      if (res?.columns) {
        setSourceColumns(res.columns);
      }
    } catch {
      // Ignore preview fetch errors
    }
  };

  // Downstream models resolution based on target table from dbt manifest
  const downstreamDbtTree = useMemo(() => {
    const target = destTable.trim() || table.trim() || name.trim();
    if (!target) return [];
    const matched = workspaceSources.find((s) => {
      const sDest = String(s.dest_table || s.table || s.name || "").toLowerCase();
      return sDest === target.toLowerCase();
    });
    return matched?.downstream_models || matched?.downstream_dbt || [];
  }, [destTable, table, name, workspaceSources]);

  async function handlePreflightTest() {
    const conn = connection;
    const tbl = table;
    if (!conn || !tbl) {
      showToast("Please select Connection and enter Table name before testing", "warning");
      return;
    }
    setPreflightLoading(true);
    setPreflightStatus("running");
    setShowPreflightLogs(false);
    try {
      const res = await apiTriggerPreflight({
        connection: conn,
        table: tbl,
        source_schema: sourceSchema || null,
        incremental_key: incrementalKey || null,
        primary_key: primaryKey ? primaryKey.split(",").map((s) => s.trim()).filter(Boolean) : null,
      });
      setPreflightRun({
        dag_id: res.dag_id,
        dag_run_id: res.dag_run_id,
        taskId: "preflight",
      });
      showToast("Initiating preflight configuration check...", "info");
    } catch (err: any) {
      setPreflightStatus("failed");
      showToast(err.message || "Failed to initiate Preflight check", "error");
    } finally {
      setPreflightLoading(false);
    }
  }

  const buildSpecPayload = () => {
    const spec: Record<string, unknown> = {
      write_disposition: writeDisposition,
    };

    if (sourceType === "database") {
      spec.source_type = "sql";
      spec.connection = connection.trim();
      spec.table = table.trim();
      if (destTable.trim()) spec.dest_table = destTable.trim();
      if (sourceSchema.trim()) spec.source_schema = sourceSchema.trim();
      if (incrementalKey.trim()) spec.incremental_key = incrementalKey.trim();

      if (entityCode.trim()) {
        spec.entity_code = entityCode.trim();
        spec.entity_column = entityColumn.trim() || "_entity_code";
      }

      if (primaryKey.trim()) {
        const pkList = primaryKey.split(",").map((k) => k.trim()).filter(Boolean);
        spec.primary_key = pkList.length === 1 ? pkList[0] : pkList;
      }
    } else if (sourceType === "filesystem") {
      spec.source_type = "filesystem";
      spec.file_format = fileFormat;
      spec.file_glob = fileGlob.trim();
      if (destTable.trim()) spec.dest_table = destTable.trim();
      if (entityCode.trim()) {
        spec.entity_code = entityCode.trim();
        spec.entity_column = entityColumn.trim() || "_entity_code";
      }
      if (primaryKey.trim()) {
        const pkList = primaryKey.split(",").map((k) => k.trim()).filter(Boolean);
        spec.primary_key = pkList.length === 1 ? pkList[0] : pkList;
      }
      if (Object.keys(columnsMap).length > 0) {
        spec.columns_map = columnsMap;
      }
    }
    return spec;
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showToast("Please enter a Source identifier", "error");
      return;
    }

    if (writeDisposition === "merge" && !primaryKey.trim()) {
      showToast("Primary Key is required when Write Disposition is 'merge'. Please specify a Primary Key column.", "error");
      return;
    }

    if (destTable.trim() && !/^[a-z_][a-z0-9_]{0,62}$/.test(destTable.trim())) {
      showToast(`Invalid Destination Table '${destTable.trim()}': must start with a lowercase letter or underscore, and only contain a-z, 0-9, _ (max 63 chars).`, "error");
      return;
    }

    const spec = buildSpecPayload();

    setPlanning(true);
    setLockedReason(null);
    try {
      const res = await apiCreateSourcePlan({
        name: name.trim(),
        spec,
      });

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

  // Immediate Save & Run Ingestion handler
  const handleSaveAndRun = async () => {
    // Luồng Direct File Import (filesystem): nạp thẳng vào Postgres RAW không sinh YAML vào workspace bundle!
    if (sourceType === "filesystem") {
      const targetFilePath = uploadedFileName || fileGlob;
      if (!targetFilePath) {
        showToast("Please upload or specify a target file in Landing Zone", "error");
        return;
      }
      const targetDestTable = destTable.trim();
      if (!targetDestTable) {
        showToast("Please enter or select a Destination Table name", "error");
        return;
      }
      if (!/^[a-z_][a-z0-9_]{0,62}$/.test(targetDestTable)) {
        showToast(`Invalid Destination Table '${targetDestTable}': must start with a lowercase letter or underscore, and only contain a-z, 0-9, _ (max 63 chars).`, "error");
        return;
      }
      if (writeDisposition === "merge" && !primaryKey.trim()) {
        showToast("Primary Key is required when Write Disposition is 'merge'. Please specify a Primary Key column.", "error");
        return;
      }
      setSaveAndRunLoading(true);
      try {
        await apiRecordFileImportLog({
          filename: targetFilePath.split("/").pop() || targetFilePath,
          file_path: targetFilePath,
          format: fileFormat.toUpperCase(),
          dest_table: targetDestTable,
          write_disposition: writeDisposition,
          primary_key: primaryKey,
          columns_map: Object.keys(columnsMap).length > 0 ? columnsMap : undefined,
          entity_code: entityCode.trim() || undefined,
          entity_column: entityColumn.trim() || undefined,
          status: "configured",
        });

        showToast(
          `Saved configuration for '${targetFilePath}' -> raw.${targetDestTable}. Click Test Mock or Live Run to execute.`,
          "success"
        );
        onSuccess();
        onClose();
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : String(err), "error");
      } finally {
        setSaveAndRunLoading(false);
      }
      return;
    }

    // Luồng Database Source: Declarative Plan & Apply bình thường
    if (!name.trim()) {
      showToast("Please enter a Source identifier", "error");
      return;
    }

    const spec = buildSpecPayload();
    setSaveAndRunLoading(true);
    try {
      // 1. Create Plan
      const planRes = await apiCreateSourcePlan({
        name: name.trim(),
        spec,
      });
      if (planRes.errors && planRes.errors.length > 0) {
        showToast(`Configuration error: ${planRes.errors.join("; ")}`, "error");
        return;
      }
      if (!planRes.plan_id) {
        showToast("Failed to create plan: No plan_id returned", "error");
        return;
      }

      // 2. Apply Plan
      const applyRes = await apiApply(planRes.plan_id, false);
      if (applyRes.status !== "applied") {
        showToast(`Apply failed: ${JSON.stringify(applyRes)}`, "error");
        return;
      }

      // 3. Trigger Adhoc Ingest Run
      const runRes = await apiRunSource(name.trim(), { test: false, with_dbt: runDownstreamDbt });
      showToast(`Source '${name}' saved and ingestion triggered!`, "success");
      
      onSuccess({
        dag_id: runRes.dag_id,
        dag_run_id: runRes.dag_run_id,
        taskId: runRes.task_id,
        sourceName: name.trim(),
        destTable: destTable.trim() || name.trim(),
        isTestRun: false,
      });
      onClose();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSaveAndRunLoading(false);
    }
  };

  const handleApplyPlan = async (force = false) => {
    if (!planResult?.plan_id) return;
    setApplying(true);
    try {
      const res = await apiApply(planResult.plan_id, force);
      if (res.status === "applied") {
        if (sourceType === "filesystem") {
          await apiRecordFileImportLog({
            filename: uploadedFileName || fileGlob,
            file_path: fileGlob,
            format: fileFormat.toUpperCase(),
            source_name: name.trim(),
            dest_table: destTable.trim() || name.trim(),
            write_disposition: writeDisposition,
            primary_key: primaryKey,
            columns_map: Object.keys(columnsMap).length > 0 ? columnsMap : undefined,
            entity_code: entityCode.trim() || undefined,
            entity_column: entityColumn.trim() || undefined,
            status: "pending",
          }).catch(() => {});
        }
        showToast(`Source '${name}' successfully applied to workspace!`, "success");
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
      title={
        step === "form"
          ? sourceType === "filesystem"
            ? initialData
              ? `Edit File Ingestion: ${initialData.name}`
              : "Import File into Data Warehouse"
            : initialData
            ? initialData.isClone
              ? `Clone Database Source: ${initialData.name}`
              : `Edit Database Source: ${initialData.name}`
            : "Add Database Ingestion Source"
          : "Workspace Plan Diff Review"
      }
      size="xl"
    >
      {/* STEP 1: CONFIGURATION FORM */}
      {step === "form" && (
        <form onSubmit={handleCreatePlan} className="space-y-5">
          {/* General Properties */}
          <div>
            <FormField label="Source Identifier (unique)" required>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. erp_sales_orders, crm_customers, sales_csv"
                disabled={Boolean(initialData?.name && !initialData?.isClone)}
                required
              />
            </FormField>
          </div>

          {/* 1. SOURCE CONFIGURATION */}
          <div className="space-y-4 rounded-xl border border-border bg-surface-subtle p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
              <span className="flex size-5 items-center justify-center rounded-full bg-primary/10 text-primary text-2xs">1</span>
              <span>Source Configuration</span>
            </div>

            {/* DYNAMIC FIELDS: DATABASE */}
            {sourceType === "database" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField label="Connection Name (Registry)" required>
                    {registryConnections.length > 0 ? (
                      <select
                        value={connection}
                        onChange={(e) => setConnection(e.target.value)}
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs font-mono text-text-primary focus:border-primary focus:outline-none"
                        required
                      >
                        <option value="">-- Select Connection --</option>
                        {registryConnections.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        value={connection}
                        onChange={(e) => setConnection(e.target.value)}
                        placeholder="Create a Database Connection first (e.g. erp_postgres)"
                        required
                      />
                    )}
                  </FormField>

                  <FormField label="Source Table Name" required>
                    <Input
                      value={table}
                      onChange={(e) => setTable(e.target.value)}
                      placeholder="e.g. sales_orders, users, customers"
                      required
                    />
                  </FormField>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField label="Source Schema (optional)">
                    <Input
                      value={sourceSchema}
                      onChange={(e) => setSourceSchema(e.target.value)}
                      placeholder="e.g. dbo, public, sales (optional)"
                    />
                  </FormField>

                  <FormField label="Incremental Column (optional)">
                    <Input
                      value={incrementalKey}
                      onChange={(e) => setIncrementalKey(e.target.value)}
                      placeholder="e.g. updated_at, order_date, occurred_at"
                    />
                  </FormField>
                </div>
              </div>
            )}

            {/* DYNAMIC FIELDS: FILESYSTEM (DRAG & DROP DROPZONE) */}
            {sourceType === "filesystem" && (
              <div className="space-y-4">
                {/* Drag & Drop Area */}
                <label
                  htmlFor="source-filesystem-input"
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`flex flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition-all ${
                    isDragOver
                      ? "border-primary bg-primary/10 scale-press"
                      : uploadedFileName
                      ? "border-emerald-500/50 bg-emerald-500/5"
                      : "border-border bg-surface hover:border-primary/50 hover:bg-surface-hover"
                  }`}
                >
                  <input
                    id="source-filesystem-input"
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.parquet,.jsonl,.ndjson"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        handleFileProcess(e.target.files[0]);
                      }
                    }}
                  />

                  {isUploadingInspect ? (
                    <div className="flex flex-col items-center gap-2">
                      <Loader2 className="size-8 animate-spin text-primary" />
                      <span className="text-xs font-medium text-text-primary">
                        Reading headers and saving to Landing Zone...
                      </span>
                    </div>
                  ) : uploadedFileName ? (
                    <div className="flex flex-col items-center gap-1.5">
                      <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="size-6" />
                        <span className="font-mono text-sm font-semibold text-text-primary">
                          {uploadedFileName}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-2xs text-text-secondary">
                        <span className="rounded bg-primary/10 px-2 py-0.5 font-semibold text-primary">
                          {fileFormat.toUpperCase()}
                        </span>
                        {uploadedFileSize && <span>· {uploadedFileSize}</span>}
                        <span>· Saved to Landing Zone</span>
                      </div>
                      <span className="mt-1 text-2xs text-text-muted underline">
                        Click or drop another file to replace
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1.5">
                      <UploadCloud className="size-8 text-primary/80" />
                      <div className="text-xs font-semibold text-text-primary">
                        Drag & drop CSV, Parquet, or JSONL files here
                      </div>
                      <p className="text-2xs text-text-secondary">
                        or <span className="text-primary underline">browse from your computer</span> (Auto-saved to Landing Zone & schema detected)
                      </p>
                    </div>
                  )}
                </label>

                {/* Existing landing files picker */}
                {landingFilesList.length > 0 && !uploadedFileName && (
                  <div className="flex items-center justify-between rounded-lg border border-border bg-surface px-3 py-2 text-xs">
                    <span className="text-text-secondary">Or select an existing file from Landing Zone:</span>
                    <select
                      onChange={(e) => {
                        const found = landingFilesList.find((f) => f.path === e.target.value);
                        if (found) handleSelectLandingFile(found);
                      }}
                      className="rounded border border-border bg-surface px-2 py-1 font-mono text-2xs text-text-primary focus:border-primary focus:outline-none"
                    >
                      <option value="">-- Select file --</option>
                      {landingFilesList.map((f) => (
                        <option key={f.path} value={f.path}>
                          {f.filename} ({f.format} · {f.size_formatted})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Format Radio buttons */}
                <div className="flex items-center justify-between pt-1">
                  <div className="flex items-center gap-4 text-xs font-medium text-text-primary">
                    <span className="text-text-secondary">Detected Format:</span>
                    {FILE_FORMATS.map((fmt) => (
                      <label key={fmt} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="fileFormat"
                          value={fmt}
                          checked={fileFormat === fmt}
                          onChange={() => setFileFormat(fmt)}
                          className="text-primary focus:ring-primary"
                        />
                        <span>{fmt.toUpperCase()}</span>
                      </label>
                    ))}
                  </div>

                  <div className="text-2xs font-mono text-text-secondary">
                    Landing: <span className="text-text-primary">{fileGlob || "auto"}</span>
                  </div>
                </div>

                {isExcelGlob && (
                  <div className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-light p-3 text-xs text-text-secondary">
                    <FileSpreadsheet className="size-4 shrink-0 text-warning mt-0.5" />
                    <span>
                      <strong>Excel (.xlsx) is not supported for Filesystem sources:</strong> Convert to CSV/Parquet before uploading.
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. DESTINATION CONFIGURATION */}
          <div className="space-y-4 rounded-xl border border-border bg-surface-subtle p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
              <span className="flex size-5 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-2xs">2</span>
              <span>Destination Configuration (PostgreSQL DWH)</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Destination Schema">
                <div className="flex h-10 items-center rounded-lg border border-border bg-surface px-3 text-xs font-mono text-text-primary">
                  <span className="font-semibold text-primary">raw</span>
                  <span className="ml-2 text-2xs text-text-secondary">(PostgreSQL Ingestion Schema)</span>
                </div>
              </FormField>

              <FormField label="Destination Table" required>
                <SelectWithCustom
                  value={destTable}
                  onChange={setDestTable}
                  options={destTableOptions}
                  placeholder="-- Select Existing RAW Table or Type New --"
                  customPlaceholder="e.g. sales_orders, users (default: source name)"
                  customLabel="Custom Table Name…"
                  required
                />
              </FormField>
            </div>

            {/* Real-time Shared Destination Warning Banner */}
            {conflictingSources.length > 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-1.5 animate-in fade-in duration-200">
                <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>Shared Destination Notice</span>
                </div>
                <p className="text-2xs">
                  Table <code className="font-mono font-bold">raw.{destTable.trim() || table.trim()}</code> is shared across {conflictingSources.length} other source(s):
                </p>
                <ul className="list-disc list-inside text-2xs space-y-0.5 pl-1 font-mono">
                  {conflictingSources.map((s) => (
                    <li key={s.name}>
                      <span className="font-semibold">{s.name}</span>
                      {s.spec?.entity_code ? (
                        <span className="text-text-secondary"> (Entity Code: <strong className="text-amber-700 dark:text-amber-300">{s.spec.entity_code}</strong>)</span>
                      ) : (
                        <span className="text-text-disabled"> (No Entity Code)</span>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="text-2xs text-amber-800/90 dark:text-amber-300/90 italic pt-0.5">
                  Recommended to specify an <strong>Entity Code</strong> below to differentiate data between branches/sources.
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Write Disposition">
                <select
                  value={writeDisposition}
                  onChange={(e) => setWriteDisposition(e.target.value as "merge" | "append" | "replace")}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs font-mono text-text-primary focus:border-primary focus:outline-none"
                >
                  <option value="merge">merge (Upsert / Deduplicate by PK)</option>
                  <option value="append">append (Append Only)</option>
                  <option value="replace">replace (Truncate & Replace)</option>
                </select>
              </FormField>

              <FormField
                label={
                  <div className="flex items-center justify-between">
                    <span>
                      Primary Key{writeDisposition === "merge" && <span className="ml-1 text-danger">*</span>}
                    </span>
                    {isExistingRawTable && rawTableColumns.length > 0 && (
                      <span className="text-2xs text-emerald-600 dark:text-emerald-400 font-normal">
                        ● {rawTableColumns.length} columns in raw.{destTable.trim()}
                      </span>
                    )}
                  </div>
                }
              >
                {!destTable.trim() ? (
                  <Input
                    disabled
                    value=""
                    placeholder="-- Select Destination Table first --"
                    className="bg-surface-subtle opacity-60 cursor-not-allowed"
                  />
                ) : isExistingRawTable && rawTableColumns.length > 0 ? (
                  <SelectWithCustom
                    value={primaryKey}
                    onChange={setPrimaryKey}
                    options={existingTableColumnOptions}
                    placeholder="-- Select Primary Key Column --"
                    customPlaceholder="e.g. id or id, store_id"
                    customLabel="Custom Column…"
                  />
                ) : (
                  <Input
                    value={primaryKey}
                    onChange={(e) => setPrimaryKey(e.target.value)}
                    placeholder="e.g. id or id, store_id"
                  />
                )}
              </FormField>
            </div>
          </div>

          {/* 3. COLUMN MAPPING TABLE (FILESYSTEM) */}
          {sourceType === "filesystem" && (
            <div className="space-y-3 rounded-xl border border-border bg-surface-subtle p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
                <span className="flex size-5 items-center justify-center rounded-full bg-accent-purple/10 text-accent-purple text-2xs">3</span>
                <span>Column Mapping</span>
              </div>

              <ColumnMappingTable
                sourceColumns={sourceColumns}
                destColumns={rawTableColumns.map((c) => c.name)}
                mapping={columnsMap}
                onChange={setColumnsMap}
              />
            </div>
          )}

          {/* 4. ENTITY TAGGING */}
          <div className="space-y-3 rounded-xl border border-border bg-surface-subtle p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
              <span className="flex size-5 items-center justify-center rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 text-2xs">
                {sourceType === "filesystem" ? "4" : "3"}
              </span>
              <span>Entity Tagging (Optional)</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                label={
                  <div className="flex items-center justify-between">
                    <span>Entity Code</span>
                    <span className="text-2xs text-text-secondary font-normal">Tag value</span>
                  </div>
                }
              >
                <Input
                  value={entityCode}
                  onChange={(e) => setEntityCode(e.target.value)}
                  placeholder="e.g. HN, HCM, STORE_01"
                  className="font-mono text-xs"
                />
              </FormField>

              <FormField
                label={
                  <div className="flex items-center justify-between">
                    <span>Entity Column</span>
                    <span className="text-2xs text-text-secondary font-normal">Target column</span>
                  </div>
                }
              >
                <Input
                  value={entityColumn}
                  onChange={(e) => setEntityColumn(e.target.value)}
                  placeholder="_entity_code (or branch_id, legal_entity)"
                  className="font-mono text-xs"
                />
              </FormField>
            </div>

            <p className="text-2xs text-text-secondary">
              When <strong>Entity Code</strong> is provided, dlt will automatically inject the <code className="font-mono font-semibold text-text-primary">{entityColumn.trim() || "_entity_code"}</code> column into every row and append it to the Primary Key.
            </p>
          </div>

          {/* 5. DOWNSTREAM DBT TRANSFORMATIONS & IMMEDIATE RUN TOGGLE */}
          <div className="space-y-3 rounded-xl border border-border bg-surface-subtle p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
                <span className="flex size-5 items-center justify-center rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-2xs">
                  {sourceType === "filesystem" ? "5" : "4"}
                </span>
                <Layers className="size-4 text-blue-500" />
                <span>Downstream dbt Transformations</span>
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-text-primary">
                <input
                  type="checkbox"
                  checked={runDownstreamDbt}
                  onChange={(e) => setRunDownstreamDbt(e.target.checked)}
                  className="rounded text-primary focus:ring-primary size-4"
                />
                <span>Run downstream models automatically</span>
              </label>
            </div>

            {/* Downstream preview tree */}
            <div className="rounded-lg border border-border bg-surface p-3 space-y-2">
              <div className="flex items-center justify-between text-2xs text-text-secondary">
                <span>Target Table: <code className="font-mono font-bold text-text-primary">raw.{destTable || table || name || "table"}</code></span>
                <span>Selector: <code className="font-mono text-text-primary">source:raw.{destTable || table || name || "table"}+</code></span>
              </div>

              {downstreamDbtTree.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <div className="flex items-center gap-1 rounded border border-border bg-surface-hover px-2 py-1 font-mono text-2xs font-semibold text-text-primary">
                    <Database className="size-3 text-primary" />
                    <span>raw.{destTable || table || name}</span>
                  </div>
                  <ArrowRight className="size-3 text-text-secondary opacity-60" />
                  {downstreamDbtTree.map((m: string, idx: number) => {
                    const badge = getModelLayer(m);
                    return (
                      <div key={m} className="flex items-center gap-1.5">
                        <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-2xs font-medium ${badge.bg} ${badge.text} ${badge.border}`}>
                          <span>{m}</span>
                        </span>
                        {idx < downstreamDbtTree.length - 1 && (
                          <ArrowRight className="size-3 text-text-secondary opacity-60" />
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-2xs text-text-muted italic">
                  No downstream dbt models currently depend on this table in the manifest.
                </div>
              )}
            </div>
          </div>

          {/* Preflight Test Section (Database) */}
          {sourceType === "database" && (
            <div className="rounded-xl border border-border bg-surface-subtle p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-semibold text-text-primary">Preflight Configuration Test</h4>
                  <p className="text-2xs text-text-secondary">
                    Validate database connection, table existence, schema columns & PK before applying.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handlePreflightTest}
                  disabled={preflightLoading || preflightStatus === "running" || planning}
                  className="text-xs"
                >
                  {preflightLoading || preflightStatus === "running" ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin text-info" />
                  ) : (
                    <Play className="mr-1.5 size-3 fill-current text-success" />
                  )}
                  {preflightLoading || preflightStatus === "running" ? "Testing..." : "Test Source"}
                </Button>
              </div>

              {preflightStatus !== "idle" && (
                <div className="space-y-2">
                  {preflightStatus === "running" && (
                    <div className="flex items-center gap-2.5 rounded-lg border border-info/30 bg-info/5 p-3 text-xs text-info">
                      <Loader2 className="size-4 animate-spin shrink-0" />
                      <span className="font-medium">Testing connection & schema validity...</span>
                    </div>
                  )}

                  {preflightStatus === "success" && (
                    <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                      <div className="flex items-center gap-2.5">
                        <CheckCircle2 className="size-4.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <div>
                          <span className="font-semibold">Preflight Check Passed</span>
                          <p className="text-2xs text-emerald-600/80 dark:text-emerald-400/80 mt-0.5">
                            Connection established & table <code className="font-mono font-bold">{table}</code> validated.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {preflightStatus === "failed" && (
                    <div className="flex items-center justify-between rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                      <div className="flex items-center gap-2.5">
                        <XCircle className="size-4.5 text-rose-600 dark:text-rose-400 shrink-0" />
                        <div>
                          <span className="font-semibold">Preflight Check Failed</span>
                          <p className="text-2xs text-rose-600/80 dark:text-rose-400/80 mt-0.5">
                            Unable to connect or table/columns not found.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Form Actions - Sticky Footer */}
          <div className="sticky -bottom-5 -mx-6 -mb-5 bg-surface/95 backdrop-blur-sm border-t border-border px-6 py-4 flex items-center justify-between z-10 rounded-b-xl">
            <Button variant="ghost" onClick={onClose} disabled={planning || saveAndRunLoading}>
              Cancel
            </Button>

            <div className="flex items-center gap-3">
              {sourceType === "database" && (
                <Button
                  variant="secondary"
                  type="submit"
                  disabled={planning || saveAndRunLoading}
                  className="gap-1.5 shadow-sm"
                >
                  <span>{planning ? "Computing Plan..." : "Preview Changes (Plan)"}</span>
                  <ArrowLeft className="size-3.5 rotate-180" />
                </Button>
              )}

              <Button
                variant="primary"
                type="button"
                onClick={handleSaveAndRun}
                disabled={planning || saveAndRunLoading}
                className="gap-1.5 shadow-sm bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {saveAndRunLoading ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Play className="size-3.5 fill-current" />
                )}
                <span>
                  {saveAndRunLoading
                    ? (sourceType === "filesystem" ? "Saving Config..." : "Saving & Triggering...")
                    : (sourceType === "filesystem" ? "Save Configuration" : "Save & Run Ingestion")}
                </span>
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* STEP 2: PLAN REVIEW & APPLY */}
      {step === "review" && planResult && (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-surface-subtle p-4">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <div className="text-xs font-mono font-semibold text-text-primary">
                  PLAN ID: <span className="text-primary">{planResult.plan_id}</span>
                </div>
                <p className="text-2xs text-text-secondary">
                  The following changes will be synchronized into Workspace Bundle & Airflow DAGs:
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

          {/* Diff Table */}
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
                {[...planResult.details]
                  .sort((a, b) => {
                    const priority: Record<string, number> = { INSERT: 1, UPDATE: 2, DELETE: 3, ORPHAN: 4, "NO-CHANGE": 5 };
                    const actA = String(a.action || "").toUpperCase();
                    const actB = String(b.action || "").toUpperCase();
                    return (priority[actA] || 99) - (priority[actB] || 99);
                  })
                  .map((item) => {
                    const act = String(item.action || "").toUpperCase();
                    const isChanged = act === "INSERT" || act === "UPDATE" || act === "DELETE" || act === "ORPHAN";

                    return (
                      <tr key={item.key || `${item.kind}:${item.name}`} className={`hover:bg-surface-hover ${isChanged ? "bg-primary/5 font-medium" : ""}`}>
                        <td className="px-4 py-2.5 font-mono font-medium text-text-primary">
                          {item.name}
                        </td>
                        <td className="px-4 py-2.5 text-text-secondary font-mono text-2xs">
                          {item.kind}
                        </td>
                        <td className="px-4 py-2.5">
                          {act === "INSERT" && (
                            <StatusBadge status="success" label="INSERT" />
                          )}
                          {act === "UPDATE" && (
                            <StatusBadge status="warning" label="UPDATE" />
                          )}
                          {(act === "DELETE" || act === "ORPHAN") && (
                            <StatusBadge status="danger" label={act === "ORPHAN" ? "DELETE (ORPHAN)" : "DELETE"} />
                          )}
                          {(act === "NO-CHANGE" || !act) && (
                            <span className="text-text-disabled text-2xs italic">unchanged</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>

          {/* Locked Reason Warning & Force Apply */}
          {lockedReason && (
            <div className="flex items-center justify-between rounded-lg border border-warning bg-warning-light p-3 text-xs text-warning">
              <span>{lockedReason}</span>
              <Button
                variant="danger"
                size="sm"
                onClick={() => handleApplyPlan(true)}
                disabled={applying}
                className="text-2xs"
              >
                Force Apply
              </Button>
            </div>
          )}

          {/* Action Buttons - Sticky Footer */}
          <div className="sticky -bottom-5 -mx-6 -mb-5 bg-surface/95 backdrop-blur-sm border-t border-border px-6 py-4 flex items-center justify-between z-10 rounded-b-xl">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setStep("form")}
              disabled={applying}
              className="gap-1.5"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to Form</span>
            </Button>
            <div className="flex items-center gap-3">
              <Button variant="ghost" onClick={onClose} disabled={applying}>
                Close
              </Button>
              <Button
                variant="primary"
                onClick={() => handleApplyPlan(false)}
                disabled={applying}
                className="gap-1.5 shadow-sm"
              >
                <CheckCircle2 className="size-3.5" />
                <span>{applying ? "Applying..." : "Confirm & Apply"}</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
