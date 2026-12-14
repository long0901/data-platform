import { useQuery } from "@tanstack/react-query";
import { fetchAccessEntityScope } from "@/features/access/api/accessApi";
import { accessKeys } from "@/features/access/api/accessKeys";

export function useAccessEntityScope(enabled: boolean) {
  return useQuery({
    queryKey: accessKeys.entityScope(),
    queryFn: ({ signal }) => fetchAccessEntityScope(signal),
    enabled,
  });
}
