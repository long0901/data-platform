"use client";

import type React from "react";

interface SidebarResizeHandleProps {
  onMouseDown: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
  defaultWidth?: number;
}

export function SidebarResizeHandle({
  onMouseDown,
  onDoubleClick,
  defaultWidth = 280,
}: SidebarResizeHandleProps) {
  return (
    <button
      type="button"
      aria-label="Resize sidebar"
      onMouseDown={onMouseDown}
      onDoubleClick={onDoubleClick}
      className="group/resizer absolute -right-1.5 top-0 bottom-0 w-3 cursor-col-resize z-30 flex items-center justify-center border-0 bg-transparent p-0 hover:bg-primary/20 active:bg-primary/30 transition-colors select-none"
      title={`Drag left/right to resize width (double-click to reset to ${defaultWidth}px)`}
    >
      <div className="h-8 w-1 rounded-full bg-border-hover group-hover/resizer:bg-primary group-hover/resizer:w-1.5 transition-all shadow-xs" />
    </button>
  );
}
