"use client";

import React, { useState, useRef, useEffect, useCallback, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  side?: "right" | "top" | "bottom" | "left";
  enabled?: boolean;
}

export function Tooltip({
  content,
  children,
  side = "right",
  enabled = true,
}: TooltipProps) {
  const [isVisible, setIsVisible] = useState(false);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();

    if (side === "right") {
      setCoords({
        top: rect.top + rect.height / 2,
        left: rect.right + 8,
      });
    } else if (side === "bottom") {
      setCoords({
        top: rect.bottom + 8,
        left: rect.left + rect.width / 2,
      });
    } else if (side === "top") {
      setCoords({
        top: rect.top - 8,
        left: rect.left + rect.width / 2,
      });
    } else if (side === "left") {
      setCoords({
        top: rect.top + rect.height / 2,
        left: rect.left - 8,
      });
    }
  }, [side]);

  const handleMouseEnter = () => {
    updatePosition();
    setIsVisible(true);
  };

  const handleMouseLeave = () => {
    setIsVisible(false);
  };

  const handleFocus = () => {
    updatePosition();
    setIsVisible(true);
  };

  const handleBlur = () => {
    setIsVisible(false);
  };

  if (!enabled || !content) {
    return <>{children}</>;
  }

  const arrowClasses = {
    right: "right-full top-1/2 -translate-y-1/2 border-y-4 border-y-transparent border-r-4 border-r-gray-900",
    left: "left-full top-1/2 -translate-y-1/2 border-y-4 border-y-transparent border-l-4 border-l-gray-900",
    top: "top-full left-1/2 -translate-x-1/2 border-x-4 border-x-transparent border-t-4 border-t-gray-900",
    bottom: "bottom-full left-1/2 -translate-x-1/2 border-x-4 border-x-transparent border-b-4 border-b-gray-900",
  }[side];

  const transformStyle = {
    right: "translateY(-50%)",
    left: "translate(-100%, -50%)",
    top: "translate(-50%, -100%)",
    bottom: "translateX(-50%)",
  }[side];

  return (
    <div
      ref={triggerRef}
      className="relative flex items-center"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {children}
      {mounted &&
        isVisible &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              transform: transformStyle,
            }}
            className="pointer-events-none z-tooltip flex items-center whitespace-nowrap rounded-md bg-gray-900 px-2.5 py-1 text-xs font-medium text-white shadow-md transition-opacity duration-fast animate-in fade-in"
          >
            <span className={`absolute size-0 ${arrowClasses}`} />
            {content}
          </div>,
          document.body
        )}
    </div>
  );
}
