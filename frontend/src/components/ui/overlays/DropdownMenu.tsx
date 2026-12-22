"use client";

import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { MoreVertical } from "lucide-react";

export interface DropdownMenuItem {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}

export function DropdownMenu({
  items,
  variant = "secondary",
  className = "",
  ariaLabel = "More options",
  align = "right",
}: {
  items: DropdownMenuItem[];
  variant?: "ghost" | "secondary";
  className?: string;
  ariaLabel?: string;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    if (open) {
      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className={`relative inline-block ${className}`} ref={ref}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        aria-label={ariaLabel}
        aria-expanded={open}
        className={`flex size-8 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer ${
          variant === "secondary"
            ? "border border-border bg-surface text-text-secondary hover:bg-surface-light hover:text-text-primary shadow-xs"
            : "text-text-secondary hover:bg-surface-light hover:text-text-primary"
        }`}
      >
        <MoreVertical size={16} aria-hidden="true" />
      </button>

      {open && (
        <div
          className={`absolute ${
            align === "right" ? "right-0" : "left-0"
          } top-full z-dropdown mt-1 min-w-36 rounded-lg border border-border bg-surface py-1 shadow-lg animate-in fade-in zoom-in-95 duration-100`}
        >
          {items.map((item, idx) => (
            <button
              key={idx}
              type="button"
              disabled={item.disabled}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                item.onClick();
              }}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                item.disabled
                  ? "cursor-not-allowed opacity-50 text-text-disabled"
                  : item.danger
                  ? "text-danger hover:bg-danger/10"
                  : "text-text-primary hover:bg-surface-light"
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
