"use client";

import { useState, useMemo } from "react";
import { Activity, AlertCircle, RefreshCw, Search, Square } from "lucide-react";
import { Modal } from "@/components/ui/overlays/Modal";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfirmDangerDialog } from "@/components/ui/overlays/ConfirmDangerDialog";
import { useToast } from "@/components/ui/overlays/Toast";
import { useQueryClient } from "@tanstack/react-query";
import { useAccessSessions } from "@/features/access/hooks/useAccessSessions";
import { accessKeys } from "@/features/access/api/accessKeys";
import { terminateSession, type ActiveSession } from "@/lib/accessGovernanceApi";

interface ActiveSessionsDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ActiveSessionsDialog({ isOpen, onClose }: ActiveSessionsDialogProps) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const { data: sessions = [], isLoading, isFetching, refetch } = useAccessSessions(isOpen);

  const [terminatingPid, setTerminatingPid] = useState<number | null>(null);
  const [confirmPid, setConfirmPid] = useState<ActiveSession | null>(null);
  const [filterType, setFilterType] = useState<"all" | "active" | "slow">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const activeCount = useMemo(() => sessions.filter((s) => s.state === "active").length, [sessions]);
  const slowCount = useMemo(() => sessions.filter((s) => s.duration_seconds >= 5).length, [sessions]);

  const displayedSessions = useMemo(() => {
    let result = sessions;
    if (filterType === "active") {
      result = result.filter((s) => s.state === "active");
    } else if (filterType === "slow") {
      result = result.filter((s) => s.duration_seconds >= 5);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (s) =>
          s.usename.toLowerCase().includes(q) ||
          (s.application_name?.toLowerCase().includes(q) ?? false) ||
          (s.query?.toLowerCase().includes(q) ?? false) ||
          String(s.pid).includes(q)
      );
    }
    return result;
  }, [sessions, filterType, searchQuery]);

  const handleTerminate = async (session: ActiveSession) => {
    setTerminatingPid(session.pid);
    try {
      await terminateSession(session.pid);
      showToast(`Terminated session PID ${session.pid} (${session.usename})`, "success");
      setConfirmPid(null);
      void queryClient.invalidateQueries({ queryKey: accessKeys.sessions() });
      void queryClient.invalidateQueries({ queryKey: accessKeys.overview() });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to terminate session";
      showToast(msg, "error");
    } finally {
      setTerminatingPid(null);
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="PostgreSQL Active Sessions"
        size="lg"
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Activity size={16} className="text-primary" />
              <span className="text-xs text-text-secondary">
                Real-time connections to database <strong className="font-mono text-text-primary">dwh</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void refetch()}
                disabled={isFetching}
                className="h-7 text-xs gap-1"
              >
                <RefreshCw size={12} className={isFetching ? "animate-spin" : ""} />
                <span>Refresh</span>
              </Button>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center rounded-md border border-border bg-surface p-0.5 text-xs shadow-2xs">
              {[
                { id: "all" as const, label: "All", count: sessions.length },
                { id: "active" as const, label: "Active", count: activeCount },
                { id: "slow" as const, label: "Slow > 5s", count: slowCount },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setFilterType(pill.id)}
                  className={`rounded px-2.5 py-0.5 text-2xs font-medium transition-colors ${
                    filterType === pill.id
                      ? "bg-surface-hover text-text-primary font-semibold shadow-2xs"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {pill.label} ({pill.count})
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-text-secondary" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by user or query..."
                className="h-7 w-48 rounded-md border border-border bg-surface pl-7 pr-2.5 text-2xs text-text-primary outline-none placeholder:text-text-disabled focus:border-primary focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          {isLoading ? (
            <div className="h-40 animate-pulse rounded-lg border border-border bg-surface-light flex items-center justify-center text-xs text-text-secondary">
              Querying pg_stat_activity...
            </div>
          ) : displayedSessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center rounded-lg border border-dashed border-border">
              <Activity size={24} className="text-text-disabled mb-2" />
              <p className="text-xs font-semibold text-text-primary">No sessions match your filter</p>
              <p className="text-2xs text-text-secondary mt-0.5">
                {sessions.length === 0
                  ? "All client backend processes are currently idle or disconnected."
                  : "Try clearing search filters or changing the status pill."}
              </p>
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto rounded-lg border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-light text-2xs font-semibold uppercase tracking-wider text-text-secondary sticky top-0">
                  <tr>
                    <th className="px-3 py-2">PID</th>
                    <th className="px-3 py-2">User</th>
                    <th className="px-3 py-2">App / Client</th>
                    <th className="px-3 py-2">State</th>
                    <th className="px-3 py-2">Duration</th>
                    <th className="px-3 py-2">Current Query</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-surface">
                  {displayedSessions.map((session) => {
                    const isLongRunning = session.duration_seconds >= 10;
                    const isSlow = session.duration_seconds >= 5 && !isLongRunning;

                    return (
                      <tr key={session.pid} className="hover:bg-surface-hover/50 transition-colors">
                        <td className="px-3 py-2.5 font-mono text-2xs font-semibold text-text-primary">
                          {session.pid}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-2xs text-text-primary font-medium">
                          {session.usename}
                        </td>
                        <td className="px-3 py-2.5 text-2xs text-text-secondary">
                          <div>{session.application_name || "psql / client"}</div>
                          {session.client_addr && (
                            <div className="font-mono text-3xs text-text-disabled">{session.client_addr}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-2xs">
                          <StatusBadge
                            status={session.state === "active" ? "success" : "default"}
                            label={session.state || "idle"}
                          />
                        </td>
                        <td className="px-3 py-2.5 font-mono text-2xs">
                          {isLongRunning ? (
                            <span className="flex items-center gap-1 font-bold text-error">
                              <AlertCircle size={11} className="shrink-0 animate-pulse" />
                              <span>{session.duration_seconds.toFixed(1)}s</span>
                            </span>
                          ) : isSlow ? (
                            <span className="font-semibold text-warning">
                              {session.duration_seconds.toFixed(1)}s
                            </span>
                          ) : (
                            <span className="text-text-secondary">
                              {session.duration_seconds > 0
                                ? `${session.duration_seconds.toFixed(1)}s`
                                : "< 0.1s"}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 max-w-label-md">
                          <code
                            className="block truncate font-mono text-3xs text-text-secondary bg-surface-light px-1.5 py-0.5 rounded"
                            title={session.query ?? ""}
                          >
                            {session.query || "(idle waiting for query)"}
                          </code>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Button
                            variant="danger"
                            size="sm"
                            className="h-6 px-2 text-2xs gap-1"
                            onClick={() => setConfirmPid(session)}
                            disabled={terminatingPid === session.pid}
                          >
                            <Square size={10} />
                            <span>Kill</span>
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end pt-2 border-t border-border">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </Modal>

      {/* Confirmation Dialog before terminating session */}
      {confirmPid && (
        <ConfirmDangerDialog
          isOpen={true}
          title={`Terminate Session PID ${confirmPid.pid}`}
          description={`Terminate session for "${confirmPid.usename}"? This issues pg_terminate_backend(${confirmPid.pid}). Any running query in this connection will be rolled back immediately.`}
          confirmLabel="Terminate Session"
          submittingLabel="Terminating..."
          onConfirm={() => handleTerminate(confirmPid)}
          onClose={() => setConfirmPid(null)}
        />
      )}
    </>
  );
}
