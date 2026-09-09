import type { OwnerTransfer } from "../../services/transfer.service";
import { normalizeStatus } from "../lancamentos/status";

export type OwnerTransferDisplayStatus =
  | "Pendente"
  | "Aprovado"
  | "Processado"
  | "Cancelado"
  | "A apurar";

export type OwnerTransferAction = "approve" | "process" | null;

export function getOwnerTransferOrigin(
  transfer: Pick<OwnerTransfer, "settlement_type" | "economic_breakdown" | "source_charge_id" | "source_transaction_id">,
  contractType?: string,
): { flow: "sale" | "rent" | null; label: string; source: string; automatic: boolean } {
  const candidates = [transfer.settlement_type, transfer.economic_breakdown?.flow, contractType];
  const flow = candidates.map((value) => value?.toLowerCase()).find((value) => value === "sale" || value === "rent");
  const chargeId = transfer.source_charge_id?.trim();
  const transactionId = transfer.source_transaction_id?.trim();
  return {
    flow: flow === "sale" || flow === "rent" ? flow : null,
    label: flow === "sale" ? "Venda" : flow === "rent" ? "Locação" : "Modalidade não informada",
    source: chargeId ? `Cobrança ${chargeId}` : transactionId ? `Recebimento ${transactionId}` : "Origem a apurar",
    automatic: Boolean(chargeId || transactionId),
  };
}

/**
 * O backend só liquida um repasse quando a obrigação possui origem canônica e
 * o saldo disponível do proprietário cobre exatamente o valor líquido. Um
 * repasse manual antigo pode existir na API, mas não deve parecer processável
 * na interface se essa composição não estiver presente.
 */
export function hasOwnerTransferSettlementCoverage(
  transfer: Pick<
    OwnerTransfer,
    "source_charge_id" | "source_transaction_id" | "owner_balance" | "net_amount" | "economic_breakdown"
  >,
): boolean {
  const hasCanonicalSource = Boolean(
    transfer.source_charge_id?.trim() || transfer.source_transaction_id?.trim(),
  );
  const expectedCents = Math.round(Number(transfer.net_amount) * 100);
  if (!Number.isFinite(expectedCents) || expectedCents <= 0) return false;

  // available_cents do owner_balance é derivado no backend (total − reservado
  // − bloqueado). Defensivo: se o payload veio sem ele (registros antigos),
  // calcula dos buckets; e, por fim, usa o available do breakdown econômico.
  const buckets = transfer.owner_balance;
  let availableCents: number | undefined;
  if (typeof buckets?.available_cents === "number") {
    availableCents = buckets.available_cents;
  } else if (typeof buckets?.total_cents === "number") {
    availableCents = Math.max(
      buckets.total_cents - (buckets.reserved_cents ?? 0) - (buckets.blocked_cents ?? 0),
      0,
    );
  } else {
    availableCents = transfer.economic_breakdown?.available_cents;
  }

  return (
    hasCanonicalSource &&
    typeof availableCents === "number" &&
    availableCents === expectedCents
  );
}

export function getOwnerTransferPresentation(
  transfer: Pick<
    OwnerTransfer,
    "status" | "source_charge_id" | "source_transaction_id" | "owner_balance" | "net_amount" | "economic_breakdown"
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
