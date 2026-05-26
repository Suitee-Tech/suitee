import api, { unwrapApiData } from './api';

// utilityCharge.service exposes the "lançar consumo do mês" verb that
// emits a TypeUtility charge tied to a VARIABLE_SEPARATE UtilityAccount.
export interface UtilityChargeInput {
  reference_month: string; // YYYY-MM
  amount_cents: number;
  due_date: string; // ISO
  description?: string;
}

export const utilityChargeService = {
  emit: async (utilityAccountId: string, input: UtilityChargeInput): Promise<any> => {
    const response = await api.post<any>(`/utility-accounts/${utilityAccountId}/charge`, input);
    return unwrapApiData(response);
  },
};
