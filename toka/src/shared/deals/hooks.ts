import { useQuery } from "@tanstack/react-query";
import { dealQueryKey, dealsListQueryKey, fetchDeal, fetchDealsList } from "./queries";

export function useDealQuery(id: string | undefined) {
  return useQuery({
    queryKey: id ? dealQueryKey(id) : (["deal", ""] as const),
    queryFn: () => fetchDeal(id ?? ""),
    enabled: Boolean(id),
  });
}

export function useDealsQuery(limit = 100, offset = 0) {
  return useQuery({
    queryKey: dealsListQueryKey(limit, offset),
    queryFn: () => fetchDealsList(limit, offset),
  });
}

