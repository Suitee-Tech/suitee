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
    await api.post('/api/v1/auth/otp/request', { contact, method });
  },

  verifyOtp: async (contact: string, code: string): Promise<PortalAuthResponse> => {
    const response = await api.post<PortalAuthResponse>('/api/v1/auth/otp/verify', { contact, code });
    return response.data;
  },
  
  logout: async (): Promise<void> => {
    await api.post('/api/v1/auth/logout');
  },

  getCurrentUser: async () => {
    const response = await api.get('/api/v1/auth/me');
    return response.data;
  },
  
  // Deals endpoints for portal
  getDeals: async () => {
    // Assuming a portal specific endpoint or deal endpoint filtered by user
    const response = await api.get('/api/v1/portal/deals');
    return response.data;
  },
  
  getDealById: async (id: string) => {
    const response = await api.get(`/api/v1/portal/deals/${id}`);
    return response.data;
  }
};
