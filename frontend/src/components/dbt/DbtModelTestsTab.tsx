"use client";

import React from "react";
import { ShieldCheck, CheckCircle2, XCircle, AlertTriangle, Play, RefreshCw, Layers } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ModelTestsResponse } from "@/lib/api";

interface DbtModelTestsTabProps {
  modelName: string;
  testsData: ModelTestsResponse | null;
  loading: boolean;
  runningTest: boolean;
  onRefresh: () => void;
  onRunTest: () => void;
  onEditModel: () => void;
}

export const DbtModelTestsTab: React.FC<DbtModelTestsTabProps> = ({
  modelName,
  testsData,
  loading,
  runningTest,
  onRefresh,
  onRunTest,
  onEditModel,
}) => {
  if (loading) {
    return (
      <div className="flex h-80 flex-col items-center justify-center gap-3 text-text-secondary">
        <RefreshCw className="size-6 animate-spin text-primary" />
        <span className="text-sm font-medium">Loading data quality tests...</span>
      </div>
    );
  }

  const tests = testsData?.tests || [];
  const summary = testsData?.summary || { total: 0, passed: 0, failed: 0 };

  return (
    <div className="flex flex-col h-full space-y-4">
      {/* Test summary banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-light p-4">
        <div className="flex items-center gap-4">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ShieldCheck className="size-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-bold text-text-primary">dbt Data Quality Tests</h4>
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-2xs font-semibold text-primary">
                {summary.total} Rules
              </span>
            </div>
            <p className="text-xs text-text-secondary">
              Defined in <code className="font-mono text-text-primary">schema.yml</code> (Generic Tests: not_null, unique, accepted_values, relationships)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={onRunTest}
            disabled={runningTest || summary.total === 0}
            className="gap-1.5 h-8 text-xs font-semibold"
          >
            {runningTest ? (
              <>
                <RefreshCw className="size-3.5 animate-spin" />
                <span>Running Tests...</span>
              </>
            ) : (
              <>
                <Play className="size-3.5 fill-current" />
                <span>Run dbt test</span>
              </>
            )}
          </Button>
          <Button variant="secondary" size="sm" onClick={onRefresh} className="h-8 gap-1.5 px-2.5 text-xs">
            <RefreshCw className="size-3.5" />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Test List Table */}
      {tests.length === 0 ? (
        <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-surface-light/30 p-6 text-center">
          <ShieldCheck className="size-8 text-text-secondary/60" />
          <div className="space-y-1 max-w-sm">
            <p className="text-sm font-semibold text-text-primary">No data tests configured yet</p>
            <p className="text-xs text-text-secondary">
              Add test rules like <code className="font-mono">not_null</code> or <code className="font-mono">unique</code> to your model so dbt can catch data anomalies automatically.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={onEditModel} className="gap-1.5 mt-2">
            <Layers className="size-3.5" />
            <span>Configure Tests in Edit Model</span>
          </Button>
        </div>
      ) : (
        <div className="flex-1 overflow-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-light text-2xs font-semibold text-text-secondary uppercase">
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Column / Target</th>
                <th className="px-4 py-3">Test Type</th>
                <th className="px-4 py-3">Test Name</th>
                <th className="px-4 py-3 text-right">Execution Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {tests.map((t, idx) => {
                const isPass = t.status === "pass";
                const isFail = t.status === "fail" || t.status === "error";
                const isWarn = t.status === "warn";
                return (
                  <tr key={idx} className="hover:bg-surface-light/50 transition-colors">
                    <td className="px-4 py-3 whitespace-nowrap">
                      {isPass && (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-success/10 px-2 py-0.5 text-2xs font-bold text-success">
                          <CheckCircle2 className="size-3.5" />
                          <span>PASS</span>
                        </span>
                      )}
                      {isFail && (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-danger/10 px-2 py-0.5 text-2xs font-bold text-danger">
                          <XCircle className="size-3.5" />
                          <span>FAIL</span>
                        </span>
                      )}
                      {isWarn && (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-warning/10 px-2 py-0.5 text-2xs font-bold text-warning">
                          <AlertTriangle className="size-3.5" />
                          <span>WARN</span>
                        </span>
                      )}
                      {!isPass && !isFail && !isWarn && (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-surface-light px-2 py-0.5 text-2xs font-medium text-text-secondary">
                          <span>CONFIGURED</span>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-text-primary">
                      {t.column}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-2xs font-semibold text-primary">
                        {t.test_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-2xs text-text-secondary">
                      <div>{t.name}</div>
                      {t.config && (
                        <div className="text-3xs text-text-secondary/70 mt-0.5">
                          {JSON.stringify(t.config)}
                        </div>
                      )}
                      {t.message && (
                        <div className="text-3xs text-danger mt-1 font-sans">{t.message}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-2xs text-text-secondary text-right">
                      {t.execution_time ? `${t.execution_time.toFixed(2)}s` : "-"}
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
};
