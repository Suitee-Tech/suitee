import { formatCurrencyBRL0 } from "./format";

/**
 * Descrição do valor de um imóvel, por finalidade.
 *
 * Revisão de acesso a imóveis (2026-09-19): cada tela descrevia o preço do seu
 * jeito — uma usava `sale_price`, outra `sale_price || rent_price`, uma
 * formatava com centavos e outra sem, e nenhuma dizia SE o número era venda ou
 * aluguel. O resultado era número certo com rótulo errado (aluguel apresentado
 * como preço de venda), e "R$ 2.500" sem indicar que é mensal.
 *
 * Regra única, daqui em diante:
 *
 *  - finalidade define a ROTULAGEM ("Venda" / "Aluguel") e a periodicidade
 *    ("/mês" só em aluguel);
 *  - valor ausente ou zero é **"Preço sob consulta"** — nunca o preço da outra
 *    finalidade, nunca "R$ 0".
 */
export type ListingType = "sale" | "rent" | string | null | undefined;

export function isRentListing(listingType: ListingType): boolean {
  return String(listingType ?? "").toLowerCase() === "rent";
}

/** "Venda" | "Aluguel" — a finalidade do valor exibido. */
export function listingBusinessLabel(listingType: ListingType): string {
  return isRentListing(listingType) ? "Aluguel" : "Venda";
}

/** Preço do imóvel com rótulo da finalidade, ou "Preço sob consulta". */
export function describeListingPrice(
  price: number | null | undefined,
  listingType: ListingType,
): { hasPrice: boolean; amount: string; label: string; period: string } {
  const value = typeof price === "number" && Number.isFinite(price) ? price : 0;
  const rent = isRentListing(listingType);
  if (value <= 0) {
    return { hasPrice: false, amount: "Preço sob consulta", label: "", period: "" };
  }
  return {
    hasPrice: true,
    amount: formatCurrencyBRL0(value),
    label: rent ? "Aluguel" : "Venda",
    period: rent ? "/mês" : "",
  };
}

export function resolvePropertyListingType(
  availableFor?: readonly string[] | null,
  currentListingType?: ListingType,
): "sale" | "rent" {
  const purposes = Array.isArray(availableFor)
    ? availableFor.map((p) => String(p).toLowerCase())
    : [];
  const hasSale = purposes.includes("sale");
  const hasRent = purposes.includes("rent");

  if (hasRent && !hasSale) return "rent";
  if (hasSale && !hasRent) return "sale";
  if (hasSale && hasRent) {
    return isRentListing(currentListingType) ? "rent" : "sale";
  }
  return isRentListing(currentListingType) ? "rent" : "sale";
}

function toFiniteMoney(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, value);
  }
  return undefined;
}

export interface ResolvedPropertyPricing {
  availableFor: string[];
  listingType: "sale" | "rent";
  hasSale: boolean;
  hasRent: boolean;
  salePrice: number;
  rentPrice: number;
  primaryPrice: number;
}

/**
 * Resolve finalidade principal e valores de venda/locação de forma consistente
 * para formulários, DTOs e projeções otimistas.
 */
export function resolvePropertyPricing(input: {
  availableFor?: readonly string[] | null;
  listingType?: ListingType;
  price?: number;
  salePrice?: number;
  rentPrice?: number;
}): ResolvedPropertyPricing {
  const availableFor =
    Array.isArray(input.availableFor) && input.availableFor.length > 0
      ? [...input.availableFor]
      : [isRentListing(input.listingType) ? "rent" : "sale"];
  const purposes = availableFor.map((p) => String(p).toLowerCase());
  const explicitSale = purposes.includes("sale");
  const explicitRent = purposes.includes("rent");
  const listingType = resolvePropertyListingType(availableFor, input.listingType);
  const hasSale = explicitSale || (!explicitRent && listingType === "sale");
  const hasRent = explicitRent || (!explicitSale && listingType === "rent");

  const rawPrice = toFiniteMoney(input.price);
  const rawSale = toFiniteMoney(input.salePrice);
  const rawRent = toFiniteMoney(input.rentPrice);

  const salePrice = hasSale
    ? (rawSale ?? (!hasRent ? (rawPrice ?? 0) : 0))
    : 0;
  const rentPrice = hasRent
    ? (rawRent ?? (!hasSale ? (rawPrice ?? 0) : 0))
    : 0;

  const primaryPrice =
    listingType === "rent"
      ? (rentPrice > 0 || !hasSale ? rentPrice : salePrice)
      : (salePrice > 0 || !hasRent ? salePrice : rentPrice);

  return {
    availableFor,
    listingType,
    hasSale,
    hasRent,
    salePrice,
    rentPrice,
    primaryPrice,
  };
}

/**
 * Entries ordenadas de preço para exibir imóvel de venda, locação ou ambos.
 */
export function getPropertyPriceEntries(property: {
  availableFor?: readonly string[] | null;
  listingType?: ListingType;
  price?: number;
  salePrice?: number;
  rentPrice?: number;
}): Array<{ key: "sale" | "rent"; label: string; amount: number; formatted: string }> {
  const resolved = resolvePropertyPricing(property);
  const entries: Array<{ key: "sale" | "rent"; label: string; amount: number; formatted: string }> = [];

  if (resolved.hasSale) {
    entries.push({
      key: "sale",
      label: "Venda",
      amount: resolved.salePrice,
      formatted: resolved.salePrice > 0 ? formatCurrencyBRL0(resolved.salePrice) : "Preço sob consulta",
    });
  }
  if (resolved.hasRent) {
    entries.push({
      key: "rent",
      label: "Locação",
      amount: resolved.rentPrice,
      formatted:
        resolved.rentPrice > 0 ? `${formatCurrencyBRL0(resolved.rentPrice)}/mês` : "Preço sob consulta",
    });
  }

  return entries;
}
