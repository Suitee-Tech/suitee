import type { PartyDTO } from "../../services/deal.service";
import type { ExtractedDocumentDTO, ExtractedFieldDTO } from "../../services/document.service";
import { isValidCpfCnpj, parseCpfCnpj } from "../../utils/masks";

/** Valor atual da party para o campo extraído, para destacar divergências. */
export function currentPartyValue(party: PartyDTO | null, field: ExtractedFieldDTO): string {
  if (!party) return "";
  const target = field.target || `party.${field.name}`;
  switch (target) {
    case "party.name":
      return party.name ?? "";
    case "party.email":
      return party.email ?? "";
    case "party.phone":
      return party.phone ?? "";
    case "party.document":
      return party.document ?? "";
    case "party.birth_date":
      return party.birth_date ?? "";
    default: {
      const prefix = "party.custom_fields.";
      if (target.startsWith(prefix)) return party.custom_fields?.[target.slice(prefix.length)] ?? "";
      return party.custom_fields?.[field.name] ?? "";
    }
  }
}

export function isCpfCnpjField(field: ExtractedFieldDTO): boolean {
  return field.name === "document" || field.target === "party.document";
}

function comparableValue(field: ExtractedFieldDTO, value: string): string {
  if (isCpfCnpjField(field)) return parseCpfCnpj(value).trim();
  return value.trim();
}

export function fieldDiverges(
  party: PartyDTO | null,
  field: ExtractedFieldDTO,
  value: string,
): boolean {
  const current = currentPartyValue(party, field);
  if (!current.trim() || !value.trim()) return false;
  return comparableValue(field, current) !== comparableValue(field, value);
}

export function isFieldInvalid(field: ExtractedFieldDTO, value: string): boolean {
  if (!value.trim()) return false;
  if (isCpfCnpjField(field) && !isValidCpfCnpj(parseCpfCnpj(value))) return true;
  return field.validation_status === "invalid" && value.trim() === field.value.trim();
}

export type ExtractionSummary = {
  total: number;
  divergences: number;
  low: number;
  high: number;
  missing: number;
  invalid: number;
};

/**
 * Classifica os campos em grupos mutuamente exclusivos para a fila:
 * divergência > baixa confiança > alta confiança; vazios viram "não identificados".
 */
export function summarizeExtraction(
  extraction: ExtractedDocumentDTO | null | undefined,
  party: PartyDTO | null,
): ExtractionSummary {
  const fields = extraction?.fields ?? [];
  let divergences = 0;
  let low = 0;
  let high = 0;
  let missing = 0;
  let invalid = 0;

  for (const field of fields) {
    const value = field.value ?? "";
    if (!value.trim()) {
      missing += 1;
      continue;
    }
    if (fieldDiverges(party, field, value)) {
      divergences += 1;
      continue;
    }
    const fieldInvalid = isFieldInvalid(field, value);
    if (fieldInvalid) invalid += 1;
    if (field.tier === "high" && !fieldInvalid) high += 1;
    else low += 1;
  }

  return { total: fields.length, divergences, low, high, missing, invalid };
}
