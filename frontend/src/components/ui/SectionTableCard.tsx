import type { ReactNode } from "react";

interface SectionTableCardProps {
  title: string;
  count?: number;
  toolbar?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function SectionTableCard({
  title,
  count,
  toolbar,
  children,
  className = "",
}: SectionTableCardProps) {
  return (
    <section
      className={`flex flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-card ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-bg-app px-5 py-3.5">
        <h3 className="text-sm font-bold text-text-primary">
          {title} {typeof count === "number" ? `(${count})` : ""}
        </h3>
        {toolbar && <div className="flex items-center gap-3">{toolbar}</div>}
      </div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}
