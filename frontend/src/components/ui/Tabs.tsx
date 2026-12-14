"use client";

import React, { useEffect } from "react";

export interface TabItem {
  id: string;
  label: string;
  count?: number;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
}

export interface TabsProps {
  tabs: TabItem[];
  activeTab: string;
  onChange: (id: string) => void;
  className?: string;
  size?: "sm" | "md";
  ariaLabel?: string;
  id?: string;
}

export function Tabs({
  tabs,
  activeTab,
  onChange,
  className = "",
  size = "md",
  ariaLabel = "Tabs",
  id,
}: TabsProps) {
  const heightClass = size === "sm" ? "min-h-nav-tab-sm" : "min-h-nav-tab-md";

  useEffect(() => {
    document.getElementById(`tab-${activeTab}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeTab]);

  return (
    <div id={id} className={`flex shrink-0 min-w-0 overflow-x-auto border-b border-border ${className}`} role="tablist" aria-label={ariaLabel}>
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            id={`tab-${tab.id}`}
            role="tab"
            aria-selected={isActive}
            aria-disabled={tab.disabled || undefined}
            disabled={tab.disabled}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => {
              if (tab.disabled) return;
              const enabledTabs = tabs.filter((item) => !item.disabled);
              const currentIndex = enabledTabs.findIndex((item) => item.id === tab.id);
              if (currentIndex < 0) return;
              let nextIndex: number | null = null;
              if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % enabledTabs.length;
              if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + enabledTabs.length) % enabledTabs.length;
              if (event.key === "Home") nextIndex = 0;
              if (event.key === "End") nextIndex = enabledTabs.length - 1;
              if (nextIndex === null) return;
              event.preventDefault();
              const nextTab = enabledTabs[nextIndex];
              onChange(nextTab.id);
              requestAnimationFrame(() => document.getElementById(`tab-${nextTab.id}`)?.focus());
            }}
            className={`flex ${heightClass} shrink-0 items-center gap-2 border-b-2 px-nav-tab-x text-md font-medium whitespace-nowrap transition-colors duration-base ${
              tab.disabled
                ? "cursor-not-allowed border-transparent text-text-disabled opacity-60"
                : isActive
                ? "border-primary font-semibold text-primary"
                : "border-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary"
            } ${
              tab.disabled ? "" : "focus-visible:outline-none"
            }`}
          >
            {tab.icon && <span className={isActive ? "text-primary" : "text-text-secondary"}>{tab.icon}</span>}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                  isActive
                    ? "bg-primary-light text-primary"
                    : "bg-surface-light text-text-secondary"
                }`}
              >
                {tab.count}
              </span>
            )}
            {tab.badge}
          </button>
        );
      })}
    </div>
  );
}
