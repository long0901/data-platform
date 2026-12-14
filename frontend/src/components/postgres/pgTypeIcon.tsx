import {
  Hash,
  Calendar,
  ToggleLeft,
  Type,
  AlignLeft,
} from "lucide-react";

export function PgTypeIcon({
  type,
  className = "text-text-secondary",
  size = 14,
}: {
  type: string;
  className?: string;
  size?: number;
}) {
  const upper = (type || "").toUpperCase();

  if (
    upper.includes("INT") ||
    upper.includes("DECIMAL") ||
    upper.includes("FLOAT") ||
    upper.includes("DOUBLE") ||
    upper.includes("NUMERIC") ||
    upper.includes("REAL")
  ) {
    return <Hash size={size} className={className} aria-hidden="true" />;
  }

  if (upper.includes("DATE") || upper.includes("TIME") || upper.includes("TIMESTAMP")) {
    return <Calendar size={size} className={className} aria-hidden="true" />;
  }

  if (upper.includes("BOOL")) {
    return <ToggleLeft size={size} className={className} aria-hidden="true" />;
  }

  if (
    upper.includes("VARCHAR") ||
    upper.includes("TEXT") ||
    upper.includes("STRING") ||
    upper.includes("CHAR")
  ) {
    return <Type size={size} className={className} aria-hidden="true" />;
  }

  return <AlignLeft size={size} className={className} aria-hidden="true" />;
}
