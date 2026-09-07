import type { OwnerTransfer } from "../../services/transfer.service";
import { normalizeStatus } from "../lancamentos/status";

export type OwnerTransferDisplayStatus =
  | "Pendente"
  | "Aprovado"
  | "Processado"
  | "Cancelado"
  | "A apurar";

export type OwnerTransferAction = "approve" | "process" | null;

/**
 * O backend só liquida um repasse quando a obrigação possui origem canônica e
 * o saldo disponível do proprietário cobre exatamente o valor líquido. Um
 * repasse manual antigo pode existir na API, mas não deve parecer processável
 * na interface se essa composição não estiver presente.
 */
export function hasOwnerTransferSettlementCoverage(
  transfer: Pick<
    OwnerTransfer,
    "source_charge_id" | "source_transaction_id" | "owner_balance" | "net_amount"
  >,
): boolean {
  const hasCanonicalSource = Boolean(
    transfer.source_charge_id?.trim() || transfer.source_transaction_id?.trim(),
  );
  const availableCents = transfer.owner_balance?.available_cents;
  const expectedCents = Math.round(Number(transfer.net_amount) * 100);

  return (
    hasCanonicalSource &&
    Number.isFinite(expectedCents) &&
    expectedCents > 0 &&
    typeof availableCents === "number" &&
    availableCents === expectedCents
  );
}

export function getOwnerTransferPresentation(
  transfer: Pick<
    OwnerTransfer,
    "status" | "source_charge_id" | "source_transaction_id" | "owner_balance" | "net_amount"
  >,
): {
  status: OwnerTransferDisplayStatus;
  action: OwnerTransferAction;
  settlementReady: boolean;
} {
  const canonicalStatus = normalizeStatus("transfer", transfer.status);
  const settlementReady = hasOwnerTransferSettlementCoverage(transfer);

  if (canonicalStatus === "processado") {
    return { status: "Processado", action: null, settlementReady };
  }
  if (canonicalStatus === "cancelado" || canonicalStatus === "revertido") {
    return { status: "Cancelado", action: null, settlementReady };
  }
  if (!settlementReady || !canonicalStatus) {
    return { status: "A apurar", action: null, settlementReady: false };
  }
  if (canonicalStatus === "pendente") {
    return { status: "Pendente", action: "approve", settlementReady: true };
  }
  if (canonicalStatus === "aprovado") {
    return { status: "Aprovado", action: "process", settlementReady: true };
  }

  return { status: "A apurar", action: null, settlementReady: false };
}
