import type { DealStatus } from "../../../shared/services/deal.service";
import type { PortalPropertySummary } from "../services/portal.service";

export function matchLabel(score?: number) {
  if (typeof score !== "number") return "Selecionado para você";
  if (score >= 80) return "Excelente combinação";
  if (score >= 60) return "Boa combinação";
  return "Combinação possível";
}

export function matchReason(property: PortalPropertySummary) {
  const reasons = property.match_reasons;
  if (!reasons) return "Escolhido com base no seu interesse";
  const matches = [
    { value: reasons.business ?? 0, weight: reasons.used_weights.business ?? 0, label: "tipo de negócio" },
    { value: reasons.price, weight: reasons.used_weights.price, label: "orçamento" },
    { value: reasons.location, weight: reasons.used_weights.location, label: "região" },
    { value: reasons.bedrooms, weight: reasons.used_weights.bedrooms, label: "quartos" },
    { value: reasons.area, weight: reasons.used_weights.area, label: "área" },
  ]
    .filter((item) => item.weight > 0)
    .sort((a, b) => b.value / b.weight - a.value / a.weight);
  const best = matches[0];
  return best ? "Combina com seu " + best.label : "Escolhido com base no seu interesse";
}

export function buildPropertyTitle(p: PortalPropertySummary) {
  const parts: string[] = [];
  if (p.bedrooms) parts.push(p.bedrooms + " quartos");
  if (p.total_area_m2) parts.push(Math.round(p.total_area_m2) + "m²");
  return parts.join(" • ") || p.title || "Imóvel";
}

export const STAGE_ORDER: DealStatus[] = ["NEGOTIATION", "PROPOSAL", "ANALYSIS", "CONTRACT", "CONVERTED"];

export function getStageProgress(status: DealStatus) {
  const idx = STAGE_ORDER.indexOf(status);
  if (idx < 0) return { current: 0, total: STAGE_ORDER.length, pct: 0 };
  return {
    current: idx + 1,
    total: STAGE_ORDER.length,
    pct: Math.round(((idx + 1) / STAGE_ORDER.length) * 100),
  };
}
