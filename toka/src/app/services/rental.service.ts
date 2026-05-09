import api from './api';

/**
 * Rental aggregate (Phase 2.6) — consolidated view of a locação tying
 * deal_id, contract_id, owner_lead_id, tenant_lead_id, property_id, broker_id
 * into a single navigable record. Backend lives in `toca-financial`.
 *
 * Status semantics:
 *  - ACTIVE: rental is in force (charges generated each month).
 *  - ENDED: natural end-of-contract reached.
 *  - RESCINDED: early termination.
 */
export type RentalStatus = 'ACTIVE' | 'ENDED' | 'RESCINDED';

export interface RentalDTO {
  id: string;
  tenant_id: string;
  deal_id: string;
  contract_id: string;
  property_id: string;
  tenant_lead_id: string;
  owner_lead_id: string;
  broker_id?: string;
  start_date: string;
  end_date: string;
  monthly_value_cents: number;
  status: RentalStatus;
  created_at: string;
  updated_at: string;
}

class RentalService {
  private readonly baseUrl = '/rentals';

  /** Filtered listing. `lead_id` + `role=tenant|owner` is the key combo for
   *  LeadDetails > Locações (Phase 4); `property_id` powers PropertyDetails. */
  async list(params?: { lead_id?: string; role?: 'tenant' | 'owner'; property_id?: string; deal_id?: string; status?: RentalStatus; limit?: number; offset?: number }) {
    return api.get<{ data: RentalDTO[]; meta?: any }>(this.baseUrl, { params });
  }

  async getById(id: string) {
    return api.get<{ data: RentalDTO }>(`${this.baseUrl}/${id}`);
  }

  async getByDealId(dealId: string) {
    return api.get<{ data: RentalDTO }>(`${this.baseUrl}/by-deal/${dealId}`);
  }
}

export const rentalService = new RentalService();
