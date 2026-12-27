import type {
  GuaranteeSubtype,
  GuaranteeType,
  GuaranteeWorkflowStatus,
} from "../../../../../shared/services/guarantee.service";
import type { simulateGuaranteePricing } from "../../../../../shared/lib/guaranteePricing";
import { formatCurrencyBRL } from "../../../../../shared/utils/format";

export const WORKFLOW_STATUS_OPTIONS: Array<{
  value: GuaranteeWorkflowStatus;
  label: string;
  approverOnly?: boolean;
}> = [
  { value: "DOCUMENTACAO_PENDENTE", label: "Documentação pendente" },
  { value: "EM_VALIDACAO_OCR", label: "Em validação documental" },
  { value: "EXIGENCIA_DOCUMENTAL", label: "Exigência documental" },
  { value: "EM_ANALISE_RISCO", label: "Em análise de risco" },
  { value: "APROVADA", label: "Aprovada", approverOnly: true },
  { value: "APROVADA_COM_RESSALVA", label: "Aprovada com ressalva", approverOnly: true },
  { value: "RECUSADA", label: "Recusada", approverOnly: true },
];

export const ALLOWED_WORKFLOW_TRANSITIONS: Record<GuaranteeWorkflowStatus, GuaranteeWorkflowStatus[]> = {
  RASCUNHO: ["DOCUMENTACAO_PENDENTE", "EM_VALIDACAO_OCR", "EM_ANALISE_RISCO", "EXIGENCIA_DOCUMENTAL", "APROVADA", "APROVADA_COM_RESSALVA", "RECUSADA"],
  DOCUMENTACAO_PENDENTE: ["EM_VALIDACAO_OCR", "EXIGENCIA_DOCUMENTAL", "EM_ANALISE_RISCO", "APROVADA", "APROVADA_COM_RESSALVA", "RECUSADA"],
  EM_VALIDACAO_OCR: ["EXIGENCIA_DOCUMENTAL", "EM_ANALISE_RISCO", "APROVADA", "APROVADA_COM_RESSALVA", "RECUSADA"],
  EXIGENCIA_DOCUMENTAL: ["DOCUMENTACAO_PENDENTE", "EM_VALIDACAO_OCR", "EM_ANALISE_RISCO", "RECUSADA"],
  EM_ANALISE_RISCO: ["EXIGENCIA_DOCUMENTAL", "APROVADA", "APROVADA_COM_RESSALVA", "RECUSADA"],
  APROVADA: ["EM_ANALISE_RISCO", "MINUTA_GERADA", "GARANTIA_ATIVA"],
  APROVADA_COM_RESSALVA: ["EM_ANALISE_RISCO", "MINUTA_GERADA", "GARANTIA_ATIVA"],
  RECUSADA: ["DOCUMENTACAO_PENDENTE", "EM_ANALISE_RISCO"],
  MINUTA_GERADA: ["ASSINADA", "PENDING_POST_SIGN", "GARANTIA_ATIVA"],
  ASSINADA: ["PENDING_POST_SIGN", "GARANTIA_ATIVA"],
  PENDING_POST_SIGN: ["GARANTIA_ATIVA", "GARANTIA_DESCOBERTA"],
  GARANTIA_ATIVA: ["GARANTIA_DESCOBERTA"],
  GARANTIA_DESCOBERTA: ["EM_ANALISE_RISCO", "GARANTIA_ATIVA"],
};

export const toCents = (reais?: number) =>
  typeof reais === "number" && Number.isFinite(reais) && reais > 0 ? Math.round(reais * 100) : 0;

export const fromCents = (cents?: number) =>
  typeof cents === "number" && cents > 0 ? cents / 100 : undefined;

export function formatMoveInDisplay(sim: ReturnType<typeof simulateGuaranteePricing>): string {
  if (sim.moveInCents <= 0 && sim.moveInRangeMaxCents <= 0) return "R$ 0";
  if (sim.estimateSource === "LEGAL_CAP" && sim.moveInRangeMaxCents > 0) {
    return `Até ${formatCurrencyBRL(sim.moveInRangeMaxCents / 100)}`;
  }
  if (
    sim.estimateSource === "REFERENCE_ESTIMATE" &&
    sim.moveInRangeMinCents > 0 &&
    sim.moveInRangeMaxCents > sim.moveInRangeMinCents
  ) {
    return `${formatCurrencyBRL(sim.moveInRangeMinCents / 100)} – ${formatCurrencyBRL(sim.moveInRangeMaxCents / 100)}`;
  }
  if (sim.estimateSource === "REFERENCE_ESTIMATE") {
    return `~${formatCurrencyBRL(sim.moveInCents / 100)}`;
  }
  return formatCurrencyBRL(sim.moveInCents / 100);
}

export function buildGuaranteeDetailsPayload(args: {
  selectedType: GuaranteeType;
  subtype: GuaranteeSubtype;
  providerName: string;
  registrationNumber: string;
  notaryOffice: string;
  savingsAccountSummary: string;
}): Record<string, unknown> {
  const details: Record<string, unknown> = {};
  if (
    (args.selectedType === "SEGURO_FIANCA" ||
      args.selectedType === "GARANTIA_DIGITAL" ||
      args.selectedType === "TITULO_CAPITALIZACAO" ||
      args.selectedType === "CARTA_FIANCA_BANCARIA" ||
      args.selectedType === "CESSAO_FIDUCIARIA") &&
    args.providerName.trim()
  ) {
    details.provider_name = args.providerName.trim();
  }
  if (args.selectedType === "CAUCAO" && args.subtype === "IMOVEL") {
    if (args.registrationNumber.trim()) details.registration_number = args.registrationNumber.trim();
    if (args.notaryOffice.trim()) details.notary_office = args.notaryOffice.trim();
  }
  if (args.selectedType === "CAUCAO" && args.subtype === "DINHEIRO" && args.savingsAccountSummary.trim()) {
    details.savings_account_summary = args.savingsAccountSummary.trim();
  }
  if (args.selectedType === "SEM_GARANTIA") {
    details.advance_payment_art42 = true;
  }
  return details;
}
