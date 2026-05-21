import api, { unwrapApiData } from './api';

export type PartnershipType = 'franchise' | 'partner';
export type PartnershipStatus = 'active' | 'pending' | 'inactive';
export type PermissionScope = 'shared_portfolio' | 'leads';
export type AccessLevel = 'view' | 'create' | 'edit' | 'delete';

export interface FinancialConfig {
 royalty_percentage: number;
 admin_fee: number;
 commission_split: string;
 transaction_fee: number;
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

 async updatePermissions(id: string, permissions: Permission[]): Promise<void> {
 await api.put(`/partnerships/${id}/permissions`, { permissions });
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
