import type { DealStatus } from "../services/deal.service";

/**
 * Canonical metadata for the deal pipeline ("esteira digital").
 *
 * Mirrors the backend enum at `toca-deal/internal/domain/deal/deal.go:14-23`.
 * Cancelled is intentionally excluded from `MAIN_STAGES` because it's a
 * terminal/lateral state, not a step in the linear flow. UIs that need to
 * render it (e.g. a stepper showing "Perdido") should special-case it via
 * `getStageMeta('CANCELLED')`.
 */
export const MAIN_STAGES: readonly DealStatus[] = [
  "NEGOTIATION",
  "PROPOSAL",
  "ANALYSIS",
  "CONTRACT",
  "CONVERTED",
] as const;

export interface StageMeta {
  key: DealStatus;
  label: string;
  /** Hex/Tailwind-friendly accent colors for the active state. */
  accent: string;
  description: string;
}

const STAGE_META: Record<DealStatus, StageMeta> = {
  NEGOTIATION: {
    key: "NEGOTIATION",
    label: "Em Negociação",
    accent: "slate",
    description: "Conversas iniciais e visitas",
  },
  PROPOSAL: {
    key: "PROPOSAL",
    label: "Proposta",
    accent: "blue",
    description: "Proposta enviada e aguardando resposta",
  },
  ANALYSIS: {
    key: "ANALYSIS",
    label: "Análise",
    accent: "amber",
    description: "Documentação em análise",
  },
  CONTRACT: {
    key: "CONTRACT",
    label: "Contrato",
    accent: "purple",
    description: "Contrato pronto para assinatura",
  },
  CONVERTED: {
    key: "CONVERTED",
    label: "Concluído",
    accent: "emerald",
    description: "Negócio concluído com sucesso",
  },
  CANCELLED: {
    key: "CANCELLED",
    label: "Perdido",
    accent: "rose",
    description: "Negócio cancelado",
  },
};

export function getStageMeta(status: DealStatus): StageMeta {
  return STAGE_META[status];
}

export function getStageIndex(status: DealStatus): number {
  return MAIN_STAGES.indexOf(status);
}

export function isCancelled(status: DealStatus): boolean {
  return status === "CANCELLED";
}
