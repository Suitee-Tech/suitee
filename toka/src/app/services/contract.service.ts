import api, { unwrapApiData } from './api';
import { Contract, CreateContractRequest, SignContractRequest } from '../types';

export const contractService = {
  create: async (data: CreateContractRequest): Promise<Contract> => {
    const response = await api.post<any>('/contracts', data);
    return unwrapApiData<Contract>(response);
  },

  getById: async (id: string): Promise<Contract> => {
    const response = await api.get<any>(`/contracts/${id}`);
    return unwrapApiData<Contract>(response);
  },

  sign: async (id: string, data: SignContractRequest): Promise<Contract> => {
    const response = await api.post<any>(`/contracts/${id}/sign`, data);
    return unwrapApiData<Contract>(response);
  },

  listByDeal: async (dealId: string): Promise<Contract[]> => {
    const response = await api.get<any>(`/deals/${dealId}/contracts`);
    return unwrapApiData<Contract[]>(response) || [];
  },

  getAll: async (): Promise<Contract[]> => {
    const response = await api.get<any>('/contracts');
    return unwrapApiData<Contract[]>(response) || [];
  },

  update: async (id: string, data: Partial<CreateContractRequest>): Promise<Contract> => {
    const response = await api.put<any>(`/contracts/${id}`, data);
    return unwrapApiData<Contract>(response);
  },
};
