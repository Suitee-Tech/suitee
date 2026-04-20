import { useQuery } from "@tanstack/react-query";
import { dealsListQueryKey, fetchDealsList } from "../queries/deals";

export function useDealsQuery(limit = 100, offset = 0) {
  return useQuery({
    queryKey: dealsListQueryKey(limit, offset),
    queryFn: () => fetchDealsList(limit, offset),
  });
}

