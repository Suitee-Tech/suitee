import api, { unwrapApiData } from './api';

// Sale billing plan — sibling of rentalChargeConfig for SALE contracts.
// Mode SINGLE means a single charge; INSTALLMENTS pre-generates N
// installment charges at creation time.
export type SaleBillingPlanMode = 'SINGLE' | 'INSTALLMENTS';

export interface SaleBillingPlan {
  id: string;
  tenant_id: string;
  contract_id: string;
  deal_id?: string;
  buyer_party_id?: string;
  owner_id?: string;
  property_id?: string;
  mode: SaleBillingPlanMode;
  total_amount_cents: number;
  down_payment_cents: number;
  installment_count: number;
  installment_amount_cents: number;
  first_due_date: string;
  recurrence_interval_days: number;
  // Composite legs — see SaleBillingPlan struct in Go.
  dacao_amount_cents?: number;
  dacao_description?: string;
  troca_amount_cents?: number;
  troca_description?: string;
  saldo_amount_cents?: number;
  saldo_due_date?: string;
  saldo_description?: string;
  abacate_product_id?: string;
  product_revision: number;
  created_at: string;
  updated_at: string;
}

export interface CreateSaleBillingPlanInput {
  deal_id?: string;
  buyer_party_id?: string;
  owner_id?: string;
  property_id?: string;
  mode: SaleBillingPlanMode;
  total_amount: number; // BRL (the backend converts to cents)
  down_payment_amount?: number;
  installment_amount?: number;
  installment_count: number;
  first_due_date: string; // ISO
  recurrence_interval_days?: number;
  // Optional composite legs. Dação and troca are informational (no
  // charge emitted) — only their amount + description are persisted.
  // Saldo is a deferred cash leg; when > 0 the operator must also
  // provide saldo_due_date.
  dacao_amount?: number;
  dacao_description?: string;
  troca_amount?: number;
  troca_description?: string;
  saldo_amount?: number;
  saldo_due_date?: string; // ISO
  saldo_description?: string;
}

export const saleBillingPlanService = {
  create: async (
    contractId: string,
    input: CreateSaleBillingPlanInput
  ): Promise<{ plan: SaleBillingPlan; charges_created: number }> => {
    const response = await api.post<any>(`/sale-billing-plans/contracts/${contractId}`, input);
    const data = unwrapApiData<{ data: SaleBillingPlan; charges_created: number } | any>(response) as any;
    return {
      plan: data?.data ?? data,
      charges_created: data?.charges_created ?? 0,
    };
  },

  getByContractId: async (contractId: string): Promise<SaleBillingPlan | null> => {
    try {
      const response = await api.get<any>(`/sale-billing-plans/contracts/${contractId}`);
      return unwrapApiData<SaleBillingPlan>(response);
    } catch (error: any) {
      if (error?.response?.status === 404) return null;
      throw error;
    }
  },
};
