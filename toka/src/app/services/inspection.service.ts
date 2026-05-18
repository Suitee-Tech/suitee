import api from './api';

export interface Finding {
 room: string;
 description: string;
 condition: string;
 photos?: string[];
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
}

export const inspectionService = new InspectionService();
