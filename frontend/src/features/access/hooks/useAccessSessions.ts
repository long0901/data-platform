import { useQuery } from "@tanstack/react-query";
import { fetchActiveSessions, type ActiveSession } from "@/lib/accessGovernanceApi";
import { accessKeys } from "@/features/access/api/accessKeys";

export function useAccessSessions(enabled = true) {
  return useQuery<ActiveSession[]>({
    queryKey: accessKeys.sessions(),
    queryFn: ({ signal }) => fetchActiveSessions(signal),
    enabled,
    refetchInterval: 10_000,
  });
}
