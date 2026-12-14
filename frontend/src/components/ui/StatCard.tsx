import type { ComponentType } from "react";

export type StatVariant = "total" | "active" | "error" | "warning";

interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  unit?: string;
  icon: ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  variant?: StatVariant;
  className?: string;
}

const variantStyles: Record<StatVariant, string> = {
  total: "border border-border bg-bg text-text-secondary",
  active: "border border-border bg-bg text-text-secondary",
  error: "border border-danger/30 bg-danger-light text-danger",
  warning: "border border-border bg-bg text-text-secondary",
};

export function StatCard({
  title,
  value,
  subtitle,
  unit,
  icon: Icon,
  variant = "total",
  className = "",
}: StatCardProps) {
  const iconStyle = variantStyles[variant] || variantStyles.total;

  return (
    <div
      className={`flex items-center justify-between rounded-lg border border-border bg-surface px-6 py-5 shadow-card transition-shadow hover:shadow-md ${className}`}
    >
      <div className="min-w-0 pr-2">
        <span className="text-xs font-bold uppercase tracking-wider text-text-secondary truncate block">
          {title}
        </span>
        <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
          <span className="text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
            {value}
          </span>
          {unit && (
            <span className="text-xs font-medium text-text-secondary sm:text-sm">
              {unit}
            </span>
          )}
        </div>
        {subtitle && (
          <div className="mt-0.5 text-2xs text-text-secondary truncate">
            {subtitle}
          </div>
        )}
      </div>
      <div
        className={`flex size-12 shrink-0 items-center justify-center rounded-lg ${iconStyle}`}
      >
        <Icon size={24} aria-hidden="true" />
      </div>
    </div>
  );
}
