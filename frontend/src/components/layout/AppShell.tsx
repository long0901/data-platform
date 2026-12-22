"use client";

import React, { ReactNode, useState, useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { PanelLeft, BarChart3, Activity, Wind, ExternalLink, Bot, X } from "lucide-react";
import { useSidebar } from "@/lib/context/SidebarContext";
import { SidebarNav } from "@/components/SidebarNav";
import dynamic from "next/dynamic";
import { Tooltip } from "@/components/ui/overlays/Tooltip";
import { runtimeConfig } from "@/shared/config/runtime";

const GlobalAssistantDrawer = dynamic(
  () => import("@/components/ai/GlobalAssistantDrawer").then((m) => m.GlobalAssistantDrawer),
  { ssr: false }
);

export function AppShell({ children }: { children: ReactNode }) {
  const { isCollapsed, toggleSidebar } = useSidebar();
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const isMounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsAssistantOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <>
      {/* Top Bar Header */}
      <header className="fixed inset-x-0 top-0 z-sticky-header flex h-topbar items-center justify-between border-b border-border bg-surface px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <Tooltip
            content={isCollapsed ? "Expand sidebar (Ctrl+B)" : "Collapse sidebar (Ctrl+B)"}
            side="bottom"
          >
            <button
              type="button"
              id="btn-app-sidebar-toggle"
              onClick={toggleSidebar}
              aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="flex size-9 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-light hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
            >
              <PanelLeft size={18} />
            </button>
          </Tooltip>

          <Link href="/" className="flex items-center gap-2.5 group">
            <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-sm ring-1 ring-inset ring-white/15 transition-transform duration-150 group-hover:scale-105">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M12 3L3 7.5L12 12L21 7.5L12 3Z"
                  fill="currentColor"
                  fillOpacity="0.95"
                />
                <path
                  d="M3 12L12 16.5L21 12"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity="0.85"
                />
                <path
                  d="M3 16.5L12 21L21 16.5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity="0.65"
                />
              </svg>
            </span>
            <span className="text-lg font-bold tracking-tight text-text-primary">
              Data Platform
            </span>
          </Link>
        </div>

        {/* Right side of Top Bar: Direct launchers to Metabase, Grafana, and Airflow */}
        <div className="flex items-center gap-2.5">
          {isMounted && (
            <>
              {runtimeConfig.metabaseUrl && (
                <a
                  href={runtimeConfig.metabaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-text-primary hover:text-white bg-surface-light hover:bg-primary border border-border hover:border-primary rounded-lg transition-all shadow-sm group"
                  title="Metabase Analytics Studio (Port :3020)"
                >
                  <BarChart3 size={14} className="text-primary group-hover:text-white transition-colors" />
                  <span>Metabase</span>
                  <ExternalLink size={12} className="opacity-70 group-hover:text-white transition-colors" />
                </a>
              )}

              {runtimeConfig.grafanaUrl && (
                <a
                  href={runtimeConfig.grafanaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-text-primary hover:text-white bg-surface-light hover:bg-emerald-600 border border-border hover:border-emerald-600 rounded-lg transition-all shadow-sm group"
                  title="Grafana Observability Portal (Port :3030)"
                >
                  <Activity size={14} className="text-emerald-500 group-hover:text-white transition-colors" />
                  <span>Grafana</span>
                  <ExternalLink size={12} className="opacity-70 group-hover:text-white transition-colors" />
                </a>
              )}

              {runtimeConfig.airflowUrl && (
                <a
                  href={runtimeConfig.airflowUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-text-primary hover:text-white bg-surface-light hover:bg-sky-600 border border-border hover:border-sky-600 rounded-lg transition-all shadow-sm group"
                  title="Airflow Orchestration Engine (Port :8080)"
                >
                  <Wind size={14} className="text-sky-500 group-hover:text-white transition-colors" />
                  <span>Airflow</span>
                  <ExternalLink size={12} className="opacity-70 group-hover:text-white transition-colors" />
                </a>
              )}
            </>
          )}

          {/* Header Placeholder for Assistant Icon to maintain flex flow */}
          <div className="size-8 shrink-0" aria-hidden="true" />
        </div>
      </header>

      {/* Floating High-Z AI Assistant Morph Toggle (Standalone Stacking Context above Modals) */}
      <button
        type="button"
        id="btn-global-ai-assistant"
        onClick={() => setIsAssistantOpen((prev) => !prev)}
        className={`fixed top-2.5 right-4 sm:right-6 z-ai-fab flex size-8 items-center justify-center rounded-lg border transition-all duration-fast cursor-pointer ${
          isAssistantOpen
            ? "bg-surface text-text-secondary hover:text-danger hover:bg-danger/10 hover:border-danger/30 border-border shadow-xs"
            : "bg-surface text-primary border-primary/40 hover:bg-primary hover:text-white hover:border-primary shadow-2xs"
        }`}
        title={isAssistantOpen ? "Close Assistant (Ctrl+K)" : "DE Platform Assistant (Ctrl+K)"}
        aria-label={isAssistantOpen ? "Close DE Platform Assistant" : "Open DE Platform Assistant"}
      >
        {isAssistantOpen ? (
          <X size={18} className="transition-transform duration-fast hover:scale-110 text-text-primary hover:text-danger" />
        ) : (
          <>
            <Bot size={18} />
            <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-primary ring-2 ring-surface animate-pulse" />
          </>
        )}
      </button>

      {/* App Shell Body */}
      <div className="flex min-h-screen pt-topbar">
        <aside
          aria-label="Main navigation"
          className={`sticky top-topbar h-screen-minus-topbar shrink-0 border-r border-border bg-surface z-30 transition-width duration-base ease-standard ${
            isCollapsed ? "w-16 overflow-visible" : "w-sidebar overflow-y-auto overflow-x-hidden"
          }`}
        >
          <SidebarNav />
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {/* Global AI Assistant Drawer (Loaded dynamically on demand) */}
      {isAssistantOpen && (
        <GlobalAssistantDrawer
          isOpen={isAssistantOpen}
          onClose={() => setIsAssistantOpen(false)}
        />
      )}
    </>
  );
}
