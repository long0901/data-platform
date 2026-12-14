"use client";

import { Tabs } from "@/components/ui/Tabs";

export type TabKey = "preview" | "overview" | "schema" | "ddl";

export function CatalogTabs({
  activeTab,
  onTabChange,
}: {
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
}) {
  const tabs: { key: TabKey; label: string; disabled?: boolean; title?: string }[] = [
    { key: "preview", label: "Preview" },
    { key: "overview", label: "Overview" },
    { key: "schema", label: "Schema" },
    { key: "ddl", label: "DDL" },
  ];

  return (
    <Tabs
      tabs={tabs.map((tab) => ({ id: tab.key, label: tab.label, disabled: tab.disabled }))}
      activeTab={activeTab}
      onChange={(key) => onTabChange(key as TabKey)}
      ariaLabel="Catalog tabs"
    />
  );
}
