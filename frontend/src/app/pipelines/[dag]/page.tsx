"use client";

import { use, useEffect } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

export default function PipelineDetailPage({
  params,
}: {
  params: Promise<{ dag: string }>;
}) {
  const resolvedParams = use(params);
  const dagId = decodeURIComponent(resolvedParams.dag);
  const router = useRouter();

  useEffect(() => {
    router.replace(`/pipelines?dag=${encodeURIComponent(dagId)}`);
  }, [dagId, router]);

  return (
    <div className="flex h-64 items-center justify-center">
      <div className="flex items-center gap-3 text-sm text-text-secondary">
        <RefreshCw className="size-5 animate-spin text-primary" />
        <span>Opening Pipeline Studio for {dagId}...</span>
      </div>
    </div>
  );
}
