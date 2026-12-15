import { getStageMeta } from "../deals/dealStages";
import { partyRoleLabel } from "../deals/partyLabels";
import { propertyStatusFromBackend } from "../lib/properties/mappers";
import type { DealStatus } from "../services/deal.service";

const CONTRACT_TYPE_LABELS: Record<string, string> = {
  SALE: "Venda",
  VENDA: "Venda",
  "COMPRA E VENDA": "Venda",
  RENT: "Locação",
  RENTAL: "Locação",
  LEASE: "Locação",
  LOCACAO: "Locação",
  "LOCAÇÃO": "Locação",
  ALUGUEL: "Locação",
};

const PROPERTY_CONDITION_LABELS: Record<string, string> = {
  new: "Novo",
  used: "Usado",
  under_construction: "Em construção",
};

const CAPTURE_EXCLUSIVITY_LABELS: Record<string, string> = {
  open: "Aberta",
  exclusive: "Exclusiva",
};

const PROPOSAL_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Rascunho",
  SENT: "Enviada",
  ACCEPTED: "Aceita",
  REJECTED: "Recusada",
  COUNTER_OFFER: "Contraproposta",
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  PIX: "PIX",
  CASH: "À vista",
  CREDIT_CARD: "Cartão de Crédito",
  CARD: "Cartão de Crédito",
  DEBIT_CARD: "Cartão de Débito",
  BOLETO: "Boleto bancário",
  BANK_TRANSFER: "Transferência bancária",
  TRANSFER: "Transferência bancária",
  WIRE: "Transferência bancária",
  AUTOMATIC_DEBIT: "Débito automático",
  FINANCING: "Financiamento",
  INSTALLMENTS: "Parcelado",
  MIXED: "Misto",
};

const DUE_DILIGENCE_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendente",
  IN_REVIEW: "Em análise",
  APPROVED: "Aprovado",
  REJECTED: "Reprovado",
  WAIVED: "Dispensado",
};

const CND_STATUS_LABELS: Record<string, string> = {
  OK: "Regular",
  REGULAR: "Regular",
  PENDING: "Pendente",
  IRREGULAR: "Irregular",
  EXPIRED: "Vencida",
};

const CONTRACT_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Rascunho",
  PENDING_SIGNATURE: "Aguardando assinatura",
  PARTIALLY_SIGNED: "Parcialmente assinado",
  SIGNED: "Assinado",
  ACTIVE: "Vigente",
  SUPERSEDED: "Substituído",
  EXPIRED: "Expirado",
  TERMINATED: "Encerrado",
};

const DEED_STATUS_LABELS: Record<string, string> = {
  regular: "Regular",
  irregular: "Irregular",
  pending: "Pendente",
  em_andamento: "Em andamento",
  mortgaged: "Alienado / Hipotecado",
  financed: "Financiado",
};

const SALE_PAYMENT_MODE_LABELS: Record<string, string> = {
  SINGLE: "À vista",
  CASH: "À vista",
  INSTALLMENTS: "Parcelado",
};

const SIGNATURE_PROVIDER_LABELS: Record<string, string> = {
  clicksign: "Clicksign",
  documenso: "Documenso",
  manual: "Assinatura manual",
};

const SIGNER_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pendente",
  PENDENTE: "Pendente",
  VIEWED: "Visualizado",
  OPENED: "Visualizado",
  SIGNED: "Assinou",
  ASSINADO: "Assinou",
  REFUSED: "Recusou",
  REJECTED: "Recusou",
  RECUSADO: "Recusou",
};

const EXTRA_ROLE_LABELS: Record<string, string> = {
  comprador: "Comprador",
  vendedor: "Vendedor",
  inquilino: "Inquilino",
  locatario: "Locatário",
  locador: "Locador",
  proprietario: "Proprietário",
  fiador: "Fiador",
  avalista: "Avalista",
  testemunha: "Testemunha",
  conjuge: "Cônjuge",
  procurador: "Procurador",
  representante_legal: "Representante legal",
  tutor: "Tutor",
  curador: "Curador",
  sign: "Signatário",
  captador: "Captador",
  co_captador: "Co-captador",
  visitador: "Visitador",
  atendente: "Atendente",
  fechamento: "Fechamento",
  imobiliaria: "Imobiliária",
  attorney: "Procurador",
  legal_representative: "Representante legal",
  guardian: "Tutor",
  curator: "Curador",
};

const PARTY_KIND_LABELS: Record<string, string> = {
  person: "Pessoa Física",
  pf: "Pessoa Física",
  company: "Pessoa Jurídica",
  pj: "Pessoa Jurídica",
};

const MARITAL_STATUS_LABELS: Record<string, string> = {
  single: "Solteiro(a)",
  married: "Casado(a)",
  divorced: "Divorciado(a)",
  widowed: "Viúvo(a)",
  separated: "Separado(a)",
  stable_union: "União estável",
};

function lookupMapped(
  raw: string | null | undefined,
  dictionary: Record<string, string>,
  mode: "upper" | "lower" = "upper",
): string {
  const trimmed = raw?.trim() || "";
  if (!trimmed) return "";
  const normalized = mode === "upper" ? trimmed.toUpperCase() : trimmed.toLowerCase();
  return dictionary[normalized] ?? dictionary[trimmed] ?? trimmed;
}

/** Traduz tipo de negócio ou contrato (`SALE`/`RENT`/`venda`/`locacao`) para rótulo em PT-BR. */
export function formatContractTypeLabel(raw?: string | null): string {
  return lookupMapped(raw, CONTRACT_TYPE_LABELS, "upper");
}

/** Traduz o status do imóvel para o rótulo exibido nos cartões e contratos. */
export function formatPropertyStatusLabel(raw?: string | null): string {
  return lookupMapped(raw, propertyStatusFromBackend, "lower");
}

/** Traduz a condição física do imóvel (`new`, `used`, `under_construction`). */
export function formatPropertyConditionLabel(raw?: string | null): string {
  return lookupMapped(raw, PROPERTY_CONDITION_LABELS, "lower");
}

/** Traduz a exclusividade da captação (`open`, `exclusive`). */
export function formatCaptureExclusivityLabel(raw?: string | null): string {
  return lookupMapped(raw, CAPTURE_EXCLUSIVITY_LABELS, "lower");
}

/** Traduz o estágio/status da negociação na esteira. */
export function formatDealStatusLabel(raw?: string | null): string {
  const trimmed = raw?.trim() || "";
  if (!trimmed) return "";
  return getStageMeta(trimmed.toUpperCase() as DealStatus)?.label ?? trimmed;
}

/** Traduz o status da proposta. */
export function formatProposalStatusLabel(raw?: string | null): string {
  return lookupMapped(raw, PROPOSAL_STATUS_LABELS, "upper");
}

/** Traduz códigos conhecidos de forma de pagamento preservando textos livres já em PT-BR. */
export function formatPaymentMethodLabel(raw?: string | null): string {
  return lookupMapped(raw, PAYMENT_METHOD_LABELS, "upper");
}

/** Traduz o status geral da análise documental. */
export function formatDueDiligenceStatusLabel(raw?: string | null): string {
  return lookupMapped(raw, DUE_DILIGENCE_STATUS_LABELS, "upper");
}

/** Traduz códigos conhecidos de situação das certidões (CND). */
export function formatCndStatusLabel(raw?: string | null): string {
  return lookupMapped(raw, CND_STATUS_LABELS, "upper");
}

/** Traduz o status do ciclo de vida do contrato. */
export function formatContractStatusLabel(raw?: string | null): string {
  return lookupMapped(raw, CONTRACT_STATUS_LABELS, "upper");
}

/** Traduz códigos conhecidos da situação de escritura do imóvel. */
export function formatDeedStatusLabel(raw?: string | null): string {
  return lookupMapped(raw, DEED_STATUS_LABELS, "lower");
}

/** Traduz a modalidade do plano de recebimento da venda (`SINGLE` / `INSTALLMENTS`). */
export function formatSalePaymentModeLabel(raw?: string | null): string {
  return lookupMapped(raw, SALE_PAYMENT_MODE_LABELS, "upper");
}

/** Formata o provedor de assinatura eletrônica para texto legível em contratos. */
export function formatSignatureProviderLabel(raw?: string | null): string {
  return lookupMapped(raw, SIGNATURE_PROVIDER_LABELS, "lower");
}

/** Traduz o status de um signatário no envelope de assinatura. */
export function formatSignerStatusLabel(raw?: string | null): string {
  return lookupMapped(raw, SIGNER_STATUS_LABELS, "upper");
}

/** Traduz papéis de partes, signatários e corretores (`buyer`, `captador`, etc.) para PT-BR. */
export function formatContractRoleLabel(raw?: string | null): string {
  const trimmed = raw?.trim() || "";
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  const fromParty = partyRoleLabel(lower);
  if (fromParty !== lower) return fromParty;
  return EXTRA_ROLE_LABELS[lower] ?? trimmed;
}

/** Traduz natureza jurídica da parte (`person` / `company`) para PT-BR. */
export function formatPartyKindLabel(raw?: string | null): string {
  return lookupMapped(raw, PARTY_KIND_LABELS, "lower");
}

/** Traduz códigos em inglês de estado civil mantendo valores já escritos em PT-BR. */
export function formatMaritalStatusLabel(raw?: string | null): string {
  return lookupMapped(raw, MARITAL_STATUS_LABELS, "lower");
}

const UTILITY_TYPE_LABELS: Record<string, string> = {
  AGUA: "Água",
  ENERGIA: "Energia elétrica",
  GAS: "Gás",
  CONDOMINIO: "Condomínio",
  IPTU: "IPTU",
  INTERNET: "Internet",
  SEGURO: "Seguro",
  OUTROS: "Outros",
};

const UTILITY_RESPONSIBLE_LABELS: Record<string, string> = {
  TENANT: "Inquilino",
  OWNER: "Proprietário",
  AGENCY: "Imobiliária",
};

/** Traduz códigos de tipo de conta de consumo (`AGUA`, `ENERGIA`, etc.) para PT-BR. */
export function formatUtilityAccountTypeLabel(raw?: string | null): string {
  return lookupMapped(raw, UTILITY_TYPE_LABELS, "upper");
}

/** Traduz códigos de responsável pela conta de consumo (`TENANT`, `OWNER`, `AGENCY`) para PT-BR. */
export function formatUtilityResponsibleLabel(raw?: string | null): string {
  return lookupMapped(raw, UTILITY_RESPONSIBLE_LABELS, "upper");
}

const ENVELOPE_STATUS_LABELS: Record<string, string> = {
  PENDING: "Preparando",
  DRAFT: "Rascunho",
  RUNNING: "Aguardando assinatura",
  PARTIALLY_SIGNED: "Parcialmente assinado",
  FINISHED: "Assinado",
  REFUSED: "Recusado",
  CANCELED: "Cancelado",
  CANCELLED: "Cancelado",
  EXPIRED: "Expirado",
  ERROR: "Erro",
};

/** Traduz o status técnico do envelope de assinatura (`RUNNING`, `FINISHED`, etc.) para PT-BR. */
export function formatEnvelopeStatusLabel(raw?: string | null): string {
  return lookupMapped(raw, ENVELOPE_STATUS_LABELS, "upper");
}
