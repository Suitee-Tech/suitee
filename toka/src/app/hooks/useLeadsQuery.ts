import { useQuery } from "@tanstack/react-query";
import { fetchLeadsList, leadsListQueryKey, type LeadsListParams } from "../queries/leads";

export function useLeadsQuery(params: LeadsListParams = {}) {
  return useQuery({
    queryKey: leadsListQueryKey(params),
    queryFn: () => fetchLeadsList(params),
  });
}

