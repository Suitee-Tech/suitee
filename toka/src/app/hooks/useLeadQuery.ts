import { useQuery } from "@tanstack/react-query";
import { fetchLead, leadQueryKey } from "../queries/leads";

export function useLeadQuery(id: string | undefined) {
  return useQuery({
    queryKey: id ? leadQueryKey(id) : ["lead", ""] as const,
    queryFn: () => fetchLead(id ?? ""),
    enabled: Boolean(id),
  });
}

