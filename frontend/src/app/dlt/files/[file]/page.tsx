"use client";

import { useEffect, use } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

interface PageProps {
  params: Promise<{ file: string }>;
}

export default function FileImportDetailPage({ params }: PageProps) {
  const router = useRouter();
  const resolvedParams = use(params);
  const rawFileName = decodeURIComponent(resolvedParams.file);

  useEffect(() => {
    if (rawFileName) {
      router.replace(`/dlt/files?file=${encodeURIComponent(rawFileName)}`);
    }
  }, [rawFileName, router]);

  return (
    <div className="flex h-screen-minus-topbar items-center justify-center bg-bg text-xs text-text-secondary">
      <RefreshCw className="size-4 animate-spin text-primary mr-2" />
      Redirecting to File Ingestion Studio...
    </div>
  );
}
