import type { LeadType } from "../../data";

const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});

const shortDate = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const numericDate = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "UTC",
});

export function formatBRL(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return brl.format(0);
  return brl.format(value);
}

/**
 * Formata o valor de negócio/orçamento de um lead para exibição em tabelas e cards:
 * retorna "—" quando ausente/zero e acrescenta "/mês" em leads de locação.
 */
export function formatLeadValue(budget: number | null | undefined, leadType?: LeadType | string | null): string {
  if (budget == null || !Number.isFinite(budget) || budget <= 0) return "—";
  const base = brl.format(budget);
  return leadType === "locacao" ? `${base}/mês` : base;
}

/**
 * Formata o resumo de interesse de um lead evitando o rótulo genérico
 * "Interesse Geral" quando há tipo de atendimento ou orçamento preenchidos.
 */
export function formatLeadInterest(
  resolvedProperty: string | null | undefined,
  leadType?: LeadType | string | null,
  budget?: number | null,
): { text: string; isPlaceholder: boolean } {
  const clean = resolvedProperty?.trim();
  if (clean && clean.toLowerCase() !== "interesse geral") {
    return { text: clean, isPlaceholder: false };
  }

  const formattedValue = formatLeadValue(budget, leadType);
  const hasValue = formattedValue !== "—";

  switch (leadType) {
    case "captacao":
      return {
        text: hasValue ? `Captação • ${formattedValue}` : "Captação sem imóvel vinculado",
        isPlaceholder: true,
      };
    case "locacao":
      return {
        text: hasValue ? `Busca locação • ${formattedValue}` : "Busca imóvel para locação",
        isPlaceholder: true,
      };
    case "compra_venda":
      return {
        text: hasValue ? `Busca compra • até ${formattedValue}` : "Busca imóvel para compra",
        isPlaceholder: true,
      };
    default:
      return { text: hasValue ? `Interesse geral • ${formattedValue}` : "Interesse geral", isPlaceholder: true };
  }
}

export function isInternalPlaceholderEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith("@noreply.toca.internal");
}

/**
 * Formata o e-mail de um lead para exibição, ocultando o endereço técnico
 * `@noreply.toca.internal` gerado automaticamente para contatos do WhatsApp.
 */
export function formatLeadEmail(email?: string | null, fallback = "Não informado (WhatsApp)"): string {
  if (!email || !email.trim()) return "—";
  if (isInternalPlaceholderEmail(email)) return fallback;
  return email;
}

export type LeadDateVariant = "short" | "numeric";

export function formatLeadDate(value: string | Date | null | undefined, variant: LeadDateVariant = "numeric"): string {
  if (!value) return "—";
  try {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return typeof value === "string" ? value : "—";
    if (variant === "short") return shortDate.format(d);
    return numericDate.format(d);
  } catch {
    return typeof value === "string" ? value : "—";
  }
}
