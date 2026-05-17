// Wave 1 task 1.3 — keep this in lockstep with pkg/validation/phone.go.
// Both implementations must accept and reject the same inputs so the FE form
// validation matches what the API will accept; tests in validation.test.ts
// share a curated set of fixtures with the Go test suite.

const BR_AREA_CODES = new Set([
  "11", "12", "13", "14", "15", "16", "17", "18", "19",
  "21", "22", "24", "27", "28",
  "31", "32", "33", "34", "35", "37", "38",
  "41", "42", "43", "44", "45", "46", "47", "48", "49",
  "51", "53", "54", "55",
  "61", "62", "63", "64", "65", "66", "67", "68", "69",
  "71", "73", "74", "75", "77", "79",
  "81", "82", "83", "84", "85", "86", "87", "88", "89",
  "91", "92", "93", "94", "95", "96", "97", "98", "99",
]);

export interface NormalizedPhone {
  ok: true;
  value: string;
}

export interface InvalidPhone {
  ok: false;
  reason: "empty" | "length" | "ddd" | "mobile_missing_9" | "landline_invalid_prefix";
}

export type PhoneNormalizationResult = NormalizedPhone | InvalidPhone;

export function normalizeBRPhone(raw: string): PhoneNormalizationResult {
  const trimmed = raw?.trim() ?? "";
  const hasPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D+/g, "");
  if (digits.length === 0) return { ok: false, reason: "empty" };

  if (hasPlus && digits.startsWith("55")) digits = digits.slice(2);
  else if (digits.length > 11 && digits.startsWith("55")) digits = digits.slice(2);

  if (digits.length !== 10 && digits.length !== 11) return { ok: false, reason: "length" };

  const ddd = digits.slice(0, 2);
  if (!BR_AREA_CODES.has(ddd)) return { ok: false, reason: "ddd" };

  if (digits.length === 11 && digits[2] !== "9") {
    return { ok: false, reason: "mobile_missing_9" };
  }
  if (digits.length === 10) {
    const first = digits[2];
    if (first < "2" || first > "5") {
      return { ok: false, reason: "landline_invalid_prefix" };
    }
  }
  return { ok: true, value: "+55" + digits };
}

const REASON_MESSAGES: Record<InvalidPhone["reason"], string> = {
  empty: "Telefone é obrigatório",
  length: "Telefone deve ter DDD + número (10 ou 11 dígitos)",
  ddd: "DDD inválido",
  mobile_missing_9: "Celular deve começar com 9 após o DDD",
  landline_invalid_prefix: "Telefone fixo deve começar com 2, 3, 4 ou 5",
};

export function phoneErrorMessage(reason: InvalidPhone["reason"]): string {
  return REASON_MESSAGES[reason];
}
