import api from './api';

export interface MaintenanceTicket {
  id: string;
  type: 'Manutenção' | 'Vistoria';
  category: string;
  propertyId: string;
  contractId: string;
  propertyTitle: string;
  requester: string;
  profile: 'Inquilino' | 'Proprietário' | 'Sistema';
  status: 'Em Análise' | 'Agendado' | 'Aguardando Aprovação' | 'Orçamento Aprovado' | 'Concluído';
  date: string;
  priority: 'Alta' | 'Média' | 'Baixa';
  description?: string;
}

export interface CreateMaintenanceTicketDTO extends Omit<MaintenanceTicket, 'id' | 'date'> {}
export interface UpdateMaintenanceTicketDTO extends Partial<CreateMaintenanceTicketDTO> {}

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
}

export const maintenanceService = new MaintenanceService();
