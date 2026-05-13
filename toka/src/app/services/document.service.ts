import api from './api';

// ── Types ──

export type DocumentCategory =
 | 'contrato'
 | 'aditivo'
 | 'laudo'
 | 'vistoria'
 | 'procuracao'
 | 'recibo'
 | 'notificacao'
 | 'financeiro'
 | 'juridico'
 | 'fiscal'
 | 'identidade'
 | 'comprovante'
 | 'foto'
 | 'outros';

export type DocumentStatus =
 | 'rascunho'
 | 'pendente'
 | 'pendente_assinatura'
 | 'parcialmente_assinado'
 | 'assinado'
 | 'expirado'
 | 'cancelado';

export type SignerStatus = 'pendente' | 'assinado' | 'recusado';

export type EntityType =
 | 'contract'
 | 'deal'
 | 'property'
 | 'lead'
 | 'inspection'
 | 'fiscal'
 | 'checklist'
 | 'general';

export type DocumentSource =
 | 'toca-deal'
 | 'toca-core'
 | 'toca-financial'
 | 'toca-ops'
 | 'toca-comm'
 | 'portal'
 | 'manual';

// ── DTOs ──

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
 tenant_id: string;

 // File
 name: string;
 file_url?: string;
 file_type: string;
 file_size: number;
 storage_key?: string;

 // Classification
 category: DocumentCategory;
 status: DocumentStatus;

 // Entity linking (single source of truth)
 entity_id?: string;
 entity_type?: EntityType;

 // Legacy compat
 contract_id?: string;

 // Provenance
 source: DocumentSource;
 uploaded_by: string;
 upload_date: string;

 // Signatures
 signers: DocumentSignerDTO[];
 expires_at?: string;

 // Metadata
 notes?: string;
 tags?: string[];
 version: number;
 parent_id?: string;

 created_at: string;
 updated_at: string;
}

export interface CreateDocumentDTO {
 name: string;
 category: DocumentCategory;
 file_type: string;
 file_size?: number;
 contract_id?: string;
 entity_id?: string;
 entity_type?: EntityType;
 source?: DocumentSource;
 expires_at?: string;
 notes?: string;
 tags?: string[];
 signers?: Omit<DocumentSignerDTO, 'id' | 'signed_at'>[];
}

export interface UpdateDocumentDTO {
 name?: string;
 category?: DocumentCategory;
 status?: DocumentStatus;
 entity_id?: string;
 entity_type?: EntityType;
 expires_at?: string;
 notes?: string;
 tags?: string[];
 signers?: DocumentSignerDTO[];
}

// ── Service ──

class DocumentService {
 private readonly baseUrl = '/documents';

 // ── CRUD ──

 async getAll(params?: {
 contract_id?: string;
 entity_id?: string;
 entity_type?: EntityType;
 category?: DocumentCategory;
 status?: DocumentStatus;
 source?: DocumentSource;
 q?: string;
 tags?: string[];
 limit?: number;
 offset?: number;
 }) {
 // tags are sent as a CSV — Gin's c.Query supports either `tags=a,b` or
 // repeated `tag=a&tag=b`; the backend handler accepts both.
 const { tags, ...rest } = params ?? {};
 const merged: Record<string, unknown> = { ...rest };
 if (tags && tags.length > 0) {
 merged.tags = tags.join(',');
 }
 const response = await api.get<{ data: DocumentDTO[]; meta?: any }>(this.baseUrl, { params: merged });
 return response.data;
 }

 async listKnownTags(): Promise<string[]> {
 const response = await api.get<{ data: string[] }>(`${this.baseUrl}/tags`);
 return response.data?.data ?? [];
 }

 async getByContract(contractId: string) {
 const response = await api.get<{ data: DocumentDTO[] }>(this.baseUrl, {
 params: { contract_id: contractId },
 });
 return response.data;
 }

 async getByEntity(entityId: string, entityType: EntityType) {
 const response = await api.get<{ data: DocumentDTO[] }>(
 `${this.baseUrl}/entity/${entityType}/${entityId}`
 );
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

 // ── File operations ──

 async upload(
 file: File,
 metadata?: {
 name?: string;
 category?: DocumentCategory;
 contract_id?: string;
 entity_id?: string;
 entity_type?: EntityType;
 source?: DocumentSource;
 notes?: string;
 }
 ): Promise<DocumentDTO> {
 const formData = new FormData();
 formData.append('file', file);
 if (metadata?.name) formData.append('name', metadata.name);
 if (metadata?.category) formData.append('category', metadata.category);
 if (metadata?.contract_id) formData.append('contract_id', metadata.contract_id);
 if (metadata?.entity_id) formData.append('entity_id', metadata.entity_id);
 if (metadata?.entity_type) formData.append('entity_type', metadata.entity_type);
 if (metadata?.source) formData.append('source', metadata.source);
 if (metadata?.notes) formData.append('notes', metadata.notes);

 const response = await api.post<{ data: DocumentDTO }>(`${this.baseUrl}/upload`, formData);
 return response.data?.data;
 }

 async uploadToExisting(id: string, file: File): Promise<DocumentDTO> {
 const formData = new FormData();
 formData.append('file', file);

 const response = await api.post<{ data: DocumentDTO }>(
 `${this.baseUrl}/${id}/upload`,
 formData
 );
 return response.data?.data;
 }

 getDownloadUrl(id: string): string {
 return `${this.baseUrl}/${id}/download`;
 }

 async getPresignedDownloadUrl(id: string): Promise<string> {
 const response = await api.get<{ url: string }>(`${this.baseUrl}/${id}/download-url`);
 return response.data?.url;
 }

 async download(id: string): Promise<void> {
 try {
   const url = await this.getPresignedDownloadUrl(id);
   if (url) {
     window.open(url, '_blank');
     return;
   }
 } catch (e) {
   console.warn("Failed to get presigned URL, falling back to blob download", e);
 }
 const response = await api.get<Blob>(`${this.baseUrl}/${id}/download`, {
 responseType: 'blob',
 });
 const blobUrl = window.URL.createObjectURL(response.data);
 window.open(blobUrl, '_blank');
 }

 // ── Versioning ──

 async createVersion(id: string, file: File): Promise<DocumentDTO> {
 const formData = new FormData();
 formData.append('file', file);

 const response = await api.post<{ data: DocumentDTO }>(
 `${this.baseUrl}/${id}/versions`,
 formData
 );
 return response.data?.data;
 }

 // ── Search ──

 async search(query: string, limit = 50, offset = 0) {
 const response = await api.get<{ data: DocumentDTO[]; meta?: any }>(
 `${this.baseUrl}/search`,
 { params: { q: query, limit, offset } }
 );
 return response.data;
 }
}

export const documentService = new DocumentService();
