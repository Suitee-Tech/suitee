import api from './api';
import { Contract, CreateContractRequest, SignContractRequest } from '../types';

const CONTRACT_SERVICE_URL = import.meta.env.VITE_CONTRACT_API_URL || '/contracts';

export const contractService = {
  create: async (data: CreateContractRequest): Promise<Contract> => {
    const response = await api.post<Contract>(CONTRACT_SERVICE_URL, data);
    return response.data;
  },

  getById: async (id: string): Promise<Contract> => {
    const response = await api.get<Contract>(`${CONTRACT_SERVICE_URL}/${id}`);
    return response.data;
  },

  sign: async (id: string, data: SignContractRequest): Promise<Contract> => {
    const response = await api.post<Contract>(`${CONTRACT_SERVICE_URL}/${id}/sign`, data);
    return response.data;
  },

  listByDeal: async (dealId: string): Promise<Contract[]> => {
    // Note: Deal-related contract listing is under /deals/:deal_id/contracts
    // But we can use the relative path if configured in API Gateway or adjust here
    const response = await api.get<Contract[]>(`/deals/${dealId}/contracts`);
    return response.data;
  }
};
