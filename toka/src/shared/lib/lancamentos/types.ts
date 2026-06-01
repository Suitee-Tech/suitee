export type LancamentoKind = "charge" | "commission" | "transfer" | "royalty";

export type LancamentoStatus = "pendente" | "aprovado" | "pago" | "processado" | "cancelado" | "vencido" | "parcial";

export type CounterpartyKind = "tenant" | "owner" | "broker" | "partner" | "external" | "desconhecido";

export interface Counterparty {
  kind: CounterpartyKind;
  id?: string;
  label: string;
}

export type OriginEntityKind = "contract" | "deal" | "lead" | "partnership" | "charge" | "manual";

export interface Origin {
  entity_kind: OriginEntityKind;
  entity_id?: string;
  label?: string;
}

export interface TimelineSummary {
  last_event_at?: string;
  last_event_label?: string;
  divergence_flag?: boolean;
}

interface LancamentoBase<K extends LancamentoKind, D> {
  id: string;
  kind: K;
  status: LancamentoStatus;
  amount: number;
  net_amount?: number;
  currency: string;
  due_at?: string;
  settled_at?: string;
  counterparty: Counterparty;
  origin: Origin;
  timeline_summary: TimelineSummary;
  permissions_required: string[];
  created_at: string;
  updated_at: string;
  kind_data: D;
  source: unknown;
}

export interface ChargeKindData {
  payment_method?: string;
  late_fee?: number;
  interest?: number;
  discount?: number;
  paid_amount?: number;
  line_items?: Array<{ description: string; amount_cents: number }>;
  reminders_count: number;
}

export interface CommissionKindData {
  gross_amount?: number;
  deductions_total: number;
  role?: string;
  participant_id: string;
  split_origin: "modelo" | "legado" | "desconhecido";
  cancelled_at?: string;
  proof_url?: string;
}

export interface TransferKindData {
  admin_fee_amount: number;
  admin_fee_percent: number;
  maintenance_deductions: number;
  other_deductions: number;
  gross_rent: number;
  approved_at?: string;
  processed_at?: string;
  history_count: number;
}

export interface RoyaltyKindData {
  royalty_base?: "gross_commission" | "net_commission" | "revenue";
  source_deal_id?: string;
  recipient_label?: string;
  proof_url?: string;
}

export type ChargeLancamento = LancamentoBase<"charge", ChargeKindData>;
export type CommissionLancamento = LancamentoBase<"commission", CommissionKindData>;
export type TransferLancamento = LancamentoBase<"transfer", TransferKindData>;
export type RoyaltyLancamento = LancamentoBase<"royalty", RoyaltyKindData>;

export type Lancamento = ChargeLancamento | CommissionLancamento | TransferLancamento | RoyaltyLancamento;

export type LancamentoAction = "markPaid" | "approve" | "cancel" | "processTransfer" | "editDeductions" | "notify" | "viewReceipt";

