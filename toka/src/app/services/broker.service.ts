import api from './api';

export interface BrokerDTO {
  id: string;
  name: string;
  role: string;
  email?: string;
  avatar?: string;
  active: boolean;
  max_active_leads?: number;
  tenant_id: string;
  created_at: string;
  updated_at: string;
}

export interface CreateBrokerDTO {
  name: string;
  role: string;
  email?: string;
  avatar?: string;
  active?: boolean;
  max_active_leads?: number;
}

export interface UpdateBrokerDTO {
  name?: string;
  role?: string;
  email?: string;
  avatar?: string;
  active?: boolean;
  max_active_leads?: number;
}

class BrokerService {
  private readonly baseUrl = '/brokers';

  async getAll() {
    return api.get<{ data: BrokerDTO[] }>(this.baseUrl);
  }

  async getById(id: string) {
    return api.get<{ data: BrokerDTO }>(`${this.baseUrl}/${id}`);
  }

  async getPerformance(id: string) {
    return api.get<{ data: { sales_volume: number, active_leads: number, conversion_rate: number } }>(`${this.baseUrl}/${id}/performance`);
  }

  async create(data: CreateBrokerDTO) {
    return api.post<{ data: BrokerDTO }>(this.baseUrl, data);
  }

  async update(id: string, data: UpdateBrokerDTO) {
    return api.put<{ data: BrokerDTO }>(`${this.baseUrl}/${id}`, data);
  }

  async delete(id: string) {
    return api.delete(`${this.baseUrl}/${id}`);
  }
}

export const brokerService = new BrokerService();
