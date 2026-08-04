import { useMemo } from "react";
import type { Lead, Property } from "../../../shared/data";
import { useDealsContext } from "../../../shared/context/DealsContext";
import { useLeadsContext } from "../../../shared/context/LeadsContext";
import { usePropertiesContext } from "../../../shared/context/PropertiesContext";
import type { DealStage, EsteiraDeal } from "../../../shared/deals/types";

const dealStatusReverseMap: Record<string, DealStage> = {
  NEGOTIATION: "Em Negociação",
  PROPOSAL: "Proposta",
  ANALYSIS: "Análise",
  CONTRACT: "Contrato",
  CONVERTED: "Concluído",
  CANCELLED: "Perdido",
};

const mapDealToEsteiraDeal = (deal: any, properties: Property[], leads: Lead[]): EsteiraDeal => {
  const property = properties.find((p) => p.id === deal.property_id);
  const client = leads.find((l) => l.id === deal.customer_id);

  const proposals: Array<{ id?: string; status?: string; counter_value?: number; created_at?: string }> =
    Array.isArray(deal.proposals) ? deal.proposals : [];
  const latestCounter = proposals
    .slice()
    .reverse()
    .find((p) => p.status === "COUNTER_OFFER");
  const hasCounterOffer = !!latestCounter;

  return {
    id: deal.id,
    displayId: deal.display_id,
    client: client?.name || "Cliente Desconhecido",
    client_email: client?.email || "",
    client_phone: client?.phone || "",
    client_doc: (client as any)?.document || "",
    clientId: client?.id,
    ownerId: deal.owner_id,
    property: property?.title || "Imóvel Desconhecido",
    propertyId: property?.id,
    type: deal.type === "SALE" ? "Venda" : "Locação",
    value: deal.value,
    commission: deal.commission,
    brokerParticipations: deal.broker_participations,
    stage: dealStatusReverseMap[deal.status] || "Em Negociação",
    date: new Date(deal.updated_at).toLocaleDateString("pt-BR"),
    created_at: deal.created_at,
    avatarUrl: client?.avatar || "",
    alerts: [],
    brokerId: deal.broker_id,
    hasCounterOffer,
    latestCounterValue: latestCounter?.counter_value,
    latestCounterProposalId: latestCounter?.id,
  };
};

function useEsteiraDealsData(): EsteiraDeal[] {
  const { dealDTOs } = useDealsContext();
  const { leads } = useLeadsContext();
  const { properties } = usePropertiesContext();

  return useMemo<EsteiraDeal[]>(
    () => (dealDTOs || []).map((d) => mapDealToEsteiraDeal(d, properties, leads)),
    [dealDTOs, leads, properties],
  );
}

export function useEsteiraDeals(): { deals: EsteiraDeal[] } {
  const deals = useEsteiraDealsData();
  return useMemo(() => ({ deals }), [deals]);
}
