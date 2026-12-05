// helpers puros de exibição — sem JSX
import type { PortalMatchedProperty, PortalPropertySummary } from "../../services/portal.service";

export function matchLabel(score?: number): string {
  if (typeof score !== "number") return "Selecionado para você";
  if (score >= 80) return "Excelente combinação";
  if (score >= 60) return "Boa combinação";
  return "Combinação possível";
}

export function matchReason(property: { match_reasons?: PortalPropertySummary["match_reasons"] } | PortalMatchedProperty): string {
  const reasons = "match_reasons" in property ? property.match_reasons : undefined;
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
