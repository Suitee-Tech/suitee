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

  generateCharges: async (id: string): Promise<{ charges_created: number }> => {
    const response = await api.post<any>(`/rental-charge-configs/${id}/generate-charges`);
    return unwrapApiData(response);
  },
};

