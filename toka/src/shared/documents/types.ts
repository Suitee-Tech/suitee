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
  | "analysis"
  | "maintenance"
  | "financial"
  | "general";

export type DocumentSource =
  | "toca-deal"
  | "toca-core"
  | "toca-financial"
  | "toca-ops"
  | "toca-comm"
  | "portal"
  | "manual";

export type DocumentPersistenceStatus = "pending" | "stored" | "failed";

/**
 * Critério da análise de crédito/due diligence ao qual o arquivo serve de
 * evidência. Permite rotular o documento pelo que ele realmente comprova
 * ("CND", "Score", "Parecer") em vez de um nome de arquivo cru.
 */
export type AnalysisCriterion = "score" | "cnd" | "legal_opinion" | "income";

export const ANALYSIS_CRITERIA: readonly AnalysisCriterion[] = ["score", "cnd", "legal_opinion", "income"] as const;

export const ANALYSIS_CRITERION_LABELS: Record<AnalysisCriterion, string> = {
  score: "Score",
  cnd: "CND",
  legal_opinion: "Parecer",
  income: "Renda",
};

export function isCompanyPartyLike(party?: { kind?: string; document?: string } | null): boolean {
  if (!party) return false;
  if (party.kind === "company") return true;
  return String(party.document ?? "").replace(/\D/g, "").length === 14;
}

export function criteriaForParty(party?: { kind?: string; document?: string } | null): readonly AnalysisCriterion[] {
  return isCompanyPartyLike(party) ? (["cnd", "legal_opinion"] as const) : ANALYSIS_CRITERIA;
}

export function countFilledCriteriaForParty(party: {
  kind?: string;
  document?: string;
  due_diligence?: {
    score_serasa?: unknown;
    cnd_status?: unknown;
    legal_opinion?: unknown;
    monthly_income?: unknown;
  } | null;
}): number {
  const dd = party.due_diligence;
  if (!dd) return 0;
  const hasValue = (value: unknown) =>
    value !== undefined && value !== null && String(value).trim() !== "";
  return criteriaForParty(party).filter((criterion) => {
    if (criterion === "score") return hasValue(dd.score_serasa);
    if (criterion === "cnd") return hasValue(dd.cnd_status);
    if (criterion === "legal_opinion") return hasValue(dd.legal_opinion);
    if (criterion === "income") return hasValue(dd.monthly_income);
    return false;
  }).length;
}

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
