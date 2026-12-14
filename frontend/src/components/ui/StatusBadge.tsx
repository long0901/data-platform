export type BadgeStatus = "success" | "warning" | "danger" | "info" | "default";

interface StatusBadgeProps {
  status: BadgeStatus;
  label: string;
  className?: string;
  showDot?: boolean;
}

const statusStyles: Record<BadgeStatus, string> = {
  success: "text-success border-success-border bg-success-light",
  warning: "text-warning border-warning-border bg-warning-light",
  danger: "text-danger border-danger-border bg-danger-light",
  info: "text-primary border-primary-border bg-primary-light",
  default: "text-text-secondary border-border bg-surface-light",
};

export function StatusBadge({
  status,
  label,
  className = "",
  showDot = true,
}: StatusBadgeProps) {
  const style = statusStyles[status] || statusStyles.default;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style} ${className}`}
    >
      {showDot && (
        <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
}
