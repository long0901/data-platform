import { useQuery } from "@tanstack/react-query";
import { fetchAccessIdentities } from "@/features/access/api/accessApi";
import { accessKeys } from "@/features/access/api/accessKeys";

export function useAccessIdentities(enabled: boolean) {
  return useQuery({
    queryKey: accessKeys.identities(),
    queryFn: ({ signal }) => fetchAccessIdentities(signal),
    enabled,
  });
}
