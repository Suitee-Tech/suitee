import type { LucideIcon } from "lucide-react";
import { AlertCircle, CheckCircle2, Clock, File as FileIcon, PenTool, X } from "lucide-react";

/**
 * Canonical document enums + presentation metadata for Documentos /
 * Esteira / Portal. Mirrors the backend at
 * `toca-deal/internal/domain/document/document.go`. When the backend adds
 * a category or status, add the matching entry here — this is the only
 * place the FE should declare these enums.
 *
 * Components should consume helpers (`getCategoryMeta`, `getStatusMeta`)
 * instead of indexing internal maps so missing values fall back cleanly.
 */

export type DocumentCategory =
  | "contrato"
  | "aditivo"
  | "laudo"
  | "vistoria"
  | "procuracao"
  | "recibo"
  | "notificacao"
  | "financeiro"
  | "juridico"
  | "fiscal"
  | "identidade"
  | "comprovante"
  | "foto"
  | "outros";

export type DocumentStatus =
  | "rascunho"
  | "pendente"
  | "pendente_assinatura"
  | "parcialmente_assinado"
  | "assinado"
  | "expirado"
  | "cancelado";

export type SignerStatus = "pendente" | "assinado" | "recusado";

export type EntityType =
  | "contract"
  | "deal"
  | "property"
  | "lead"
  | "inspection"
  | "fiscal"
  | "checklist"
  | "general";

export type DocumentSource =
  | "toca-deal"
  | "toca-core"
  | "toca-financial"
  | "toca-ops"
  | "toca-comm"
  | "portal"
  | "manual";

/**
 * PersistenceStatus tracks where the document's bytes physically live.
 * Orthogonal to DocumentStatus — a document can be `assinado` (legally
 * signed via Clicksign) while still `pending` here during the brief
 * window between envelope_finished and PersistSignedContractPDF
 * completing. Mirrors `document.PersistenceStatus` in
 * toca-deal/internal/domain/document/document.go (Fase 3/S1).
 */
export type DocumentPersistenceStatus = "pending" | "stored" | "failed";

export const DOCUMENT_CATEGORIES: readonly DocumentCategory[] = [
  "contrato",
  "aditivo",
  "laudo",
  "vistoria",
  "procuracao",
  "recibo",
  "notificacao",
  "financeiro",
  "juridico",
  "fiscal",
  "identidade",
  "comprovante",
  "foto",
  "outros",
] as const;

export const DOCUMENT_STATUSES: readonly DocumentStatus[] = [
  "rascunho",
  "pendente",
  "pendente_assinatura",
  "parcialmente_assinado",
  "assinado",
  "expirado",
  "cancelado",
] as const;

export interface CategoryMeta {
  key: DocumentCategory;
  label: string;
  /** Tailwind classes for the badge — bg + text + border in one string. */
  badgeClass: string;
}

const CATEGORY_META: Record<DocumentCategory, CategoryMeta> = {
  contrato: {
    key: "contrato",
    label: "Contrato",
    badgeClass: "bg-primary-50 text-primary-700 border-primary-200",
  },
  aditivo: {
    key: "aditivo",
    label: "Aditivo",
    badgeClass: "bg-stage-contract/10 text-stage-contract border-stage-contract/30",
  },
  laudo: {
    key: "laudo",
    label: "Laudo",
    badgeClass: "bg-teal-50 text-teal-700 border-teal-200",
  },
  vistoria: {
    key: "vistoria",
    label: "Vistoria",
    badgeClass: "bg-status-warning-soft text-status-warning border-status-warning/30",
  },
  procuracao: {
    key: "procuracao",
    label: "Procuração",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  recibo: {
    key: "recibo",
    label: "Recibo",
    badgeClass: "bg-status-ok-soft text-status-ok border-status-ok/30",
  },
  notificacao: {
    key: "notificacao",
    label: "Notificação",
    badgeClass: "bg-status-critical-soft text-status-critical border-status-critical/30",
  },
  financeiro: {
    key: "financeiro",
    label: "Financeiro",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  juridico: {
    key: "juridico",
    label: "Jurídico",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  fiscal: {
    key: "fiscal",
    label: "Fiscal",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  identidade: {
    key: "identidade",
    label: "Identidade",
    badgeClass: "bg-violet-50 text-violet-700 border-violet-200",
  },
  comprovante: {
    key: "comprovante",
    label: "Comprovante",
    badgeClass: "bg-cyan-50 text-cyan-700 border-cyan-200",
  },
  foto: {
    key: "foto",
    label: "Foto",
    badgeClass: "bg-pink-50 text-pink-700 border-pink-200",
  },
  outros: {
    key: "outros",
    label: "Outros",
    badgeClass: "bg-muted text-foreground border-border",
  },
};

export function getCategoryMeta(category: DocumentCategory): CategoryMeta {
  return CATEGORY_META[category] ?? CATEGORY_META.outros;
}

export function getCategoryLabel(category: DocumentCategory): string {
  return getCategoryMeta(category).label;
}

/** Ordered options for select/filter dropdowns. */
export const CATEGORY_OPTIONS: ReadonlyArray<{ value: DocumentCategory; label: string }> =
  DOCUMENT_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_META[c].label }));

export interface StatusMeta {
  key: DocumentStatus;
  label: string;
  /** Tailwind classes for the badge — bg + text + border in one string. */
  badgeClass: string;
  /** Lucide icon component — render as `<Icon className="..." />`. */
  icon: LucideIcon;
}

const STATUS_META: Record<DocumentStatus, StatusMeta> = {
  rascunho: {
    key: "rascunho",
    label: "Rascunho",
    badgeClass: "bg-muted text-muted-foreground border-border",
    icon: FileIcon,
  },
  pendente: {
    key: "pendente",
    label: "Pendente",
    badgeClass: "bg-muted text-muted-foreground border-border",
    icon: Clock,
  },
  pendente_assinatura: {
    key: "pendente_assinatura",
    label: "Aguardando Assinatura",
    badgeClass: "bg-status-warning-soft text-status-warning border-status-warning/30",
    icon: Clock,
  },
  parcialmente_assinado: {
    key: "parcialmente_assinado",
    label: "Parcialmente Assinado",
    badgeClass: "bg-status-info-soft text-status-info border-status-info/30",
    icon: PenTool,
  },
  assinado: {
    key: "assinado",
    label: "Assinado",
    badgeClass: "bg-status-ok-soft text-status-ok border-status-ok/30",
    icon: CheckCircle2,
  },
  expirado: {
    key: "expirado",
    label: "Expirado",
    badgeClass: "bg-status-critical-soft text-status-critical border-status-critical/30",
    icon: AlertCircle,
  },
  cancelado: {
    key: "cancelado",
    label: "Cancelado",
    badgeClass: "bg-muted text-muted-foreground border-border",
    icon: X,
  },
};

export function getStatusMeta(status: DocumentStatus): StatusMeta {
  return STATUS_META[status] ?? STATUS_META.rascunho;
}

/**
 * Older backend payloads (and a handful of seed contracts) still emit
 * the bare "pendente" status. Display-side it should appear as
 * "Aguardando Assinatura" so operators don't see two near-identical
 * waiting buckets. Anything outside the canonical enum collapses to
 * `rascunho` rather than throwing — a bad value at the boundary
 * shouldn't break the page.
 */
export function normalizeBackendStatus(raw: string | undefined | null): DocumentStatus {
  if (!raw) return "rascunho";
  if (raw === "pendente") return "pendente_assinatura";
  if ((DOCUMENT_STATUSES as readonly string[]).includes(raw)) return raw as DocumentStatus;
  return "rascunho";
}

/**
 * The checklist (esteira) and the central document repository use
 * different taxonomies — the checklist groups by who provides the
 * document (pessoal, financeiro, imovel, juridico, outros), while the
 * Documents page groups by document type (identidade, financeiro,
 * laudo, contrato, …). This bridges them when a checklist item is
 * promoted into the central repository. Mirrors
 * `document.CategoryFromChecklistCategory` in toca-deal — keep both
 * sides aligned.
 *
 *   • pessoal   → identidade   (RG/CNH/CPF)
 *   • financeiro→ financeiro
 *   • imovel    → juridico     (escritura/matrícula/IPTU)
 *   • juridico  → juridico
 *   • outros    → outros
 */
export type ChecklistItemCategoryName =
  | "pessoal"
  | "financeiro"
  | "imovel"
  | "juridico"
  | "outros";

export function documentCategoryFromChecklistCategory(
  checklistCategory: string | undefined | null,
): DocumentCategory {
  switch (checklistCategory) {
    case "pessoal":
      return "identidade";
    case "financeiro":
      return "financeiro";
    case "imovel":
      return "juridico";
    case "juridico":
      return "juridico";
    case "outros":
      return "outros";
    default:
      return "outros";
  }
}
