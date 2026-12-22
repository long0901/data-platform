"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Save,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { DagDoc, DagRecord } from "@/lib/api";
import {
  QUICK_CUSTOM_TEMPLATES,
  describeCronInEnglish,
  getNextCronRuns,
} from "../lib/pipelineHelpers";

export function PipelineScheduleTab({
  selectedDag,
  selectedDoc,
  onUpdateSchedule,
}: {
  selectedDag: DagRecord | null;
  selectedDoc: DagDoc | null;
  onUpdateSchedule: (newSchedule: string, startDate?: string, catchup?: boolean) => Promise<void>;
  onTogglePause?: () => Promise<void>;
}) {
  const currentSchedule =
    (selectedDoc?.spec?.schedule as string | undefined) ||
    selectedDag?.timetable_summary ||
    "@daily";
  const currentStartDate = (selectedDoc?.spec?.start_date as string | undefined) || "";
  const currentCatchup = Boolean(selectedDoc?.spec?.catchup ?? false);

  const [scheduleVal, setScheduleVal] = useState(currentSchedule);
  const [startDateVal, setStartDateVal] = useState(currentStartDate);
  const [catchupVal, setCatchupVal] = useState(currentCatchup);
  const [isSaving, setIsSaving] = useState(false);

  // Advanced settings toggle
  const [showAdvanced, setShowAdvanced] = useState(Boolean(currentStartDate || currentCatchup));

  useEffect(() => {
    setScheduleVal(currentSchedule);
    setStartDateVal(currentStartDate);
    setCatchupVal(currentCatchup);
    if (currentStartDate || currentCatchup) {
      setShowAdvanced(true);
    }
  }, [currentSchedule, currentStartDate, currentCatchup]);

  const STANDARD_PRESETS = [
    { label: "@hourly", sub: "Hourly", value: "@hourly", desc: "Every hour at minute 0" },
    { label: "@daily", sub: "Daily", value: "@daily", desc: "Daily at 00:00 UTC" },
    { label: "@weekly", sub: "Weekly", value: "@weekly", desc: "Every Sunday at 00:00 UTC" },
    { label: "@monthly", sub: "Monthly", value: "@monthly", desc: "1st of every month" },
    { label: "None", sub: "Manual", value: "None", desc: "Manual trigger only" },
  ];

  const isStandardPreset = STANDARD_PRESETS.some((p) => p.value === scheduleVal);

  const hasChanges =
    scheduleVal !== currentSchedule ||
    startDateVal !== currentStartDate ||
    catchupVal !== currentCatchup;

  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
  }, [scheduleVal, selectedDag?.next_dagrun_run_after]);

  // Calculate upcoming runs projection in UTC
  const upcomingRuns = useMemo(() => {
    const dates = getNextCronRuns(scheduleVal, 4);
    return dates.map((d) => {
      const diffMs = d.getTime() - now;
      const diffHours = Math.round(diffMs / (1000 * 60 * 60));
      const diffMins = Math.round(diffMs / (1000 * 60));
      const relative =
        diffMins <= 0
          ? "due now"
          : diffMins < 60
          ? `in ${diffMins}m`
          : diffHours < 24
          ? `in ${diffHours}h`
          : `in ${Math.round(diffHours / 24)}d`;

      const utcStr = d.toISOString().replace("T", " ").substring(0, 16) + " UTC";
      const localStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      return { utc: utcStr, local: localStr, relative };
    });
  }, [scheduleVal, now]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onUpdateSchedule(scheduleVal, startDateVal, catchupVal);
    } finally {
      setIsSaving(false);
    }
  };

  const nextRunDate = selectedDag?.next_dagrun_run_after
    ? new Date(selectedDag.next_dagrun_run_after)
    : null;
  const nextRunUtcStr = nextRunDate
    ? nextRunDate.toISOString().replace("T", " ").substring(0, 16) + " UTC"
    : null;
  const nextRunLocalStr = nextRunDate
    ? `${nextRunDate.getFullYear()}-${String(nextRunDate.getMonth() + 1).padStart(2, "0")}-${String(nextRunDate.getDate()).padStart(2, "0")} ${String(nextRunDate.getHours()).padStart(2, "0")}:${String(nextRunDate.getMinutes()).padStart(2, "0")}`
    : null;
  let nextRunRelative: string | null = null;
  if (nextRunDate) {
    const diffMs = nextRunDate.getTime() - now;
    if (diffMs <= 0) nextRunRelative = "due now";
    else {
      const diffMins = Math.round(diffMs / 60000);
      const diffHours = Math.round(diffMs / 3600000);
      nextRunRelative = diffMins < 60
        ? `in ${diffMins}m`
        : diffHours < 24
          ? `in ${diffHours}h`
          : `in ${Math.round(diffHours / 24)}d`;
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-6 shadow-xs space-y-6">
      {/* 1. Header & Live Status Metrics */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary border border-primary/20">
              <Clock className="size-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-text-primary">
                Pipeline Schedule & Timetable Engine
              </h3>
              <p className="text-xs text-text-secondary">
                Configure execution frequency, cron expressions, start date, and catchup settings.
              </p>
            </div>
          </div>
          {hasChanges && (
            <span className="text-2xs font-semibold text-warning bg-warning/10 px-2.5 py-1 rounded-md border border-warning/30 animate-pulse">
              ● Unsaved changes
            </span>
          )}
        </div>

        {/* 3 Status Info Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div className="rounded-xl border border-border bg-bg/50 p-3.5 space-y-1">
            <span className="text-2xs font-semibold uppercase tracking-wider text-text-secondary">
              Active Schedule
            </span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-primary bg-primary/10 px-2 py-0.5 rounded border border-primary/20">
                {currentSchedule}
              </span>
              <span className="text-2xs text-text-secondary truncate">
                {selectedDag?.timetable_description || describeCronInEnglish(currentSchedule)}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-bg/50 p-3.5 space-y-1">
            <span className="text-2xs font-semibold uppercase tracking-wider text-text-secondary">
              Next Scheduled Run
            </span>
            {nextRunDate ? (
              <>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-text-primary truncate">
                    {nextRunUtcStr}
                  </span>
                  {nextRunRelative && (
                    <span className="rounded bg-primary/10 px-1.5 py-0.2 text-3xs font-semibold text-primary">
                      {nextRunRelative}
                    </span>
                  )}
                </div>
                <p className="text-3xs text-text-secondary truncate font-mono">
                  Local: {nextRunLocalStr}
                </p>
              </>
            ) : (
              <p className="font-mono text-xs font-semibold text-text-primary truncate">
                Scheduled on timetable
              </p>
            )}
          </div>

          <div className="rounded-xl border border-border bg-bg/50 p-3.5 space-y-1">
            <span className="text-2xs font-semibold uppercase tracking-wider text-text-secondary">
              Airflow Policy
            </span>
            <div className="flex items-center gap-2 text-xs text-text-primary font-medium pt-0.5">
              <span className="inline-flex items-center gap-1 text-success text-2xs">
                <CheckCircle2 size={12} /> max_active_runs: 1
              </span>
              <span className="text-text-disabled">•</span>
              <span className="text-2xs text-text-secondary">
                catchup: {currentCatchup ? "true" : "false"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Preset & Custom Selection (6 Cards) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-text-primary">
            Select Schedule Preset or Custom Cron
          </span>
          <span className="text-3xs text-text-secondary">
            Airflow 3 Timetable Engine
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {STANDARD_PRESETS.map((p) => {
            const isSelected = scheduleVal === p.value;
            return (
              <button
                key={p.value}
                type="button"
                onClick={() => setScheduleVal(p.value)}
                className={`flex flex-col items-start p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  isSelected
                    ? "border-primary bg-primary-light/40 ring-1 ring-primary/40"
                    : "border-border bg-bg/40 hover:bg-bg hover:border-border-hover"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="font-mono text-xs font-bold text-text-primary">
                    {p.label}
                  </span>
                  {isSelected && <CheckCircle2 className="size-3.5 text-primary" />}
                </div>
                <span className="text-3xs text-text-secondary mt-1">{p.desc}</span>
              </button>
            );
          })}

          {/* 6th Button: Custom */}
          <button
            type="button"
            onClick={() => {
              if (isStandardPreset) {
                setScheduleVal("*/15 * * * *");
              }
            }}
            className={`flex flex-col items-start p-3 rounded-xl border text-left transition-all cursor-pointer ${
              !isStandardPreset
                ? "border-primary bg-primary-light/40 ring-1 ring-primary/40"
                : "border-border bg-bg/40 hover:bg-bg hover:border-border-hover"
            }`}
          >
            <div className="flex w-full items-center justify-between">
              <span className="font-mono text-xs font-bold text-text-primary">
                Custom
              </span>
              {!isStandardPreset && <CheckCircle2 className="size-3.5 text-primary" />}
            </div>
            <span className="text-3xs text-text-secondary mt-1">
              Custom cron & intervals
            </span>
          </button>
        </div>
      </div>

      {/* Quick Custom Templates (ONLY visible when Custom is active) */}
      {!isStandardPreset && (
        <div className="rounded-xl border border-primary/20 bg-primary-light/10 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-2xs font-semibold text-primary uppercase tracking-wider">
              Quick Custom Templates
            </span>
            <span className="text-3xs text-text-secondary">Click to apply template</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_CUSTOM_TEMPLATES.map((tmpl) => {
              const isCurrent = scheduleVal === tmpl.cron;
              return (
                <button
                  key={tmpl.cron}
                  type="button"
                  onClick={() => setScheduleVal(tmpl.cron)}
                  title={`${tmpl.cron} (${tmpl.desc})`}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-2xs font-mono transition-all cursor-pointer ${
                    isCurrent
                      ? "border-primary bg-primary text-white font-semibold shadow-xs"
                      : "border-border bg-surface text-text-secondary hover:border-border-hover hover:text-text-primary"
                  }`}
                >
                  <span>{tmpl.label}</span>
                  <span className={`text-3xs opacity-75 ${isCurrent ? "text-white" : "text-text-disabled"}`}>
                    ({tmpl.cron})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Cron Expression Input */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label htmlFor="cron-expression" className="text-xs font-semibold text-text-primary">
            Cron / Timetable Expression
          </label>
          <span className="font-mono text-3xs text-text-disabled">5-field standard cron or preset</span>
        </div>
        <input
          id="cron-expression"
          type="text"
          value={scheduleVal}
          onChange={(e) => setScheduleVal(e.target.value)}
          placeholder="e.g. */15 * * * * or 0 9 * * 1-5"
          className="w-full rounded-lg border border-border bg-bg px-3 py-2 font-mono text-xs text-text-primary focus:border-primary focus:outline-none"
        />
        <div className="flex items-center gap-1.5 text-2xs text-text-secondary">
          <span className="font-medium text-primary">Summary:</span>
          <span className="font-medium text-text-primary">{describeCronInEnglish(scheduleVal)}</span>
        </div>
      </div>

      {/* 4. Advanced Settings Collapsible Accordion (Start Date & Catchup) */}
      <div className="rounded-xl border border-border/80 bg-bg/20 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAdvanced((prev) => !prev)}
          className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-bg/40 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <ChevronRight
              className={`size-3.5 transition-transform duration-200 ${
                showAdvanced ? "rotate-90 text-primary" : ""
              }`}
            />
            <span>Advanced Settings (Start Date & Catchup Policy)</span>
          </div>
          {(startDateVal || catchupVal) && (
            <span className="rounded bg-primary/10 px-2 py-0.5 text-3xs font-mono font-medium text-primary border border-primary/20">
              Customized
            </span>
          )}
        </button>

        {showAdvanced && (
          <div className="border-t border-border p-4 space-y-4 bg-surface/50">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              {/* Start Date */}
              <div className="space-y-1.5">
                <label htmlFor="schedule-start-date" className="text-xs font-semibold text-text-primary">
                  Start Date <span className="text-text-disabled font-normal">(Optional ISO Date)</span>
                </label>
                <input
                  id="schedule-start-date"
                  type="date"
                  value={startDateVal}
                  onChange={(e) => setStartDateVal(e.target.value)}
                  className="w-full rounded-lg border border-border bg-bg px-3 py-2 font-mono text-xs text-text-primary focus:border-primary focus:outline-none"
                />
                <p className="text-3xs text-text-secondary">
                  Defines the logical beginning date for the Airflow schedule intervals.
                </p>
              </div>

              {/* Catchup Switch */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-text-primary">
                  Catchup Policy
                </span>
                <div className="flex items-center justify-between rounded-lg border border-border bg-bg/50 p-2.5">
                  <div className="space-y-0.5 pr-2">
                    <span className="text-2xs font-semibold text-text-primary">
                      Backfill historical intervals
                    </span>
                    <p className="text-3xs text-text-secondary">
                      Execute missed runs between start_date and now (Default: false).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCatchupVal((prev) => !prev)}
                    className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      catchupVal ? "bg-primary" : "bg-border"
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block size-4 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                        catchupVal ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 5. Projected Execution Times */}
      {upcomingRuns.length > 0 && (
        <div className="rounded-xl border border-border bg-bg/30 p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
            <Calendar className="size-3.5 text-primary" />
            <span>Next 4 Projected Runs</span>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {upcomingRuns.map((r, i) => (
              <div
                key={i}
                className="inline-flex flex-col gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-2xs font-mono text-text-primary shadow-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-text-primary">{r.utc}</span>
                  <span className="rounded bg-primary/10 px-1.5 py-0.2 text-3xs font-semibold text-primary">
                    {r.relative}
                  </span>
                </div>
                <span className="text-3xs text-text-secondary">Local: {r.local}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. Save & Apply Footer */}
      <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
        <Button
          variant="secondary"
          size="sm"
          disabled={!hasChanges || isSaving}
          onClick={() => {
            setScheduleVal(currentSchedule);
            setStartDateVal(currentStartDate);
            setCatchupVal(currentCatchup);
          }}
          className="text-xs"
        >
          Reset
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={!hasChanges || isSaving}
          onClick={handleSave}
          className="gap-1.5 text-xs font-semibold bg-success hover:bg-success/90 border-transparent text-white"
        >
          <Save className="size-3.5" />
          <span>{isSaving ? "Updating Plan..." : "Save & Apply Schedule"}</span>
        </Button>
      </div>
    </div>
  );
}

