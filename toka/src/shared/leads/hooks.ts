import { useQuery } from "@tanstack/react-query";
import { fetchLead, fetchLeadsList, leadQueryKey, leadsListQueryKey, type LeadsListParams } from "./queries";

export function useLeadQuery(id: string | undefined) {
  return useQuery({
    queryKey: id ? leadQueryKey(id) : (["lead", ""] as const),
    queryFn: () => fetchLead(id ?? ""),
    enabled: Boolean(id),
  });
}

export function useLeadsQuery(params: LeadsListParams = {}) {
  return useQuery({
    queryKey: leadsListQueryKey(params),
    queryFn: () => fetchLeadsList(params),
  });
}

