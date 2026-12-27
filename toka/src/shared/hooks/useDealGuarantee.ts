import { useQuery } from "@tanstack/react-query";
import { useOptionalAuth } from "../context/AuthContext";
import { guaranteeService, type GuaranteeView } from "../services/guarantee.service";

export const dealGuaranteeQueryKey = (dealId: string, tenantId?: string | null) =>
  ["deal-guarantee", tenantId ?? "no-tenant", dealId] as const;

export function useDealGuarantee(dealId?: string | null, enabled = true) {
  const tenantId = useOptionalAuth()?.user?.current_company_id;
  return useQuery<GuaranteeView | null>({
    queryKey: dealGuaranteeQueryKey(dealId ?? "", tenantId),
    queryFn: async () => {
      if (!dealId) return null;
      try {
        return await guaranteeService.getForDeal(dealId);
      } catch (err: unknown) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 404) return null;
        throw err;
      }
    },
    enabled: Boolean(dealId) && enabled,
    staleTime: 20_000,
    retry: (count, err) => {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 403 || status === 404) return false;
      return count < 2;
    },
  });
}
