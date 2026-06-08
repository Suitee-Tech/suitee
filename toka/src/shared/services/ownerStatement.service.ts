import api from "./api";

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
  transfers: Array<{
    id: string;
    contract_id: string;
    property_id: string;
    reference_month: string;
    gross_rent: number;
    admin_fee_amount: number;
    net_amount: number;
    status: string;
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
