import api, { unwrapApiData } from './api';
import type { PropertyDTO } from './property.service';
import type { ApiLead } from './lead.service';

export type PartnershipType = 'franchise' | 'partner';
export type PartnershipStatus = 'active' | 'pending' | 'inactive';
export type PermissionScope = 'shared_portfolio' | 'leads';
export type AccessLevel = 'view' | 'create' | 'edit' | 'delete';

/** Base sobre a qual o royalty incide. */
export type RoyaltyBase = 'gross_commission' | 'net_commission' | 'revenue';

/**
 * Modelo de divisão de comissão entre a empresa proprietária do imóvel
 * (captadora) e a empresa que fechou o negócio. Os dois percentuais
 * devem somar 100.
 */
export interface CommissionModel {
 owner_company_pct: number;
 closing_company_pct: number;
}

/**
 * Regra financeira refinada de uma parceria/franquia. `commission_split`
 * é legado (string livre, ex: "50/50") — mantido opcional para não
 * quebrar acordos antigos; o modelo estruturado é `commission_model`.
 */
export interface FinancialConfig {
 royalty_percentage: number;
 admin_fee: number;
 transaction_fee: number;
 /** Legado/opcional — substituído por `commission_model`. */
 commission_split?: string;
 royalty_base?: RoyaltyBase;
 commission_model?: CommissionModel;
}

/**
 * Configuração de compartilhamento de portfólio entre parceiros. Controla
 * o que é exposto ao parceiro na visão de portfólio compartilhado.
 */
export interface SharingConfig {
 share_owner_contact: boolean;
 allow_co_brokering: boolean;
 shared_property_types: string[];
 shared_regions: string[];
}

export interface Permission {
 scope: PermissionScope;
 access_level: AccessLevel;
}

export interface AuditLog {
 action: string;
 user_id: string;
 timestamp: string;
 details?: string;
}

export interface Partnership {
 id: string;
 requester_id: string;
 target_id: string;
 type: PartnershipType;
 status: PartnershipStatus;
 financial_config: FinancialConfig;
 sharing_config?: SharingConfig;
 permissions: Permission[];
 audit_logs?: AuditLog[];
 created_at: string;
 updated_at: string;
 // Enriched fields from frontend logic (e.g. fetching company names)
 target_company_name?: string;
 target_company_logo?: string;
 target_company_location?: string;
}

export interface CreatePartnershipRequest {
 target_id: string;
 type: PartnershipType;
 financial_config: FinancialConfig;
 permissions: Permission[];
}

export interface UpdateFinancialConfigRequest {
 financial_config: FinancialConfig;
}

export interface UpdateSharingConfigRequest {
 sharing_config: SharingConfig;
}

export interface UpdatePermissionsRequest {
 permissions: Permission[];
}

// Minimal, non-sensitive company projection returned by the CNPJ lookup
// endpoint (toca-auth GET /companies/lookup). Used to confirm a company
// before sending a partnership/franchise invite.
export interface CompanyLookup {
 id: string;
 name: string;
 legal_name: string;
 tax_id: string;
 type: string;
 is_active: boolean;
 city: string;
 state: string;
}

/**
 * Imóvel compartilhado por uma imobiliária parceira — payload de
 * GET /partnerships/shared/properties. O `property` já vem com projeção
 * de privacidade aplicada pelo backend (dados do proprietário removidos,
 * endereço reduzido ao bairro, lat/long arredondados).
 *
 * `source_company_name` chega VAZIO do backend hoje — o frontend resolve
 * o nome via getCompany(source_company_id).
 */
export interface SharedProperty {
 property: PropertyDTO;
 partnership_id: string;
 source_company_id: string;
 source_company_name: string;
}

/**
 * Lead compartilhado por uma imobiliária parceira — payload de
 * GET /partnerships/shared/leads. O `lead` vem com projeção de
 * privacidade (PII de contato pode vir em branco).
 *
 * `source_company_name` chega VAZIO do backend hoje — resolvido no FE.
 */
export interface SharedLead {
 lead: ApiLead;
 partnership_id: string;
 source_company_id: string;
 source_company_name: string;
}

class PartnershipService {
 async list(): Promise<Partnership[]> {
 const response = await api.get('/partnerships');
 return unwrapApiData(response);
 }

 async getById(id: string): Promise<Partnership> {
 const response = await api.get(`/partnerships/${id}`);
 return unwrapApiData(response);
 }

 async create(data: CreatePartnershipRequest): Promise<Partnership> {
 const response = await api.post('/partnerships', data);
 return unwrapApiData(response);
 }

 async updateFinancialConfig(id: string, config: FinancialConfig): Promise<void> {
 await api.put(`/partnerships/${id}/financial-config`, { financial_config: config });
 }

 // Atualiza a configuração de compartilhamento de portfólio do acordo.
 async updateSharingConfig(id: string, config: SharingConfig): Promise<void> {
 await api.put(`/partnerships/${id}/sharing-config`, { sharing_config: config });
 }

 async updatePermissions(id: string, permissions: Permission[]): Promise<void> {
 await api.put(`/partnerships/${id}/permissions`, { permissions });
 }

 /**
  * Portfólio compartilhado pelo parceiro. O backend já aplica a projeção
  * de privacidade (dados do proprietário removidos, endereço reduzido ao
  * bairro, lat/long arredondados) — o frontend apenas exibe.
  */
 async getSharedPortfolio(partnershipId: string): Promise<PropertyDTO[]> {
 const response = await api.get(`/partnerships/${partnershipId}/shared-portfolio`);
 return unwrapApiData(response);
 }

 /**
  * Todos os imóveis compartilhados com a empresa atual, agregando todas
  * as parcerias ativas. Cada item carrega `partnership_id` e
  * `source_company_id` para identificar a procedência. Usado pela aba
  * "Compartilhados" de /imoveis. O backend aplica a projeção de
  * privacidade — o frontend apenas exibe.
  */
 async getAllSharedProperties(): Promise<SharedProperty[]> {
 const response = await api.get('/partnerships/shared/properties');
 return unwrapApiData(response);
 }

 /**
  * Todos os leads compartilhados com a empresa atual (co-corretagem).
  * PII de contato pode vir em branco por projeção de privacidade. Usado
  * pela aba "Compartilhados" de /leads.
  */
 async getAllSharedLeads(): Promise<SharedLead[]> {
 const response = await api.get('/partnerships/shared/leads');
 return unwrapApiData(response);
 }

 // Look up a company by CNPJ (masked or digits-only). Throws on 404.
 async lookupByCnpj(cnpj: string): Promise<CompanyLookup> {
 const response = await api.get('/companies/lookup', { params: { tax_id: cnpj } });
 return unwrapApiData(response);
 }

 // The target company accepts a pending invitation (status -> active).
 async accept(id: string): Promise<Partnership> {
 const response = await api.post(`/partnerships/${id}/accept`, {});
 return unwrapApiData(response);
 }

 // The target company rejects a pending invitation (status -> inactive).
 async reject(id: string): Promise<Partnership> {
 const response = await api.post(`/partnerships/${id}/reject`, {});
 return unwrapApiData(response);
 }
}

export const partnershipService = new PartnershipService();
