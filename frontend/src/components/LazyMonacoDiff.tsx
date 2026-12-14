import dynamic from "next/dynamic";

export const LazyMonacoDiff = dynamic(() => import("@/components/MonacoDiff"), {
  ssr: false,
  loading: () => (
    <div className="flex h-56 items-center justify-center text-xs text-text-secondary">
      Loading Diff Editor...
    </div>
  ),
});
