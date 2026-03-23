import api from './api';

// ── Types ──

export type NfseStatus = 'DRAFT' | 'ISSUED' | 'CANCELLED' | 'ERROR';
export type DimobStatus = 'PENDING' | 'GENERATING' | 'READY' | 'SUBMITTED' | 'ERROR';
export type InformeStatus = 'PENDING' | 'GENERATING' | 'READY' | 'ERROR';
export type FiscalReportType = 'DIMOB' | 'NFSE' | 'INFORME';

export interface NfseDTO {
  id: string;
  number: string;
  reference_month: string;
  issue_date: string;
  amount: number;
  service_description: string;
  recipient_name: string;
  recipient_document: string;
  status: NfseStatus;
  pdf_url?: string;
  xml_url?: string;
  created_at: string;
  updated_at: string;
  tenant_id: string;
}

export interface IssueNfseDTO {
  reference_month: string;
  recipient_id: string;
  amount: number;
  service_description: string;
}

export interface DimobReportDTO {
  id: string;
  year: number;
  status: DimobStatus;
  total_rentals: number;
  total_sales: number;
  total_amount: number;
  file_url?: string;
  generated_at?: string;
  submitted_at?: string;
  created_at: string;
  tenant_id: string;
}

export interface InformeDTO {
  id: string;
  year: number;
  owner_id: string;
  owner_name: string;
  total_gross: number;
  total_admin_fee: number;
  total_net: number;
  status: InformeStatus;
  pdf_url?: string;
  generated_at?: string;
  created_at: string;
  tenant_id: string;
}

export interface FiscalDeadlineDTO {
  id: string;
  type: FiscalReportType;
  title: string;
  description: string;
  due_date: string;
  status: 'UPCOMING' | 'DUE_SOON' | 'OVERDUE' | 'COMPLETED';
}

export interface FiscalReportHistoryDTO {
  id: string;
  type: FiscalReportType;
  name: string;
  file_url?: string;
  generated_at: string;
  status: 'READY' | 'ERROR';
}

class FiscalService {
  private readonly baseUrl = '/fiscal';

  // ── Calendar ──

  async getCalendar(year?: number) {
    try {
      const params: Record<string, string> = {};
      if (year) params.year = String(year);
      const response = await api.get<{ data: FiscalDeadlineDTO[] }>(`${this.baseUrl}/calendar`, { params });
      return response.data;
    } catch (error) {
      // Mock fallback
      return { data: [] };
    }
  }

  // ── DIMOB ──

  async getDimobStatus(year: number) {
    try {
      const response = await api.get<{ data: DimobReportDTO }>(`${this.baseUrl}/dimob/${year}`);
      return response.data;
    } catch (error) {
      // Mock fallback
      return { data: { id: 'mock', year, status: 'READY', total_rentals: 0, total_sales: 0, total_amount: 0, created_at: new Date().toISOString(), tenant_id: 'mock' } as DimobReportDTO };
    }
  }

  async generateDimob(year: number) {
    try {
      const response = await api.post<{ data: DimobReportDTO }>(`${this.baseUrl}/dimob/generate`, { year });
      return response.data;
    } catch (error) {
      // Mock fallback
      return { data: { id: 'mock', year, status: 'GENERATING', total_rentals: 0, total_sales: 0, total_amount: 0, created_at: new Date().toISOString(), tenant_id: 'mock' } as DimobReportDTO };
    }
  }

  // ── NFS-e ──

  async listNfse(params?: { month?: string; status?: string; limit?: number; offset?: number }) {
    try {
      const response = await api.get<{ data: NfseDTO[]; meta: any }>(`${this.baseUrl}/nfse`, { params });
      return response.data;
    } catch (error) {
      return { data: [], meta: {} };
    }
  }

  async issueNfse(data: IssueNfseDTO) {
    const response = await api.post<{ data: NfseDTO }>(`${this.baseUrl}/nfse`, data);
    return response.data;
  }

  // ── Informe de Rendimentos ──

  async listInformes(year?: number) {
    try {
      const params: Record<string, string> = {};
      if (year) params.year = String(year);
      const response = await api.get<{ data: InformeDTO[] }>(`${this.baseUrl}/informes`, { params });
      return response.data;
    } catch (error) {
      return { data: [] };
    }
  }

  async generateInformes(year: number) {
    try {
      const response = await api.post<{ data: InformeDTO[] }>(`${this.baseUrl}/informes/generate`, { year });
      return response.data;
    } catch (error) {
      return { data: [] };
    }
  }

  // ── Report History ──

  async getReportHistory(params?: { limit?: number; offset?: number }) {
    try {
      const response = await api.get<{ data: FiscalReportHistoryDTO[]; meta: any }>(`${this.baseUrl}/reports`, { params });
      return response.data;
    } catch (error) {
      return { data: [], meta: {} };
    }
  }

  async downloadReport(id: string) {
    const response = await api.get<Blob>(`${this.baseUrl}/reports/${id}/download`, { responseType: 'blob' });
    return response.data;
  }
}

export const fiscalService = new FiscalService();
