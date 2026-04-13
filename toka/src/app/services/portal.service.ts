import api, { unwrapApiData } from './api';

export interface PortalAuthResponse {
  access_token: string;
}

export interface PortalUser {
  id: string;
  email?: string;
  phone?: string;
  name: string;
  role: string;
}

export const portalService = {
  requestOtp: async (contact: string, method: 'email' | 'whatsapp' = 'email'): Promise<void> => {
    await api.post('/auth/otp/request', { contact, method });
  },

  verifyOtp: async (contact: string, code: string): Promise<PortalAuthResponse> => {
    const response = await api.post('/auth/otp/verify', { contact, code });
    return unwrapApiData<PortalAuthResponse>(response);
  },

  logout: async (): Promise<void> => {
    await api.post('/auth/logout');
  },

  getCurrentUser: async (): Promise<PortalUser> => {
    const response = await api.get('/auth/me');
    return unwrapApiData<PortalUser>(response);
  },

  // Authenticated client portal endpoints (JWT-based)
  getDeals: async () => {
    const response = await api.get('/client-portal/deals');
    return unwrapApiData(response);
  },

  getDealById: async (id: string) => {
    const response = await api.get(`/client-portal/deals/${id}`);
    return unwrapApiData(response);
  },

  getDealChecklist: async (id: string) => {
    const response = await api.get(`/client-portal/deals/${id}/checklist`);
    return unwrapApiData(response);
  },

  uploadChecklistItem: async (dealId: string, itemId: string) => {
    const response = await api.post(`/client-portal/deals/${dealId}/checklist/${itemId}/upload`);
    return unwrapApiData(response);
  },
};
