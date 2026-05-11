import api, { unwrapApiData } from './api';
import type { SignatureEnvelope } from '../types';

/**
 * Client for the toca-signature service. Mirrors the Go service surface — see
 * toca-signature/internal/api/v1/handlers/envelope_handler.go for the
 * authoritative shapes.
 */
export const signatureService = {
 /**
 * Returns the active envelope for a contract, or null if none exists yet
 * (404 from the backend). Used by ContractDetails to render the status
 * panel and by PortalDealDetail to find the current signer.
 */
 getByContract: async (contractId: string): Promise<SignatureEnvelope | null> => {
 try {
 const response = await api.get<any>(`/signature/envelopes/by-contract/${contractId}`);
 return unwrapApiData<SignatureEnvelope>(response);
 } catch (e: any) {
 if (e?.response?.status === 404) return null;
 throw e;
 }
 },

 getById: async (id: string): Promise<SignatureEnvelope> => {
 const response = await api.get<any>(`/signature/envelopes/${id}`);
 return unwrapApiData<SignatureEnvelope>(response);
 },

 list: async (): Promise<SignatureEnvelope[]> => {
 const response = await api.get<any>('/signature/envelopes');
 return unwrapApiData<SignatureEnvelope[]>(response) || [];
 },
};
