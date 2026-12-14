import dynamic from "next/dynamic";

export const LazyMonaco = dynamic(() => import("@/components/MonacoYaml"), {
  ssr: false,
  loading: () => (
    <div className="flex h-56 items-center justify-center text-xs text-text-secondary">
      Loading Editor...
    </div>
  ),
});
