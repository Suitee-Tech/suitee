import api from './api';

export interface OtpRequestPayload {
  contact: string;
  method: 'email' | 'whatsapp';
}

export interface OtpVerifyPayload {
  contact: string;
  code: string;
}

export interface PortalAuthResponse {
  access_token: string;
  user: {
    id: string;
    email?: string;
    phone?: string;
    name: string;
    role: string;
  };
}

export const portalService = {
  requestOtp: async (contact: string, method: 'email' | 'whatsapp' = 'email'): Promise<void> => {
    await api.post('/auth/otp/request', { contact, method });
  },

  verifyOtp: async (contact: string, code: string): Promise<PortalAuthResponse> => {
    const response = await api.post<PortalAuthResponse>('/auth/otp/verify', { contact, code });
    return response.data;
  },

  logout: async (): Promise<void> => {
    await api.post('/auth/logout');
  },

  getCurrentUser: async () => {
    const response = await api.get('/auth/me');
    return response.data;
  },

  // Authenticated client portal endpoints (JWT-based)
  getDeals: async () => {
    const response = await api.get('/client-portal/deals');
    return response.data;
  },

  getDealById: async (id: string) => {
    const response = await api.get(`/client-portal/deals/${id}`);
    return response.data;
  },

  getDealChecklist: async (id: string) => {
    const response = await api.get(`/client-portal/deals/${id}/checklist`);
    return response.data;
  },

  uploadChecklistItem: async (dealId: string, itemId: string) => {
    const response = await api.post(`/client-portal/deals/${dealId}/checklist/${itemId}/upload`);
    return response.data;
  },
};
