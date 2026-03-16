import api from './api';

export type DocumentCategory = 'contrato' | 'vistoria' | 'financeiro' | 'juridico' | 'outros';
export type DocumentStatus = 'pendente' | 'assinado' | 'expirado' | 'cancelado';
export type SignerStatus = 'pendente' | 'assinado' | 'recusado';

export interface DocumentSignerDTO {
  id: string;
  name: string;
  email: string;
  role: string;
  status: SignerStatus;
  signed_at?: string;
}

export interface DocumentDTO {
  id: string;
  contract_id: string;
  name: string;
  category: DocumentCategory;
  file_type: string;
  file_size: number;
  upload_date: string;
  uploaded_by: string;
  status: DocumentStatus;
  signers: DocumentSignerDTO[];
  expires_at?: string;
  notes?: string;
  tenant_id: string;
  created_at: string;
  updated_at: string;
}

export interface CreateDocumentDTO {
  contract_id: string;
  name: string;
  category: DocumentCategory;
  file_type: string;
  file_size?: number;
  expires_at?: string;
  notes?: string;
  signers?: Omit<DocumentSignerDTO, 'id' | 'signed_at'>[];
}

export interface UpdateDocumentDTO {
  name?: string;
  category?: DocumentCategory;
  status?: DocumentStatus;
  expires_at?: string;
  notes?: string;
  signers?: DocumentSignerDTO[];
}

class DocumentService {
  private readonly baseUrl = '/documents';

  async getAll(params?: { contract_id?: string; limit?: number; offset?: number }) {
    const response = await api.get<{ data: DocumentDTO[]; meta?: any }>(this.baseUrl, { params });
    return response.data;
  }

  async getByContract(contractId: string) {
    const response = await api.get<{ data: DocumentDTO[] }>(this.baseUrl, { params: { contract_id: contractId } });
    return response.data;
  }

  async getById(id: string) {
    const response = await api.get<{ data: DocumentDTO }>(`${this.baseUrl}/${id}`);
    return response.data;
  }

  async create(data: CreateDocumentDTO) {
    const response = await api.post<{ data: DocumentDTO }>(this.baseUrl, data);
    return response.data;
  }

  async update(id: string, data: UpdateDocumentDTO) {
    const response = await api.put<{ data: DocumentDTO }>(`${this.baseUrl}/${id}`, data);
    return response.data;
  }

  async delete(id: string) {
    const response = await api.delete(`${this.baseUrl}/${id}`);
    return response.data;
  }
}

export const documentService = new DocumentService();
