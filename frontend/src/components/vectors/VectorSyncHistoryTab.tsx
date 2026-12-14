"use client";

import { useQuery } from "@tanstack/react-query";
import { History, CheckCircle2, AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { apiGetVectorProfileSyncRuns, VectorProfile, VectorSyncRun } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

export function VectorSyncHistoryTab({
  matchingProfile,
}: {
  matchingProfile: VectorProfile | undefined;
}) {
  const {
    data: syncRunsData,
    isLoading,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ["vectors", "sync-runs", matchingProfile?.name],
    queryFn: ({ signal }) =>
      matchingProfile
        ? apiGetVectorProfileSyncRuns(matchingProfile.name, 30, signal)
        : Promise.resolve({ items: [] as VectorSyncRun[], total: 0 }),
    enabled: !!matchingProfile,
  });

  const syncRuns = syncRunsData?.items || [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-primary" />
          <h3 className="text-xs font-semibold text-text-primary uppercase tracking-wider">
            Vector Embedding Sync Executions
          </h3>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => refetch()}
          disabled={isFetching || !matchingProfile}
          className="h-8 gap-1.5 text-xs"
        >
          <RefreshCw size={12} className={isFetching ? "animate-spin" : ""} />
          <span>Refresh</span>
        </Button>
      </div>

      {!matchingProfile ? (
        <div className="rounded-xl border border-dashed border-border py-12 px-6 text-center space-y-2">
          <p className="text-xs font-semibold text-text-primary">
            No Vector Profile configured for this relation yet.
          </p>
          <p className="text-3xs text-text-secondary">
            Click &quot;Enable Auto-Sync&quot; above to configure automated embedding synchronization.
          </p>
        </div>
      ) : isLoading ? (
        <div className="rounded-xl border border-border bg-bg-app/40 p-8 text-center text-xs text-text-tertiary animate-pulse">
          Loading synchronization history...
        </div>
      ) : syncRuns.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-12 px-6 text-center space-y-2">
          <p className="text-xs font-semibold text-text-primary">No synchronization runs recorded yet.</p>
          <p className="text-3xs text-text-secondary">
            Click &quot;Sync&quot; in the toolbar above to trigger the first embedding batch.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-bg-app/40">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-surface/80 text-2xs uppercase text-text-secondary">
              <tr>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Started At</th>
                <th className="px-4 py-3 font-semibold">Duration</th>
                <th className="px-4 py-3 font-semibold text-right">Upserted</th>
                <th className="px-4 py-3 font-semibold text-right">Skipped</th>
                <th className="px-4 py-3 font-semibold text-right">Failed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {syncRuns.map((run: VectorSyncRun) => {
                const isSuccess = run.status === "success";
                const isRunning = run.status === "running";

                const durationStr =
                  run.finished_at && run.started_at
                    ? `${(
                        (new Date(run.finished_at).getTime() - new Date(run.started_at).getTime()) /
                        1000
                      ).toFixed(1)}s`
                    : isRunning
                    ? "In progress..."
                    : "—";

                return (
                  <tr key={run.id} className="hover:bg-surface-hover/40 transition-colors">
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-3xs font-medium ${
                          isSuccess
                            ? "bg-success-light text-success border border-success/30"
                            : isRunning
                            ? "bg-primary-light text-primary border border-primary/30 animate-pulse"
                            : "bg-danger-light text-danger border border-danger/30"
                        }`}
                      >
                        {isSuccess ? (
                          <CheckCircle2 size={10} />
                        ) : isRunning ? (
                          <RefreshCw size={10} className="animate-spin" />
                        ) : (
                          <AlertCircle size={10} />
                        )}
                        <span className="capitalize">{run.status}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-2xs text-text-primary">
                      {run.started_at ? formatDateTime(run.started_at) : "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-2xs text-text-secondary">
                      {durationStr}
                    </td>
                    <td className="px-4 py-3 font-mono text-2xs text-right font-medium text-success">
                      {run.upserted_count?.toLocaleString() ?? "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-2xs text-right text-text-tertiary">
                      {run.skipped_count?.toLocaleString() ?? "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-2xs text-right text-danger font-medium">
                      {run.failed_count?.toLocaleString() ?? "0"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
