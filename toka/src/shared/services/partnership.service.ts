import api, { unwrapApiData } from "./api";
import type { PropertyDTO } from "./property.service";
import type { ApiLead } from "./lead.service";

export type PartnershipType = "franchise" | "partner";
export type PartnershipStatus = "active" | "pending" | "inactive";
export type PermissionScope = "shared_portfolio" | "leads";
export type AccessLevel = "view" | "create" | "edit" | "delete";
export type RoyaltyBase = "gross_commission" | "net_commission" | "revenue";

export interface CommissionModel {
  owner_company_pct: number;
  closing_company_pct: number;
}

export interface FinancialConfig {
  royalty_percentage: number;
  admin_fee: number;
  transaction_fee: number;
  commission_split?: string;
  royalty_base?: RoyaltyBase;
  commission_model?: CommissionModel;
}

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

export interface SharedProperty {
  property: PropertyDTO;
  partnership_id: string;
  source_company_id: string;
  source_company_name: string;
}

export interface SharedLead {
  lead: ApiLead;
  partnership_id: string;
  source_company_id: string;
  source_company_name: string;
}

class PartnershipService {
  async list(): Promise<Partnership[]> {
    const response = await api.get("/partnerships");
    return unwrapApiData(response);
  }

  async getById(id: string): Promise<Partnership> {
    const response = await api.get(`/partnerships/${id}`);
    return unwrapApiData(response);
  }

  async create(data: CreatePartnershipRequest): Promise<Partnership> {
    const response = await api.post("/partnerships", data);
    return unwrapApiData(response);
  }

  async updateFinancialConfig(id: string, config: FinancialConfig): Promise<void> {
    await api.put(`/partnerships/${id}/financial-config`, { financial_config: config });
  }

  async updateSharingConfig(id: string, config: SharingConfig): Promise<void> {
    await api.put(`/partnerships/${id}/sharing-config`, { sharing_config: config });
  }

  async updatePermissions(id: string, permissions: Permission[]): Promise<void> {
    await api.put(`/partnerships/${id}/permissions`, { permissions });
  }

  async getSharedPortfolio(partnershipId: string): Promise<PropertyDTO[]> {
    const response = await api.get(`/partnerships/${partnershipId}/shared-portfolio`);
    return unwrapApiData(response);
  }

  async getAllSharedProperties(): Promise<SharedProperty[]> {
    const response = await api.get("/partnerships/shared/properties");
    return unwrapApiData(response);
  }

  async getAllSharedLeads(): Promise<SharedLead[]> {
    const response = await api.get("/partnerships/shared/leads");
    return unwrapApiData(response);
  }

  async lookupByCnpj(cnpj: string): Promise<CompanyLookup> {
    const response = await api.get("/companies/lookup", { params: { tax_id: cnpj } });
    return unwrapApiData(response);
  }

  async accept(id: string): Promise<Partnership> {
    const response = await api.post(`/partnerships/${id}/accept`, {});
    return unwrapApiData(response);
  }

  async reject(id: string): Promise<Partnership> {
    const response = await api.post(`/partnerships/${id}/reject`, {});
    return unwrapApiData(response);
  }
}

export const partnershipService = new PartnershipService();
