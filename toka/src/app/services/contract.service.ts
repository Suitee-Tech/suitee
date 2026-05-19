import api, { unwrapApiData } from './api';
import { Contract, CreateContractRequest, SendForSignatureRequest, SignContractRequest } from '../types';

export interface TerminateContractRequest {
 reason: string;
 early_termination_fee?: number;
 security_deposit_return?: number;
 security_deposit_deductions?: number;
 exit_inspection_id?: string;
 require_exit_inspection?: boolean;
}

export interface ReadjustContractRequest {
 new_value?: number;
 index_name?: string;
 index_value?: number; // percentage, e.g. 4.5 = 4.5%
 effective_from?: string; // ISO date-time
 next_adjustment?: string; // ISO date (YYYY-MM-DD)
 note?: string;
}

export interface AmendContractRequest {
 reason: string;
 // Optional overrides — when omitted, inherit from the original contract.
 start_date?: string;
 end_date?: string;
 value?: number;
 late_fee_pct?: number;
 monthly_interest_pct?: number;
 adjust_index?: string;
 auto_adjust?: boolean;
 next_adjustment?: string;
 security_deposit?: number;
 content?: string;
 signatories?: Contract["signatories"];
}

export interface SignedFileResponse {
 url: string;
 // 'minio' = durable internal copy; 'clicksign' = short-lived external URL.
 // Frontend can use this to decide caching / refresh strategy.
 source: 'minio' | 'clicksign';
 status?: string;
}

/**
 * Breakdown da multa de rescisão antecipada — Lei 8245/91 Art. 4.
 * Espelha contract.TerminationFeeBreakdown do backend (#438).
 */
export interface TerminationFeeBreakdown {
 /** Valor da multa em centavos. Sempre >= 0. */
 fee_cents: number;
 monthly_rent_cents: number;
 total_months: number;
 months_elapsed: number;
 months_remaining: number;
 /** [0..1]. Quando 0, contrato cumprido — sem multa. */
 fraction_remaining: number;
 /** true quando o cap de 3 alugueis foi aplicado. */
 cap_applied: boolean;
 /**
 * Reason curta quando há razão pra zero ou full cap. UI exibe aviso.
 * Possíveis: contract_already_ended, no_monthly_rent, no_end_date.
 */
 reason?: string;
}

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

 /**
 * Sends the contract to the external signature provider (Clicksign). The
 * backend persists Status=PENDING_SIGNATURE, sets a lock that blocks edits,
 * and publishes signature.requested for the toca-signature service to
 * actually create the envelope on Clicksign.
 *
 * Returns the updated Contract immediately; the envelope itself is created
 * asynchronously and shows up via signatureService.getByContract().
 */
 sendForSignature: async (id: string, data: SendForSignatureRequest): Promise<Contract> => {
 const response = await api.post<any>(`/contracts/${id}/send-for-signature`, data);
 return unwrapApiData<Contract>(response);
 },

 /**
 * Returns the URL of the signed contract PDF after Clicksign concludes.
 * Prefers the cached MinIO presigned URL (durable, internal); falls back to
 * Clicksign's external URL during the brief window before
 * PersistSignedContractPDF completes. Returns null when the contract isn't
 * SIGNED yet — callers should treat this as "aguardando assinatura".
 */
 getSignedFileUrl: async (id: string): Promise<SignedFileResponse | null> => {
 try {
 const response = await api.get<any>(`/contracts/${id}/signed-file`);
 return unwrapApiData<SignedFileResponse>(response);
 } catch (err: any) {
 if (err?.response?.status === 404) return null;
 throw err;
 }
 },

 /**
 * Encerra (terminate) o contrato. O backend marca Status=TERMINATED, registra
 * Termination block (motivo/multa/caução), e publica contract.terminated para
 * o toca-financial cancelar cobranças futuras e processar acerto de caução.
 */
 terminate: async (id: string, data: TerminateContractRequest): Promise<Contract> => {
 const response = await api.post<any>(`/contracts/${id}/terminate`, data);
 return unwrapApiData<Contract>(response);
 },

 /**
 * Calcula multa de rescisão antecipada (preview). Aplica a fórmula
 * canônica da Lei 8245/91 Art. 4 — proporcional decrescente. NÃO muta.
 * Usado pelo modal admin e pelo portal cliente antes de solicitar
 * encerramento. Issue #438.
 */
 previewTerminationFee: async (
 id: string,
 date?: string, // YYYY-MM-DD; default = hoje
 ): Promise<TerminationFeeBreakdown> => {
 const params = date ? { date } : undefined;
 const response = await api.get<any>(`/contracts/${id}/termination-fee-preview`, { params });
 return unwrapApiData<TerminationFeeBreakdown>(response);
 },

 /**
 * Aplica reajuste manual ao valor do aluguel. Publica contract.readjusted
 * para o toca-financial atualizar RentalChargeConfig.MonthlyAmount —
 * charges já emitidos NÃO são alteradas.
 */
 readjust: async (id: string, data: ReadjustContractRequest): Promise<Contract> => {
 const response = await api.post<any>(`/contracts/${id}/readjust`, data);
 return unwrapApiData<Contract>(response);
 },

 /**
 * Emite um aditivo (amendment) — cria um novo contrato DRAFT que herda os
 * campos não informados e referencia o original via amends_contract_id.
 * O operador então envia o aditivo para assinatura pelo fluxo normal.
 * Quando o aditivo é assinado, o original passa para EXPIRED automaticamente.
 */
 amend: async (id: string, data: AmendContractRequest): Promise<Contract> => {
 const response = await api.post<any>(`/contracts/${id}/amend`, data);
 return unwrapApiData<Contract>(response);
 },
};
