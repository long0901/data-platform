"use client";

import React from "react";

export interface StatusRunItem {
  id: string;
  state: string;
  date?: string | null;
  duration?: number | null;
}

interface StatusHistoryDotsProps {
  runs?: StatusRunItem[];
  limit?: number;
  size?: "sm" | "md";
  className?: string;
  onSelectRun?: (runId: string) => void;
}

export function StatusHistoryDots({
  runs = [],
  limit = 8,
  size = "sm",
  className = "",
  onSelectRun,
}: StatusHistoryDotsProps) {
  // Lấy tối đa `limit` runs gần nhất.
  // Thứ tự hiển thị: Đi từ trái sang phải (Cũ hơn -> Mới nhất).
  const slicedRuns = runs.slice(0, limit);
  const chronologicalRuns = [...slicedRuns].reverse();

  const dotSizeClass = size === "md" ? "size-2" : "size-1.5";

  const getDotStyle = (state?: string) => {
    switch (state) {
      case "success":
        return "bg-success hover:scale-125 transition-transform";
      case "failed":
      case "upstream_failed":
        return "bg-danger hover:scale-125 transition-transform";
      case "running":
        return "bg-primary animate-pulse";
      case "queued":
      case "up_for_reschedule":
        return "bg-warning hover:scale-125 transition-transform";
      case "skipped":
        return "bg-text-disabled";
      default:
        return "bg-text-secondary/50";
    }
  };

  // Nếu chưa có run nào, hiển thị 1 chấm mờ duy nhất ở sát lề trái
  if (chronologicalRuns.length === 0) {
    return (
      <div className={`flex items-center justify-start ${className}`}>
        <span
          className={`${dotSizeClass} rounded-full bg-border shrink-0 inline-block`}
          title="No execution history"
          aria-hidden="true"
        />
      </div>
    );
  }

  return (
    <div
      className={`flex items-center justify-start gap-1 shrink-0 ${className}`}
      aria-label="Execution history timeline"
    >
      {chronologicalRuns.map((run, index) => {
        const colorClass = getDotStyle(run.state);
        const dateStr = run.date
          ? new Date(run.date).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })
          : "";
        const isLatest = index === chronologicalRuns.length - 1;
        const tooltip = `${isLatest ? "[Latest Run]\n" : ""}Run ID: ${run.id}\nStatus: ${run.state.toUpperCase()}${
          dateStr ? `\nTime: ${dateStr}` : ""
        }${run.duration ? `\nDuration: ${Math.round(run.duration)}s` : ""}`;

        const isInteractive = Boolean(onSelectRun);

        return (
          <button
            type="button"
            key={run.id || `run-${index}`}
            disabled={!isInteractive}
            onClick={(e) => {
              if (isInteractive) {
                e.stopPropagation();
                onSelectRun?.(run.id);
              }
            }}
            className={`border-0 bg-transparent p-0 ${dotSizeClass} rounded-full transition-transform shrink-0 inline-block ${colorClass} ${
              isInteractive ? "cursor-pointer hover:scale-125" : ""
            }`}
            title={tooltip}
          />
        );
      })}
    </div>
  );
}
