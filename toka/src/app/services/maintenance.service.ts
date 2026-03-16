import api from './api';

export interface MaintenanceTicket {
  id: string;
  tenant_id: string;
  type: string;
  category: string;
  property_id: string;
  contract_id: string;
  property_title: string;
  requester: string;
  profile: string;
  status: string;
  priority: string;
  description?: string;
  assigned_to?: string;
  estimated_cost?: number;
  actual_cost?: number;
  completed_at?: string;
  created_at: string;
  updated_at: string;
}

export interface CreateMaintenanceTicketDTO {
  type: string;
  category: string;
  property_id: string;
  contract_id?: string;
  property_title: string;
  requester: string;
  profile: string;
  priority: string;
  description?: string;
  assigned_to?: string;
  estimated_cost?: number;
}

export interface UpdateMaintenanceTicketDTO extends Partial<CreateMaintenanceTicketDTO> {
  status?: string;
  actual_cost?: number;
}

class MaintenanceService {
  private readonly baseUrl = '/maintenance';

  async getAll(params?: { status?: string; propertyId?: string }) {
    const response = await api.get<{ data: MaintenanceTicket[], meta: any }>(this.baseUrl, { params });
    return response.data;
  }

  async getById(id: string) {
    const response = await api.get<{ data: MaintenanceTicket }>(`${this.baseUrl}/${id}`);
    return response.data;
  }

  async create(data: CreateMaintenanceTicketDTO) {
    const response = await api.post<{ data: MaintenanceTicket }>(this.baseUrl, data);
    return response.data;
  }

  async update(id: string, data: UpdateMaintenanceTicketDTO) {
    const response = await api.put<{ data: MaintenanceTicket }>(`${this.baseUrl}/${id}`, data);
    return response.data;
  }

  async delete(id: string) {
    return api.delete(`${this.baseUrl}/${id}`);
  }

  async changeStatus(id: string, status: string) {
    const response = await api.patch<{ data: MaintenanceTicket }>(`${this.baseUrl}/${id}/status`, { status });
    return response.data;
  }
}

export const maintenanceService = new MaintenanceService();
