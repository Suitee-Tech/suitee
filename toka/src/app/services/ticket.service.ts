import api from './api';
import { MaintenanceTicket } from '../types/maintenance';

export const ticketService = {
  list: async (tenantId: string) => {
    return await api.get<{ data: MaintenanceTicket[], total: number }>(`/api/v1/maintenance?tenant_id=${tenantId}&ticket_type=customer_request`);
  },
  create: async (data: Partial<MaintenanceTicket>) => {
    return await api.post<{ data: MaintenanceTicket }>('/api/v1/maintenance', { ...data, ticket_type: 'customer_request' });
  },
  updateStatus: async (id: string, status: string) => {
    return await api.patch(`/api/v1/maintenance/${id}/status`, { status });
  }
};