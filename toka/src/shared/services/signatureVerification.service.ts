import type { SignatureEnvelopeStatus, SignatureSignerStatus } from "../contracts/types";
import { API_URL } from "./api";

export interface PublicVerificationDocument {
  filename?: string;
  sha256?: string;
}

export interface PublicVerificationSigner {
  name: string;
  email_hint?: string;
  role: string;
  status: SignatureSignerStatus;
  signed_at?: string;
}

export interface PublicSignatureVerificationDTO {
  contract_id: string;
  envelope_id: string;
  kind: "contract" | "distrato" | string;
  status: SignatureEnvelopeStatus;
  verified: boolean;
  created_at: string;
  completed_at?: string;
  documents: PublicVerificationDocument[];
  signers: PublicVerificationSigner[];
}

export class SignatureVerificationError extends Error {
  constructor(
    message: string,
    readonly code: "invalid_id" | "not_found" | "network",
  ) {
    super(message);
    this.name = "SignatureVerificationError";
  }
}

const UUID_EXACT_RE =
  /^(?:20)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const UUID_EMBEDDED_RE =
  /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i;

/**
 * Normaliza códigos colados de certificados ou URLs (`/verify/...`), incluindo
 * o artefato `%20` sem `%` (`20<uuid>`) ou URLs completas coladas no campo.
 */
export function normalizeVerificationCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  let candidate = trimmed;
  try {
    candidate = decodeURIComponent(candidate).trim();
  } catch {
    // Mantém entrada original se houver sequências `%` incompletas.
  }

  const verifyMatch = /\/verify\/([^/?#]+)/i.exec(candidate);
  if (verifyMatch?.[1]) {
    candidate = verifyMatch[1].trim();
  }

  const exact = UUID_EXACT_RE.exec(candidate);
  if (exact?.[1]) {
    return exact[1].toLowerCase();
  }

  const embedded = UUID_EMBEDDED_RE.exec(candidate);
  if (embedded?.[1]) {
    return embedded[1].toLowerCase();
  }

  return candidate;
}

/**
 * Consulta o endpoint público de verificação de autenticidade de assinatura
 * sem enviar token de sessão ou cookies cross-site.
 */
export async function fetchPublicSignatureVerification(
  contractId: string,
  signal?: AbortSignal,
): Promise<PublicSignatureVerificationDTO> {
  const normalized = normalizeVerificationCode(contractId);
  const res = await fetch(
    `${API_URL}/public/signature/verify/${encodeURIComponent(normalized)}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      signal,
    },
  );

  const payload = (await res.json().catch(() => null)) as {
    success?: boolean;
    data?: PublicSignatureVerificationDTO;
    error?: string;
    message?: string;
  } | null;

  if (!res.ok || !payload?.data) {
    if (res.status === 400) {
      throw new SignatureVerificationError(
        "Código de verificação inválido. Confira o endereço completo impresso no certificado.",
        "invalid_id",
      );
    }
    if (res.status === 404) {
      throw new SignatureVerificationError(
        "Nenhum registro de assinatura eletrônica foi encontrado para este código.",
        "not_found",
      );
    }
    throw new SignatureVerificationError(
      payload?.message || payload?.error || "Não foi possível consultar a autenticidade agora.",
      "network",
    );
  }

  return payload.data;
}
