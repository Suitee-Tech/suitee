import api from "./api";

export interface OwnerBalanceBuckets {
  total_cents: number;
  reserved_cents: number;
  blocked_cents: number;
}

export interface MonthlyStatement {
  tenant_id: string;
  owner_lead_id: string;
  year: number;
  month: number;
  reference_month: string;
  gross_rent: number;
  admin_fee_amount: number;
  maintenance_deductions: number;
  other_deductions: number;
  net_amount: number;
  owner_balance_total?: number;
  reserved_amount?: number;
  blocked_amount?: number;
  available_amount?: number;
  balance_covered_count?: number;
  transfers: Array<{
    id: string;
    contract_id: string;
    property_id: string;
    reference_month: string;
    gross_rent: number;
    admin_fee_amount: number;
    net_amount: number;
    status: string;
    owner_balance?: OwnerBalanceBuckets;
  }>;
  generated_at: string;
}

class OwnerStatementService {
  async getAdmin(ownerLeadId: string, year: number, month: number): Promise<MonthlyStatement> {
    const res = await api.get<{ data: MonthlyStatement }>(`/owner-statements/${ownerLeadId}`, {
      params: { year, month, format: "json" },
    });
    return res.data?.data;
  }

  getAdminPdfUrl(ownerLeadId: string, year: number, month: number): string {
    return `/owner-statements/${ownerLeadId}?year=${year}&month=${month}&format=pdf`;
  }

  async getMine(year: number, month: number): Promise<MonthlyStatement> {
    const res = await api.get<{ data: MonthlyStatement }>(`/client-portal/owner-statements`, {
      params: { year, month, format: "json" },
    });
    return res.data?.data;
  }

  getMinePdfUrl(year: number, month: number): string {
    return `/client-portal/owner-statements?year=${year}&month=${month}&format=pdf`;
  }

  async downloadAdminPdf(ownerLeadId: string, year: number, month: number): Promise<Blob> {
    const res = await api.get(`/owner-statements/${ownerLeadId}`, {
      params: { year, month, format: "pdf" },
      responseType: "blob",
    });
    return res.data as Blob;
  }
}

export const ownerStatementService = new OwnerStatementService();
