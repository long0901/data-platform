"use client";

import { useEffect, useMemo, useState } from "react";
import dagre from "@dagrejs/dagre";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertTriangle,
  Maximize2,
  Minimize2,
  Loader2,
  CheckCircle2,
  XCircle,
  Clock,
  Play,
  ShieldCheck,
  User,
  Shield,
  Layers,
  Table2,
} from "lucide-react";
import { useTheme } from "@/lib/context/ThemeContext";

export type NodeRunStatus = "running" | "success" | "failed" | "queued";

export type LineageNode = {
  id: string;
  layer: string;
  resource_type?: string;
  source_type?: string;
  label?: string;
  subtitle?: string;
  missing?: boolean;
};
export type LineageEdge = { source: string; target: string };
export type LineageData = {
  nodes: LineageNode[];
  edges: LineageEdge[];
  origin?: "manifest" | "manifest+ingestion" | "none";
  hint?: string;
};

export interface LineageGraphProps {
  data: LineageData;
  direction?: "LR" | "TB";
  animatedEdges?: boolean;
  selectedNodeId?: string | null;
  onSelectNode?: (id: string) => void;
  height?: number | string;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  nodeStatuses?: Record<string, NodeRunStatus>;
  activeRunTitle?: string;
  onOpenLogs?: () => void;
  onRunBuild?: () => void;
  runBuildLabel?: string;
  onRunTest?: () => void;
  runningAction?: string | null;
}

const FULL_GRAPH_MAX_NODES = 75;
const NODE_WIDTH = 208;
const NODE_HEIGHT = 64;

const LAYER_STYLE: Record<string, { border: string; text: string; bg?: string }> = {
  ingestion: { border: "border-border", text: "text-text-secondary" },
  seed: { border: "border-border", text: "text-text-secondary" },
  raw: { border: "border-border", text: "text-text-secondary" },
  staging: { border: "border-primary", text: "text-primary" },
  dwh: { border: "border-success", text: "text-success" },
  mart: { border: "border-primary", text: "text-primary" },
  unknown: { border: "border-danger border-dashed", text: "text-danger" },
};

type FlowNodeData = {
  label: string;
  subtitle?: string;
  layer: string;
  resource_type?: string;
  source_type?: string;
  missing?: boolean;
  isFocused?: boolean;
  isDimmed?: boolean;
  runStatus?: NodeRunStatus;
  direction?: "LR" | "TB";
};

function getNodeIcon(resource_type?: string) {
  switch (resource_type) {
    case "user":
      return <User className="size-3.5 shrink-0 text-primary" aria-hidden="true" />;
    case "system_role":
      return <Shield className="size-3.5 shrink-0 text-text-secondary" aria-hidden="true" />;
    case "schema":
      return <Layers className="size-3.5 shrink-0 text-success" aria-hidden="true" />;
    case "entity_scope":
    case "bypass":
      return <ShieldCheck className="size-3.5 shrink-0 text-warning" aria-hidden="true" />;
    case "all_tables":
      return <Table2 className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
    case "protected_table":
    case "table":
      return <Table2 className="size-3.5 shrink-0 text-primary" aria-hidden="true" />;
    default:
      return null;
  }
}

function CustomLineageNode({ data }: NodeProps<Node<FlowNodeData>>) {
  const { label, subtitle, layer, missing, isFocused, isDimmed, resource_type, source_type, runStatus, direction } = data;
  const isTB = direction === "TB";
  const style = LAYER_STYLE[layer] || LAYER_STYLE.staging;

  const displayLayer =
    layer === "ingestion"
      ? resource_type === "file_source"
        ? `FILE (${source_type || "landing"})`
        : `DB (${source_type || "source"})`
      : layer;

  const nodeIcon = getNodeIcon(resource_type);

  // Status-specific borders and glow rings
  let statusBorder = style.border;
  if (runStatus === "running") {
    statusBorder = "border-warning ring-2 ring-warning/60 shadow-md";
  } else if (runStatus === "success") {
    statusBorder = "border-success ring-1 ring-success/40 shadow-xs";
  } else if (runStatus === "failed") {
    statusBorder = "border-danger ring-2 ring-danger/60 shadow-md";
  } else if (runStatus === "queued") {
    statusBorder = "border-warning/70 border-dashed";
  }

  // 1. USER / ROLE NODE: Person Bust Silhouette Shape (Đầu tròn + Thân vai cong)
  if (resource_type === "user" || resource_type === "system_role") {
    return (
      <div
        className={`group relative box-border flex flex-col items-center cursor-pointer transition-all duration-200 ${
          isFocused ? "scale-105" : isDimmed ? "opacity-30 grayscale" : "hover:scale-102"
        }`}
      >
        <Handle
          type="target"
          position={isTB ? Position.Top : Position.Left}
          className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none !-top-1"
        />
        {/* Head / Avatar Circle */}
        <div className="size-9 rounded-full border-2 border-primary bg-surface shadow-xs flex items-center justify-center -mb-2 z-10 text-primary">
          {resource_type === "user" ? <User className="size-4.5" /> : <Shield className="size-4.5 text-text-secondary" />}
        </div>
        {/* Body / Shoulder Bust */}
        <div className={`w-48 rounded-2xl border-2 border-primary/60 bg-surface pt-3.5 pb-2 px-3 text-center shadow-xs ${statusBorder}`}>
          <div className="truncate font-mono text-xs font-semibold text-text-primary" title={label}>
            {label}
          </div>
          <div className="mt-0.5 truncate text-2xs font-semibold uppercase tracking-wider text-text-secondary">
            {subtitle || (resource_type === "user" ? "CUSTOM USER" : "SYSTEM ROLE")}
          </div>
        </div>
        <Handle
          type="source"
          position={isTB ? Position.Bottom : Position.Right}
          className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none !-bottom-1"
        />
      </div>
    );
  }

  // 2. SCHEMA LAYER NODE: Stack Folder / Multi-Layer Card
  if (resource_type === "schema") {
    return (
      <div
        className={`group relative box-border w-52 rounded-xl border-2 border-emerald-500/60 bg-surface overflow-hidden shadow-xs cursor-pointer transition-all duration-200 ${statusBorder} ${
          isFocused ? "ring-2 ring-emerald-500 ring-offset-2 ring-offset-bg shadow-md" : isDimmed ? "opacity-30 grayscale" : "hover:border-emerald-500 hover:shadow"
        }`}
      >
        <Handle
          type="target"
          position={isTB ? Position.Top : Position.Left}
          className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none"
        />
        {/* Top Tab / Header */}
        <div className="bg-emerald-500/10 border-b border-emerald-500/20 px-3 py-1 flex items-center justify-between">
          <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
            <Layers className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="truncate font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase" title={label}>
              {label}
            </span>
          </div>
          <span className="text-3xs uppercase tracking-wider font-semibold text-emerald-600/80 bg-emerald-500/10 px-1 rounded">
            SCHEMA
          </span>
        </div>
        {/* Bottom Body / Permissions list */}
        <div className="px-3 py-1.5 flex items-center justify-between overflow-hidden">
          <span className="truncate font-mono text-2xs text-text-secondary font-medium" title={subtitle || "USAGE"}>
            {subtitle || "USAGE"}
          </span>
        </div>
        <Handle
          type="source"
          position={isTB ? Position.Bottom : Position.Right}
          className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none"
        />
      </div>
    );
  }

  // 3. ROW-LEVEL SECURITY SCOPE NODE: Dashed Border Card with Warning/Amber Accent
  if (resource_type === "entity_scope" || resource_type === "bypass") {
    return (
      <div
        className={`group relative box-border w-48 rounded-xl border-2 border-dashed border-warning bg-surface px-3 py-2 text-center shadow-2xs cursor-pointer transition-all duration-200 ${statusBorder} ${
          isFocused ? "ring-2 ring-warning ring-offset-2 ring-offset-bg shadow-md scale-102" : isDimmed ? "opacity-30 grayscale" : "hover:border-warning hover:shadow"
        }`}
      >
        <Handle
          type="target"
          position={isTB ? Position.Top : Position.Left}
          className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none"
        />
        <div className="flex items-center justify-center gap-1.5 text-warning">
          <Table2 className="size-3.5 shrink-0" />
          <span className="truncate font-mono text-xs font-bold text-text-primary" title={label}>
            {label}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-center">
          <span className="rounded bg-warning/15 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider text-warning">
            {subtitle || "RLS SCOPE"}
          </span>
        </div>
        <Handle
          type="source"
          position={isTB ? Position.Bottom : Position.Right}
          className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none"
        />
      </div>
    );
  }

  // 4. ALL TABLES NODE: Unrestricted Full-Schema Access
  if (resource_type === "all_tables") {
    return (
      <div
        className={`group relative box-border w-48 rounded-xl border-2 border-dashed border-emerald-500/60 bg-surface px-3 py-2 text-center shadow-2xs cursor-pointer transition-all duration-200 ${statusBorder} ${
          isFocused ? "ring-2 ring-emerald-500 ring-offset-2 ring-offset-bg shadow-md" : isDimmed ? "opacity-30 grayscale" : "hover:border-emerald-500 hover:shadow"
        }`}
      >
        <Handle
          type="target"
          position={isTB ? Position.Top : Position.Left}
          className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none"
        />
        <div className="flex items-center justify-center gap-1.5 text-emerald-600 dark:text-emerald-400">
          <Table2 className="size-3.5 shrink-0" />
          <span className="truncate font-mono text-xs font-bold text-text-primary" title={label}>
            {label}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-center">
          <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            {subtitle || "UNRESTRICTED"}
          </span>
        </div>
        <Handle
          type="source"
          position={isTB ? Position.Bottom : Position.Right}
          className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none"
        />
      </div>
    );
  }

  // 4. TABLE NODE: Mini Data Table Structure (Table Header + Rows)
  if (resource_type === "protected_table" || resource_type === "table") {
    return (
      <div
        className={`group relative box-border w-52 rounded-lg border-2 border-primary/50 bg-surface overflow-hidden shadow-xs cursor-pointer transition-all duration-200 ${statusBorder} ${
          isFocused ? "ring-2 ring-primary ring-offset-2 ring-offset-bg shadow-md" : isDimmed ? "opacity-30 grayscale" : "hover:border-primary hover:shadow"
        }`}
      >
        <Handle
          type="target"
          position={isTB ? Position.Top : Position.Left}
          className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none"
        />
        {/* Table Column Header */}
        <div className="bg-primary/10 border-b border-primary/20 px-2.5 py-1 flex items-center justify-between">
          <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
            <Table2 className="size-3.5 shrink-0 text-primary" />
            <span className="truncate font-mono text-xs font-semibold text-text-primary" title={label}>
              {label}
            </span>
          </div>
        </div>
        {/* Table Body / Meta */}
        <div className="px-2.5 py-1.5 flex items-center justify-between text-2xs text-text-secondary font-mono">
          <span className="truncate text-2xs uppercase tracking-wider font-medium text-text-secondary">
            {subtitle || "MART TABLE"}
          </span>
          <span className="rounded bg-primary/10 px-1 text-3xs font-semibold text-primary">
            TABLE
          </span>
        </div>
        <Handle
          type="source"
          position={isTB ? Position.Bottom : Position.Right}
          className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none"
        />
      </div>
    );
  }

  // 5. DEFAULT DBT / PIPELINE NODE
  return (
    <div
      className={`group relative box-border flex h-16 w-52 flex-col justify-center rounded-lg border bg-surface px-3 py-2 text-left shadow-sm transition-all duration-200 cursor-pointer ${
        statusBorder
      } ${
        isFocused
          ? "ring-2 ring-primary ring-offset-2 ring-offset-bg shadow-md"
          : isDimmed
          ? "opacity-30 grayscale hover:opacity-80 hover:grayscale-0"
          : "hover:border-primary/60 hover:shadow"
      }`}
    >
      <Handle
        type="target"
        position={isTB ? Position.Top : Position.Left}
        className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none"
      />
      <div className="flex items-center justify-between gap-1.5 overflow-hidden">
        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
          {nodeIcon}
          <span
            className={`truncate font-mono text-xs font-semibold ${
              missing ? "text-danger" : "text-text-primary"
            }`}
            title={label}
          >
            {label}
          </span>
        </div>

        {/* Live Status Indicators (Icon-only without extra text) */}
        {runStatus === "running" && (
          <span title="Running" className="shrink-0 flex items-center">
            <Loader2 className="size-4 animate-spin text-warning" />
          </span>
        )}
        {runStatus === "success" && (
          <span title="Completed" className="shrink-0 flex items-center">
            <CheckCircle2 className="size-4 text-success" />
          </span>
        )}
        {runStatus === "failed" && (
          <span title="Failed" className="shrink-0 flex items-center">
            <XCircle className="size-4 text-danger" />
          </span>
        )}
        {runStatus === "queued" && (
          <span title="Queued" className="shrink-0 flex items-center">
            <Clock className="size-4 text-warning" />
          </span>
        )}
        {!runStatus && missing && (
          <span title="Dangling reference — model definition not found">
            <AlertTriangle className="size-3.5 shrink-0 text-danger" />
          </span>
        )}
      </div>

      <div className="mt-1 flex items-center justify-between overflow-hidden">
        <span
          className={`truncate text-2xs font-semibold uppercase tracking-wider ${
            subtitle ? "text-text-secondary" : style.text
          }`}
          title={subtitle || displayLayer}
        >
          {subtitle || displayLayer}
        </span>
        {missing && (
          <span className="shrink-0 rounded bg-danger/10 px-1 text-2xs font-medium text-danger">
            MISSING REF
          </span>
        )}
      </div>
      <Handle
        type="source"
        position={isTB ? Position.Bottom : Position.Right}
        className="!opacity-0 !w-0 !h-0 !border-0 !bg-transparent pointer-events-none"
      />
    </div>
  );
}

const nodeTypes = {
  custom: CustomLineageNode,
};

function InnerLineageGraph({
  data,
  direction = "LR",
  animatedEdges = false,
  selectedNodeId,
  onSelectNode,
  height,
  isExpanded,
  onToggleExpand,
  nodeStatuses,
  activeRunTitle,
  onOpenLogs,
  onRunBuild,
  runBuildLabel,
  onRunTest,
  runningAction,
}: LineageGraphProps) {
  const { fitView } = useReactFlow();
  const { theme } = useTheme();
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const effectiveSelectedId = selectedNodeId !== undefined ? selectedNodeId : internalSelectedId;

  const [selectedHops, setSelectedHops] = useState<number | "all">("all");
  const isLargeGraph = data.nodes.length > FULL_GRAPH_MAX_NODES;
  // Once a node is selected, the graph is always scoped to that node's
  // upstream/downstream neighborhood. "All" means the full connected lineage
  // of the selected node, never the entire workspace graph.
  const isFocusModeEnabled = Boolean(effectiveSelectedId);

  // Upstream / Downstream calculation for focus mode
  const { connectedNodeIds, connectedEdgeKeys, isFocusActive } = useMemo(() => {
    if (!isFocusModeEnabled || !effectiveSelectedId) {
      return {
        connectedNodeIds: new Set<string>(),
        connectedEdgeKeys: new Set<string>(),
        isFocusActive: false,
      };
    }

    const hops = typeof selectedHops === "number" ? selectedHops : Infinity;
    const upAdjacency = new Map<string, string[]>();
    const downAdjacency = new Map<string, string[]>();

    data.edges.forEach((e) => {
      if (!upAdjacency.has(e.target)) upAdjacency.set(e.target, []);
      upAdjacency.get(e.target)!.push(e.source);

      if (!downAdjacency.has(e.source)) downAdjacency.set(e.source, []);
      downAdjacency.get(e.source)!.push(e.target);
    });

    const activeNodes = new Set<string>([effectiveSelectedId]);

    // Traverse upstream
    let currentLevel = [effectiveSelectedId];
    for (let h = 0; h < hops; h++) {
      const nextLevel: string[] = [];
      for (const id of currentLevel) {
        const parents = upAdjacency.get(id) || [];
        parents.forEach((p) => {
          if (!activeNodes.has(p)) {
            activeNodes.add(p);
            nextLevel.push(p);
          }
        });
      }
      currentLevel = nextLevel;
      if (currentLevel.length === 0) break;
    }

    // Traverse downstream
    currentLevel = [effectiveSelectedId];
    for (let h = 0; h < hops; h++) {
      const nextLevel: string[] = [];
      for (const id of currentLevel) {
        const children = downAdjacency.get(id) || [];
        children.forEach((c) => {
          if (!activeNodes.has(c)) {
            activeNodes.add(c);
            nextLevel.push(c);
          }
        });
      }
      currentLevel = nextLevel;
      if (currentLevel.length === 0) break;
    }

    const activeEdges = new Set<string>();
    data.edges.forEach((e) => {
      if (activeNodes.has(e.source) && activeNodes.has(e.target)) {
        activeEdges.add(`${e.source}->${e.target}`);
      }
    });

    return {
      connectedNodeIds: activeNodes,
      connectedEdgeKeys: activeEdges,
      isFocusActive: true,
    };
  }, [data.edges, effectiveSelectedId, isFocusModeEnabled, selectedHops]);

  // Filter nodes & edges
  const { filteredNodes, filteredEdges } = useMemo(() => {
    const nodes = data.nodes.filter((n) => {
      if (isFocusActive && !connectedNodeIds.has(n.id)) return false;
      return true;
    });

    const visibleNodeIds = new Set(nodes.map((n) => n.id));
    const edges = data.edges.filter(
      (e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target)
    );

    return { filteredNodes: nodes, filteredEdges: edges };
  }, [data.nodes, data.edges, isFocusActive, connectedNodeIds]);

  // Compute Dagre LR Auto-Layout only when topology/visible scope changes.
  // Runtime status must decorate existing positions, not trigger a relayout.
  const layoutPositions = useMemo(() => {
    if (filteredNodes.length === 0) {
      return new Map<string, { x: number; y: number }>();
    }

    const g = new dagre.graphlib.Graph();
    const isTB = direction === "TB";
    g.setGraph({
      rankdir: direction,
      nodesep: isTB ? 36 : 48,
      ranksep: isTB ? 64 : 80,
      marginx: 32,
      marginy: 32,
    });
    g.setDefaultEdgeLabel(() => ({}));

    filteredNodes.forEach((n) => {
      let w = NODE_WIDTH;
      let h = NODE_HEIGHT;
      if (n.resource_type === "user" || n.resource_type === "system_role") {
        w = 192;
        h = 76;
      } else if (n.resource_type === "entity_scope" || n.resource_type === "bypass") {
        w = 192;
        h = 56;
      } else if (n.resource_type === "all_tables") {
        w = 192;
        h = 56;
      } else if (n.resource_type === "schema") {
        w = 208;
        h = 64;
      } else if (n.resource_type === "protected_table" || n.resource_type === "table") {
        w = 208;
        h = 64;
      }
      g.setNode(n.id, { width: w, height: h });
    });

    filteredEdges.forEach((e) => {
      g.setEdge(e.source, e.target);
    });

    dagre.layout(g);

    return new Map(filteredNodes.map((n) => {
      const nodeWithPos = g.node(n.id) || { x: 0, y: 0 };
      const nodeMeta = g.node(n.id) as { width?: number; height?: number } | undefined;
      const w = nodeMeta?.width || NODE_WIDTH;
      const h = nodeMeta?.height || NODE_HEIGHT;
      return [n.id, { x: nodeWithPos.x - w / 2, y: nodeWithPos.y - h / 2 }];
    }));
  }, [filteredNodes, filteredEdges, direction]);

  const flowNodes = useMemo(() => filteredNodes.map((n) => {
    const isFocused = n.id === effectiveSelectedId;
    const isDimmed = Boolean(effectiveSelectedId) && !isFocused && !connectedNodeIds.has(n.id);
    const shortId = n.id.includes(".") ? n.id.split(".").pop() || n.id : n.id;
    const runStatus = nodeStatuses?.[n.id] || nodeStatuses?.[shortId] || (n.label ? nodeStatuses?.[n.label] : undefined) || (n.label && n.label.includes(".") ? nodeStatuses?.[n.label.split(".").pop() || ""] : undefined);
    return {
      id: n.id,
      type: "custom",
      position: layoutPositions.get(n.id) || { x: 0, y: 0 },
      data: {
        label: n.label || (n.id.includes(".") ? n.id.split(".").pop() || n.id : n.id),
        subtitle: n.subtitle,
        layer: n.layer,
        resource_type: n.resource_type,
        source_type: n.source_type,
        missing: n.missing,
        isFocused,
        isDimmed,
        runStatus,
        direction,
      },
    };
  }), [filteredNodes, layoutPositions, effectiveSelectedId, connectedNodeIds, nodeStatuses, direction]);

  const flowEdges = useMemo((): Edge[] => filteredEdges.map((e) => {
      const sourceShort = e.source.includes(".") ? e.source.split(".").pop() || e.source : e.source;
      const isConnectedEdge =
        isFocusActive && connectedEdgeKeys.has(`${e.source}->${e.target}`);
      const isSourceRunning =
        nodeStatuses?.[e.source] === "running" || nodeStatuses?.[sourceShort] === "running";

      // Keep the canvas static by default. Animate if animatedEdges is true,
      // or if the edge is connected in focus mode or its source task is actively running.
      const shouldAnimate = animatedEdges || isConnectedEdge || Boolean(isSourceRunning);

      return {
        id: `${e.source}->${e.target}`,
        source: e.source,
        target: e.target,
        animated: shouldAnimate,
        style: {
          stroke: isSourceRunning
            ? "var(--color-warning)"
            : isFocusActive && !isConnectedEdge
            ? "var(--color-border)"
            : "var(--color-primary)",
          strokeWidth: isFocusActive && !isConnectedEdge ? 1.5 : 2,
          strokeDasharray: (animatedEdges || isConnectedEdge) ? "5 5" : undefined,
          opacity: isFocusActive && !isConnectedEdge ? 0.25 : 0.9,
        },
      };
  }), [filteredEdges, isFocusActive, connectedEdgeKeys, nodeStatuses, animatedEdges]);


  // Auto-fit whenever node layout changes, filtered nodes change, or selection changes
  useEffect(() => {
    if (flowNodes.length > 0) {
      const timer = setTimeout(() => {
        fitView({ duration: 350, padding: 0.15 });
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [flowNodes.length, fitView, filteredNodes.length, filteredEdges.length]);

  // Check if any node is currently running or queued
  const hasActiveRun = useMemo(() => {
    if (!nodeStatuses) return false;
    return Object.values(nodeStatuses).some(
      (st) => st === "running" || st === "queued"
    );
  }, [nodeStatuses]);

  return (
    <div
      className={`relative flex flex-col rounded-xl border border-border bg-surface shadow-xs transition-all duration-200 ${
        isExpanded ? "fixed inset-4 z-modal" : "w-full"
      }`}
      style={{ height: isExpanded ? "calc(100vh - 32px)" : height || 360 }}
    >
      {/* Top Header / Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface px-4 py-2 text-xs">
        {/* LEFT SECTION: Search + Manifest Origin Badge + Hops Selector */}
        <div className="flex items-center gap-2.5">
          {/* Search Node */}
          {/* Lineage Origin Badge */}
          <div className="flex items-center gap-1.5 rounded-full border border-border bg-bg px-2 py-0.5 text-2xs font-medium text-text-secondary">
            <span
              className={`size-1.5 rounded-full ${
                data.origin === "manifest" ? "bg-success" : "bg-warning"
              }`}
            />
            <span>{data.origin === "manifest" ? "dbt manifest" : "inferred lineage"}</span>
          </div>

          <span className="text-2xs text-text-secondary" title="Nodes and relationships in the current graph">
            {data.nodes.length} nodes · {data.edges.length} relationships
          </span>

          {/* Hops Selector (Adjacent to Search and Manifest Badge) */}
          {effectiveSelectedId && (
            <div className="flex items-center gap-1 rounded bg-bg px-1.5 py-0.5 border border-border/50">
              <span className="text-2xs text-text-secondary font-medium">Hops:</span>
              {[1, 2, 3].map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => {
                    setSelectedHops(h);
                  }}
                  className={`rounded px-1 text-2xs font-semibold ${
                    selectedHops === h && isFocusModeEnabled
                      ? "bg-primary text-white"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  ±{h}
                </button>
              ))}
              <button
                type="button"
                  onClick={() => {
                    setSelectedHops("all");
                  }}
                className={`rounded px-1 text-2xs font-semibold ${
                    selectedHops === "all"
                    ? "bg-primary text-white"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                All
              </button>
            </div>
          )}
        </div>

        {/* RIGHT SECTION: Run Tests + Build + Expand/Collapse */}
          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-1.5 text-2xs text-text-secondary lg:flex" aria-label="Lineage layer legend">
              <span className="rounded border border-border px-1.5 py-0.5">RAW</span>
              <span className="rounded border border-primary px-1.5 py-0.5 text-primary">STAGING</span>
              <span className="rounded border border-success px-1.5 py-0.5 text-success">DWH</span>
            </div>
            {onRunTest && (
            <button
              type="button"
              onClick={onRunTest}
              disabled={runningAction === "test"}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-bg transition-colors shadow-xs cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="size-3.5 text-text-secondary" />
              <span>Run Tests...</span>
            </button>
          )}

          {onRunBuild && (
            <button
              type="button"
              onClick={onRunBuild}
              disabled={runningAction === "build"}
              className="flex items-center gap-1.5 rounded-lg bg-primary hover:bg-primary-hover px-3 py-1 text-xs font-semibold text-white transition-colors shadow-xs cursor-pointer disabled:opacity-50"
            >
              <Play className="size-3.5 fill-current" />
              <span>{runBuildLabel || "Build Models..."}</span>
            </button>
          )}

          {/* Maximize / Minimize Button */}
          {onToggleExpand && (
            <button
              type="button"
              onClick={onToggleExpand}
              className="flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-text-secondary hover:text-primary hover:border-primary transition-colors cursor-pointer shadow-xs"
              title={isExpanded ? "Collapse Lineage Graph" : "Expand Lineage Graph"}
            >
              {isExpanded ? (
                <>
                  <Minimize2 className="size-3.5 text-primary" />
                  <span>Collapse</span>
                </>
              ) : (
                <>
                  <Maximize2 className="size-3.5 text-primary" />
                  <span>Expand</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Graph Canvas */}
      <div className="relative flex-1">
        {/* Floating Active Run Banner */}
        {hasActiveRun && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-full border border-warning/40 bg-surface/95 backdrop-blur-md px-4 py-1.5 shadow-lg shadow-warning/5 animate-in fade-in slide-in-from-top-2">
            <div className="flex items-center gap-2">
              <Loader2 className="size-3.5 animate-spin text-warning" />
              <span className="text-xs font-semibold text-text-primary">
                {activeRunTitle || "dbt execution in progress..."}
              </span>
            </div>
            {onOpenLogs && (
              <button
                type="button"
                onClick={onOpenLogs}
                className="flex items-center gap-1 rounded-full bg-primary/10 hover:bg-primary/20 text-primary px-2.5 py-0.5 text-2xs font-semibold transition-colors cursor-pointer"
              >
                <span>View Details</span>
              </button>
            )}
          </div>
        )}

        <ReactFlow
          colorMode={theme}
          nodes={flowNodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          onNodeClick={(_, node) => {
            onSelectNode?.(node.id);
            if (selectedNodeId === undefined) {
              setInternalSelectedId((prev) => (prev === node.id ? null : node.id));
            }
          }}
          fitView
          fitViewOptions={{ padding: 0.15, duration: 350 }}
          proOptions={{ hideAttribution: true }}
          nodesDraggable={false}
          nodesConnectable={false}
        >
          <Background />
          <Controls />
        </ReactFlow>
      </div>
    </div>
  );
}

export default function LineageGraph(props: LineageGraphProps) {
  return (
    <ReactFlowProvider>
      <InnerLineageGraph {...props} />
    </ReactFlowProvider>
  );
}
