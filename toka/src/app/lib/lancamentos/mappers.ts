import type { Charge } from "../../services/charge.service";
import type { Commission } from "../../services/commission.service";
import type { OwnerTransfer } from "../../services/transfer.service";
import type { PayoutOrder } from "../../services/payoutOrder.service";

import { hasDivergence } from "./divergence";
import { normalizeStatusOrDefault } from "./status";
import type {
  ChargeLancamento,
  CommissionLancamento,
  Lancamento,
  RoyaltyLancamento,
  TransferLancamento,
} from "./types";

// Mappers: convertem as DTOs cruas dos services em `Lancamento`
// unificado. Mantêm referência ao objeto original em `source` para
// que consumers que ainda dependem de campos específicos (NovaCobranca
// editando o Charge cru, por exemplo) possam recuperar via narrowing.

export function chargeToLancamento(charge: Charge): ChargeLancamento {
  const status = normalizeStatusOrDefault("charge", charge.status);
  const lancamento: ChargeLancamento = {
    id: charge.id,
    kind: "charge",
    status,
    amount: charge.total_amount ?? charge.amount,
    net_amount: charge.paid_amount,
    currency: "BRL",
    due_at: charge.due_date,
    settled_at: charge.paid_at,
    counterparty: {
      kind: charge.tenant_party_id ? "tenant" : "desconhecido",
      id: charge.tenant_party_id,
      label: charge.description || "Cobrança",
    },
    origin: {
      entity_kind: "contract",
      entity_id: charge.contract_id,
      label: charge.reference_month
        ? `Contrato · ${charge.reference_month}`
        : "Contrato",
    },
    timeline_summary: {
      last_event_at: charge.updated_at,
      last_event_label: status === "pago" ? "Paga" : undefined,
      // divergence_flag preenchido abaixo, depois que o objeto está
      // formado — `hasDivergence` precisa do Lancamento (não do DTO
      // bruto), porque consulta status normalizado + kind_data.
    },
    permissions_required: ["finance:read"],
    created_at: charge.created_at,
    updated_at: charge.updated_at,
    kind_data: {
      payment_method: charge.payment_method,
      payment_url: charge.payment_url,
      late_fee: charge.late_fee,
      interest: charge.interest,
      discount: charge.discount,
      paid_amount: charge.paid_amount,
      line_items: charge.line_items?.map((li) => ({
        description: li.description,
        amount_cents: li.amount_cents,
      })),
      reminders_count: charge.reminders_sent?.length ?? 0,
    },
    source: charge,
  };
  lancamento.timeline_summary.divergence_flag = hasDivergence(lancamento);
  return lancamento;
}

export function commissionToLancamento(
  commission: Commission,
): CommissionLancamento {
  const status = normalizeStatusOrDefault("commission", commission.status);
  const deductionsTotal =
    commission.deductions?.reduce((sum, d) => sum + (d.amount || 0), 0) ?? 0;
  const lancamento: CommissionLancamento = {
    id: commission.id,
    kind: "commission",
    status,
    amount: commission.amount,
    net_amount: commission.net_amount,
    currency: commission.currency || "BRL",
    settled_at: commission.paid_at,
    counterparty: {
      kind: "broker",
      id: commission.broker_id,
      label: commission.role
        ? `Corretor · ${commission.role}`
        : "Corretor",
    },
    origin: {
      entity_kind: "deal",
      entity_id: commission.deal_id,
      label: commission.contract_id
        ? `Negócio · contrato vinculado`
        : "Negócio",
    },
    timeline_summary: {
      last_event_at: commission.updated_at,
      last_event_label: status === "pago"
        ? "Paga"
        : status === "aprovado"
          ? "Aprovada"
          : status === "cancelado"
            ? "Cancelada"
            : undefined,
    },
    permissions_required: ["finance:read"],
    created_at: commission.created_at,
    updated_at: commission.updated_at,
    kind_data: {
      gross_amount: commission.gross_amount,
      deductions_total: deductionsTotal,
      role: commission.role,
      participant_id: commission.broker_id,
      // Não temos sinal explícito de split_origin no DTO ainda — a
      // Fase 2 vai enriquecer via deal.broker_participations vs.
      // commission_split legado quando o drawer puxar o detalhe.
      split_origin: "desconhecido",
      cancelled_at: commission.cancelled_at,
      proof_url: commission.proof_url,
    },
    source: commission,
  };
  lancamento.timeline_summary.divergence_flag = hasDivergence(lancamento);
  return lancamento;
}

export function transferToLancamento(
  transfer: OwnerTransfer,
): TransferLancamento {
  const status = normalizeStatusOrDefault("transfer", transfer.status);
  const lancamento: TransferLancamento = {
    id: transfer.id,
    kind: "transfer",
    status,
    amount: transfer.gross_rent,
    net_amount: transfer.net_amount,
    currency: "BRL",
    settled_at: transfer.processed_at,
    counterparty: {
      kind: "owner",
      id: transfer.owner_id,
      label: "Proprietário",
    },
    origin: {
      entity_kind: "contract",
      entity_id: transfer.contract_id,
      label: transfer.reference_month
        ? `Locação · ${transfer.reference_month}`
        : "Locação",
    },
    timeline_summary: {
      last_event_at: transfer.updated_at,
      last_event_label: lastTransferAction(transfer),
    },
    permissions_required: ["finance:read"],
    created_at: transfer.created_at,
    updated_at: transfer.updated_at,
    kind_data: {
      admin_fee_amount: transfer.admin_fee_amount,
      admin_fee_percent: transfer.admin_fee_percent,
      maintenance_deductions: transfer.maintenance_deductions,
      other_deductions: transfer.other_deductions,
      gross_rent: transfer.gross_rent,
      approved_at: transfer.approved_at,
      processed_at: transfer.processed_at,
      history_count: transfer.history?.length ?? 0,
    },
    source: transfer,
  };
  lancamento.timeline_summary.divergence_flag = hasDivergence(lancamento);
  return lancamento;
}

// PayoutOrder vira `royalty` somente quando `source_type` indica
// royalty_settlement. Outros source_types (broker, manual) podem ser
// mapeados em fases futuras (commission via payout, por exemplo) —
// retornamos `null` para que o caller pule itens não-royalty.
export function payoutOrderToRoyaltyLancamento(
  payout: PayoutOrder,
): RoyaltyLancamento | null {
  if (payout.source_type !== "royalty_settlement") return null;
  const status = normalizeStatusOrDefault("royalty", payout.status);
  const lancamento: RoyaltyLancamento = {
    id: payout.id,
    kind: "royalty",
    status,
    amount: payout.amount_cents / 100,
    currency: payout.currency || "BRL",
    settled_at: payout.settled_at,
    counterparty: {
      kind: "partner",
      id: payout.recipient_id,
      label: payout.recipient_label || "Parceiro",
    },
    origin: {
      entity_kind: "partnership",
      entity_id: payout.source_id,
      label: "Royalty de franquia",
    },
    timeline_summary: {
      last_event_at: payout.updated_at,
      last_event_label: payout.history?.[payout.history.length - 1]?.action,
    },
    permissions_required: ["finance:read", "partnerships:read"],
    created_at: payout.created_at,
    updated_at: payout.updated_at,
    kind_data: {
      source_deal_id: payout.contract_id,
      recipient_label: payout.recipient_label,
      proof_url: payout.proof_url,
      // `royalty_base` depende da partnership.financial_config — o
      // drawer (Fase 2) enriquece via partnership.service quando o
      // detalhe é aberto. Mantemos undefined aqui.
    },
    source: payout,
  };
  lancamento.timeline_summary.divergence_flag = hasDivergence(lancamento);
  return lancamento;
}

// Helper de leitura do último evento do history de transfer, para
// mostrar no `timeline_summary` sem ter que repetir lógica no consumer.
function lastTransferAction(transfer: OwnerTransfer): string | undefined {
  const last = transfer.history?.[transfer.history.length - 1];
  if (!last) return undefined;
  switch (last.action) {
    case "created":
      return "Criado";
    case "approved":
      return "Aprovado";
    case "processed":
      return "Processado";
    case "cancelled":
      return "Cancelado";
    default:
      return last.action;
  }
}

// Conveniência: aceita coleções heterogêneas e devolve a união. Usado
// pelo `useLancamentosList` da Fase 3, mas exportado já agora para
// que testes e consumers iniciais possam compor a Inbox unificada.
export function mapLancamentos(input: {
  charges?: Charge[];
  commissions?: Commission[];
  transfers?: OwnerTransfer[];
  payouts?: PayoutOrder[];
}): Lancamento[] {
  const out: Lancamento[] = [];
  input.charges?.forEach((c) => out.push(chargeToLancamento(c)));
  input.commissions?.forEach((c) => out.push(commissionToLancamento(c)));
  input.transfers?.forEach((t) => out.push(transferToLancamento(t)));
  input.payouts?.forEach((p) => {
    const r = payoutOrderToRoyaltyLancamento(p);
    if (r) out.push(r);
  });
  return out;
}
