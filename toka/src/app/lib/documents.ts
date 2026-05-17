import type { LucideIcon } from "lucide-react";
import { AlertCircle, CheckCircle2, Clock, File as FileIcon, PenTool, X } from "lucide-react";
import { t } from "./i18n";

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

// Visual presentation (badge colour) is tied to the value enum and
// stays in code. The human-readable label flows through the i18n
// shim (`t("documents.category.<key>")`) so future locale switching
// only requires adding a new dictionary in lib/i18n/.
const CATEGORY_BADGE_CLASSES: Record<DocumentCategory, string> = {
  contrato: "bg-primary-50 text-primary-700 border-primary-200",
  aditivo: "bg-stage-contract/10 text-stage-contract border-stage-contract/30",
  laudo: "bg-teal-50 text-teal-700 border-teal-200",
  vistoria: "bg-status-warning-soft text-status-warning border-status-warning/30",
  procuracao: "bg-sky-50 text-sky-700 border-sky-200",
  recibo: "bg-status-ok-soft text-status-ok border-status-ok/30",
  notificacao: "bg-status-critical-soft text-status-critical border-status-critical/30",
  financeiro: "bg-emerald-50 text-emerald-700 border-emerald-200",
  juridico: "bg-indigo-50 text-indigo-700 border-indigo-200",
  fiscal: "bg-amber-50 text-amber-700 border-amber-200",
  identidade: "bg-violet-50 text-violet-700 border-violet-200",
  comprovante: "bg-cyan-50 text-cyan-700 border-cyan-200",
  foto: "bg-pink-50 text-pink-700 border-pink-200",
  outros: "bg-muted text-foreground border-border",
};

function buildCategoryMeta(key: DocumentCategory): CategoryMeta {
  return {
    key,
    label: t(`documents.category.${key}`),
    badgeClass: CATEGORY_BADGE_CLASSES[key],
  };
}

const CATEGORY_META: Record<DocumentCategory, CategoryMeta> = DOCUMENT_CATEGORIES.reduce(
  (acc, c) => {
    acc[c] = buildCategoryMeta(c);
    return acc;
  },
  {} as Record<DocumentCategory, CategoryMeta>,
);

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

// Same pattern as CATEGORY: badge + icon stay in code (visual taxonomy);
// label flows through the i18n shim.
const STATUS_BADGE_AND_ICON: Record<DocumentStatus, { badgeClass: string; icon: LucideIcon }> = {
  rascunho: {
    badgeClass: "bg-muted text-muted-foreground border-border",
    icon: FileIcon,
  },
  pendente: {
    badgeClass: "bg-muted text-muted-foreground border-border",
    icon: Clock,
  },
  pendente_assinatura: {
    badgeClass: "bg-status-warning-soft text-status-warning border-status-warning/30",
    icon: Clock,
  },
  parcialmente_assinado: {
    badgeClass: "bg-status-info-soft text-status-info border-status-info/30",
    icon: PenTool,
  },
  assinado: {
    badgeClass: "bg-status-ok-soft text-status-ok border-status-ok/30",
    icon: CheckCircle2,
  },
  expirado: {
    badgeClass: "bg-status-critical-soft text-status-critical border-status-critical/30",
    icon: AlertCircle,
  },
  cancelado: {
    badgeClass: "bg-muted text-muted-foreground border-border",
    icon: X,
  },
};

const STATUS_META: Record<DocumentStatus, StatusMeta> = DOCUMENT_STATUSES.reduce(
  (acc, s) => {
    acc[s] = {
      key: s,
      label: t(`documents.status.${s}`),
      badgeClass: STATUS_BADGE_AND_ICON[s].badgeClass,
      icon: STATUS_BADGE_AND_ICON[s].icon,
    };
    return acc;
  },
  {} as Record<DocumentStatus, StatusMeta>,
);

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
