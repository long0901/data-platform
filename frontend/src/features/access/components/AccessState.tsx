"use client";

import type { ReactNode } from "react";
import { AlertCircle, RefreshCw, Shield } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { getAccessErrorMessage } from "@/features/access/model/accessFormatters";

interface AccessStateProps {
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  children: ReactNode;
}

export function AccessState({
  isLoading,
  error,
  onRetry,
  isEmpty = false,
  emptyTitle = "No access records",
  emptyDescription = "There are no records to display yet.",
  children,
}: AccessStateProps) {
  if (isLoading) {
    return <div className="h-48 animate-pulse rounded-xl border border-border bg-surface" aria-label="Loading access data" />;
  }

  if (error) {
    return (
      <section className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-error/30 bg-error/5 p-6 text-center" role="alert">
        <AlertCircle size={20} className="text-error" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-text-primary">Could not load access data</p>
          <p className="mt-1 text-xs text-text-secondary">{getAccessErrorMessage(error)}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={onRetry} className="gap-1.5">
          <RefreshCw size={13} /> Retry
        </Button>
      </section>
    );
  }

  if (isEmpty) {
    return (
      <div className="flex h-full min-h-empty-state flex-col items-center justify-center text-center p-8">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-surface border border-border shadow-xs mb-4">
          <Shield size={28} className="text-primary" />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-text-primary mb-1">{emptyTitle}</h1>
        <p className="max-w-md text-xs text-text-secondary mb-4">{emptyDescription}</p>
        <p className="text-2xs text-text-disabled">Use the &quot;+ New&quot; button in the catalog to provision a new database role.</p>
      </div>
    );
  }

  return children;
}
