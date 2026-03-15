import api from './api';

export type DealStatus = 
  | 'NEGOTIATION'
  | 'PROPOSAL'
  | 'ANALYSIS'
  | 'CONTRACT'
  | 'CONVERTED'
  | 'CANCELLED';

export type DealType = 'SALE' | 'RENT';

export interface Proposal {
  id: string;
  value: number;
  payment_method: string;
  installments?: number;
  down_payment?: number;
  status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REJECTED' | 'COUNTER_OFFER';
  created_at: string;
  created_by: string;
  notes?: string;
}

export interface DueDiligence {
  score_serasa?: number;
  cnd_status: string;
  legal_opinion?: string;
  status: string;
  updated_at: string;
}

export interface Signer {
  id: string;
  name: string;
  email: string;
  role: string;
  status: 'PENDING' | 'SIGNED' | 'REJECTED';
  signed_at?: string;
  signature_url?: string;
}

export interface DealDTO {
  id: string;
  type: DealType;
  status: DealStatus;
  property_id: string;
  owner_id: string;
  customer_id: string;
  broker_id: string;
  value: number;
  commission: number;
  created_at: string;
  updated_at: string;
  tenant_id: string;
  proposals?: Proposal[];
  due_diligence?: DueDiligence;
  signers?: Signer[];
}

export interface CreateDealDTO {
  type: DealType;
  property_id: string;
  owner_id: string;
  customer_id: string;
  broker_id: string;
  value: number;
}

export interface UpdateDealStatusDTO {
  status: DealStatus;
  notes?: string;
}

export interface AddProposalDTO {
  value: number;
  payment_method: string;
  installments?: number;
  down_payment?: number;
  notes?: string;
}

export interface UpdateDueDiligenceDTO {
  score_serasa?: number;
  cnd_status?: string;
  legal_opinion?: string;
  status?: string;
}

export interface AddSignerDTO {
  name: string;
  email: string;
  role: string;
}

export interface UpdateSignerStatusDTO {
  status: 'PENDING' | 'SIGNED' | 'REJECTED';
  signature_url?: string;
}

export interface DealStats {
  active_proposals: number;
  monthly_sales: number;
}

class DealService {
  private readonly baseUrl = '/deals';

  async getAll(limit = 100, offset = 0) {
    return api.get<{ data: DealDTO[], meta: any }>(`${this.baseUrl}?limit=${limit}&offset=${offset}`);
  }

  async getById(id: string) {
    return api.get<{ data: DealDTO }>(`${this.baseUrl}/${id}`);
  }

  async create(data: CreateDealDTO) {
    return api.post<{ data: DealDTO }>(this.baseUrl, data);
  }

  async updateStatus(id: string, data: UpdateDealStatusDTO) {
    return api.patch<{ data: DealDTO }>(`${this.baseUrl}/${id}/status`, data);
  }

  async delete(id: string) {
    return api.delete(`${this.baseUrl}/${id}`);
  }

  async getStats() {
    return api.get<{ data: DealStats }>(`${this.baseUrl}/stats`);
  }

  async addProposal(id: string, data: AddProposalDTO) {
    return api.post<{ data: DealDTO }>(`${this.baseUrl}/${id}/proposals`, data);
  }

  async updateDueDiligence(id: string, data: UpdateDueDiligenceDTO) {
    return api.put<{ data: DealDTO }>(`${this.baseUrl}/${id}/due-diligence`, data);
  }

  async addSigner(id: string, data: AddSignerDTO) {
    return api.post<{ data: DealDTO }>(`${this.baseUrl}/${id}/signers`, data);
  }

  async updateSignerStatus(id: string, signerId: string, data: UpdateSignerStatusDTO) {
    return api.patch<{ data: DealDTO }>(`${this.baseUrl}/${id}/signers/${signerId}`, data);
  }
}

export const dealService = new DealService();
