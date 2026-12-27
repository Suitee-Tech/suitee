import api, { unwrapApiData } from "./api";

export type GuaranteeType =
  | "CAUCAO"
  | "FIADOR"
  | "SEGURO_FIANCA"
  | "TITULO_CAPITALIZACAO"
  | "GARANTIA_DIGITAL"
  | "CARTA_FIANCA_BANCARIA"
  | "CESSAO_FIDUCIARIA"
  | "SEM_GARANTIA";

export type GuaranteeSubtype = "DINHEIRO" | "IMOVEL" | "MOVEL" | "TITULOS_CDB";

export type GuaranteeLegalCategory =
  | "CAUCAO"
  | "FIANCA"
  | "SEGURO_FIANCA"
  | "CESSAO_FIDUCIARIA_FUNDO"
  | "SEM_GARANTIA";

export type GuaranteePayoutMode = "GUARANTEED_PAYOUT" | "OWN_PORTFOLIO";

export type GuaranteeBillingChannel =
  | "NONE"
  | "BOLETO"
  | "EXTERNAL_CARD"
  | "INSURER_DIRECT"
  | "BANK_DIRECT";

export type GuaranteeCommissionKind = "NONE" | "UPFRONT" | "RECURRING";

export type GuaranteeWorkflowStatus =
  | "RASCUNHO"
  | "DOCUMENTACAO_PENDENTE"
  | "EM_VALIDACAO_OCR"
  | "EXIGENCIA_DOCUMENTAL"
  | "EM_ANALISE_RISCO"
  | "APROVADA"
  | "APROVADA_COM_RESSALVA"
  | "RECUSADA"
  | "MINUTA_GERADA"
  | "ASSINADA"
  | "PENDING_POST_SIGN"
  | "GARANTIA_ATIVA"
  | "GARANTIA_DESCOBERTA";

export interface DealGuarantee {
  id: string;
  tenant_id: string;
  deal_id: string;
  contract_id?: string;
  type: GuaranteeType;
  legal_category: GuaranteeLegalCategory;
  subtype?: GuaranteeSubtype;
  workflow_status: GuaranteeWorkflowStatus;
  payout_mode: GuaranteePayoutMode;
  provider_code?: string;
  bureau_code?: string;
  policy_or_ref?: string;
  total_amount_cents: number;
  installments: number;
  installment_cents: number;
  billing_channel: GuaranteeBillingChannel;
  charge_monthly: boolean;
  valid_from?: string;
  valid_until?: string;
  base_rent_cents: number;
  condominium_cents: number;
  iptu_monthly_cents: number;
  fire_insurance_cents: number;
  package_cents: number;
  tenant_total_monthly_cents: number;
  move_in_cents: number;
  verified_income_cents: number;
  income_multiple: number;
  commission_kind: GuaranteeCommissionKind;
  commission_cents: number;
  restriction_note?: string;
  rejection_internal?: string;
  coverages?: string[];
  details?: Record<string, unknown>;
  is_active: boolean;
  inactivated_reason?: string;
  version: number;
  activated_at?: string;
  created_at: string;
  updated_at: string;
}

export interface GuaranteePolicy {
  revision?: number;
  enabled_types: GuaranteeType[];
  default_income_multiple: number;
  ocr_confidence_threshold: number;
  doc_max_age_days: number;
  matricula_max_age_days: number;
  renewal_alert_days: number[];
  block_signature_without_guarantee: boolean;
  require_active_for_keys: boolean;
  allow_pending_post_sign_types: string[];
  guaranteed_payout_trigger_days?: number;
  include_commission_in_royalties: boolean;
}

export interface GuaranteeView {
  active: DealGuarantee | null;
  history: DealGuarantee[];
  policy: GuaranteePolicy;
  accepted_options: GuaranteeType[];
  warnings?: string[];
}

export interface SelectGuaranteeRequest {
  type: GuaranteeType;
  subtype?: GuaranteeSubtype;
  payout_mode?: GuaranteePayoutMode;
  provider_code?: string;
  bureau_code?: string;
  policy_or_ref?: string;
  total_amount_cents?: number;
  installments?: number;
  installment_cents?: number;
  billing_channel?: GuaranteeBillingChannel;
  charge_monthly?: boolean;
  valid_from?: string;
  valid_until?: string;
  condominium_cents?: number;
  iptu_monthly_cents?: number;
  fire_insurance_cents?: number;
  verified_income_cents?: number;
  income_multiple?: number;
  commission_kind?: GuaranteeCommissionKind;
  commission_cents?: number;
  restriction_note?: string;
  coverages?: string[];
  details?: Record<string, unknown>;
  inactivated_reason?: string;
  expected_version?: number;
}

export interface TransitionGuaranteeRequest {
  status: GuaranteeWorkflowStatus;
  restriction_note?: string;
  rejection_internal?: string;
  expected_version?: number;
}

export interface ActivateGuaranteeRequest {
  policy_or_ref?: string;
  valid_from?: string;
  valid_until?: string;
  expected_version?: number;
}

export interface BureauCheckRequest {
  party_id?: string;
  document?: string;
}

export const guaranteeService = {
  getForDeal: async (dealId: string): Promise<GuaranteeView> => {
    const res = await api.get<unknown>(`/deals/${dealId}/guarantee`);
    return unwrapApiData<GuaranteeView>(res);
  },

  selectForDeal: async (dealId: string, body: SelectGuaranteeRequest): Promise<GuaranteeView> => {
    const res = await api.put<unknown>(`/deals/${dealId}/guarantee`, body);
    return unwrapApiData<GuaranteeView>(res);
  },

  transition: async (dealId: string, body: TransitionGuaranteeRequest): Promise<DealGuarantee> => {
    const res = await api.post<unknown>(`/deals/${dealId}/guarantee/transition`, body);
    return unwrapApiData<DealGuarantee>(res);
  },

  submitToProvider: async (dealId: string): Promise<{ result: unknown; guarantee: DealGuarantee }> => {
    const res = await api.post<unknown>(`/deals/${dealId}/guarantee/submit-provider`, {});
    return unwrapApiData<{ result: unknown; guarantee: DealGuarantee }>(res);
  },

  runBureauCheck: async (
    dealId: string,
    body: BureauCheckRequest = {},
  ): Promise<{ result: unknown; guarantee: DealGuarantee }> => {
    const res = await api.post<unknown>(`/deals/${dealId}/guarantee/bureau-check`, body);
    return unwrapApiData<{ result: unknown; guarantee: DealGuarantee }>(res);
  },

  activate: async (dealId: string, body: ActivateGuaranteeRequest = {}): Promise<DealGuarantee> => {
    const res = await api.post<unknown>(`/deals/${dealId}/guarantee/activate`, body);
    return unwrapApiData<DealGuarantee>(res);
  },
};
