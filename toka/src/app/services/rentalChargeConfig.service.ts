import api, { unwrapApiData } from './api';
import { CreateRentalChargeConfigDTO, RentalChargeConfig, UpdateRentalChargeConfigDTO } from '../types';

export const rentalChargeConfigService = {
  create: async (data: CreateRentalChargeConfigDTO): Promise<{ config: RentalChargeConfig; charges_created: number }> => {
    const response = await api.post<any>('/rental-charge-configs', data);
    return unwrapApiData(response);
  },

  update: async (id: string, data: UpdateRentalChargeConfigDTO): Promise<RentalChargeConfig> => {
    const response = await api.put<any>(`/rental-charge-configs/${id}`, data);
    return unwrapApiData<RentalChargeConfig>(response);
  },

  getById: async (id: string): Promise<RentalChargeConfig> => {
    const response = await api.get<any>(`/rental-charge-configs/${id}`);
    return unwrapApiData<RentalChargeConfig>(response);
  },

  // Returns the (most recent) config for a contract, or null when none exists.
  // The backend returns 404 when no config is set up; we treat that as a
  // first-class "not configured yet" state instead of an error.
  getByContractId: async (contractId: string): Promise<RentalChargeConfig | null> => {
    try {
      const response = await api.get<any>(`/rental-charge-configs/by-contract/${contractId}`);
      return unwrapApiData<RentalChargeConfig>(response);
    } catch (error: any) {
      if (error?.response?.status === 404) return null;
      throw error;
    }
  },

  generateCharges: async (id: string): Promise<{ charges_created: number }> => {
    const response = await api.post<any>(`/rental-charge-configs/${id}/generate-charges`);
    return unwrapApiData(response);
  },
};

