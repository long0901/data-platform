"use client";

import { ReactNode } from "react";
import { LucideIcon } from "lucide-react";

export interface ResourceDetailHeaderProps {
  breadcrumbs?: { label: string; href?: string }[];
  icon?: LucideIcon;
  title: string;
  typeBadge?: string;
  statusBadge?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function ResourceDetailHeader({
  breadcrumbs,
  icon: Icon,
  title,
  typeBadge,
  statusBadge,
  actions,
  className = "",
}: ResourceDetailHeaderProps) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4 ${className}`}
    >
      <div className="space-y-1">
        {/* Breadcrumbs Row */}
        {breadcrumbs && breadcrumbs.length > 0 && (
          <div className="flex items-center gap-1.5 text-13 text-text-secondary">
            {breadcrumbs.map((bc, idx) => (
              <span key={idx} className="flex items-center gap-1.5">
                {idx > 0 && <span>/</span>}
                <span className={idx === breadcrumbs.length - 1 ? "font-semibold text-text-primary" : "text-text-secondary"}>
                  {bc.label}
                </span>
              </span>
            ))}
          </div>
        )}

        {/* Title & Badges Row */}
        <div className="flex flex-wrap items-center gap-2.5">
          {Icon && <Icon size={18} className="shrink-0 text-primary" aria-hidden="true" />}
          <h1 className="text-xl font-bold tracking-tight text-text-primary font-mono break-all">
            {title}
          </h1>
          {typeBadge && (
            <span className="rounded border border-border bg-surface px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-text-secondary">
              {typeBadge}
            </span>
          )}
          {statusBadge}
        </div>
      </div>

      {/* Actions Toolbar */}
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}
