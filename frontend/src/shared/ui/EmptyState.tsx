import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export interface EmptyStateProps {
  icon?: LucideIcon | ReactNode;
  title?: ReactNode;
  description?: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
  className?: string;
  size?: "sm" | "md" | "lg";
}

export function EmptyState({
  icon: Icon,
  title = "No data yet",
  description,
  hint,
  action,
  className = "",
  size = "md",
}: EmptyStateProps) {
  const isComponentIcon = typeof Icon === "function";

  return (
    <div
      className={`flex flex-col items-center justify-center p-8 text-center ${
        size === "lg" ? "h-full min-h-empty-state" : ""
      } ${className}`}
      role="status"
    >
      {Icon && (
        <div className="flex size-14 items-center justify-center rounded-2xl bg-surface border border-border shadow-xs mb-4">
          {isComponentIcon ? (
            <Icon size={28} className="text-primary" aria-hidden="true" />
          ) : (
            Icon
          )}
        </div>
      )}
      {title && (
        <div className="text-base font-semibold text-text-primary mb-1">
          {title}
        </div>
      )}
      {description && (
        <p className="text-xs text-text-secondary max-w-sm mb-3">
          {description}
        </p>
      )}
      {hint && (
        <p className="text-2xs text-text-disabled mb-3">
          {hint}
        </p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
