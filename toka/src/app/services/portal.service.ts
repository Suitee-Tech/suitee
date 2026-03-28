import api, { unwrapApiData } from './api';

// Types
export type PortalType = 'zap_imoveis' | 'olx_grupo_zap' | 'vivareal';
export type IntegrationStatus = 'active' | 'disconnected' | 'error';

export interface FeedPropertyFilter {
  statuses?: string[];
  property_types?: string[];
  listing_types?: string[];
  min_price?: number;
  max_price?: number;
}

export interface PortalIntegration {
  id: string;
  tenant_id: string;
  portal: PortalType;
  status: IntegrationStatus;
  feed_url: string;
  webhook_url: string;
  sync_frequency: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  publication_type: string;
  property_filter: FeedPropertyFilter;
  created_at: string;
  updated_at: string;
  last_sync_at: string | null;
  last_sync_status: string;
  error_message?: string;
  consecutive_fails: number;
}

export interface CreateIntegrationDTO {
  portal: PortalType;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  sync_frequency: string;
  publication_type: string;
  property_filter?: FeedPropertyFilter;
}

export interface UpdateIntegrationDTO {
  contact_name?: string;
  contact_email?: string;
  contact_phone?: string;
  sync_frequency?: string;
  publication_type?: string;
  property_filter?: FeedPropertyFilter;
  status?: IntegrationStatus;
}

export interface PortalSync {
  id: string;
  integration_id: string;
  tenant_id: string;
  portal: PortalType;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  started_at: string;
  completed_at: string | null;
  properties_synced: number;
  properties_failed: number;
  error_details: string[];
  feed_size_bytes: number;
}

export interface PortalLead {
  id: string;
  tenant_id: string;
  integration_id: string;
  portal: PortalType;
  name: string;
  email: string;
  phone: string;
  message: string;
  property_id: string;
  portal_listing_id: string;
  crm_lead_id: string;
  status: 'received' | 'processed' | 'failed' | 'duplicate';
  received_at: string;
  processed_at: string | null;
  error_message?: string;
}

export interface PortalDashboard {
  integrations: Array<{
    id: string;
    portal: PortalType;
    status: IntegrationStatus;
    last_sync_at: string | null;
    last_sync_status: string;
    sync_frequency: string;
    leads_count: number;
    error_message: string;
  }>;
  total_integrations: number;
  total_leads: number;
  leads_by_portal: Record<string, number>;
}

// Portal display info
export const PORTAL_INFO: Record<PortalType, { name: string; description: string; icon: string }> = {
  zap_imoveis: {
    name: 'ZAP Imoveis',
    description: 'Publicacao automatica de anuncios e captura de leads via XML.',
    icon: 'zap',
  },
  olx_grupo_zap: {
    name: 'OLX / Grupo ZAP',
    description: 'Distribuicao de anuncios para OLX e submarcas.',
    icon: 'globe',
  },
  vivareal: {
    name: 'VivaReal',
    description: 'Integracao com o portal VivaReal para anuncios.',
    icon: 'home',
  },
};

// API methods
export const portalService = {
  // Integration CRUD
  listIntegrations: async (): Promise<PortalIntegration[]> => {
    const response = await api.get('/integrations');
    return unwrapApiData<PortalIntegration[]>(response);
  },

  createIntegration: async (data: CreateIntegrationDTO): Promise<PortalIntegration> => {
    const response = await api.post('/integrations', data);
    return unwrapApiData<PortalIntegration>(response);
  },

  getIntegration: async (id: string): Promise<PortalIntegration> => {
    const response = await api.get(`/integrations/${id}`);
    return unwrapApiData<PortalIntegration>(response);
  },

  updateIntegration: async (id: string, data: UpdateIntegrationDTO): Promise<PortalIntegration> => {
    const response = await api.put(`/integrations/${id}`, data);
    return unwrapApiData<PortalIntegration>(response);
  },

  deleteIntegration: async (id: string): Promise<void> => {
    await api.delete(`/integrations/${id}`);
  },

  // Sync operations
  triggerSync: async (id: string): Promise<PortalSync> => {
    const response = await api.post(`/integrations/${id}/sync`);
    return unwrapApiData<PortalSync>(response);
  },

  getSyncHistory: async (id: string, limit = 20, offset = 0): Promise<{ data: PortalSync[]; total: number }> => {
    const response = await api.get(`/integrations/${id}/syncs`, { params: { limit, offset } });
    return unwrapApiData<{ data: PortalSync[]; total: number }>(response);
  },

  // Leads
  getLeadsByIntegration: async (id: string, limit = 20, offset = 0): Promise<{ data: PortalLead[]; total: number }> => {
    const response = await api.get(`/integrations/${id}/leads`, { params: { limit, offset } });
    return unwrapApiData<{ data: PortalLead[]; total: number }>(response);
  },

  // Dashboard & Stats
  getDashboard: async (): Promise<PortalDashboard> => {
    const response = await api.get('/portal-stats/dashboard');
    return unwrapApiData<PortalDashboard>(response);
  },

  getPortalLeads: async (limit = 20, offset = 0): Promise<{ data: PortalLead[]; total: number }> => {
    const response = await api.get('/portal-stats/leads', { params: { limit, offset } });
    return unwrapApiData<{ data: PortalLead[]; total: number }>(response);
  },
};

export default portalService;
