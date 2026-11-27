/**
 * Labels canônicos de estágio e tipo de negócio usados em todo o portal.
 * Importar sempre daqui — NÃO redeclarar localmente.
 */
import type { DealStatus, DealType } from "../../../shared/services/deal.service";

export const DEAL_STAGE_LABELS: Record<DealStatus, string> = {
  NEGOTIATION: "Em Negociação",
  PROPOSAL: "Proposta",
  ANALYSIS: "Análise",
  CONTRACT: "Contrato",
  CONVERTED: "Concluído",
  CANCELLED: "Perdido",
};

export const DEAL_TYPE_LABELS: Record<DealType, string> = {
  RENT: "Locação",
  SALE: "Venda",
};
