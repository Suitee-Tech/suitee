import { ContractStatus, type Contract, type SignatureEnvelopeSigner } from "./types";

/**
 * Ordena os contratos de um negócio do mais recente para o mais antigo para
 * que Esteira e seletores de aditivo escolham o instrumento vigente por último.
 */
export function sortContractsNewestFirst(contracts: Contract[]): Contract[] {
  return [...contracts].sort((a, b) => {
    const aCreated = a.created_at ? new Date(a.created_at).getTime() : 0;
    const bCreated = b.created_at ? new Date(b.created_at).getTime() : 0;
    if (bCreated !== aCreated) return bCreated - aCreated;
    const aUpdated = a.updated_at ? new Date(a.updated_at).getTime() : 0;
    const bUpdated = b.updated_at ? new Date(b.updated_at).getTime() : 0;
    return bUpdated - aUpdated;
  });
}

/**
 * Seleciona o contrato principal a exibir na Esteira quando um negócio
 * possui contrato original e um ou mais aditivos.
 */
export function selectPrimaryEsteiraContract(contracts: Contract[]): Contract | null {
  if (!contracts || contracts.length === 0) return null;
  return sortContractsNewestFirst(contracts)[0] ?? null;
}

/** Status de contrato em que já pode existir PDF assinado arquivado. */
export function canHaveSignedDocument(status?: string | null, signedDocumentUrl?: string | null): boolean {
  const normalized = (status ?? "").toUpperCase();
  return (
    normalized === ContractStatus.SIGNED ||
    normalized === ContractStatus.ACTIVE ||
    normalized === ContractStatus.SUPERSEDED ||
    normalized === ContractStatus.EXPIRED ||
    normalized === ContractStatus.TERMINATED ||
    Boolean(signedDocumentUrl)
  );
}

/** Indica se o tipo de contrato representa locação (`locacao`, `rent` ou `rental`). */
export function isRentalContractType(contractType?: string | null): boolean {
  const normalized = (contractType ?? "").trim().toLowerCase();
  return (
    normalized === "locacao" ||
    normalized === "locação" ||
    normalized === "rent" ||
    normalized === "rental"
  );
}

/** Status de contrato que permite criar um aditivo ou renovação encadeada. */
export function canAmendContractStatus(status?: string | null, contractType?: string | null): boolean {
  const normalized = (status ?? "").toUpperCase();
  if (normalized === ContractStatus.SIGNED || normalized === ContractStatus.ACTIVE) {
    return true;
  }
  return isRentalContractType(contractType) && normalized === ContractStatus.EXPIRED;
}

export function resolveEffectiveSignerStatus(
  signer: { id?: string; email?: string; status?: string },
  envelopeSigner: SignatureEnvelopeSigner | undefined,
  contract: Pick<Contract, "amends_contract_id" | "signatories"> | null | undefined,
): string {
  const envStatus = (envelopeSigner?.status ?? "").toUpperCase();
  if (envStatus === "SIGNED" || envStatus === "REFUSED") {
    return envStatus;
  }

  const isAmendment = Boolean(contract?.amends_contract_id?.trim());
  const contractSigner = contract?.signatories?.find(
    (candidate) =>
      (signer.id && candidate.id === signer.id) ||
      (signer.email && candidate.email && candidate.email.toLowerCase() === signer.email.toLowerCase()),
  );

  // Em aditivos ainda em rascunho ou antes de enviar o novo envelope, `deal.signers`
  // preserva as assinaturas do contrato substituído; não herdamos "SIGNED" antigo.
  if (isAmendment) {
    if (contractSigner?.signed_at || contractSigner?.signature) {
      return "SIGNED";
    }
    if (envStatus === "VIEWED") {
      return "VIEWED";
    }
    if (!envelopeSigner) {
      return "PENDING";
    }
  }

  return (signer.status ?? "PENDING").toUpperCase();
}
