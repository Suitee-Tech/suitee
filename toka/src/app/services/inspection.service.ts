import api from './api';

export interface Finding {
 /**
  * UUID estável atribuído quando a finding é persistida. Issue #432/#440:
  * o upload de fotos endpointa `/findings/:finding_id/photos` — sem id,
  * não há como rotear a foto. Para findings novas no UI, gerar o uuid
  * client-side (crypto.randomUUID) é OK porque o backend só preenche
  * o campo quando vem vazio (helpers EnsureIDs / FindFindingIndex).
  */
 id?: string;
 room: string;
 description: string;
 condition: string;
 /** Observação livre por item (opcional). */
 notes?: string;
 /** Photos: URLs das fotos principais (1920px JPEG, geradas backend). */
 photos?: string[];
 /**
  * Thumbnails (320px JPEG q75) parallel array a Photos — mesmo índice
  * refere-se à mesma foto. Issue #440 follow-up: backend gera thumb
  * sincronamente no upload e persiste aqui. Para findings legadas (sem
  * thumb), o array pode ser undefined ou ter "" — frontend deve usar
  * Photos[i] como fallback.
  */
 thumbnails?: string[];
}

export interface Inspection {
 id: string;
 tenant_id: string;
 property_id: string;
 contract_id: string;
 type: string;
 scheduled_date: string;
 completed_date?: string;
 inspector_id: string;
 inspector_name: string;
 status: string;
 findings?: Finding[];
 notes?: string;
 report_url?: string;
 created_at: string;
 updated_at: string;
}

export interface CreateInspectionDTO {
 property_id: string;
 contract_id: string;
 type: string;
 scheduled_date: string;
 inspector_id?: string;
 inspector_name?: string;
 notes?: string;
}

export interface UpdateInspectionDTO extends Partial<CreateInspectionDTO> {
 status?: string;
 findings?: Finding[];
 completed_date?: string;
 report_url?: string;
}

// Deduction — valid only on EXIT inspections. Each line becomes a Charge
// against the locatário in toca-financial via the inspection.deductions_recorded
// event. Photos optional; the laudo URL on the inspection itself carries
// the authoritative evidence.
export interface Deduction {
 room: string;
 description: string;
 amount: number;
 evidence_photos?: string[];
}

class InspectionService {
 private readonly baseUrl = '/inspections';

 async getAll(params?: { property_id?: string; contract_id?: string; status?: string; limit?: number; offset?: number }) {
 const response = await api.get<{ data: Inspection[]; meta: any }>(this.baseUrl, { params });
 return response.data;
 }

 async getById(id: string) {
 const response = await api.get<{ data: Inspection }>(`${this.baseUrl}/${id}`);
 return response.data;
 }

 async create(data: CreateInspectionDTO) {
 const response = await api.post<{ data: Inspection }>(this.baseUrl, data);
 return response.data;
 }

 async update(id: string, data: UpdateInspectionDTO) {
 const response = await api.put<{ data: Inspection }>(`${this.baseUrl}/${id}`, data);
 return response.data;
 }

 async delete(id: string) {
 return api.delete(`${this.baseUrl}/${id}`);
 }

 // Records EXIT-inspection deductions. Backend rejects with 4xx if the
 // inspection is not EXIT + Concluída (matches the service-side validation
 // in toca-ops/internal/service/inspection_service.go).
 async recordDeductions(id: string, deductions: Deduction[]) {
 const response = await api.post<{ data: Inspection }>(`${this.baseUrl}/${id}/deductions`, { deductions });
 return response.data;
 }

 /**
  * Upload de fotos por finding (item do checklist). Issue #432/#433/#440.
  * - Multipart com field "files" (até 5 arquivos por request)
  * - Backend faz resize 1920px / JPEG q85 e devolve URLs públicas
  * - Caller deve garantir que o finding já existe no backend (chamar
  *   update() primeiro quando o id foi gerado client-side)
  *
  * Erros HTTP relevantes:
  *   - 400: max 5 photos, ou content-type inválido
  *   - 404: inspection ou finding_id não encontrado
  *   - 422: nenhuma foto processada com sucesso
  *   - 500: storage não configurado, etc.
  */
 async uploadFindingPhotos(inspectionId: string, findingId: string, files: File[]): Promise<{ urls: string[]; thumbnails: string[]; uploaded: number }> {
  const formData = new FormData();
  for (const f of files) {
   formData.append("files", f, f.name);
  }
  // Backend devolve `urls` + `thumb_urls` parallel arrays. Para clientes
  // antigos (pré-#440-followup), thumb_urls pode estar ausente — neste
  // caso vira [] e o UI faz fallback para urls[].
  const response = await api.post<{ data: { urls: string[]; thumb_urls?: string[]; uploaded: number; inspection_id: string; finding_id: string } }>(
   `${this.baseUrl}/${inspectionId}/findings/${findingId}/photos`,
   formData,
   { headers: { "Content-Type": "multipart/form-data" } },
  );
  const urls = response.data?.data?.urls || [];
  const thumbnails = response.data?.data?.thumb_urls || urls.map(() => "");
  return {
   urls,
   thumbnails,
   uploaded: response.data?.data?.uploaded || 0,
  };
 }
}

export const inspectionService = new InspectionService();
