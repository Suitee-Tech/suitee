import { getEnv } from "../../lib/runtime-env";
import type { Invoice } from "../finance/types";
import api from "./api";

const INVOICE_SERVICE_URL = getEnv("VITE_INVOICE_API_URL") || "/invoices";

export const invoiceService = {
  list: async (status?: string, reference_id?: string): Promise<Invoice[]> => {
    const params: Record<string, string> = {};
    if (status) params.status = status;
    if (reference_id) params.reference_id = reference_id;
    const response = await api.get<{ data: Invoice[] }>(INVOICE_SERVICE_URL, { params });
    return response.data.data || [];
  },

  getById: async (id: string): Promise<Invoice> => {
    const response = await api.get<{ data: Invoice }>(`${INVOICE_SERVICE_URL}/${id}`);
    return response.data.data;
  },

  create: async (data: {
    reference_id: string;
    payer_id: string;
    amount: number;
    due_date: string;
    type: string;
  }): Promise<Invoice> => {
    const response = await api.post<{ data: Invoice }>(INVOICE_SERVICE_URL, data);
    return response.data.data;
  },

  pay: async (id: string): Promise<Invoice> => {
    const response = await api.post<{ data: Invoice }>(`${INVOICE_SERVICE_URL}/${id}/pay`);
    return response.data.data;
  },
};
