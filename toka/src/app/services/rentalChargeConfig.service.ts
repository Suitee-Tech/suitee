import api, { unwrapApiData } from './api';
import { CreateRentalChargeConfigDTO, RentalChargeConfig, UpdateRentalChargeConfigDTO } from '../types';

// BundledItem mirrors the Go struct rental_charge_config.BundledItem.
// Money is in cents (int64) so the JS side never sees floats — the
// wizard collects BRL values and converts before sending.
export interface BundledItem {
  key: string;
  description: string;
  amount_cents: number;
  enabled: boolean;
}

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

  // Replaces BundledItems on an existing config and re-emits every
  // future PENDING charge with the new bundled total. Past months (PAID
  // or PARTIALLY_PAID) are untouched.
  updateBundledItems: async (
    id: string,
    items: BundledItem[]
  ): Promise<{ config: RentalChargeConfig; charges_created: number }> => {
    const response = await api.post<any>(`/rental-charge-configs/${id}/bundled-items`, { items });
    return unwrapApiData(response);
  },
};

