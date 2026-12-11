import type { DocumentChecklistItem } from "../data";
import type { DueDiligenceCriterionStatus } from "../services/deal.service";
import type { AnalysisCriterion, AnalysisLinkDTO, DocumentDTO } from "../services/document.service";
import { ANALYSIS_CRITERIA } from "./types";

function foldText(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function hasAnyKeyword(haystack: string, keywords: readonly string[]): boolean {
  return keywords.some((kw) => haystack.includes(kw));
}

/** Retorna todos os vínculos de análise normalizados (novos `analysis_links` + legado `analysis_party_id`). */
export function getDocumentAnalysisLinks(doc: Pick<DocumentDTO, "analysis_links" | "analysis_party_id" | "analysis_criterion">): AnalysisLinkDTO[] {
  const out: AnalysisLinkDTO[] = [];
  const seen = new Set<string>();

  if (doc.analysis_party_id && doc.analysis_criterion && ANALYSIS_CRITERIA.includes(doc.analysis_criterion)) {
    const key = `${doc.analysis_party_id}:${doc.analysis_criterion}`;
    seen.add(key);
    out.push({ party_id: doc.analysis_party_id, criterion: doc.analysis_criterion });
  }

  for (const link of doc.analysis_links ?? []) {
    if (!link?.party_id || !link?.criterion || !ANALYSIS_CRITERIA.includes(link.criterion)) continue;
    const key = `${link.party_id}:${link.criterion}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(link);
  }
  return out;
}

/** Indica se o documento comprova `(partyId, criterion)` — seja por upload direto ou vínculo do checklist. */
export function documentMatchesCriterion(
  doc: Pick<DocumentDTO, "analysis_links" | "analysis_party_id" | "analysis_criterion">,
  partyId: string,
  criterion: AnalysisCriterion,
): boolean {
  return getDocumentAnalysisLinks(doc).some(
    (link) => link.party_id === partyId && link.criterion === criterion,
  );
}

/** Indica se o documento está vinculado a algum critério de análise de qualquer parte ativa. */
export function isScopedAnalysisEvidenceForParties(
  doc: Pick<DocumentDTO, "analysis_links" | "analysis_party_id" | "analysis_criterion">,
  activePartyIds: Set<string>,
): boolean {
  return getDocumentAnalysisLinks(doc).some((link) => activePartyIds.has(link.party_id));
}

/** Indica se a evidência veio vinculada de outro fluxo (checklist/contrato) e não de upload direto na Análise. */
export function isChecklistLinkedDocument(doc: Pick<DocumentDTO, "entity_type">): boolean {
  return doc.entity_type !== "analysis";
}

/** Converte texto monetário brasileiro/internacional ("R$ 4.165,00", "4165.80") em inteiro em reais. */
export function parseCurrencyIntBRL(raw: string | number | null | undefined): number | undefined {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return undefined;
    return Math.round(raw);
  }
  const match = String(raw ?? "").trim().match(/\d+(?:[.,]\d+)*/);
  if (!match) return undefined;
  const token = match[0];
  const lastComma = token.lastIndexOf(",");
  const lastDot = token.lastIndexOf(".");
  let canonical = token;
  if (lastComma >= 0 && lastDot >= 0) {
    canonical =
      lastComma > lastDot
        ? token.replace(/\./g, "").replace(",", ".")
        : token.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const after = token.length - lastComma - 1;
    canonical =
      after > 0 && after <= 2
        ? `${token.slice(0, lastComma).replace(/,/g, "")}.${token.slice(lastComma + 1)}`
        : token.replace(/,/g, "");
  } else if (lastDot >= 0) {
    const dotCount = token.split(".").length - 1;
    const after = token.length - lastDot - 1;
    canonical = dotCount === 1 && after > 0 && after <= 2 ? token : token.replace(/\./g, "");
  }
  const parsed = Number(canonical);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.round(parsed);
}

const INCOME_KEYWORDS = [
  "comprovante de renda",
  "renda",
  "holerite",
  "contracheque",
  "imposto de renda",
  "declaracao de ir",
  "irpf",
  "balanco",
  "faturamento",
  "proventos",
  "salario",
  "pro labore",
  "pro-labore",
  "decore",
  "carteira de trabalho",
] as const;

const SCORE_KEYWORDS = [
  "score",
  "serasa",
  "spc",
  "boa vista",
  "consulta de credito",
  "cadastro positivo",
  "registrato",
  "scr",
] as const;

const CND_KEYWORDS = [
  "cnd",
  "certidao negativa",
  "certidoes negativas",
  "certidao de debitos",
  "regularidade fiscal",
  "cndt",
  "debitos",
  "receita federal",
  "sefaz",
  "iptu",
] as const;

const LEGAL_OPINION_KEYWORDS = [
  "parecer",
  "distribuidor",
  "protesto",
  "contrato social",
  "procuracao",
  "matricula",
  "escritura",
  "onus",
  "acoes civeis",
  "antecedentes",
] as const;

const CIVIL_CERT_EXCLUSIONS = [
  "nascimento",
  "casamento",
  "obito",
  "estado civil",
] as const;

/** Sugere em ordem de relevância quais critérios da Análise conversam com este item do checklist. */
export function suggestCriteriaForChecklistItem(
  item: Pick<DocumentChecklistItem, "name" | "category" | "fileName" | "requestedFields">,
  allowedCriteria: readonly AnalysisCriterion[] = ANALYSIS_CRITERIA,
): AnalysisCriterion[] {
  const parts = [
    item.name ?? "",
    item.fileName ?? "",
    ...(item.requestedFields ?? []).map((f) => `${f.label ?? ""} ${f.key ?? ""}`),
  ];
  const haystack = foldText(parts.join(" "));
  const matches: AnalysisCriterion[] = [];
  const add = (criterion: AnalysisCriterion) => {
    if (allowedCriteria.includes(criterion) && !matches.includes(criterion)) {
      matches.push(criterion);
    }
  };

  if (
    hasAnyKeyword(haystack, INCOME_KEYWORDS) ||
    ((haystack.includes("extrato") || haystack.includes("fgts")) &&
      !haystack.includes("residencia"))
  ) {
    add("income");
  }
  if (hasAnyKeyword(haystack, SCORE_KEYWORDS)) {
    add("score");
  }
  const isCivilCert = hasAnyKeyword(haystack, CIVIL_CERT_EXCLUSIONS);
  if (!isCivilCert && hasAnyKeyword(haystack, CND_KEYWORDS)) {
    add("cnd");
  }
  if (!isCivilCert && hasAnyKeyword(haystack, LEGAL_OPINION_KEYWORDS)) {
    add("legal_opinion");
  }

  if (matches.length === 0) {
    const category = foldText(item.category ?? "");
    if (category === "financeiro") add("income");
    else if (category === "juridico" && !isCivilCert) add("legal_opinion");
  }
  return matches;
}

export interface CriterionOcrSuggestion {
  criterion: AnalysisCriterion;
  rawValue: string;
  numericValue?: number;
  displayValue: string;
  confidence: number;
  evidence?: string;
}

/** Lê da extração OCR do documento um valor sugerido diretamente para o critério da Análise. */
export function extractCriterionSuggestionFromDocument(
  doc: DocumentDTO | undefined,
  criterion: AnalysisCriterion,
): CriterionOcrSuggestion | null {
  const fields = doc?.extraction?.fields;
  if (!fields || fields.length === 0) return null;

  if (criterion === "income") {
    const field = fields.find(
      (f) => f.name === "monthly_income" || f.target === "party.due_diligence.monthly_income",
    );
    if (!field || !field.value?.trim()) return null;
    const numeric = parseCurrencyIntBRL(field.value);
    if (!numeric || numeric < 1 || numeric > 10_000_000) return null;
    return {
      criterion: "income",
      rawValue: String(numeric),
      numericValue: numeric,
      displayValue: numeric.toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
        maximumFractionDigits: 0,
      }),
      confidence: field.confidence ?? 0,
      evidence: field.evidence,
    };
  }

  if (criterion === "score") {
    const field = fields.find(
      (f) => f.name === "score_serasa" || f.target === "party.due_diligence.score_serasa",
    );
    if (!field || !field.value?.trim()) return null;
    const digits = field.value.replace(/\D/g, "");
    const score = digits ? Number(digits) : Number.NaN;
    if (!Number.isFinite(score) || score < 0 || score > 1000) return null;
    return {
      criterion: "score",
      rawValue: String(score),
      numericValue: score,
      displayValue: `${score} pts`,
      confidence: field.confidence ?? 0,
      evidence: field.evidence,
    };
  }

  if (criterion === "cnd") {
    const field = fields.find(
      (f) => f.name === "cnd_status" || f.target === "party.due_diligence.cnd_status",
    );
    const val = field?.value?.trim();
    if (!field || !val) return null;
    return {
      criterion: "cnd",
      rawValue: val,
      displayValue: val,
      confidence: field.confidence ?? 0,
      evidence: field.evidence,
    };
  }

  return null;
}

/** Encontra o DocumentDTO correspondente a um item do checklist usando FK explícita ou file_url. */
export function findDocumentForChecklistItem(
  documents: readonly DocumentDTO[],
  item: Pick<DocumentChecklistItem, "id" | "fileUrl" | "fileName">,
): DocumentDTO | undefined {
  return (
    documents.find((doc) => doc.checklist_item_id === item.id) ??
    documents.find((doc) => doc.file_url?.includes(`/checklist/${item.id}/download`)) ??
    (item.fileUrl ? documents.find((doc) => doc.file_url === item.fileUrl) : undefined)
  );
}

const CND_REJECTED_KEYWORDS = ["irregular", "reprov", "impeditiv", "positiva definitiva"] as const;
const CND_IN_REVIEW_KEYWORDS = ["com pend", "com ress", "em emissao", "aguardando"] as const;
const CND_APPROVED_KEYWORDS = ["sem pend", "negativa", "nada consta"] as const;
const OPINION_REJECTED_KEYWORDS = [
  "reprov",
  "inviavel",
  "negado",
  "nao aprov",
  "desaprov",
  "desfavorav",
  "nao favorav",
] as const;
const OPINION_APPROVED_KEYWORDS = ["aprov", "viavel", "favoravel"] as const;
const OPINION_IN_REVIEW_KEYWORDS = ["complement", "em analise", "aguardando", "pendente", "ressalva"] as const;

/**
 * Infere o status de revisão (`approved` / `in_review` / `rejected`) a partir do valor
 * selecionado em CND ou Parecer, respeitando a semântica de Certidão Negativa no Brasil
 * ("Negativa" e "Positiva com efeito de negativa" = sem débitos exigíveis -> aprovado).
 */
export function inferCriterionStatusFromValue(
  criterion: AnalysisCriterion,
  rawValue: string | number | undefined | null,
): DueDiligenceCriterionStatus | null {
  if (rawValue === undefined || rawValue === null) return null;
  const normalized = foldText(String(rawValue));
  if (!normalized) return null;

  if (criterion === "legal_opinion") {
    if (hasAnyKeyword(normalized, OPINION_REJECTED_KEYWORDS)) return "rejected";
    if (hasAnyKeyword(normalized, OPINION_APPROVED_KEYWORDS)) return "approved";
    if (hasAnyKeyword(normalized, OPINION_IN_REVIEW_KEYWORDS)) return "in_review";
    return null;
  }

  if (criterion === "cnd") {
    if (hasAnyKeyword(normalized, CND_REJECTED_KEYWORDS)) return "rejected";
    if (hasAnyKeyword(normalized, CND_IN_REVIEW_KEYWORDS)) return "in_review";
    // "Positiva" isolada (sem efeito de negativa) indica apontamentos em aberto.
    if (normalized.includes("positiva") && !normalized.includes("efeito de negativa")) {
      return "in_review";
    }
    if (normalized === "ok" || normalized === "regular" || hasAnyKeyword(normalized, CND_APPROVED_KEYWORDS)) {
      return "approved";
    }
    return null;
  }

  return null;
}
