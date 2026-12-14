import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { MoreVertical } from "lucide-react";
import { Button } from "@/components/ui/Button";

export interface MenuItem {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}

export function NodeMenu({
  items,
  variant = "ghost",
  className = "",
}: {
  items: MenuItem[];
  variant?: "ghost" | "secondary";
  className?: string;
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
        aria-label="Options"
        className={`flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
          variant === "secondary"
            ? "size-8 border border-border bg-surface text-text-primary hover:bg-bg shadow-sm"
            : "size-6 text-text-secondary hover:bg-bg hover:text-text-primary"
        }`}
      >
        <MoreVertical size={variant === "secondary" ? 16 : 14} aria-hidden="true" />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-dropdown mt-0.5 min-w-32 rounded-md border border-border bg-surface py-1 shadow-md">
          {items.map((item, idx) => (
            <button
              key={idx}
              disabled={item.disabled}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                item.onClick();
              }}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-13 transition-colors ${
                item.disabled
                  ? "cursor-not-allowed text-text-disabled"
                  : item.danger
                  ? "text-danger hover:bg-red-50"
                  : "text-text-primary hover:bg-bg"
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
