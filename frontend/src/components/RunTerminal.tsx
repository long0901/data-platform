"use client";

// Terminal log cho 1 DAG run — poll GET /api/dag-run/{dag}/{run}/logs.
// Control plane KHÔNG chạy dlt: đây chỉ là polling log của DAG run trên Airflow
// (worker/scheduler chạy thật). Dừng poll khi state = success|failed.
//
// Mỗi tick, Airflow phải gom lại TOÀN BỘ log của task (param offset chỉ cắt ở phía server)
// -> traffic là O(n^2) theo độ dài log. Phân trang thật bằng continuation_token của Airflow
// đã thử và phải bỏ: hỏng trong Airflow 3.3.0 (nhánh JSON trả 500, nhánh ndjson trả lại từ
// đầu log) — chi tiết đã verify nằm ở docstring airflow_client.get_task_log.
// Cách giảm tải khả thi hiện tại: nới nhịp + backoff khi log im lặng.
const POLL_INTERVAL_MS = 3000;          // trước 1500 -> giảm nửa số request
const POLL_MAX_INTERVAL_MS = 10000;     // task chạy dài, im lặng nhiều phút -> giãn dần

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, ExternalLink, RefreshCw, Square, Terminal } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { apiRunLogs } from "@/lib/api";
import { parseAnsiLine, stripAnsi } from "@/lib/ansi";
import { runtimeConfig } from "@/shared/config/runtime";

/**
 * Lọc bỏ các dòng log hệ thống rườm rà của Airflow worker/framework
 * để chỉ giữ lại các dòng thực thi nghiệp vụ cốt lõi (dbt, dlt, model/test passes/failures, errors).
 */
export function filterCleanLogs(lines: string[]): string[] {
  const result: string[] = [];
  let insideHiddenGroup = false;

  for (const rawLine of lines) {
    const stripped = stripAnsi(rawLine).trim();

    // Nhận diện các block group hạ tầng của Airflow
    if (
      stripped.includes("::group::Pre Execute") ||
      stripped.includes("::group::Log message source details") ||
      stripped.includes("::group::Post Execute")
    ) {
      insideHiddenGroup = true;
      continue;
    }

    if (insideHiddenGroup) {
      if (stripped.includes("::endgroup::")) {
        insideHiddenGroup = false;
      }
      continue;
    }

    if (stripped.includes("::endgroup::")) {
      continue;
    }

    // Lọc bỏ các dòng log khởi động chung của Airflow container
    if (
      stripped.includes("DAG bundles loaded:") ||
      stripped.includes("Filling up the DagBag") ||
      stripped.includes("Worker startup parse complete") ||
      stripped.includes("Could not configure StatsClient") ||
      stripped.startsWith("/opt/airflow/logs/")
    ) {
      continue;
    }

    result.push(rawLine);
  }

  // Nếu lọc xong rỗng (ví dụ task đang ở giai đoạn khởi động chưa sinh log nghiệp vụ), giữ log gốc
  return result.length > 0 ? result : lines;
}

export default function RunTerminal({
  dagId,
  runId,
  taskId,
  fillHeight = false,
  className = "",
  onStateChange,
  onStop,
  onResolvedTask,
}: {
  dagId: string;
  runId: string;
  taskId?: string;
  fillHeight?: boolean;
  className?: string;
  onStateChange?: (state: string) => void;
  onStop?: () => void;
  onResolvedTask?: (taskId: string) => void;
}) {
  const [lines, setLines] = useState<string[]>([]);
  const [isRaw, setIsRaw] = useState(false);
  const [state, setState] = useState("running");
  const [staleWarning, setStaleWarning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [resolvedTaskId, setResolvedTaskId] = useState<string>(taskId || "");
  const preRef = useRef<HTMLDivElement | null>(null);
  const isAutoScrollRef = useRef(true);
  const onStateChangeRef = useRef(onStateChange);
  const onResolvedTaskRef = useRef(onResolvedTask);

  useEffect(() => {
    onStateChangeRef.current = onStateChange;
    onResolvedTaskRef.current = onResolvedTask;
  }, [onStateChange, onResolvedTask]);

  const effectiveTaskId = taskId || resolvedTaskId || "";
  const displayLines = useMemo(
    () => (isRaw ? lines : filterCleanLogs(lines)),
    [isRaw, lines],
  );
  const airflowBaseUrl = runtimeConfig.airflowUrl;
  const airflowUrl = effectiveTaskId
    ? `${airflowBaseUrl}/dags/${dagId}/runs/${encodeURIComponent(runId)}/tasks/${encodeURIComponent(effectiveTaskId)}`
    : `${airflowBaseUrl}/dags/${dagId}/runs/${encodeURIComponent(runId)}`;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let offset = 0;
    let delay = POLL_INTERVAL_MS;
    let isFirstTick = true;
    isAutoScrollRef.current = true;

    async function tick() {
      try {
        const r = await apiRunLogs(dagId, runId, taskId, offset);
        if (cancelled) return;
        setStaleWarning(false);
        if (isFirstTick) {
          setLines(r.lines);
          isFirstTick = false;
        } else if (r.lines.length) {
          setLines((prev) => [...prev, ...r.lines]);
        }
        offset = r.next_offset;
        if (r.task_id && (!taskId || taskId !== r.task_id)) {
          setResolvedTaskId(r.task_id);
          onResolvedTaskRef.current?.(r.task_id);
        }
        // có dòng mới -> quay về nhịp nhanh; im lặng -> giãn dần tới mức tối đa
        delay = r.lines.length
          ? POLL_INTERVAL_MS
          : Math.min(delay * 2, POLL_MAX_INTERVAL_MS);
        setState(r.state);
        onStateChangeRef.current?.(r.state);
        if (r.state === "success" || r.state === "failed") return;
      } catch {
        if (!cancelled) setStaleWarning(true);
      }
      if (!cancelled) timer = setTimeout(tick, delay);
    }

    tick();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [dagId, runId, taskId]);

  const handleScroll = () => {
    const el = preRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isAutoScrollRef.current = distanceFromBottom <= 40;
  };

  // Auto-scroll to bottom only when user is already pinned near the bottom
  useEffect(() => {
    if (preRef.current && isAutoScrollRef.current) {
      preRef.current.scrollTop = preRef.current.scrollHeight;
    }
  }, [displayLines.length]);

  const handleCopy = async () => {
    const plainText = displayLines.map(stripAnsi).join("\n");
    if (!plainText) return;
    try {
      await navigator.clipboard.writeText(plainText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className={`flex flex-col rounded-xl border border-border bg-surface shadow-xs overflow-hidden ${
        fillHeight ? "h-full min-h-0 flex-1" : "space-y-1"
      } ${className}`}
    >
      {/* Light Console Header Bar */}
      <div className="flex items-center justify-between border-b border-border bg-surface-light px-4 py-2 text-xs font-mono shrink-0">
        <div className="flex items-center gap-2.5 truncate">
          <Terminal className="size-3.5 text-primary shrink-0" />
          <span className="text-text-secondary">
            run: <span className="font-semibold text-text-primary">{runId}</span>
          </span>
          <span className="text-text-disabled">•</span>
          <span className="text-text-secondary">
            task: <span className="font-semibold text-primary">{effectiveTaskId || "auto"}</span>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {staleWarning && (
            <span className="text-2xs text-warning flex items-center gap-1">
              <RefreshCw className="size-3 animate-spin" />
              Airflow unreachable, retrying...
            </span>
          )}

          {/* Clean / Raw Log Mode Toggle */}
          <div className="flex items-center rounded-md border border-border bg-surface p-0.5 font-sans">
            <button
              type="button"
              onClick={() => setIsRaw(false)}
              className={`rounded px-1.5 py-0.5 text-2xs font-medium transition-colors ${
                !isRaw
                  ? "bg-primary text-white shadow-2xs"
                  : "text-text-secondary hover:text-text-primary"
              }`}
              title="Show only core task execution logs"
            >
              Clean
            </button>
            <button
              type="button"
              onClick={() => setIsRaw(true)}
              className={`rounded px-1.5 py-0.5 text-2xs font-medium transition-colors ${
                isRaw
                  ? "bg-primary text-white shadow-2xs"
                  : "text-text-secondary hover:text-text-primary"
              }`}
              title="Show full raw Airflow system logs"
            >
              Raw
            </button>
          </div>

          {/* Status Indicator */}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-sans text-2xs font-medium ${
              state === "success"
                ? "bg-success-light text-success border border-success-border"
                : state === "failed"
                ? "bg-danger-light text-danger border border-danger-border"
                : "bg-warning-light text-warning-dark border border-warning-border"
            }`}
          >
            <span
              className={`size-1.5 rounded-full ${
                state === "running" ? "animate-pulse bg-warning" : "bg-current"
              }`}
            />
            {state}
          </span>

          {/* Deep link into Airflow 3 Web UI */}
          <a
            href={airflowUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 font-sans text-2xs font-medium text-text-secondary hover:text-primary hover:bg-surface-hover hover:border-primary/40 shadow-xs transition-colors"
            title="Open this task instance directly in Airflow 3 Web UI for full details"
          >
            <ExternalLink className="size-3" />
            <span>Airflow</span>
          </a>

          {/* Stop Button */}
          {onStop && (state === "running" || state === "queued") && (
            <Button
              variant="secondary"
              size="sm"
              className="h-6 gap-1 px-2 font-sans text-2xs text-danger hover:bg-danger-light border-danger/30 shadow-xs"
              onClick={onStop}
              title="Stop / Cancel this execution"
            >
              <Square className="size-2.5 fill-current" />
              <span>Stop</span>
            </Button>
          )}

          {/* Copy Logs Button */}
          <Button
            variant="secondary"
            size="sm"
            className="h-6 gap-1 px-2 font-sans text-2xs text-text-secondary hover:text-text-primary shadow-xs"
            onClick={handleCopy}
            title="Copy displayed logs to clipboard"
          >
            {copied ? (
              <>
                <Check className="size-3 text-success" />
                <span className="text-success font-medium">Copied!</span>
              </>
            ) : (
              <>
                <Copy className="size-3" />
                <span>Copy</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Light Console Output Body */}
      <div
        ref={preRef}
        onScroll={handleScroll}
        className={`overflow-auto p-4 font-mono text-xs text-terminal-fg bg-terminal-bg selection:bg-primary/20 ${
          fillHeight ? "flex-1 min-h-0 h-full" : "h-72"
        }`}
      >
        {displayLines.length === 0 ? (
          <div className="py-8 text-center text-text-muted italic">
            (waiting for execution logs from worker...)
          </div>
        ) : (
          <div className="space-y-0.5">
            {displayLines.map((line, idx) => {
              const tokens = parseAnsiLine(line);
              return (
                <div
                  key={idx}
                  className="flex items-start rounded-xs px-1 hover:bg-surface-hover transition-colors leading-relaxed"
                >
                  <span className="select-none text-2xs text-text-disabled pr-3 text-right w-8 shrink-0 font-mono pt-0.5">
                    {idx + 1}
                  </span>
                  <div className="flex-1 whitespace-pre-wrap break-all">
                    {tokens.map((token, tIdx) => (
                      <span
                        key={tIdx}
                        className={token.className}
                      >
                        {token.text}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
