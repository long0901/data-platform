"use client";

import React, { Suspense } from "react";
import { RefreshCw } from "lucide-react";
import { IngestionStudioInner } from "@/features/ingestion/components/IngestionStudio";

export default function DatabaseSourcesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen-minus-topbar items-center justify-center bg-bg-app text-xs text-text-secondary">
          <RefreshCw className="mr-2 size-4 animate-spin text-primary" />
          Loading Ingestion Studio...
        </div>
      }
    >
      <IngestionStudioInner />
    </Suspense>
  );
}
