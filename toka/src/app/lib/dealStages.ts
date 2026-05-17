import type { LucideIcon } from "lucide-react";
import { ArrowRightLeft, CheckCircle2, FileCheck, PenTool, UploadCloud, XCircle } from "lucide-react";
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
  icon: LucideIcon;
  /** Tailwind class for the badge/text foreground in the Esteira UI. */
  colorClass: string;
  /** Tailwind class for the badge/icon background in the Esteira UI. */
  bgClass: string;
}

const STAGE_META: Record<DealStatus, StageMeta> = {
  NEGOTIATION: {
    key: "NEGOTIATION",
    label: "Em Negociação",
    accent: "slate",
    description: "Conversas iniciais e visitas",
    icon: ArrowRightLeft,
    colorClass: "text-muted-foreground",
    bgClass: "bg-muted",
  },
  PROPOSAL: {
    key: "PROPOSAL",
    label: "Proposta",
    accent: "blue",
    description: "Proposta enviada e aguardando resposta",
    icon: FileCheck,
    colorClass: "text-primary-500",
    bgClass: "bg-primary-50",
  },
  ANALYSIS: {
    key: "ANALYSIS",
    label: "Análise",
    accent: "amber",
    description: "Documentação em análise",
    icon: UploadCloud,
    colorClass: "text-status-warning",
    bgClass: "bg-status-warning-soft",
  },
  CONTRACT: {
    key: "CONTRACT",
    label: "Contrato",
    accent: "purple",
    description: "Contrato pronto para assinatura",
    icon: PenTool,
    colorClass: "text-stage-contract",
    bgClass: "bg-stage-contract/10",
  },
  CONVERTED: {
    key: "CONVERTED",
    label: "Concluído",
    accent: "emerald",
    description: "Negócio concluído com sucesso",
    icon: CheckCircle2,
    colorClass: "text-status-ok",
    bgClass: "bg-status-ok-soft",
  },
  CANCELLED: {
    key: "CANCELLED",
    label: "Perdido",
    accent: "rose",
    description: "Negócio cancelado",
    icon: XCircle,
    colorClass: "text-status-critical",
    bgClass: "bg-status-critical-soft",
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

/**
 * PT-BR labels used in `DealStage` (CRMContext) ←→ canonical `DealStatus`.
 * Useful when only the Portuguese label is in scope and we need the matching
 * metadata — e.g. the Kanban columns in Esteira.tsx, which key off the PT-BR
 * stage value embedded in `EsteiraDeal.stage`.
 */
const LABEL_TO_STATUS = MAIN_STAGES.concat("CANCELLED").reduce<Record<string, DealStatus>>(
  (acc, status) => {
    acc[STAGE_META[status].label] = status;
    return acc;
  },
  {},
);

export function getStageMetaByLabel(label: string): StageMeta | undefined {
  const status = LABEL_TO_STATUS[label];
  return status ? STAGE_META[status] : undefined;
}

/** Ordered metadata for the linear pipeline (no CANCELLED). */
export const MAIN_STAGE_METAS: readonly StageMeta[] = MAIN_STAGES.map(getStageMeta);

/** All stages including CANCELLED (Perdido) for Kanban/list rendering. */
export const ALL_STAGE_METAS: readonly StageMeta[] = [...MAIN_STAGE_METAS, STAGE_META.CANCELLED];
