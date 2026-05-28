// Tipo unificado de "lançamento financeiro" no FE — espinha da proposta
// "Lançamentos Unificados". Não muda o backend: agrega as 4 entidades
// (Charge, Commission, OwnerTransfer, PartnerRoyalty/PayoutOrder) sob
// uma anatomia comum para que a UI (Inbox, Drawer, Timeline) possa
// renderizá-las de forma consistente.

export type LancamentoKind = "charge" | "commission" | "transfer" | "royalty";

// Status canônico após normalização. O backend usa códigos distintos por
// kind (PENDING/APPROVED/PAID/CANCELLED/OVERDUE/PARTIALLY_PAID/PROCESSED
// e variantes do PayoutOrder), e a UI legada usa strings PT-BR
// ("Pendente", "Pago", "Em Atraso", "Concluído"). `normalizeStatus` em
// `status.ts` colapsa tudo aqui.
export type LancamentoStatus =
  | "pendente"
  | "aprovado"
  | "pago"
  | "processado"
  | "cancelado"
  | "vencido"
  | "parcial";

export type CounterpartyKind =
  | "tenant"
  | "owner"
  | "broker"
  | "partner"
  | "external"
  | "desconhecido";

export interface Counterparty {
  kind: CounterpartyKind;
  id?: string;
  label: string;
}

export type OriginEntityKind =
  | "contract"
  | "deal"
  | "lead"
  | "partnership"
  | "charge"
  | "manual";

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

// Campos comuns a todo lançamento. As extensões por `kind` ficam em
// `kind_data` (discriminated union abaixo) para evitar nullables soltos
// no nível raiz.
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
  // Referência opcional ao objeto bruto vindo do service — útil para
  // ações que ainda dependem de campos não unificados (ex: NovaCobranca
  // edita o Charge cru). Manter como `unknown` força o consumer a
  // type-narrow.
  source: unknown;
}

export interface ChargeKindData {
  payment_method?: string;
  payment_url?: string;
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
  /** URL do comprovante de pagamento — necessário para auditoria quando
   *  o status é `pago`. Sua ausência dispara divergência (regra Fase 4
   *  extension). */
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
export type CommissionLancamento = LancamentoBase<
  "commission",
  CommissionKindData
>;
export type TransferLancamento = LancamentoBase<"transfer", TransferKindData>;
export type RoyaltyLancamento = LancamentoBase<"royalty", RoyaltyKindData>;

export type Lancamento =
  | ChargeLancamento
  | CommissionLancamento
  | TransferLancamento
  | RoyaltyLancamento;

// Ações operacionais possíveis sobre um lançamento. A disponibilidade
// real depende de `kind` + `status` + permissões (ver
// `availableActions` em `status.ts`).
export type LancamentoAction =
  | "markPaid"
  | "approve"
  | "cancel"
  | "processTransfer"
  | "editDeductions"
  | "notify"
  | "viewReceipt"
  | "viewQRCode";
