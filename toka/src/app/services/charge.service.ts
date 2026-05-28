import api from './api';

export interface ChargeLineItem {
 description: string;
 amount_cents: number;
 source_type?: string;
 source_id?: string;
}

export interface Charge {
 id: string;
 tenant_id: string;
 contract_id: string;
 tenant_party_id: string;
 owner_id: string;
 property_id: string;
 type: string;
 description: string;
 reference_month: string;
 amount: number;
 late_fee: number;
 interest: number;
 discount: number;
 total_amount: number;
 due_date: string;
 paid_at?: string;
 paid_amount?: number;
 payment_method?: string;
 status: string;
 // Optional bundle breakdown — when populated by RentalChargeConfig
 // (BundledItems) the sum equals `amount`. The receipt renders each
 // line so the customer sees "Aluguel + Condomínio + IPTU".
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
 // Composição opcional: quando presente, o backend deriva o amount da soma
 // dos itens (Σ amount_cents). O frontend ainda envia `amount` = Σ itens
 // porque o binding `gt=0` continua valendo no campo amount.
 line_items?: ChargeLineItem[];
 // Vínculos opcionais com o pipeline comercial (cobrança avulsa de deal/lead).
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
 // Evidence — when present, o frontend roteia para /reconcile-manual (que
 // grava `charge.reconciled` no audit com proof_url/note/operator_paid_at).
 // Sem esses campos, o caminho /pay segue como antes (webhook-style).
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

class ChargeService {
 private readonly baseUrl = '/charges';

 async getAll(params?: { contract_id?: string; deal_id?: string; lead_id?: string; status?: string; reference_month?: string; limit?: number; offset?: number }) {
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
 // Roteia para /reconcile-manual quando o operador anexa evidência
 // (proof_url, note ou paid_at). Esse endpoint grava audit completo
 // (charge.reconciled com metadata) — é o caminho "blessed" para
 // pagamento off-platform. Sem evidência, mantém /pay simples.
 const hasEvidence = !!(data.proof_url || data.note || data.paid_at);
 if (hasEvidence) {
   return this.reconcileManual(id, data);
 }
 const response = await api.post<{ data: Charge }>(`${this.baseUrl}/${id}/pay`, data);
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
 const response = await api.post<{ data: Charge }>(`${this.baseUrl}/${id}/reconcile-manual`, body);
 return response.data;
 }

 async cancel(id: string, reason: string) {
 const response = await api.post<{ data: Charge }>(`${this.baseUrl}/${id}/cancel`, { reason });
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

 // Caução acerto read-model used by the rescisão modal. The Held amount
 // is owned by the Contract — pass it in from the frontend after fetching
 // the contract so the financial service stays decoupled.
 async getSecurityDepositBalance(contractId: string, held: number) {
 const response = await api.get<{ data: SecurityDepositBalance }>(
 `/contracts/${contractId}/security-deposit-balance`,
 { params: { held } }
 );
 return response.data;
 }
}

export interface NotifyChargeResult {
 charge_id: string;
 recipient?: string;
 channels_sent: string[];
 skipped?: string[];
}

export const chargeService = new ChargeService();
