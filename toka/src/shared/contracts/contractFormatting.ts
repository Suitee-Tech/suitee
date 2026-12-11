import { formatCurrencyBRL, parseMoneyBR } from "../utils/format";
import {
  formatCep,
  formatCnpj,
  formatCpf,
  formatPhoneBR,
  onlyDigits,
  parsePhoneBR,
} from "../utils/masks";

export type ContractVariableMaskKind =
  | "document"
  | "documents_list"
  | "phone"
  | "phones_list"
  | "cep"
  | "currency";

const PLACEHOLDER_PATTERN = /^_+$/;

const CONTRACT_CURRENCY_KEYS = new Set([
  "deal_value",
  "contract_value",
  "property_sale_price",
  "property_rent_price",
  "property_condominium_fee",
  "property_property_tax",
  "down_payment",
  "down_payment_amount",
  "installment_value",
  "financed_value",
  "financed_amount",
  "commission_value",
  "proposal_value",
  "proposal_counter_value",
  "proposal_down_payment",
  "rent_monthly_amount",
  "rent_bundled_items_total",
  "contract_security_deposit",
  "sale_dacao_amount",
  "sale_troca_amount",
  "sale_saldo_amount",
  "due_diligence_monthly_income",
]);

/**
 * Formata CPF (11 dígitos) ou CNPJ (14 dígitos) para aplicação em documentos.
 * Preserva placeholders, passaportes e fixtures parciais que não possuem 11 ou 14 dígitos.
 */
export function formatContractDocument(raw: string, fallback = ""): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (PLACEHOLDER_PATTERN.test(trimmed)) return trimmed;

  const digits = onlyDigits(trimmed);
  if (digits.length === 11) return formatCpf(digits);
  if (digits.length === 14) return formatCnpj(digits);
  return trimmed;
}

function formatDelimitedList(
  raw: string,
  fallback: string,
  formatItem: (value: string, itemFallback: string) => string,
): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (PLACEHOLDER_PATTERN.test(trimmed)) return trimmed;

  return trimmed
    .split(";")
    .map((part) => formatItem(part, part.trim()))
    .join("; ");
}

/**
 * Formata listas de documentos separados por ";" (ex.: buyers_documents_list).
 */
export function formatContractDocumentsList(raw: string, fallback = ""): string {
  return formatDelimitedList(raw, fallback, formatContractDocument);
}

/**
 * Formata listas de telefones separados por ";" (ex.: buyers_phones_list).
 */
export function formatContractPhonesList(raw: string, fallback = ""): string {
  return formatDelimitedList(raw, fallback, formatContractPhone);
}

/**
 * Formata telefones brasileiros (10 ou 11 dígitos, inclusive com DDI +55).
 * Números internacionais com outro DDI (+ diferente de +55) e valores curtos de teste são preservados.
 */
export function formatContractPhone(raw: string, fallback = ""): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (PLACEHOLDER_PATTERN.test(trimmed)) return trimmed;
  if (trimmed.startsWith("+") && !/^\+\s*55/.test(trimmed)) {
    return trimmed;
  }

  const normalized = parsePhoneBR(trimmed);
  if (normalized.length === 10 || normalized.length === 11) {
    return formatPhoneBR(normalized);
  }
  return trimmed;
}

/**
 * Formata CEPs brasileiros de 8 dígitos (00000-000), preservando valores parciais e placeholders.
 */
export function formatContractCep(raw: string, fallback = ""): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (PLACEHOLDER_PATTERN.test(trimmed)) return trimmed;

  const digits = onlyDigits(trimmed);
  if (digits.length === 8) return formatCep(digits);
  return trimmed;
}

/**
 * Formata valores monetários em Real brasileiro (R$ 1.234,56).
 * Preserva textos livres (ex.: "A combinar"), percentuais e placeholders.
 */
export function formatContractCurrency(
  raw: string | number,
  fallback = "",
): string {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? formatCurrencyBRL(raw) : fallback;
  }

  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (PLACEHOLDER_PATTERN.test(trimmed) || trimmed.endsWith("%")) {
    return trimmed;
  }

  // Evita corromper textos descritivos digitados manualmente em campos monetários.
  if (!/\d/.test(trimmed) || !/^[\sR$+\d.,-]+$/i.test(trimmed)) {
    return trimmed;
  }

  const withoutSymbol = trimmed.replace(/^R\$\s*/i, "").trim();
  let parsed: number | null = null;

  if (!withoutSymbol.includes(",") && /^-?\d+(?:\.\d{1,2})?$/.test(withoutSymbol)) {
    const asNumber = Number(withoutSymbol);
    parsed = Number.isFinite(asNumber) ? asNumber : null;
  } else {
    parsed = parseMoneyBR(withoutSymbol);
  }

  if (parsed === null || !Number.isFinite(parsed)) {
    return trimmed;
  }
  return formatCurrencyBRL(parsed);
}

/**
 * Infere qual máscara contratual deve ser aplicada com base na chave da variável.
 */
export function getContractVariableMaskKind(
  key: string,
): ContractVariableMaskKind | null {
  const normalizedKey = key.trim().toLowerCase();
  if (!normalizedKey) return null;

  const leaf = normalizedKey.includes(".")
    ? normalizedKey.split(".").pop() || normalizedKey
    : normalizedKey;

  if (
    leaf.endsWith("_written") ||
    leaf.endsWith("_pct") ||
    leaf === "identity_document" ||
    leaf.endsWith("_identity_document")
  ) {
    return null;
  }

  if (leaf === "documents_list" || leaf.endsWith("_documents_list")) {
    return "documents_list";
  }

  if (leaf === "phones_list" || leaf.endsWith("_phones_list")) {
    return "phones_list";
  }

  if (
    leaf === "document" ||
    leaf.endsWith("_document") ||
    leaf === "cpf" ||
    leaf.endsWith("_cpf") ||
    leaf === "cnpj" ||
    leaf.endsWith("_cnpj") ||
    leaf === "cpf_cnpj" ||
    leaf.endsWith("_cpf_cnpj")
  ) {
    return "document";
  }

  if (
    leaf === "phone" ||
    leaf.endsWith("_phone") ||
    leaf.endsWith("_telefone") ||
    leaf.endsWith("_celular") ||
    leaf.endsWith("_fone") ||
    leaf.endsWith("_whatsapp")
  ) {
    return "phone";
  }

  if (
    leaf === "postal_code" ||
    leaf === "zip" ||
    leaf === "cep" ||
    leaf.endsWith("_postal_code") ||
    leaf.endsWith("_zip") ||
    leaf.endsWith("_cep")
  ) {
    return "cep";
  }

  if (CONTRACT_CURRENCY_KEYS.has(leaf)) {
    return "currency";
  }

  return null;
}

/**
 * Aplica a máscara compatível ao valor de uma variável contratual.
 */
export function formatContractVariableValue(key: string, value: string): string {
  const kind = getContractVariableMaskKind(key);
  switch (kind) {
    case "document":
      return formatContractDocument(value);
    case "documents_list":
      return formatContractDocumentsList(value);
    case "phone":
      return formatContractPhone(value);
    case "phones_list":
      return formatContractPhonesList(value);
    case "cep":
      return formatContractCep(value);
    case "currency":
      return formatContractCurrency(value);
    default:
      return value;
  }
}
