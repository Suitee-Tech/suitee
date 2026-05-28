import api from './api';

export type CommissionStatus = 'PENDING' | 'APPROVED' | 'PAID' | 'CANCELLED';
export type CommissionRole = 'captador' | 'co_captador' | 'visitador' | 'fechamento';
export type DeductionKind = 'IRRF' | 'INSS' | 'ISS' | 'OUTROS';

export interface Deduction {
  kind: DeductionKind;
  description?: string;
  amount: number;
}

export interface Commission {
  id: string;
  deal_id: string;
  broker_id: string;
  role?: string;
  percentage?: number;
  amount: number;
  gross_amount?: number;
  deductions?: Deduction[];
  net_amount?: number;
  currency: string;
  status: CommissionStatus;
  contract_id?: string;
  payout_order_id?: string;
  proof_url?: string;
  note?: string;
  created_at: string;
  updated_at: string;
  paid_at?: string;
  cancelled_at?: string;
  tenant_id: string;
}

export interface CreateCommissionInput {
  deal_id: string;
  broker_id: string;
  amount: number;
}

// Um split de comissão dentro de um lote. `amount` em reais (não centavos);
// `percentage` é opcional (informativo). `role` mapeia para CommissionRole.
export interface CommissionSplitInput {
  broker_id: string;
  role?: string;
  percentage?: number;
  amount: number;
}

// Cria uma comissão por split via POST /commissions/batch. `contract_id`
// é opcional — quando ausente, o backend resolve a partir do deal.
export interface CreateCommissionBatchInput {
  deal_id: string;
  contract_id?: string;
  splits: CommissionSplitInput[];
}

class CommissionService {
  private readonly baseUrl = '/commissions';

  async list(limit = 50, offset = 0): Promise<{ data: Commission[]; total: number }> {
    const response = await api.get<{ data: Commission[]; meta: { total: number } }>(this.baseUrl, {
      params: { limit, offset },
    });
    return {
      data: response.data?.data || [],
      total: response.data?.meta?.total || 0,
    };
  }

  async getById(id: string): Promise<Commission> {
    const response = await api.get<{ data: Commission }>(`${this.baseUrl}/${id}`);
    return response.data?.data;
  }

  async create(input: CreateCommissionInput): Promise<Commission> {
    const res = await api.post<{ data: Commission }>(this.baseUrl, input);
    return res.data?.data;
  }

  // Cria N comissões num único request (uma por split). Retorna a lista
  // criada — o backend responde `{ data: Commission[] }`.
  async createBatch(input: CreateCommissionBatchInput): Promise<Commission[]> {
    const res = await api.post<{ data: Commission[] }>(`${this.baseUrl}/batch`, input);
    return res.data?.data || [];
  }

  async listByDeal(dealId: string): Promise<Commission[]> {
    const res = await api.get<{ data: Commission[] }>(`${this.baseUrl}/by-deal/${dealId}`);
    return res.data?.data || [];
  }

  async listByBroker(brokerId: string, limit = 50, offset = 0): Promise<{ data: Commission[]; total: number }> {
    const res = await api.get<{ data: Commission[]; meta: { total: number } }>(
      `${this.baseUrl}/by-broker/${brokerId}`,
      { params: { limit, offset } }
    );
    return { data: res.data?.data || [], total: res.data?.meta?.total || 0 };
  }

  async approve(id: string): Promise<Commission> {
    const res = await api.post<{ data: Commission }>(`${this.baseUrl}/${id}/approve`);
    return res.data?.data;
  }

  async pay(id: string, body?: { proof_url?: string; note?: string }): Promise<Commission> {
    const res = await api.post<{ data: Commission }>(`${this.baseUrl}/${id}/pay`, body || {});
    return res.data?.data;
  }

  async cancel(id: string, reason?: string): Promise<Commission> {
    const res = await api.post<{ data: Commission }>(`${this.baseUrl}/${id}/cancel`, { reason });
    return res.data?.data;
  }

  async addDeduction(id: string, deduction: Deduction): Promise<Commission> {
    const res = await api.post<{ data: Commission }>(`${this.baseUrl}/${id}/deductions`, deduction);
    return res.data?.data;
  }

  async removeDeduction(id: string, index: number): Promise<Commission> {
    const res = await api.delete<{ data: Commission }>(`${this.baseUrl}/${id}/deductions/${index}`);
    return res.data?.data;
  }
}

export const commissionService = new CommissionService();
