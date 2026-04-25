import api, { unwrapApiData } from './api';

export type LeadStatus =
 | 'NEW'
 | 'PENDING_ACCEPTANCE'
 | 'CONTACTED'
 | 'QUALIFIED'
 | 'VISIT_SCHEDULED'
 | 'PROPOSAL'
 | 'NEGOTIATION'
 | 'CONVERTED'
 | 'LOST';

export type LeadSource =
 | 'WEBSITE'
 | 'REFERRAL'
 | 'SOCIAL'
 | 'MANUAL'
 | 'CAMPAIGN'
 | 'OTHER';

/** Role of a lead/client in the real estate process */
export type ClientRole = 'owner' | 'buyer' | 'tenant' | 'guarantor';

export interface LeadPropertyInterest {
 type?: string;
 preferred_location?: string;
 price_range?: {
 min: number;
 max: number;
 };
 features?: {
 bedrooms?: number;
 bathrooms?: number;
 parking?: number;
 area_min?: number;
 area_max?: number;
 };
 notes?: string;
}

export interface LeadHistory {
 id: string;
 action: string;
 timestamp: string;
 user_id?: string;
 details?: string;
 previous_status?: LeadStatus;
 new_status?: LeadStatus;
}

export interface ApiLead {
 id: string;
 display_id?: string;
 name: string;
 email: string;
 phone: string;
 document?: string;
 source: LeadSource;
 status: LeadStatus;
 created_at: string;
 updated_at: string;
 last_interaction?: string;
 tenant_id: string;
 property_interest?: LeadPropertyInterest;
 property_ids?: string[];
 assigned_broker_id?: string;
 history?: LeadHistory[];
 avatar?: string;

 // Client segmentation — same ID throughout the lifecycle (lead → client)
 is_client?: boolean;
  /** Role after conversion: owner, buyer, tenant, guarantor */
  role?: ClientRole;
  account_id?: string;
  /** Contract that converted the lead to a client */
 contract_id?: string;

 // Captação lead fields
 /** Property being registered at captação */
 captacao_property_id?: string;
 /** Owner lead linked at captação */
 owner_lead_id?: string;

 qualification?: Record<string, any>;
}

export interface CreateLeadDTO {
 name: string;
 email: string;
 phone: string;
 source?: LeadSource;
 status?: LeadStatus;
 avatar?: string;
 property_interest?: LeadPropertyInterest;
 assigned_broker_id?: string;
 role?: ClientRole;
 is_client?: boolean;
 captacao_property_id?: string;
 owner_lead_id?: string;
 qualification?: Record<string, any>;
}

export interface UpdateLeadDTO {
 name?: string;
 email?: string;
 phone?: string;
 source?: LeadSource;
 status?: LeadStatus;
 property_interest?: LeadPropertyInterest;
 assigned_broker_id?: string;
 role?: ClientRole;
 captacao_property_id?: string;
 owner_lead_id?: string;
 qualification?: Record<string, any>;
}

export interface ConvertToClientDTO {
 role: ClientRole;
 contract_id?: string;
}

export interface LeadStats {
 total: number;
 by_status: Record<string, number>;
 conversion_rate: number;
}

export interface SLATier {
 id: string;
 name: string;
 color: string;
 timeLimitMin: number;
 maxRetries: number;
 actions: {
 redirectNext: boolean;
 autoPauseBroker: boolean;
 notifyManager: boolean;
 escalateToSupervisor: boolean;
 markAsUrgent: boolean;
 };
 appliesTo: string[];
}

export interface EscalationStep {
 id: string;
 afterMinutes: number;
 action: string;
 label: string;
}

export interface NotifChannel {
 id: string;
 name: string;
 icon: string;
 enabled: boolean;
 description: string;
}

export interface QualField {
 id: string;
 label: string;
 type: string;
 required: boolean;
 active: boolean;
 options: string[];
 placeholder: string;
 helpText: string;
 conditionalOn: string | null;
 conditionalValue: string | null;
}

export interface QualRoutingConfig {
 specialtyFieldIds: string[];
 regionFieldId: string | null;
}

export interface BusinessHours {
  timezone?: string;
  windows?: Record<string, { start: string; end: string }>;
}

export interface RouletteConfig {
 tenant_id: string;
 enabled: boolean;
 active_brokers: string[];
 last_index: number;
 updated_at: string;
 updatedBy?: string;

 // Esteira (por status do lead)
 stage_broker_pools?: Record<string, string[]>;

 distMethod?: string;
 respectSpecialty?: boolean;
 respectRegion?: boolean;
 respectSchedule?: boolean;
 autoCapLimit?: boolean;
 slaTiers?: SLATier[];
 escalation?: EscalationStep[];
 notifChannels?: NotifChannel[];

 qualFields?: QualField[];
 qualRouting?: QualRoutingConfig;

 globalBusinessHours?: BusinessHours;
 simulationSeed?: number;
}

export interface UpdateRouletteConfigDTO {
 enabled?: boolean;
 assign_unassigned_leads?: boolean;
 active_brokers?: string[];

 distMethod?: string;
 respectSpecialty?: boolean;
 respectRegion?: boolean;
 respectSchedule?: boolean;
 autoCapLimit?: boolean;
 slaTiers?: SLATier[];
 escalation?: EscalationStep[];
 notifChannels?: NotifChannel[];

 qualFields?: QualField[];
 qualRouting?: QualRoutingConfig;

 globalBusinessHours?: BusinessHours;
 simulationSeed?: number;

 // Esteira (por status do lead)
 stage_broker_pools?: Record<string, string[]>;
}

export interface RouletteSimulationRequest {
 count: number;
 stage?: string;
 persist?: boolean;
 seed?: number;
}

export interface RouletteSimulationItem {
 n: number;
 broker_id: string;
}

export interface RouletteSimulationResult {
 tenant_id: string;
 stage: string;
 count: number;
 persist: boolean;
 seed?: number;
 pool_size: number;
 assignments: RouletteSimulationItem[];
}

export interface RouletteHistoryItem {
 id: string;
 tenant_id: string;
 lead_id: string;
 from_broker_id?: string;
 to_broker_id: string;
 stage: string;
 method: string;
 reason?: string;
 created_at: string;
}

export interface RouletteHistoryResponse {
 items: RouletteHistoryItem[];
 total: number;
 limit: number;
 offset: number;
}

export interface RouletteAuditEntry {
  id: string;
  actor_id: string;
  actor_email?: string;
  action: string;
  target_id?: string;
  diff: Record<string, any>;
  created_at: string;
}

export interface RouletteAuditResponse {
  items: RouletteAuditEntry[];
  total: number;
  limit: number;
  offset: number;
}

class LeadService {
 private readonly baseUrl = '/leads';

 async getAll(params?: { page?: number; limit?: number; offset?: number; status?: string; search?: string; role?: string; is_client?: boolean; scope?: 'broker' | 'tenant' }) {
 const response = await api.get<{ data: ApiLead[], total: number, page: number, limit: number }>(this.baseUrl, { params });
 return response.data;
 }

 async getById(id: string) {
 const response = await api.get(`${this.baseUrl}/${id}`);
 return unwrapApiData<ApiLead>(response);
 }

 async create(data: CreateLeadDTO) {
 const response = await api.post<ApiLead>(this.baseUrl, data);
 return response.data;
 }

 async update(id: string, data: UpdateLeadDTO) {
 const response = await api.patch<ApiLead>(`${this.baseUrl}/${id}`, data);
 return response.data;
 }

 async updateStatus(id: string, status: LeadStatus) {
 return this.update(id, { status });
 }

 async getStats() {
 const response = await api.get<LeadStats>(`${this.baseUrl}/stats`);
 return response.data;
 }

 async addNote(id: string, content: string) {
 const response = await api.post<ApiLead>(`${this.baseUrl}/${id}/notes`, { content });
 return response.data;
 }

 /**
 * Convert a lead to a client with a specified role.
 * The lead keeps its unique ID — no data duplication.
 * Lead → Client, Proposta → Contrato without data loss.
 */
 async convertToClient(id: string, data: ConvertToClientDTO) {
 const response = await api.post<ApiLead>(`${this.baseUrl}/${id}/convert`, data);
 return response.data;
 }

 async inviteClient(id: string) {
 await api.post(`${this.baseUrl}/${id}/invite`);
 }

 // ── Roulette ───────────────────────────────────────────────────────────────

 async getRouletteConfig() {
 const response = await api.get(`${this.baseUrl}/roulette`);
 return unwrapApiData<RouletteConfig>(response);
 }

 async getRouletteUnassignedStatus() {
 const response = await api.get(`${this.baseUrl}/roulette/unassigned`);
 return unwrapApiData<{ has_unassigned: boolean; count: number }>(response);
 }

 async updateRouletteConfig(data: UpdateRouletteConfigDTO) {
 const response = await api.put(`${this.baseUrl}/roulette`, data);
 return unwrapApiData<RouletteConfig>(response);
 }

 async simulateRoulette(data: RouletteSimulationRequest) {
 const response = await api.post(`${this.baseUrl}/roulette/simulate`, data);
 return unwrapApiData<RouletteSimulationResult>(response);
 }

 async getRouletteHistory(params?: { limit?: number; offset?: number }) {
 const response = await api.get(`${this.baseUrl}/roulette/history`, { params });
 return unwrapApiData<RouletteHistoryResponse>(response);
 }

 async getRouletteAudit(params?: { limit?: number; offset?: number; action?: string }) {
  const response = await api.get(`${this.baseUrl}/roulette/audit`, { params });
  return unwrapApiData<RouletteAuditResponse>(response);
 }
}

export const leadService = new LeadService();
