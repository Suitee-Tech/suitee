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

 /**
  * Cancels an envelope on Clicksign and locally. Allowed while the envelope
  * is DRAFT/RUNNING/PARTIALLY_SIGNED — terminal states (FINISHED/REFUSED/
  * CANCELED/EXPIRED) return an error.
  */
 cancel: async (envelopeId: string): Promise<SignatureEnvelope> => {
 const response = await api.post<any>(`/signature/envelopes/${envelopeId}/cancel`);
 return unwrapApiData<SignatureEnvelope>(response)!;
 },

 /**
  * Resends signing notification. Pass signerId to target a single signer;
  * omit to remind every pending signer in the envelope.
  */
 resend: async (envelopeId: string, signerId?: string): Promise<SignatureEnvelope> => {
 const query = signerId ? `?signer_id=${encodeURIComponent(signerId)}` : '';
 const response = await api.post<any>(`/signature/envelopes/${envelopeId}/resend${query}`);
 return unwrapApiData<SignatureEnvelope>(response)!;
 },

 /**
  * Force-refreshes local state from Clicksign and republishes the matching
  * domain events. Manual fallback when webhooks didn't land correctly
  * (e.g. envelope stuck in RUNNING despite the Clicksign dashboard showing
  * all signers signed).
  */
 reconcile: async (envelopeId: string): Promise<SignatureEnvelope> => {
 const response = await api.post<any>(`/signature/envelopes/${envelopeId}/reconcile`);
 return unwrapApiData<SignatureEnvelope>(response)!;
 },

 /**
  * Updates a signer who hasn't acted yet (PATCH on Clicksign + locally).
  * Returns the refreshed envelope. Backend gates by signer.status and
  * envelope.status, returning 400 with a friendly message when blocked.
  */
 editSigner: async (
 envelopeId: string,
 signerId: string,
 payload: {
 name: string;
 email: string;
 phone_number?: string;
 documentation?: string;
 birthday?: string;
 },
 ): Promise<SignatureEnvelope> => {
 const response = await api.patch<any>(
 `/signature/envelopes/${envelopeId}/signers/${signerId}`,
 payload,
 );
 return unwrapApiData<SignatureEnvelope>(response)!;
 },

 /**
  * Adds a new signer to an active envelope. Mirrors the pipeline of the
  * initial CreateForContract for a single signer (signer + qualification
  * + auth requirements + notification when envelope is already RUNNING).
  */
 addSigner: async (
 envelopeId: string,
 payload: {
 name: string;
 email: string;
 phone_number?: string;
 documentation?: string;
 birthday?: string;
 role?: string;
 auth?: string[];
 },
 ): Promise<SignatureEnvelope> => {
 const response = await api.post<any>(`/signature/envelopes/${envelopeId}/signers`, payload);
 return unwrapApiData<SignatureEnvelope>(response)!;
 },
};
