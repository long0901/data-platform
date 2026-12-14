import { useQuery } from "@tanstack/react-query";
import { fetchAccessOverview } from "@/features/access/api/accessApi";
import { accessKeys } from "@/features/access/api/accessKeys";

export function useAccessOverview() {
  return useQuery({
    queryKey: accessKeys.overview(),
    queryFn: ({ signal }) => fetchAccessOverview(signal),
    staleTime: 30_000,
  });
}
