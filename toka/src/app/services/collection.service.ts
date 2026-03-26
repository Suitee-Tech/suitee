import api from './api';

export interface CollectionAction {
  date: string;
  type: string;
  description: string;
  user_id: string;
}

export interface Collection {
  id: string;
  tenant_id: string;
  contract_id: string;
  debtor_id: string;
  debtor_name: string;
  total_debt: number;
  days_overdue: number;
  charge_ids: string[];
  status: string;
  actions: CollectionAction[];
  negotiated_amount?: number;
  negotiated_date?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface CreateCollectionDTO {
  contract_id: string;
  debtor_id: string;
  debtor_name: string;
  total_debt: number;
  days_overdue: number;
  charge_ids: string[];
  notes?: string;
}

export interface UpdateCollectionDTO {
  total_debt?: number;
  days_overdue?: number;
  status?: string;
  negotiated_amount?: number;
  notes?: string;
}

export interface AddActionDTO {
  type: string;
  description: string;
}

class CollectionService {
  private readonly baseUrl = '/collections';

  async getAll(params?: { status?: string; limit?: number; offset?: number }) {
    const response = await api.get<{ data: Collection[]; meta: any }>(this.baseUrl, { params });
    return response.data;
  }

  async getById(id: string) {
    const response = await api.get<{ data: Collection }>(`${this.baseUrl}/${id}`);
    return response.data;
  }

  async create(data: CreateCollectionDTO) {
    const response = await api.post<{ data: Collection }>(this.baseUrl, data);
    return response.data;
  }

  async update(id: string, data: UpdateCollectionDTO) {
    const response = await api.put<{ data: Collection }>(`${this.baseUrl}/${id}`, data);
    return response.data;
  }

  async addAction(id: string, data: AddActionDTO) {
    const response = await api.post<{ data: Collection }>(`${this.baseUrl}/${id}/actions`, data);
    return response.data;
  }

  async processDelinquency() {
    const response = await api.post<any>('/delinquency/process');
    return response.data;
  }
}

export const collectionService = new CollectionService();
