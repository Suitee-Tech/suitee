import portalApi, { unwrapPortalData } from './portal-api';

export interface PortalAuthResponse {
  access_token: string;
}

export interface PortalUser {
  id: string;
  email?: string;
  phone?: string;
  name: string;
  firstname?: string;
  lastname?: string;
  role: string;
  address?: {
    street: string;
    number: string;
    complement?: string;
    district: string;
    city: string;
    state: string;
    zip_code: string;
  };
  notifications?: {
    email: boolean;
    sms: boolean;
    push: boolean;
  };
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

export interface PortalCharge {
  id: string;
  description: string;
  due_date: string;
  amount: number;
  total_amount: number;
  status: string;
  payment_url?: string;
  paid_at?: string | null;
  reference_month?: string;
}

export interface PortalMaintenanceTicket {
  id: string;
  type: string;
  category: string;
  status: string;
  priority: string;
  description: string;
  property_title?: string;
  created_at: string;
  completed_at?: string | null;
}

export interface CreateMaintenanceTicketRequest {
  type?: string;
  category?: string;
  priority?: string;
  description: string;
}

export interface PortalAppointment {
  id: string;
  title: string;
  date: string;
  time: string;
  end_time: string;
  type: string;
  status: string;
  description?: string;
  property?: string;
  created_at: string;
}

export interface CreateAppointmentRequest {
  title?: string;
  date: string;
  time: string;
  end_time: string;
  type?: string;
  description?: string;
}

export interface PropertySearchParams {
  q?: string;
  listing_type?: string;
  min_bedrooms?: number;
  min_price?: number;
  max_price?: number;
  limit?: number;
  offset?: number;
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
    return unwrapPortalData<PortalAppointment[]>(response);
  },

  createDealAppointment: async (id: string, req: CreateAppointmentRequest): Promise<PortalAppointment> => {
    const response = await portalApi.post(`/client-portal/deals/${id}/appointments`, req);
    return unwrapPortalData<PortalAppointment>(response);
  },

  getDealCharges: async (id: string): Promise<PortalCharge[]> => {
    const response = await portalApi.get(`/client-portal/deals/${id}/charges`);
    return unwrapPortalData<PortalCharge[]>(response);
  },

  getDealMaintenance: async (id: string): Promise<PortalMaintenanceTicket[]> => {
    const response = await portalApi.get(`/client-portal/deals/${id}/maintenance`);
    return unwrapPortalData<PortalMaintenanceTicket[]>(response);
  },

  createDealMaintenance: async (id: string, req: CreateMaintenanceTicketRequest): Promise<PortalMaintenanceTicket> => {
    const response = await portalApi.post(`/client-portal/deals/${id}/maintenance`, req);
    return unwrapPortalData<PortalMaintenanceTicket>(response);
  },

  searchProperties: async (dealId: string, params: PropertySearchParams = {}): Promise<PortalPropertySummary[]> => {
    const response = await portalApi.get(`/client-portal/deals/${dealId}/properties`, { params });
    return unwrapPortalData<PortalPropertySummary[]>(response);
  },

  uploadChecklistItem: async (dealId: string, itemId: string, file?: File | null) => {
    if (!file) {
      const form = new FormData();
      const response = await portalApi.post(`/client-portal/deals/${dealId}/checklist/${itemId}/upload`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return unwrapPortalData(response);
    }

    try {
      const urlResp = await portalApi.post(`/client-portal/deals/${dealId}/checklist/${itemId}/upload-url`, {
        file_name: file.name,
        content_type: file.type || "application/octet-stream",
        file_size: file.size,
      });
      const urlData = unwrapPortalData<{ upload_url: string; storage_key: string }>(urlResp);

      const putResp = await fetch(urlData.upload_url, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type || "application/octet-stream" },
      });
      if (!putResp.ok) {
        throw new Error(`PUT failed: ${putResp.status}`);
      }

      const completeResp = await portalApi.post(`/client-portal/deals/${dealId}/checklist/${itemId}/upload-complete`, {
        storage_key: urlData.storage_key,
        file_name: file.name,
        content_type: file.type || "application/octet-stream",
        file_size: file.size,
      });
      return unwrapPortalData(completeResp);
    } catch (e) {
      const form = new FormData();
      form.append("file", file);
      const response = await portalApi.post(`/client-portal/deals/${dealId}/checklist/${itemId}/upload`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return unwrapPortalData(response);
    }
  },

  acceptProposal: async (dealId: string, proposalId: string) => {
    const response = await portalApi.post(`/client-portal/deals/${dealId}/proposals/${proposalId}/accept`);
    return unwrapPortalData(response);
  },

  rejectProposal: async (dealId: string, proposalId: string, reason?: string) => {
    const response = await portalApi.post(`/client-portal/deals/${dealId}/proposals/${proposalId}/reject`, { reason });
    return unwrapPortalData(response);
  },
};
