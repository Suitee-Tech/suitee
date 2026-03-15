import api from './api';
import { Invoice } from '../types';

const INVOICE_SERVICE_URL = import.meta.env.VITE_INVOICE_API_URL || '/invoices';

export const invoiceService = {
  list: async (status?: string): Promise<Invoice[]> => {
    const params = status ? { status } : {};
    const response = await api.get<{ data: Invoice[] }>(INVOICE_SERVICE_URL, { params });
    return response.data.data || [];
  },

  getById: async (id: string): Promise<Invoice> => {
    const response = await api.get<{ data: Invoice }>(`${INVOICE_SERVICE_URL}/${id}`);
    return response.data.data;
  },

  pay: async (id: string): Promise<Invoice> => {
    const response = await api.post<{ data: Invoice }>(`${INVOICE_SERVICE_URL}/${id}/pay`);
    return response.data.data;
  }
};
