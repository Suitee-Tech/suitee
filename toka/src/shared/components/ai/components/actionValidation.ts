import { zEmail } from "../../../validation/fields";
import { isValidCnpj, isValidCpf, isValidCpfCnpj, parseCep } from "../../../utils/masks";
import { normalizeBRPhone, phoneValidationError } from "../../../utils/phone";
import { translateFieldLabelPtBR } from "./chatConstants";

export interface JsonSchemaProperty {
  type?: string;
  title?: string;
  description?: string;
  enum?: string[];
}

export interface JsonSchemaObject {
  type?: string;
  required?: string[];
  properties?: Record<string, JsonSchemaProperty>;
}

export const isEmailFieldKey = (key: string): boolean => {
  const k = (key || "").toLowerCase();
  return k === "email" || k === "e_mail" || k.endsWith("_email");
};

export const isPhoneFieldKey = (key: string): boolean => {
  const k = (key || "").toLowerCase();
  return /(^|_)(phone|telefone|whatsapp|celular|fone)($|_)/.test(k);
};

export const isDocumentFieldKey = (key: string): boolean => {
  const k = (key || "").toLowerCase();
  return k === "cpf" || k === "cnpj" || k === "document" || k === "cpf_cnpj" || k.endsWith("_document");
};

export const isNameFieldKey = (key: string): boolean => {
  const k = (key || "").toLowerCase();
  return k === "name" || k === "nome" || k === "full_name" || k === "holder_name" || k === "owner_name" || k === "recipient_name";
};

export const isCepFieldKey = (key: string): boolean => {
  const k = (key || "").toLowerCase();
  return k === "cep" || k === "zip_code" || k === "zipcode" || k.endsWith("_cep");
};

export const isPercentFieldKey = (key: string): boolean => {
  const k = (key || "").toLowerCase();
  return k === "percentage" || k === "percent" || k.endsWith("_pct") || k.endsWith("_percent");
};

export const isDateFieldKey = (key: string): boolean => {
  const k = (key || "").toLowerCase();
  return /^(date|due_date|start_date|end_date|scheduled_date|completed_date|birth_date|vencimento)$/.test(k);
};

export const isTimeFieldKey = (key: string): boolean => {
  const k = (key || "").toLowerCase();
  return /^(time|start_time|end_time|horario)$/.test(k);
};

export const isDateTimeFieldKey = (key: string, prop?: JsonSchemaProperty, currentVal?: unknown): boolean => {
  const k = (key || "").toLowerCase();
  if (k === "scheduled_date" || k === "completed_date") return true;
  if (typeof currentVal === "string" && /T\d{2}:\d{2}/.test(currentVal)) return true;
  const desc = (prop?.description || "").toLowerCase();
  return desc.includes("iso format") || desc.includes("rfc3339") || desc.includes("time of the event");
};

export const isUuidString = (val: unknown): boolean =>
  typeof val === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

export const tryParseJsonStructure = (
  raw: unknown,
): Record<string, unknown> | Array<Record<string, unknown>> | null => {
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw)) {
      return raw.every((it) => it && typeof it === "object" && !Array.isArray(it))
        ? (raw as Array<Record<string, unknown>>)
        : null;
    }
    return raw as Record<string, unknown>;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed.every((it) => it && typeof it === "object" && !Array.isArray(it))
        ? (parsed as Array<Record<string, unknown>>)
        : null;
    }
    if (parsed && typeof parsed === "object") {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
};

function hasMeaningfulJsonValue(node: unknown): boolean {
  if (node === undefined || node === null) return false;
  if (typeof node === "string") return node.trim().length > 0;
  if (Array.isArray(node)) return node.some(hasMeaningfulJsonValue);
  if (typeof node === "object") return Object.values(node).some(hasMeaningfulJsonValue);
  return true;
}

function validateStructuredJsonValue(
  fieldKey: string,
  parsedStruct: Record<string, unknown> | Array<Record<string, unknown>>,
  required: boolean,
  prop?: JsonSchemaProperty,
): string | null {
  if (Array.isArray(parsedStruct)) {
    if (required && !parsedStruct.some(hasMeaningfulJsonValue)) {
      return `${translateFieldLabelPtBR(fieldKey, prop?.title)} é obrigatório.`;
    }
    return null;
  }
  const entries = Object.entries(parsedStruct);
  if (required && !entries.some(([, subVal]) => hasMeaningfulJsonValue(subVal))) {
    return `${translateFieldLabelPtBR(fieldKey, prop?.title)} é obrigatório.`;
  }
  for (const [subKey, subVal] of entries) {
    const subErr = validateActionFieldValue(subKey, subVal, false);
    if (subErr) return subErr;
  }
  return null;
}

export function validateActionFieldValue(
  fieldKey: string,
  value: unknown,
  required: boolean,
  prop?: JsonSchemaProperty,
  vaultProtectedMask?: string,
): string | null {
  if (prop?.type === "boolean") return null;

  const isEmpty =
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "");

  if (isEmpty) {
    return required ? `${translateFieldLabelPtBR(fieldKey, prop?.title)} é obrigatório.` : null;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();

    // Se o valor ainda corresponde exatamente à máscara protegida vinculada ao
    // cofre ativo da sessão, o backend detokenizará para o dado real no envio ao MCP.
    if (vaultProtectedMask && trimmed === vaultProtectedMask) {
      return null;
    }

    if (isEmailFieldKey(fieldKey)) {
      if (trimmed.includes("*")) {
        return "Substitua o e-mail mascarado pelo endereço completo.";
      }
      if (!zEmail({ required: true }).safeParse(trimmed).success) {
        return "Informe um e-mail válido (ex.: nome@empresa.com).";
      }
    }

    if (isPhoneFieldKey(fieldKey)) {
      if (trimmed.includes("*")) {
        return "Substitua o telefone mascarado pelo número completo com DDD.";
      }
      const err = phoneValidationError(trimmed);
      if (err) return err;
    }

    if (isDocumentFieldKey(fieldKey)) {
      if (trimmed.includes("*")) {
        return "Substitua o documento mascarado pelo número completo.";
      }
      const k = fieldKey.toLowerCase();
      const valid = k === "cpf" ? isValidCpf(trimmed) : k === "cnpj" ? isValidCnpj(trimmed) : isValidCpfCnpj(trimmed);
      if (!valid) {
        return k === "cpf" ? "CPF inválido." : k === "cnpj" ? "CNPJ inválido." : "CPF ou CNPJ inválido.";
      }
    }

    if (isNameFieldKey(fieldKey) && (trimmed.includes("***") || trimmed.includes("••••"))) {
      return "Substitua o nome mascarado pelo nome completo.";
    }

    if (isCepFieldKey(fieldKey)) {
      if (parseCep(trimmed).length !== 8) {
        return "CEP deve ter 8 dígitos.";
      }
    }

    const parsedStruct = tryParseJsonStructure(trimmed);
    if (parsedStruct) {
      return validateStructuredJsonValue(fieldKey, parsedStruct, required, prop);
    }
  }

  const parsedStruct = tryParseJsonStructure(value);
  if (parsedStruct) {
    return validateStructuredJsonValue(fieldKey, parsedStruct, required, prop);
  }

  return null;
}

export function validateAllActionInputs(
  properties: Record<string, JsonSchemaProperty>,
  values: Record<string, unknown>,
  requiredSet: Set<string>,
  vaultProtectedFields?: Record<string, string>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const [key, prop] of Object.entries(properties)) {
    const err = validateActionFieldValue(
      key,
      values[key],
      requiredSet.has(key),
      prop,
      vaultProtectedFields?.[key],
    );
    if (err) errors[key] = err;
  }
  return errors;
}

function pruneNullishEntries(node: unknown, isNested = false): unknown {
  if (Array.isArray(node)) {
    return node
      .map((item) => pruneNullishEntries(item, true))
      .filter((item) => item !== undefined);
  }
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (v === null || v === undefined) continue;
      const pruned = pruneNullishEntries(v, true);
      if (pruned !== undefined) out[k] = pruned;
    }
    if (isNested && Object.keys(out).length === 0) return undefined;
    return out;
  }
  return node;
}

export function normalizeActionSubmitValues(
  properties: Record<string, JsonSchemaProperty>,
  values: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...values };
  // Ao confirmar no card, nunca propague dry_run vindo de um preview anterior do modelo.
  delete out.dry_run;
  for (const key of Object.keys(properties)) {
    const val = out[key];
    if (isPhoneFieldKey(key) && typeof val === "string" && val.trim() && !val.includes("*")) {
      const norm = normalizeBRPhone(val);
      if (norm.ok) out[key] = norm.value;
      continue;
    }
    const parsedStruct = tryParseJsonStructure(val);
    if (parsedStruct && !Array.isArray(parsedStruct)) {
      const cleaned = pruneNullishEntries(parsedStruct);
      out[key] = typeof val === "string" ? JSON.stringify(cleaned) : cleaned;
    }
  }
  return out;
}
