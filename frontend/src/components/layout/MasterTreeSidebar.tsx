"use client";

import { ReactNode, useState } from "react";
import { Search, RefreshCw, Plus, ChevronDown, ChevronRight, LucideIcon, Database, PanelLeft } from "lucide-react";
import { useResizableSidebar } from "@/shared/lib/useResizableSidebar";
import { SidebarResizeHandle } from "./SidebarResizeHandle";

export interface TreeSidebarItem {
  id: string;
  label: string;
  subLabel?: string;
  icon?: LucideIcon;
  badge?: ReactNode;
  metadata?: Record<string, any>;
}

export interface TreeSidebarGroup {
  key: string;
  label: string;
  items: TreeSidebarItem[];
  emptyText?: string;
}

export interface MasterTreeSidebarProps {
  title: string;
  icon: LucideIcon;
  searchPlaceholder?: string;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  groups: TreeSidebarGroup[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onNew?: () => void;
  newLabel?: string;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  isLoading?: boolean;
  emptyState?: ReactNode;
  className?: string;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function MasterTreeSidebar({
  title,
  icon: Icon,
  searchPlaceholder = "Search...",
  searchQuery,
  onSearchChange,
  groups,
  selectedId,
  onSelect,
  onNew,
  newLabel = "New",
  onRefresh,
  isRefreshing = false,
  isLoading = false,
  emptyState,
  className = "",
  isCollapsed = false,
  onToggleCollapse,
}: MasterTreeSidebarProps) {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const { width: sidebarWidth, isResizing, handleStartResize, handleResetWidth } =
    useResizableSidebar("dp_tree_sidebar_width");

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [key]: prev[key] === undefined ? false : !prev[key],
    }));
  };

  return (
    <aside
      style={{ width: isCollapsed ? undefined : `${sidebarWidth}px` }}
      className={`shrink-0 border-r border-border bg-surface flex-col h-full select-none relative ${
        isCollapsed ? "hidden" : "hidden md:flex"
      } ${isResizing ? "transition-none" : "transition-width duration-75"} ${className}`}
    >
      <div className="flex flex-col gap-4 overflow-y-auto p-4 flex-1">
        {/* 1. Search Box (Exact dbt Style) */}
        <div className="relative">
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full rounded-md border border-border bg-bg-app py-2 pl-8 pr-2.5 text-13 text-text-primary placeholder:text-text-disabled focus:border-primary focus:bg-surface focus:outline-none"
          />
        </div>

        {/* 2. Section Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Icon size={18} className="text-primary shrink-0" aria-hidden="true" />
            <span className="text-sm font-semibold text-text-primary whitespace-nowrap">
              {title}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                aria-label="Refresh"
                className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
              >
                <RefreshCw
                  size={14}
                  className={isRefreshing ? "animate-spin" : ""}
                  aria-hidden="true"
                />
              </button>
            )}
            {onToggleCollapse && (
              <button
                type="button"
                id="btn-master-collapse-sidebar"
                onClick={onToggleCollapse}
                aria-label="Collapse catalog"
                title="Collapse catalog"
                className="flex size-6 items-center justify-center rounded p-1 text-text-secondary hover:bg-bg hover:text-text-primary transition-colors cursor-pointer"
              >
                <PanelLeft size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Subheader with + New Action */}
        <div className="mb-1.5 flex items-center justify-between border-b border-border px-2 pb-2">
          <span className="text-2xs font-bold uppercase tracking-wider text-text-secondary">
            CATALOG
          </span>
          {onNew && (
            <button
              type="button"
              onClick={onNew}
              className="flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-primary transition-colors cursor-pointer"
            >
              <Plus size={16} aria-hidden="true" />
              <span>{newLabel}</span>
            </button>
          )}
        </div>

        {/* 3. Groups List */}
        {isLoading ? (
          <div className="p-4 text-center text-xs text-text-secondary">Loading items...</div>
        ) : groups.length === 0 ? (
          emptyState || (
            <div className="p-4 text-center text-xs text-text-secondary">No items found</div>
          )
        ) : (
          <div className="space-y-3">
            {groups.map((group) => {
              const isExp = Boolean(searchQuery.trim())
                ? true
                : (expandedGroups[group.key] ?? true);

              return (
                <div key={group.key} className="space-y-0.5">
                  {/* Group Header */}
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.key)}
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary hover:bg-bg/50 cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5">
                      {isExp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      <span>{group.label}</span>
                    </div>
                    <span className="text-3xs font-mono font-normal text-text-disabled">
                      {group.items.length}
                    </span>
                  </button>

                  {/* Group Items */}
                  {isExp && (
                    <ul className="space-y-0.5 pl-3">
                      {group.items.length === 0 ? (
                        <li className="px-2.5 py-1.5 text-xs text-text-disabled italic">
                          {group.emptyText || `No ${group.label.toLowerCase()}`}
                        </li>
                      ) : (
                        group.items.map((item) => {
                          const isSelected = item.id === selectedId;
                          const ItemIcon = item.icon || Database;

                          return (
                            <li key={item.id}>
                              <button
                                type="button"
                                onClick={() => onSelect(item.id)}
                                className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-13 transition-colors cursor-pointer ${
                                  isSelected
                                    ? "bg-primary-light font-semibold text-primary"
                                    : "text-text-primary hover:bg-bg"
                                }`}
                              >
                                <div className="flex items-center gap-2 truncate min-w-0">
                                  <ItemIcon
                                    size={14}
                                    className={`shrink-0 ${
                                      isSelected ? "text-primary" : "text-text-secondary"
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span className={`truncate font-normal ${isSelected ? "font-semibold text-primary" : "text-text-primary"}`}>{item.label}</span>
                                </div>

                                {item.badge && (
                                  <div className="shrink-0 ml-1.5 flex items-center">
                                    {item.badge}
                                  </div>
                                )}
                              </button>
                            </li>
                          );
                        })
                      )}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <SidebarResizeHandle
        onMouseDown={handleStartResize}
        onDoubleClick={handleResetWidth}
      />
    </aside>
  );
}
