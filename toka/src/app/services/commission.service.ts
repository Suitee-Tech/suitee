import api from './api';

export interface Commission {
  id: string;
  deal_id: string;
  broker_id: string;
  amount: number;
  currency: string;
  status: 'PENDING' | 'APPROVED' | 'PAID' | 'CANCELLED';
  created_at: string;
  updated_at: string;
  paid_at?: string;
  tenant_id: string;
}

class CommissionService {
  private readonly baseUrl = '/commissions';

  async list(limit = 50, offset = 0): Promise<{ data: Commission[]; total: number }> {
    const response = await api.get<{ data: Commission[]; meta: { total: number } }>(
      this.baseUrl,
      { params: { limit, offset } }
    );
    return {
      data: response.data?.data || [],
      total: response.data?.meta?.total || 0,
    };
  }

  async getById(id: string): Promise<Commission> {
    const response = await api.get<{ data: Commission }>(`${this.baseUrl}/${id}`);
    return response.data?.data;
  }
}

export const commissionService = new CommissionService();
