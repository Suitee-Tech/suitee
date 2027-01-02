import api from "./api";

const newIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `charge-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

export interface ChargeLineItem {
  id?: string;
  description: string;
  amount_cents: number;
  source_type?: string;
  source_id?: string;
  economic_owner_id?: string;
  settlement_mode?: ChargeSettlementMode;
  rule_version_id?: string;
  allocation_type?: ChargeAllocationType;
  creditor_name?: string;
}

export type ChargeSettlementMode =
  | "arrecadacao"
  | "liquidacao_direta"
  | "reembolso"
  | "compensacao";

export type ChargeAllocationType =
  | "revenue"
  | "owner_payable"
  | "commission_payable"
  | "partner_payable"
  | "royalty_payable"
  | "insurer_payable"
  | "tax_withheld"
  // Custo de terceiro adiantado pela imobiliária (manutenção/vistoria): o
  // recebimento baixa o direito a receber, sem virar receita própria.
  | "receivable";

export interface ChargeAllocation {
  id: string;
  payment_id: string;
  charge_item_id: string;
  amount_cents: number;
  allocation_type: ChargeAllocationType;
  beneficiary_party_id: string;
  rule_version_id: string;
  purpose?: string;
  related_entity_id?: string;
}

export interface ChargePaymentEntry {
  id?: string;
  amount_cents: number;
  method: string;
  paid_at: string;
  source?: "gateway" | "manual" | string;
  provider?: string;
  external_id?: string;
  external_event_id?: string;
  gateway_fee_cents?: number;
  psp_receipt_url?: string;
  proof_url?: string;
  note?: string;
  recorded_by?: string;
  allocation_method?: string;
  allocations?: ChargeAllocation[];
}

export type SettlementStatus =
  | "not_applicable"
  | "awaiting_settlement"
  | "settled"
  | "double_payment_review"
  | "cancelled_charge_paid_review"
  | "refund_review_required";

export type PaymentLinkState =
  | "none"
  | "generating"
  | "active"
  | "expired"
  | "stale"
  | "cancelling"
  | "cancelled"
  | "cancel_unsupported"
  | "cancel_failed";

export interface ChargeGatewayContext {
  provider?: string;
  provider_display_name?: string;
  supports_remote_cancel: boolean;
  enabled_methods?: string[];
  gateway_fee_bearer?: "agency" | "owner" | string;
  settlement_release_policy?: "on_received" | "on_confirmed" | string;
  auto_cancel_on_manual_pay: boolean;
  auto_cancel_on_edit: boolean;
  requires_customer_doc: boolean;
  requires_customer_phone: boolean;
  requires_customer_email: boolean;
  missing_payer_fields?: string[];
}

export interface PaymentTimelineEntry {
  id: string;
  event_type: string;
  status: string;
  payment_method_used?: string;
  amount_cents?: number | null;
  gateway_fee_cents?: number | null;
  is_simulated: boolean;
  received_at: string;
}

/** Formats integer cents as BRL currency. Never pass reais floats here. */
export function formatCentsBRL(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return "—";
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export interface Charge {
  id: string;
  tenant_id: string;
  /** Identidade determinística do fato econômico que também pode ter gerado
   *  um espelho em /transactions. Nunca substituir por heurística. */
  source_event_id?: string;
  contract_id: string;
  tenant_party_id: string;
  owner_id: string;
  property_id: string;
  type: string;
  description: string;
  reference_month: string;
  /** Valores monetários abaixo estão em REAIS (float). Campos *_cents estão em CENTAVOS (int). */
  amount: number;
  late_fee: number;
  interest: number;
  discount: number;
  total_amount: number;
  due_date: string;
  /** Link e conciliação online (v3.0). */
  payment_url?: string;
  payment_external_id?: string;
  payment_provider?: string;
  payment_expires_at?: string | null;
  is_sandbox?: boolean;
  gateway_config_id?: string;
  settlement_status?: SettlementStatus | string;
  expected_settlement_date?: string | null;
  settled_at?: string | null;
  gateway_fee_cents?: number;
  anticipation_fee_cents?: number;
  chargeback_fee_cents?: number;
  gateway_net_cents?: number | null;
  stale_payment_link?: boolean;
  payment_link_state?: PaymentLinkState | string;
  payment_link_revision?: number;
  psp_session_id?: string;
  psp_payment_intent_id?: string;
  psp_order_id?: string;
  psp_charge_id?: string;
  gateway_context?: ChargeGatewayContext;
  /**
   * Dias de atraso em DIAS CIVIS no fuso do produto (`Charge.OverdueDays` no
   * backend): a cobrança vence no dia e só atrasa no dia seguinte, então 0
   * significa "vence hoje ou ainda vai vencer" — nunca "venceu".
   *
   * Opcional de propósito: as listagens (`GET /charges`, `GET /charges/overdue`)
   * devolvem o campo na RESPOSTA; payload antigo (ou lista mockada) não traz e a
   * tela deriva do `due_date` sem quebrar (ver `utils/chargeDueLabel.ts`).
   */
  days_overdue?: number;
  /**
   * Nome do inquilino resolvido pelo backend via CRM nas LISTAGENS
   * (`GET /charges`, `GET /charges/overdue`).
   *
   * Opcional de propósito e NUNCA garantido: a resolução tem limite de busca e
   * falha em silêncio, então o item pode simplesmente não trazer o campo. A tela
   * mostra o nome quando vem e cai no `tenant_party_id` quando não vem — nunca
   * inventa um nome.
   */
  debtor_name?: string;
  paid_at?: string;
  paid_amount?: number;
  payment_method?: string;
  payments?: ChargePaymentEntry[];
  status: string;
  discount_scope?: "rent_only" | "proportional";
  line_items?: ChargeLineItem[];
  reminders_sent?: ChargeReminderEntry[];
  created_at: string;
  updated_at: string;
}

export interface ChargeReminderEntry {
  sent_at: string;
  channels: string[];
  recipient?: string;
  sent_by?: string;
  sent_by_label?: string;
}

export interface CreateChargeDTO {
  contract_id: string;
  tenant_party_id: string;
  owner_id: string;
  property_id: string;
  type: string;
  description: string;
  reference_month: string;
  amount: number;
  due_date: string;
  discount?: number;
  discount_scope?: "rent_only" | "proportional";
  line_items?: ChargeLineItem[];
  deal_id?: string;
  lead_id?: string;
}

export interface UpdateChargeDTO extends Partial<CreateChargeDTO> {
  late_fee?: number;
  interest?: number;
}

export interface MarkPaidDTO {
  payment_method: string;
  paid_amount: number;
  paid_at?: string;
  proof_url?: string;
  note?: string;
}

export interface SecurityDepositBalance {
  contract_id: string;
  held: number;
  deductions_pending: number;
  deductions_charged: number;
  return_due: number;
  deductions_count: number;
}

export interface NotifyChargeResult {
  charge_id: string;
  recipient?: string;
  channels_sent: string[];
  skipped?: string[];
}

class ChargeService {
  private readonly baseUrl = "/charges";

  async getAll(params?: {
    contract_id?: string;
    contract_ids?: string;
    deal_id?: string;
    lead_id?: string;
    status?: string;
    reference_month?: string;
    /** Filtro de vencimento (RFC3339 ou yyyy-mm-dd) — usado no acerto de rescisão. */
    due_from?: string;
    due_to?: string;
    limit?: number;
    offset?: number;
  }) {
    const response = await api.get<{ data: Charge[]; meta: any }>(this.baseUrl, { params });
    return response.data;
  }

  async getById(id: string) {
    const response = await api.get<{ data: Charge }>(`${this.baseUrl}/${id}`);
    return response.data;
  }

  async create(data: CreateChargeDTO) {
    const response = await api.post<{ data: Charge }>(this.baseUrl, data);
    return response.data;
  }

  async update(id: string, data: UpdateChargeDTO) {
    const response = await api.put<{ data: Charge }>(`${this.baseUrl}/${id}`, data);
    return response.data;
  }

  async markPaid(id: string, data: MarkPaidDTO) {
    const hasEvidence = !!(data.proof_url || data.note || data.paid_at);
    if (hasEvidence) {
      return this.reconcileManual(id, data);
    }
    const response = await api.post<{ data: Charge }>(`${this.baseUrl}/${id}/pay`, data, {
      headers: { "Idempotency-Key": newIdempotencyKey() },
    });
    return response.data;
  }

  async reconcileManual(id: string, data: MarkPaidDTO) {
    const body = {
      paid_at: data.paid_at || new Date().toISOString(),
      paid_amount: data.paid_amount,
      payment_method: data.payment_method,
      proof_url: data.proof_url || undefined,
      note: data.note || undefined,
    };
    const response = await api.post<{ data: Charge }>(`${this.baseUrl}/${id}/reconcile-manual`, body, {
      headers: { "Idempotency-Key": newIdempotencyKey() },
    });
    return response.data;
  }

  async cancel(id: string, reason: string) {
    const response = await api.post<{ data: Charge }>(`${this.baseUrl}/${id}/cancel`, { reason });
    return response.data;
  }

  async reverse(id: string, reason: string) {
    const response = await api.post<{ data: Charge }>(
      `${this.baseUrl}/${id}/reverse`,
      { reason },
      { headers: { "Idempotency-Key": newIdempotencyKey() } },
    );
    return response.data;
  }

  async getOverdue() {
    const response = await api.get<{ data: Charge[] }>(`${this.baseUrl}/overdue`);
    return response.data;
  }

  async notify(id: string) {
    const response = await api.post<{ data: NotifyChargeResult }>(`${this.baseUrl}/${id}/notify`, {});
    return response.data;
  }

  /**
   * Repara as alocações de uma cobrança de locação JÁ QUITADA antes de o plano
   * de intermediação existir: re-deriva a divisão (financiando a comissão do
   * corretor e o payout), estorna/regrava o lançamento do recebimento e
   * reconcilia o repasse do proprietário. Idempotente — se já estiver correto,
   * o backend responde com skipped_reason.
   */
  /**
   * Recibo oficial em PDF gerado pelo backend (agora com o encoding cp1252
   * correto). Só existe para cobrança quitada — o handler responde 422 para os
   * demais status. O caller transforma o blob em download.
   */
  async downloadReceipt(id: string): Promise<Blob> {
    const response = await api.get(`${this.baseUrl}/${id}/receipt`, { responseType: "blob" });
    return response.data as Blob;
  }

  /** Consulta read-only: só oferece o botão quando há de fato o que reparar. */
  async getRepairRentalAllocationsEligibility(id: string) {
    const response = await api.get<{ data: RepairRentalAllocationsEligibility }>(
      `${this.baseUrl}/${id}/repair-rental-allocations/eligibility`,
    );
    return response.data;
  }

  async repairRentalAllocations(id: string, reason: string) {
    const response = await api.post<{ data: RepairRentalAllocationsResult }>(
      `${this.baseUrl}/${id}/repair-rental-allocations`,
      { reason },
    );
    return response.data;
  }

  async getSecurityDepositBalance(contractId: string, held: number) {
    const response = await api.get<{ data: SecurityDepositBalance }>(`/contracts/${contractId}/security-deposit-balance`, {
      params: { held },
    });
    return response.data;
  }

  async generatePaymentLink(
    chargeId: string,
    opts?: { force?: boolean },
  ): Promise<{ url: string; external_id?: string; provider?: string; expires_at?: string | null }> {
    const response = await api.post<{ data?: { url?: string; URL?: string; external_id?: string; ExternalID?: string; provider?: string; Provider?: string; expires_at?: string | null; ExpiresAt?: string | null } }>(
      `/charges/${encodeURIComponent(chargeId)}/payment-link`,
      opts?.force ? { force: true } : {},
    );
    const raw = response.data?.data ?? (response.data as { url?: string; URL?: string; external_id?: string; ExternalID?: string; provider?: string; Provider?: string; expires_at?: string | null; ExpiresAt?: string | null });
    return {
      url: raw?.url ?? raw?.URL ?? "",
      external_id: raw?.external_id ?? raw?.ExternalID,
      provider: raw?.provider ?? raw?.Provider,
      expires_at: raw?.expires_at ?? raw?.ExpiresAt ?? null,
    };
  }

  async getPaymentTimeline(chargeId: string): Promise<PaymentTimelineEntry[]> {
    const response = await api.get<{ data?: { events?: PaymentTimelineEntry[] } }>(
      `${this.baseUrl}/${encodeURIComponent(chargeId)}/payment-timeline`,
    );
    return Array.isArray(response.data?.data?.events) ? response.data!.data!.events! : [];
  }

  async refreshPaymentReceipt(chargeId: string, paymentId?: string) {
    const response = await api.post<{ data: Charge }>(
      `${this.baseUrl}/${encodeURIComponent(chargeId)}/refresh-receipt`,
      paymentId ? { payment_id: paymentId } : {},
    );
    return response.data;
  }
}

/** Elegibilidade do reparo (read-only) — gate do botão no painel. */
export interface RepairRentalAllocationsEligibility {
  charge_id: string;
  eligible: boolean;
  reason?: string;
  pending_payments: number;
  outstanding_cents: number;
  planned_cents: number;
  funded_cents: number;
}

/** Resultado do reparo de alocação da intermediação de uma locação. */
export interface RepairRentalAllocationsResult {
  charge_id: string;
  repaired_payments: string[] | null;
  intermediation_funded_cents: number;
  journal_entries_reversed: number;
  journal_entries_reposted: number;
  transfer_reconciled: boolean;
  skipped_reason?: string;
  warnings?: string[];
}

export const chargeService = new ChargeService();
