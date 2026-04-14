import portalApi, { unwrapPortalData } from './portal-api';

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

export interface PortalPropertySummary {
  id: string;
  title: string;
  address: string;
  neighborhood: string;
  city: string;
  state: string;
  image_url?: string;
  price: number;
  bedrooms?: number;
  bathrooms?: number;
  parking_spaces?: number;
  total_area_m2?: number;
  listing_type?: string;
}

export const portalService = {
  requestOtp: async (contact: string, method: 'email' | 'whatsapp' = 'email'): Promise<void> => {
    await portalApi.post('/auth/otp/request', { contact, method });
  },

  verifyOtp: async (contact: string, code: string): Promise<PortalAuthResponse> => {
    const response = await portalApi.post('/auth/otp/verify', { contact, code });
    return unwrapPortalData<PortalAuthResponse>(response);
  },

  logout: async (): Promise<void> => {
    await portalApi.post('/auth/logout');
  },

  getCurrentUser: async (options?: { silent?: boolean }): Promise<PortalUser> => {
    const response = await portalApi.get('/auth/me', {
      // @ts-expect-error — custom flag consumed by portal-api interceptor
      _silent: options?.silent ?? false,
    } as any);
    return unwrapPortalData<PortalUser>(response);
  },

  // Authenticated client portal endpoints (JWT-based)
  getDeals: async () => {
    const response = await portalApi.get('/client-portal/deals');
    return unwrapPortalData(response);
  },

  getDealById: async (id: string) => {
    const response = await portalApi.get(`/client-portal/deals/${id}`);
    return unwrapPortalData(response);
  },

  getDealProperty: async (id: string): Promise<PortalPropertySummary> => {
    const response = await portalApi.get(`/client-portal/deals/${id}/property`);
    return unwrapPortalData<PortalPropertySummary>(response);
  },

  getDealRecommendations: async (id: string): Promise<PortalPropertySummary[]> => {
    const response = await portalApi.get(`/client-portal/deals/${id}/recommendations`);
    return unwrapPortalData<PortalPropertySummary[]>(response);
  },

  getDealChecklist: async (id: string) => {
    const response = await portalApi.get(`/client-portal/deals/${id}/checklist`);
    return unwrapPortalData(response);
  },

  getDealAppointments: async (id: string) => {
    const response = await portalApi.get(`/client-portal/deals/${id}/appointments`);
    return unwrapPortalData(response);
  },

  getDealCharges: async (id: string) => {
    const response = await portalApi.get(`/client-portal/deals/${id}/charges`);
    return unwrapPortalData(response);
  },

  uploadChecklistItem: async (dealId: string, itemId: string) => {
    const response = await portalApi.post(`/client-portal/deals/${dealId}/checklist/${itemId}/upload`);
    return unwrapPortalData(response);
  },
};
