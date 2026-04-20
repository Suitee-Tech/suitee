import { useQuery } from "@tanstack/react-query";
import { dealQueryKey, fetchDeal } from "../queries/deals";

export function useDealQuery(id: string | undefined) {
  return useQuery({
    queryKey: id ? dealQueryKey(id) : ["deal", ""] as const,
    queryFn: () => fetchDeal(id ?? ""),
    enabled: Boolean(id),
  });
}

