"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  FileJson,
  Workflow,
  Network,
  Database,
  FileSpreadsheet,
  ScanSearch,
  FolderInput,
  ShieldCheck,
  Sun,
  Moon,
} from "lucide-react";
import { useSidebar } from "@/lib/context/SidebarContext";
import { useTheme } from "@/lib/context/ThemeContext";
import { Tooltip } from "@/components/ui/overlays/Tooltip";

const NAV_SECTIONS = [
  {
    label: "INGESTION",
    links: [
      { href: "/dlt", label: "Database Sources", icon: FolderInput },
      { href: "/dlt/files", label: "Import File", icon: FileSpreadsheet },
    ],
  },
  {
    label: "TRANSFORMATION",
    links: [{ href: "/dbt", label: "dbt Models", icon: Workflow }],
  },
  {
    label: "DATA MANAGEMENT",
    links: [
      { href: "/postgres", label: "Postgres", icon: Database },
      { href: "/postgres/access", label: "Database Access", icon: ShieldCheck },
      { href: "/vectors", label: "Vector Search", icon: ScanSearch },
    ],
  },
  {
    label: "ORCHESTRATION",
    links: [{ href: "/pipelines", label: "Pipelines", icon: Network }],
  },
  {
    label: "WORKSPACE",
    links: [{ href: "/workspace", label: "Workspace", icon: FileJson }],
  },
];

export function SidebarNav() {
  const pathname = usePathname();
  const { isCollapsed } = useSidebar();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  const isLinkActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (href === "/dlt") {
      return pathname === "/dlt" || (pathname.startsWith("/dlt/") && !pathname.startsWith("/dlt/files"));
    }
    if (href === "/postgres") {
      return pathname === "/postgres" || (pathname.startsWith("/postgres/") && !pathname.startsWith("/postgres/access"));
    }
    return pathname === href || pathname.startsWith(href + "/");
  };

  return (
    <div className={`flex h-full flex-col justify-between ${isCollapsed ? "py-3 px-2" : "py-4"}`}>
      <nav className={isCollapsed ? "space-y-1" : "space-y-4"}>
        {NAV_SECTIONS.map((section, sIdx) => (
          <div key={section.label} className={isCollapsed ? "space-y-1" : "space-y-1"}>
            {isCollapsed ? (
              sIdx > 0 && <div className="my-2 border-t border-border mx-1" />
            ) : (
              <div className="mb-2 pl-6 text-xs font-semibold uppercase tracking-wider text-text-secondary">
                {section.label}
              </div>
            )}
            <ul className={isCollapsed ? "flex flex-col items-center space-y-1" : ""}>
              {section.links.map((link) => {
                const active = isLinkActive(link.href);
                const IconComponent = link.icon;

                if (isCollapsed) {
                  return (
                    <li key={link.href} className="w-full flex justify-center">
                      <Tooltip
                        content={
                          <div className="flex flex-col">
                            <span className="font-semibold">{link.label}</span>
                            <span className="text-3xs text-text-muted">{section.label}</span>
                          </div>
                        }
                        side="right"
                      >
                        <Link
                          href={link.href}
                          prefetch={false}
                          aria-label={link.label}
                          className={`flex size-11 items-center justify-center rounded-lg transition-colors ${
                            active
                              ? "bg-primary-light font-semibold text-primary"
                              : "text-text-secondary hover:bg-surface-light hover:text-text-primary"
                          }`}
                        >
                          <IconComponent
                            size={20}
                            aria-hidden="true"
                            className={active ? "text-primary" : "text-text-secondary"}
                          />
                        </Link>
                      </Tooltip>
                    </li>
                  );
                }

                return (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      prefetch={false}
                      className={`mb-1 flex min-h-target-md items-center gap-3 px-5 py-2 text-sm transition-colors ${
                        active
                          ? "bg-primary-light font-semibold text-primary"
                          : "font-normal text-text-secondary hover:bg-surface-light hover:text-text-primary"
                      }`}
                    >
                      <IconComponent
                        size={18}
                        aria-hidden="true"
                        className={active ? "text-primary" : "text-text-secondary"}
                      />
                      <span className="truncate">{link.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Theme Switcher — Góc dưới cùng thanh Sidebar */}
      <div className={isCollapsed ? "mt-auto pt-3 border-t border-border flex justify-center" : "mt-auto pt-3 px-3 border-t border-border"}>
        {isCollapsed ? (
          <Tooltip
            content={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            side="right"
          >
            <button
              type="button"
              id="btn-sidebar-theme-toggle"
              onClick={toggleTheme}
              aria-label={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
              aria-pressed={isDark}
              className="flex size-11 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-light hover:text-text-primary cursor-pointer"
            >
              {isDark ? (
                <Sun size={19} aria-hidden="true" className="text-warning" />
              ) : (
                <Moon size={19} aria-hidden="true" className="text-text-secondary" />
              )}
            </button>
          </Tooltip>
        ) : (
          <button
            type="button"
            id="btn-sidebar-theme-toggle"
            onClick={toggleTheme}
            aria-label={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            aria-pressed={isDark}
            className="flex w-full min-h-target-md items-center justify-between rounded-lg px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-light hover:text-text-primary cursor-pointer"
          >
            <span className="flex items-center gap-3">
              {isDark ? (
                <Sun size={18} aria-hidden="true" className="text-warning" />
              ) : (
                <Moon size={18} aria-hidden="true" className="text-text-secondary" />
              )}
              <span>{isDark ? "Dark Mode" : "Light Mode"}</span>
            </span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                isDark ? "bg-primary" : "bg-border"
              }`}
            >
              <span
                className={`inline-block size-3.5 transform rounded-full bg-surface shadow-sm transition-transform ${
                  isDark ? "translate-x-4" : "translate-x-1"
                }`}
              />
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
