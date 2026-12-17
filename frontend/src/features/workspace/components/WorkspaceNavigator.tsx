"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileCode,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Layers,
  LayoutDashboard,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Zap,
} from "lucide-react";
import { Drawer } from "@/shared/ui/Drawer";
import { useResizableSidebar } from "@/shared/lib/useResizableSidebar";
import { SidebarResizeHandle } from "@/components/layout/SidebarResizeHandle";
import { getVisibleWorkspaceGroups } from "../model/workspacePresentation";
import type { WorkspaceFileGroups } from "../model/workspaceFileGrouping";
import type { WorkspaceFileItem } from "../model/workspaceTypes";
import type { WorkspaceTab } from "../model/workspaceNavigation";

export interface WorkspaceNavigatorProps {
  groups: WorkspaceFileGroups;
  query: string;
  onQueryChange: (query: string) => void;
  selectedFilePath: string | null;
  activeTab: WorkspaceTab;
  expandedGroups: Record<string, boolean>;
  onToggleGroup: (groupKey: string) => void;
  onOpenOverview: () => void;
  onOpenFile: (file: WorkspaceFileItem) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  isMobileNavigatorOpen: boolean;
  onCloseMobileNavigator: () => void;
  activeApplyId?: string | null;
  onAddResource?: (groupKey?: string) => void;
  spotlightFilePath?: string | null;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

function getBaseName(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1];
}

function getFileIcon(ext: string, kind: string, isSelected: boolean) {
  const iconColor = isSelected ? "text-primary font-semibold" : "text-text-secondary";
  if (kind === "bi_dashboard" || kind === "metabase_dashboard") {
    return <LayoutDashboard size={14} className={`shrink-0 ${iconColor}`} aria-hidden="true" />;
  }
  if (ext === "sql" || kind === "dbt_model") {
    return <FileCode size={14} className={`shrink-0 ${iconColor}`} aria-hidden="true" />;
  }
  if (ext === "csv" || kind === "dbt_seed") {
    return <FileSpreadsheet size={14} className={`shrink-0 ${iconColor}`} aria-hidden="true" />;
  }
  if (kind === "dag") {
    return <Zap size={14} className={`shrink-0 ${iconColor}`} aria-hidden="true" />;
  }
  return <FileCode size={14} className={`shrink-0 ${iconColor}`} aria-hidden="true" />;
}

function groupFilesBySubfolder(files: WorkspaceFileItem[]) {
  const folderMap = new Map<string, WorkspaceFileItem[]>();
  const rootFiles: WorkspaceFileItem[] = [];

  for (const file of files) {
    const parts = file.path.split("/");
    if (parts.length >= 3) {
      const subfolder = parts[parts.length - 2];
      const existing = folderMap.get(subfolder) || [];
      existing.push(file);
      folderMap.set(subfolder, existing);
    } else {
      rootFiles.push(file);
    }
  }

  return { folderMap, rootFiles };
}

interface SubfolderTreeProps {
  folderName: string;
  files: WorkspaceFileItem[];
  selectedFilePath: string | null;
  activeTab: WorkspaceTab;
  spotlightFilePath?: string | null;
  onNavigateToFile: (file: WorkspaceFileItem) => void;
}

function SubfolderTree({
  folderName,
  files,
  selectedFilePath,
  activeTab,
  spotlightFilePath,
  onNavigateToFile,
}: SubfolderTreeProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="space-y-0.5">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-left text-xs font-medium text-text-secondary hover:bg-bg-app hover:text-text-primary transition-colors group/sub"
      >
        <span className="flex items-center gap-1.5">
          {isOpen ? (
            <ChevronDown size={12} className="shrink-0 text-text-muted" aria-hidden="true" />
          ) : (
            <ChevronRight size={12} className="shrink-0 text-text-muted" aria-hidden="true" />
          )}
          {isOpen ? (
            <FolderOpen size={13} className="shrink-0 text-text-secondary" aria-hidden="true" />
          ) : (
            <Folder size={13} className="shrink-0 text-text-secondary" aria-hidden="true" />
          )}
          <span className="text-xs text-text-secondary group-hover/sub:text-text-primary font-normal">{folderName}/</span>
        </span>
        <span className="rounded bg-bg px-1.5 py-0.2 text-3xs text-text-muted">
          {files.length}
        </span>
      </button>

      {isOpen && (
        <ul className="space-y-0.5 pl-3 border-l border-border/40 ml-3">
          {files.map((file) => {
            const isSelected = selectedFilePath === file.path && activeTab === "overview";
            const isSpotlighted = spotlightFilePath === file.path;
            return (
              <li key={file.path}>
                <button
                  type="button"
                  id={`workspace-file-${encodeURIComponent(file.path)}`}
                  onClick={() => onNavigateToFile(file)}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-13 transition-all ${
                    isSpotlighted
                      ? "ring-2 ring-primary bg-primary/20 font-semibold text-primary shadow-xs animate-pulse"
                      : isSelected
                      ? "bg-primary-light font-semibold text-primary"
                      : "text-text-primary hover:bg-bg"
                  }`}
                  title={file.path}
                >
                  {getFileIcon(file.extension, file.kind, isSelected || Boolean(isSpotlighted))}
                  <span
                    className={`truncate font-normal ${
                      isSelected || isSpotlighted ? "font-semibold text-primary" : "text-text-primary"
                    }`}
                  >
                    {getBaseName(file.path)}
                  </span>
                  {isSpotlighted && (
                    <span className="ml-auto size-1.5 rounded-full bg-primary animate-ping" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

interface WorkspaceNavigatorContentProps
  extends Pick<
    WorkspaceNavigatorProps,
    | "groups"
    | "query"
    | "onQueryChange"
    | "selectedFilePath"
    | "activeTab"
    | "expandedGroups"
    | "onToggleGroup"
    | "onRefresh"
    | "isRefreshing"
    | "activeApplyId"
    | "onAddResource"
    | "spotlightFilePath"
  > {
  onNavigateToOverview: () => void;
  onNavigateToFile: (file: WorkspaceFileItem) => void;
  onToggleCollapse?: () => void;
}

function WorkspaceNavigatorContent({
  groups,
  query,
  onQueryChange,
  selectedFilePath,
  activeTab,
  expandedGroups,
  onToggleGroup,
  onNavigateToOverview,
  onNavigateToFile,
  onRefresh,
  isRefreshing,
  activeApplyId,
  onAddResource,
  spotlightFilePath,
  onToggleCollapse,
}: WorkspaceNavigatorContentProps) {
  const visibleGroups = getVisibleWorkspaceGroups(groups);

  return (
    <>
      <div className="relative">
        <Search
          size={14}
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search files in bundle..."
          aria-label="Search files in bundle"
          className="w-full rounded-md border border-border bg-bg-app py-2 pl-8 pr-2.5 text-13 text-text-primary placeholder:text-text-disabled focus:border-primary focus:bg-surface focus:outline-none"
        />
      </div>

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Layers size={18} className="shrink-0 text-primary" aria-hidden="true" />
          <span className="whitespace-nowrap text-sm font-semibold text-text-primary">Workspace</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            id="btn-workspace-open-ai"
            onClick={() => {
              document.getElementById("btn-global-ai-assistant")?.click();
            }}
            aria-label="Ask Workspace AI (Ctrl+K)"
            title="Ask Workspace AI (Ctrl+K)"
            className="flex size-6 items-center justify-center rounded p-1 text-primary hover:bg-primary/10 transition-colors cursor-pointer"
          >
            <Sparkles size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            id="btn-workspace-add-resource"
            onClick={() => onAddResource?.()}
            aria-label="Create new resource (+)"
            title="Create new resource (+)"
            className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer"
          >
            <Plus size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label="Refresh bundle files"
            title="Refresh bundle files"
            className="flex size-6 items-center justify-center rounded p-1 text-text-secondary transition-colors hover:bg-bg hover:text-text-primary disabled:cursor-wait disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw size={14} className={isRefreshing ? "animate-spin" : ""} aria-hidden="true" />
          </button>
          {onToggleCollapse && (
            <button
              type="button"
              id="btn-workspace-collapse-sidebar"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="flex size-6 items-center justify-center rounded p-1 text-text-secondary transition-colors hover:bg-bg hover:text-text-primary cursor-pointer"
            >
              <PanelLeft size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <nav aria-label="Bundle files">
        <div className="mb-1.5 flex items-center justify-between border-b border-border px-2 pb-2">
          <span className="text-2xs font-bold uppercase tracking-wider text-text-secondary">Bundle files</span>
        </div>

        <div className="flex flex-col gap-3">
          <button
            type="button"
            onClick={onNavigateToOverview}
            className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-13 transition-colors ${
              selectedFilePath === null && activeTab === "overview"
                ? "bg-primary-light font-semibold text-primary"
                : "text-text-primary hover:bg-bg"
            }`}
          >
            <FileText
              size={14}
              className={`shrink-0 ${
                selectedFilePath === null && activeTab === "overview" ? "text-primary" : "text-text-secondary"
              }`}
              aria-hidden="true"
            />
            <span
              className={`truncate font-normal ${
                selectedFilePath === null && activeTab === "overview"
                  ? "font-semibold text-primary"
                  : "text-text-primary"
              }`}
            >
              Workspace overview
            </span>
          </button>

          {visibleGroups.map((group) => {
            const isExpanded = query.trim().length > 0 || Boolean(expandedGroups[group.key]);
            const groupId = `workspace-group-${group.key}`;

            return (
              <section key={group.key} aria-labelledby={`${groupId}-label`}>
                <button
                  type="button"
                  onClick={() => onToggleGroup(group.key)}
                  aria-expanded={isExpanded}
                  aria-controls={groupId}
                  className="flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-left text-xs font-semibold tracking-wider text-text-secondary hover:bg-bg-app group/grp"
                >
                  <span className="flex items-center gap-1.5">
                    {isExpanded ? (
                      <ChevronDown size={14} className="shrink-0 text-text-secondary" aria-hidden="true" />
                    ) : (
                      <ChevronRight size={14} className="shrink-0 text-text-secondary" aria-hidden="true" />
                    )}
                    <Layers size={14} className="shrink-0 text-text-secondary" aria-hidden="true" />
                    <span id={`${groupId}-label`}>{group.label}</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {["pipelines", "transformation", "ingestion", "seeds"].includes(group.key) && (
                      <span
                        role="button"
                        tabIndex={0}
                        id={`btn-add-resource-${group.key}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddResource?.(group.key);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.stopPropagation();
                            onAddResource?.(group.key);
                          }
                        }}
                        aria-label={`Add new to ${group.label}`}
                        title={`Add new to ${group.label}`}
                        className="flex size-4 items-center justify-center rounded text-text-muted hover:bg-primary/15 hover:text-primary transition-colors cursor-pointer"
                      >
                        <Plus size={12} />
                      </span>
                    )}
                    <span className="rounded bg-bg px-1.5 py-0.2 text-3xs text-text-secondary">
                      {group.files.length}
                    </span>
                  </div>
                </button>
                {isExpanded && (() => {
                  const { folderMap, rootFiles } = groupFilesBySubfolder(group.files);
                  const hasSubfolders = folderMap.size > 1;

                  if (hasSubfolders) {
                    return (
                      <div id={groupId} className="mt-1 space-y-1 pl-2">
                        {Array.from(folderMap.entries())
                          .sort(([a], [b]) => a.localeCompare(b))
                          .map(([folderName, folderFiles]) => (
                            <SubfolderTree
                              key={folderName}
                              folderName={folderName}
                              files={folderFiles}
                              selectedFilePath={selectedFilePath}
                              activeTab={activeTab}
                              spotlightFilePath={spotlightFilePath}
                              onNavigateToFile={onNavigateToFile}
                            />
                          ))}
                        {rootFiles.length > 0 && (
                          <ul className="space-y-0.5 pl-3">
                            {rootFiles.map((file) => {
                              const isSelected = selectedFilePath === file.path && activeTab === "overview";
                              const isSpotlighted = spotlightFilePath === file.path;
                              return (
                                <li key={file.path}>
                                  <button
                                    type="button"
                                    id={`workspace-file-${encodeURIComponent(file.path)}`}
                                    onClick={() => onNavigateToFile(file)}
                                    className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-13 transition-all ${
                                      isSpotlighted
                                        ? "ring-2 ring-primary bg-primary/20 font-semibold text-primary shadow-xs animate-pulse"
                                        : isSelected
                                        ? "bg-primary-light font-semibold text-primary"
                                        : "text-text-primary hover:bg-bg"
                                    }`}
                                    title={file.path}
                                  >
                                    {getFileIcon(file.extension, file.kind, isSelected || Boolean(isSpotlighted))}
                                    <span
                                      className={`truncate font-normal ${
                                        isSelected || isSpotlighted ? "font-semibold text-primary" : "text-text-primary"
                                      }`}
                                    >
                                      {getBaseName(file.path)}
                                    </span>
                                    {isSpotlighted && (
                                      <span className="ml-auto size-1.5 rounded-full bg-primary animate-ping" />
                                    )}
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    );
                  }

                  return (
                    <ul id={groupId} className="mt-1 space-y-0.5 pl-3">
                      {group.files.map((file) => {
                        const isSelected = selectedFilePath === file.path && activeTab === "overview";
                        const isSpotlighted = spotlightFilePath === file.path;
                        return (
                          <li key={file.path}>
                            <button
                              type="button"
                              id={`workspace-file-${encodeURIComponent(file.path)}`}
                              onClick={() => onNavigateToFile(file)}
                              className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-13 transition-all ${
                                isSpotlighted
                                  ? "ring-2 ring-primary bg-primary/20 font-semibold text-primary shadow-xs animate-pulse"
                                  : isSelected
                                  ? "bg-primary-light font-semibold text-primary"
                                  : "text-text-primary hover:bg-bg"
                              }`}
                              title={file.path}
                            >
                              {getFileIcon(file.extension, file.kind, isSelected || Boolean(isSpotlighted))}
                              <span
                                className={`truncate font-normal ${
                                  isSelected || isSpotlighted ? "font-semibold text-primary" : "text-text-primary"
                                }`}
                              >
                                {getBaseName(file.path)}
                              </span>
                              {isSpotlighted && (
                                <span className="ml-auto size-1.5 rounded-full bg-primary animate-ping" />
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  );
                })()}
              </section>
            );
          })}
        </div>
      </nav>

      {activeApplyId && (
        <div className="flex items-center gap-2 border-t border-border bg-surface p-3 text-2xs font-mono text-text-secondary">
          <span className="size-1.5 shrink-0 rounded-full bg-success" />
          <span className="truncate" title={activeApplyId}>Active: {activeApplyId}</span>
        </div>
      )}
    </>
  );
}

export function WorkspaceNavigator({
  groups,
  query,
  onQueryChange,
  selectedFilePath,
  activeTab,
  expandedGroups,
  onToggleGroup,
  onOpenOverview,
  onOpenFile,
  onRefresh,
  isRefreshing,
  isMobileNavigatorOpen,
  onCloseMobileNavigator,
  activeApplyId,
  onAddResource,
  spotlightFilePath,
  isCollapsed = false,
  onToggleCollapse,
}: WorkspaceNavigatorProps) {
  const handleOpenOverview = () => {
    onOpenOverview();
    if (isMobileNavigatorOpen) onCloseMobileNavigator();
  };

  const handleOpenFile = (file: WorkspaceFileItem) => {
    onOpenFile(file);
    if (isMobileNavigatorOpen) onCloseMobileNavigator();
  };

  const contentProps: WorkspaceNavigatorContentProps = {
    groups,
    query,
    onQueryChange,
    selectedFilePath,
    activeTab,
    expandedGroups,
    onToggleGroup,
    onRefresh,
    isRefreshing,
    activeApplyId,
    onAddResource,
    spotlightFilePath,
    onNavigateToOverview: handleOpenOverview,
    onNavigateToFile: handleOpenFile,
    onToggleCollapse,
  };

  const { width: sidebarWidth, isResizing, handleStartResize, handleResetWidth } =
    useResizableSidebar("dp_workspace_sidebar_width");

  return (
    <>
      <aside
        style={{ width: isCollapsed ? undefined : `${sidebarWidth}px` }}
        className={`h-full shrink-0 select-none flex-col border-r border-border bg-surface relative ${
          isCollapsed ? "hidden" : "hidden md:flex"
        } ${isResizing ? "transition-none" : "transition-width duration-75"}`}
        aria-label="Workspace bundle navigator"
      >
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
          <WorkspaceNavigatorContent {...contentProps} />
        </div>
        <SidebarResizeHandle
          onMouseDown={handleStartResize}
          onDoubleClick={handleResetWidth}
        />
      </aside>

      <Drawer
        open={isMobileNavigatorOpen}
        onClose={onCloseMobileNavigator}
        title="Bundle files"
        side="left"
        width="sm"
      >
        <div className="flex flex-col gap-4">
          <WorkspaceNavigatorContent {...contentProps} />
        </div>
      </Drawer>
    </>
  );
}
