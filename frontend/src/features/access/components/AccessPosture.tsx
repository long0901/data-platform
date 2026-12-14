"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, ExternalLink, RefreshCw, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { getAccessErrorMessage, getAccessPosture, formatAccessCheckedAt } from "@/features/access/model/accessFormatters";
import type { AccessOverview } from "@/features/access/model/accessTypes";

interface AccessPostureProps {
  overview?: AccessOverview;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  onOpenSessions?: () => void;
  onInspectRole?: (roleName: string) => void;
}

const postureCopy = {
  healthy: { label: "Healthy", tone: "text-success", icon: CheckCircle2 },
  warning: { label: "Review needed", tone: "text-warning", icon: AlertTriangle },
  critical: { label: "Critical findings", tone: "text-error", icon: ShieldAlert },
  limited: { label: "Limited checks", tone: "text-text-secondary", icon: AlertTriangle },
};

export function AccessPosture({
  overview,
  isLoading,
  error,
  onRetry,
  onOpenSessions,
  onInspectRole,
}: AccessPostureProps) {
  const [showFindings, setShowFindings] = useState(false);

  if (isLoading && !overview) {
    return <div className="h-20 animate-pulse rounded-xl border border-border bg-surface" aria-label="Loading access posture" />;
  }

  if (error && !overview) {
    return (
      <section className="flex flex-col gap-3 rounded-xl border border-error/30 bg-error/5 p-4 sm:flex-row sm:items-center sm:justify-between" role="alert">
        <div>
          <p className="text-sm font-semibold text-error">Unable to verify access posture</p>
          <p className="mt-1 text-xs text-text-secondary">{getAccessErrorMessage(error)}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={onRetry} className="gap-1.5 self-start sm:self-auto">
          <RefreshCw size={13} /> Retry
        </Button>
      </section>
    );
  }

  if (!overview) return null;

  const posture = getAccessPosture(overview.counts, overview.evaluated_checks);
  const copy = postureCopy[posture];
  const Icon = copy.icon;
  const totalFindings = overview.findings.length;

  return (
    <section className="rounded-xl border border-border bg-surface p-4 space-y-3" aria-label="Access posture">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <Icon size={19} className={`mt-0.5 shrink-0 ${copy.tone}`} aria-hidden="true" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-text-secondary">Access posture</span>
              <span className={`text-sm font-semibold ${copy.tone}`}>{copy.label}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
              <span>{overview.counts.critical_findings} critical</span>
              <span>·</span>
              <span>{overview.counts.warning_findings} warnings</span>
              <span>·</span>
              {onOpenSessions ? (
                <button
                  type="button"
                  onClick={onOpenSessions}
                  className="font-semibold text-primary hover:underline transition-colors"
                >
                  {overview.counts.live_sessions} live sessions
                </button>
              ) : (
                <span>{overview.counts.live_sessions} live sessions</span>
              )}
            </div>
            <p className="mt-1 text-2xs text-text-secondary">
              {overview.evaluated_checks.length} policy check{overview.evaluated_checks.length === 1 ? "" : "s"} evaluated
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-2xs text-text-secondary">
          <span>{overview.counts.expiring_credentials} expiring credentials</span>
          <span>Last checked {formatAccessCheckedAt(overview.generated_at)}</span>
          {totalFindings > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowFindings(!showFindings)}
              className="h-7 text-xs gap-1"
            >
              <span>{showFindings ? "Hide findings" : `View findings (${totalFindings})`}</span>
              {showFindings ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </Button>
          )}
        </div>
      </div>

      {showFindings && totalFindings > 0 && (
        <div className="pt-2 border-t border-border space-y-2">
          {overview.findings.map((f) => (
            <div
              key={f.id}
              className="flex items-start justify-between gap-3 rounded-lg border border-border bg-surface-light p-2.5 text-xs"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  size={14}
                  className={f.severity === "critical" ? "text-error mt-0.5" : "text-warning mt-0.5"}
                />
                <div>
                  <div className="font-semibold text-text-primary">
                    <span className="font-mono">{f.principal}</span>: {f.title}
                  </div>
                  <div className="text-text-secondary text-2xs mt-0.5">{f.detail}</div>
                </div>
              </div>
              {onInspectRole && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onInspectRole(f.principal)}
                  className="h-6 px-2 text-3xs gap-1 shrink-0"
                >
                  <span>Matrix</span>
                  <ExternalLink size={10} />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
