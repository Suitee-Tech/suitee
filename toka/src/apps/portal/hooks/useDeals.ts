import { useQuery } from "@tanstack/react-query";
import { portalService } from "../../../app/services/portal.service";
import type { DealDTO } from "../../../app/services/deal.service";
import { usePortalAuth } from "../context/PortalAuthContext";
import { portalKeys } from "./queryKeys";

export const fetchPortalDeals = async (): Promise<DealDTO[]> => {
  const data = await portalService.getDeals();
  return Array.isArray(data) ? (data as DealDTO[]) : [];
};

export const fetchPortalDeal = async (dealId: string): Promise<DealDTO> => {
  return (await portalService.getDealById(dealId)) as DealDTO;
};

export function usePortalDealsQuery() {
  const { isAuthenticated } = usePortalAuth();
  return useQuery({
    queryKey: portalKeys.deals(),
    queryFn: fetchPortalDeals,
    enabled: isAuthenticated,
  });
}

export function usePortalDealQuery(dealId: string | undefined) {
  const { isAuthenticated } = usePortalAuth();
  return useQuery({
    queryKey: dealId ? portalKeys.deal(dealId) : ([...portalKeys.all(), "deal", ""] as const),
    queryFn: () => fetchPortalDeal(dealId ?? ""),
    enabled: isAuthenticated && Boolean(dealId),
  });
}
