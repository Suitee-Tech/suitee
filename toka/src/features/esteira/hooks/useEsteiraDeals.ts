import { useMemo } from "react";
import { useDealsContext } from "../../../shared/context/DealsContext";
import { useLeadsContext } from "../../../shared/context/LeadsContext";
import { usePropertiesContext } from "../../../shared/context/PropertiesContext";
import type { EsteiraDeal } from "../../../shared/deals/types";
import { mapDealToEsteiraDeal } from "../utils/mapDealToEsteiraDeal";

export function useEsteiraDeals() {
  const { dealDTOs, dealsLoading, dealsError, refreshDeals } = useDealsContext();
  const { leads, leadsLoading } = useLeadsContext();
  const { properties, propertiesLoading = false } = usePropertiesContext();
  const deals = useMemo<EsteiraDeal[]>(
    () => (dealDTOs || []).map((d) => mapDealToEsteiraDeal(d, properties, leads)),
    [dealDTOs, leads, properties],
  );
  const lookupsPending =
    dealDTOs.length > 0 &&
    ((leads.length === 0 && leadsLoading) || (properties.length === 0 && propertiesLoading));
  const loading = dealsLoading || lookupsPending;
  return useMemo(() => ({ deals, dealsLoading: loading, dealsError, refreshDeals }), [deals, loading, dealsError, refreshDeals]);
}
