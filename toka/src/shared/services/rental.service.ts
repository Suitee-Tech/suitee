import api from "./api";

export type RentalStatus = "ACTIVE" | "ENDED" | "RESCINDED";

export interface RentalGuaranteeSummary {
  id?: string;
  type: string;
  legal_category: string;
  subtype?: string;
  workflow_status: string;
  payout_mode: string;
  provider_code?: string;
  provider_name?: string;
  policy_or_ref?: string;
  security_deposit_held_cents?: number;
  billing_channel?: string;
  installments?: number;
  installment_cents?: number;
  valid_from?: string;
  valid_until?: string;
  commission_kind?: string;
  commission_cents?: number;
}

export interface RentalDTO {
  id: string;
  tenant_id: string;
  deal_id: string;
  contract_id: string;
  previous_contract_ids?: string[];
  property_id: string;
  tenant_lead_id: string;
  owner_lead_id: string;
  broker_id?: string;
  start_date: string;
  end_date: string;
  monthly_value_cents: number;
  status: RentalStatus;
  guarantee?: RentalGuaranteeSummary;
  created_at: string;
  updated_at: string;
}

class RentalService {
  private readonly baseUrl = "/rentals";

  async list(params?: {
    lead_id?: string;
    role?: "tenant" | "owner";
    property_id?: string;
    deal_id?: string;
    status?: RentalStatus;
    limit?: number;
    offset?: number;
  }) {
    return api.get<{ data: RentalDTO[]; meta?: any }>(this.baseUrl, { params });
  }

  async getById(id: string) {
    return api.get<{ data: RentalDTO }>(`${this.baseUrl}/${id}`);
  }

  async getByDealId(dealId: string) {
    return api.get<{ data: RentalDTO }>(`${this.baseUrl}/${dealId}`);
  }
}

export const rentalService = new RentalService();
