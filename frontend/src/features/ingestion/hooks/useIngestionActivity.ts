import { useQuery } from "@tanstack/react-query";
import { getIngestionActivity } from "@/features/ingestion/api/ingestionActivityApi";

export function useIngestionActivity(selectedSourceName: string | null) {
  return useQuery({
    queryKey: ["ingestion", "activity", selectedSourceName],
    queryFn: ({ signal }) => getIngestionActivity(selectedSourceName, signal),
    staleTime: 10_000,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  });
}
