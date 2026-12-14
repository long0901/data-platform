"use client";

import { ReactNode } from "react";
import { LucideIcon } from "lucide-react";
import { Tabs } from "@/components/ui/Tabs";

export interface TabItem<T extends string = string> {
  key: T;
  label: string;
  icon?: LucideIcon;
  badge?: ReactNode;
}

export interface ResourceTabsProps<T extends string = string> {
  tabs: TabItem<T>[];
  activeTab: T;
  onTabChange: (key: T) => void;
  className?: string;
}

export function ResourceTabs<T extends string = string>({
  tabs,
  activeTab,
  onTabChange,
  className = "",
}: ResourceTabsProps<T>) {
  return (
    <div className={`overflow-x-auto bg-surface px-4 ${className}`}>
      <Tabs
        tabs={tabs.map(({ key, label, icon: Icon, badge }) => ({
          id: key,
          label,
          icon: Icon ? <Icon size={14} aria-hidden="true" /> : undefined,
          badge,
        }))}
        activeTab={activeTab}
        onChange={(key) => onTabChange(key as T)}
        ariaLabel="Resource tabs"
      />
    </div>
  );
}
