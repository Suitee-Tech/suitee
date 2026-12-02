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

/**
 * Consulta o endpoint público de verificação de autenticidade de assinatura
 * sem enviar token de sessão ou cookies cross-site.
 */
export async function fetchPublicSignatureVerification(
  contractId: string,
  signal?: AbortSignal,
): Promise<PublicSignatureVerificationDTO> {
  const trimmed = contractId.trim();
  const res = await fetch(
    `${API_URL}/public/signature/verify/${encodeURIComponent(trimmed)}`,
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
