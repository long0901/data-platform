import type { InputHTMLAttributes } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

export function Input({ error, className = "", ...props }: InputProps) {
  const base =
    "flex h-10 w-full rounded-md border bg-surface px-3 py-2 text-sm text-text-primary placeholder:text-text-disabled transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50";
  const borderStyle = error
    ? "border-danger focus-visible:ring-danger"
    : "border-border focus-visible:ring-primary";

  return <input className={`${base} ${borderStyle} ${className}`} {...props} />;
}
