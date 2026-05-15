import api, { unwrapApiData } from './api';
import { Contract, CreateContractRequest, SendForSignatureRequest, SignContractRequest } from '../types';

export interface SignedFileResponse {
 url: string;
 // 'minio' = durable internal copy; 'clicksign' = short-lived external URL.
 // Frontend can use this to decide caching / refresh strategy.
 source: 'minio' | 'clicksign';
 status?: string;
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
};
