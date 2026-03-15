import api from './api';

export interface ApiAppointment {
  id: string;
  title: string;
  date: string;
  time: string;
  endTime: string;
  type: 'Visita' | 'Reunião' | 'Reuniao' | 'Vistoria' | 'Outro' | 'Ligacao' | 'Assinatura' | 'Lembrete';
  client: string;
  clientId?: string;
  property?: string;
  propertyId?: string;
  agentId?: string;
  status: 'Agendado' | 'Concluído' | 'Concluido' | 'Cancelado' | 'Pendente' | 'Confirmado' | 'Reagendado';
  description?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateAppointmentDTO extends Omit<ApiAppointment, 'id' | 'createdAt' | 'updatedAt'> { }
export interface UpdateAppointmentDTO extends Partial<CreateAppointmentDTO> {
  status?: ApiAppointment['status'];
}

class CalendarService {
  private readonly baseUrl = '/appointments';

  async getAll(params?: { startDate?: string; endDate?: string; agentId?: string }) {
    const response = await api.get<{ data: ApiAppointment[], meta: any }>(this.baseUrl, { params });
    return response.data;
  }

  async getById(id: string) {
    const response = await api.get<{ data: ApiAppointment }>(`${this.baseUrl}/${id}`);
    return response.data;
  }

  async create(data: CreateAppointmentDTO) {
    const response = await api.post<{ data: ApiAppointment }>(this.baseUrl, data);
    return response.data;
  }

  async update(id: string, data: UpdateAppointmentDTO) {
    const response = await api.put<{ data: ApiAppointment }>(`${this.baseUrl}/${id}`, data);
    return response.data;
  }

  async delete(id: string) {
    return api.delete(`${this.baseUrl}/${id}`);
  }
}

export const calendarService = new CalendarService();
