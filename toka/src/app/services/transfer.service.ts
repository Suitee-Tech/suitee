import api from './api';

export interface Deduction {
  description: string;
  amount: number;
  type: string;
  reference_id?: string;
}

export interface OwnerTransfer {
  id: string;
  tenant_id: string;
  contract_id: string;
  owner_id: string;
  property_id: string;
  reference_month: string;
  gross_rent: number;
  admin_fee_percent: number;
  admin_fee_amount: number;
  maintenance_deductions: number;
  other_deductions: number;
  deduction_details?: Deduction[];
  net_amount: number;
  status: string;
  processed_at?: string;
  bank_account?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface CreateTransferDTO {
  contract_id: string;
  owner_id: string;
  property_id: string;
  reference_month: string;
  gross_rent: number;
  admin_fee_percent: number;
  maintenance_deductions?: number;
  other_deductions?: number;
  deduction_details?: Deduction[];
  bank_account?: string;
  notes?: string;
}

class TransferService {
  private readonly baseUrl = '/transfers';

  async getAll(params?: { contract_id?: string; owner_id?: string; status?: string; reference_month?: string; limit?: number; offset?: number }) {
    const response = await api.get<{ data: OwnerTransfer[]; meta: any }>(this.baseUrl, { params });
    return response.data;
  }

  async getById(id: string) {
    const response = await api.get<{ data: OwnerTransfer }>(`${this.baseUrl}/${id}`);
    return response.data;
  }

  async create(data: CreateTransferDTO) {
    const response = await api.post<{ data: OwnerTransfer }>(this.baseUrl, data);
    return response.data;
  }

  async approve(id: string) {
    const response = await api.post<{ data: OwnerTransfer }>(`${this.baseUrl}/${id}/approve`, {});
    return response.data;
  }

  async process(id: string) {
    const response = await api.post<{ data: OwnerTransfer }>(`${this.baseUrl}/${id}/process`, {});
    return response.data;
  }
}

export const transferService = new TransferService();
