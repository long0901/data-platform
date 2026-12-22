import type { ReactNode } from "react";

export function Table({
  children,
  className = "",
  containerClassName = "",
}: {
  children: ReactNode;
  className?: string;
  containerClassName?: string;
}) {
  return (
    <div className={`w-full overflow-x-auto rounded-lg border border-border bg-surface shadow-2xs ${containerClassName}`}>
      <table className={`w-full border-separate border-spacing-0 text-left text-xs text-text-primary ${className}`}>
        {children}
      </table>
    </div>
  );
}

export function TableHeader({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <thead className={`text-2xs font-semibold uppercase tracking-wider text-text-secondary select-none ${className}`}>
      {children}
    </thead>
  );
}

export function TableRow({
  children,
  className = "",
  dense = false,
}: {
  children: ReactNode;
  className?: string;
  dense?: boolean;
}) {
  return <tr className={`hover:bg-bg/50 transition-colors ${dense ? "h-9" : "h-11"} ${className}`}>{children}</tr>;
}

export function TableCell({
  children,
  className = "",
  colSpan,
  dense = false,
}: {
  children: ReactNode;
  className?: string;
  colSpan?: number;
  dense?: boolean;
}) {
  return (
    <td
      className={`border-b border-border/60 ${dense ? "px-3 py-1.5 text-2xs" : "px-4 py-2.5 text-xs"} ${className}`}
      colSpan={colSpan}
    >
      {children}
    </td>
  );
}

export function TableHeadCell({
  children,
  className = "",
  dense = false,
}: {
  children: ReactNode;
  className?: string;
  dense?: boolean;
}) {
  return (
    <th
      className={`sticky top-0 z-20 bg-surface border-b border-border font-semibold shadow-2xs ${
        dense ? "px-3 py-2 text-2xs" : "px-4 py-3 text-xs"
      } ${className}`}
    >
      {children}
    </th>
  );
}
