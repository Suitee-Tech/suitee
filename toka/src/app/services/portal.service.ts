import portalApi, { unwrapPortalData } from './portal-api';
import type { DealDTO } from './deal.service';

export interface PortalAuthResponse {
  access_token: string;
}

export interface PortalUser {
  id: string;
  email?: string;
  phone?: string;
  /** Derived from fullname or firstname+lastname (backend doesn't return a `name` field). */
  name: string;
  firstname?: string;
  lastname?: string;
  fullname?: string;
  /** Display role for the portal — derived from functional_role when present. */
  role: string;
  /** Backend account role (e.g. "user"). Kept separate from functional_role. */
  account_role?: string;
  /** "cliente" | "corretor" | "admin" | etc. Drives portal vs admin UI decisions. */
  functional_role?: string;
  account_type?: string;
  avatar_url?: string;
  address?: {
    street: string;
    number: string;
    complement?: string;
    district: string;
    city: string;
    state: string;
    zip_code: string;
  };
  notifications?: {
    email: boolean;
    sms: boolean;
    push: boolean;
  };
  /**
   * Dados bancários para receber repasses (aluguel, comissões). Issue #463/#462.
   * Opcional — undefined quando o usuário nunca preencheu. Objeto presente
   * (mesmo com strings vazias) indica que ele já interagiu com o form.
   */
  banking?: PortalBankingInfo;
}

export type PortalPixKeyType = "cpf" | "cnpj" | "email" | "phone" | "evp";
export type PortalBankAccountType = "checking" | "savings";

export interface PortalBankingInfo {
  bank_code?: string;
  bank_name?: string;
  agency?: string;
  agency_digit?: string;
  account?: string;
  account_digit?: string;
  account_type?: PortalBankAccountType;
  pix_key_type?: PortalPixKeyType;
  pix_key?: string;
  holder_name?: string;
  holder_document?: string;
}

export interface PortalPartyFieldsUpdateRequest {
  name?: string;
  document?: string;
  birth_date?: string;
  custom_fields?: Record<string, string>;
}

const FUNCTIONAL_ROLE_LABELS: Record<string, string> = {
  cliente: "Cliente",
  corretor: "Corretor",
  admin: "Administrador",
  gestor: "Gestor",
  staff: "Equipe",
  proprietario: "Proprietário",
  inquilino: "Inquilino",
  comprador: "Comprador",
};

function normalizePortalUser(raw: any): PortalUser {
  const firstname = (raw?.firstname ?? "").trim();
  const lastname = (raw?.lastname ?? "").trim();
  const fullname = (raw?.fullname ?? "").trim();
  const composed = [firstname, lastname].filter(Boolean).join(" ").trim();
  const name = fullname || composed;
  const functional = (raw?.functional_role ?? "").trim();
  const accountRole = (raw?.role ?? "").trim();
  const role = functional ? (FUNCTIONAL_ROLE_LABELS[functional] ?? functional) : accountRole;
  return {
    id: raw?.id,
    email: raw?.email || undefined,
    phone: raw?.phone || undefined,
    name,
    firstname: firstname || undefined,
    lastname: lastname || undefined,
    fullname: fullname || undefined,
    role,
    account_role: accountRole || undefined,
    functional_role: functional || undefined,
    account_type: raw?.account_type || undefined,
    avatar_url: raw?.avatar_url || undefined,
    address: raw?.address || undefined,
    notifications: raw?.notifications || undefined,
    banking: raw?.banking || undefined,
  };
}

export interface PortalPropertySummary {
  id: string;
  title: string;
  address: string;
  neighborhood: string;
  city: string;
  state: string;
  image_url?: string;
  price: number;
  bedrooms?: number;
  bathrooms?: number;
  parking_spaces?: number;
  total_area_m2?: number;
  listing_type?: string;
}

export type PortalFavoriteIDs = string[];

export interface PortalCharge {
  id: string;
  description: string;
  due_date: string;
  amount: number;
  total_amount: number;
  status: string;
  paid_at?: string | null;
  reference_month?: string;
}

export interface PortalMaintenanceTicket {
  id: string;
  type: string;
  category: string;
  status: string;
  priority: string;
  description: string;
  attachments?: string[];
  property_title?: string;
  created_at: string;
  completed_at?: string | null;
}

export interface PortalTicketComment {
  id: string;
  author_id: string;
  author_name?: string;
  author_type: "client" | "operator";
  content: string;
  attachments?: string[];
  created_at: string;
}

export interface PortalTicket {
  id: string;
  tenant_id: string;
  deal_id?: string;
  property_id?: string;
  type: string;
  category: string;
  subject: string;
  description?: string;
  status: string;
  priority: string;
  requester_account_id: string;
  requester_name?: string;
  requester_email?: string;
  assigned_to_id?: string;
  assigned_to_name?: string;
  comments?: PortalTicketComment[];
  created_at: string;
  updated_at: string;
  resolved_at?: string | null;
  closed_at?: string | null;
}

export interface CreateTicketRequest {
  type?: string;
  category?: string;
  subject: string;
  description: string;
  priority?: string;
}

export interface PortalAttachmentUploadURL {
  upload_url: string;
  bucket: string;
  storage_key: string;
  expires_at: string;
  content_type?: string;
  file_name: string;
  file_size: number;
}

export interface PortalAttachmentUploadComplete {
  storage_key: string;
}

export interface PortalLead {
  id: string;
  status: string;
  property_title?: string;
  preferred_location?: string;
}

export interface CreateMaintenanceTicketRequest {
  type?: string;
  category?: string;
  priority?: string;
  description: string;
  attachments?: string[];
}

export interface PortalAppointment {
  id: string;
  title: string;
  date: string;
  time: string;
  end_time: string;
  type: string;
  status: string;
  description?: string;
  property?: string;
  created_at: string;
}

export interface CreateAppointmentRequest {
  title?: string;
  date: string;
  time: string;
  end_time: string;
  type?: string;
  description?: string;
}

export interface PropertySearchParams {
  q?: string;
  listing_type?: string;
  min_bedrooms?: number;
  min_price?: number;
  max_price?: number;
  limit?: number;
  offset?: number;
}

// Phase 5.1 — Portal Rental DTO (mirrors handler PortalRentalDTO).
// `my_role` tells the UI whether to render this rental in the "Minhas
// Locações" (tenant) or "Minhas Propriedades alugadas" (owner) bucket.
// Shape returned by GET /client-portal/deals/:id/signature. Mirrors
// ClientPortalSignatureDTO in toca-deal — single source of truth lives there;
// keep these field names in sync.
export interface PortalSignerView {
  signer_id: string;
  name: string;
  role: string;
  status: string;
  signed_at?: string;
  request_signature_key?: string;
}

export interface PortalSignatureView {
  has_envelope: boolean;
  contract_id?: string;
  envelope_id?: string;
  envelope_status?: string;
  environment?: string;
  deadline?: string;
  signed_document_url?: string;
  my_signer?: PortalSignerView;
  other_signers: PortalSignerView[];
  signed_count: number;
  total_count: number;
}

export type PortalMyRentalRole = 'tenant' | 'owner' | 'both' | '';

export interface PortalRental {
  id: string;
  tenant_id: string;
  deal_id: string;
  contract_id: string;
  property_id: string;
  tenant_lead_id: string;
  owner_lead_id: string;
  broker_id?: string;
  start_date: string;
  end_date: string;
  monthly_value_cents: number;
  status: 'ACTIVE' | 'ENDED' | 'RESCINDED';
  created_at: string;
  updated_at: string;
}

export interface PortalRentalDTO {
  rental: PortalRental;
  my_role: PortalMyRentalRole;
}

// ─────────────────────────── Transfers (Repasses) ──────────────────────
// Issue #457 — Owner enxerga seus repasses recebidos no PortalFinance.
// Shape espelha toca-financial OwnerTransfer mas chega aqui via
// `/client-portal/transfers` que filtra por account_id → leads → owner_id.
// Campos opcionais refletem que repasses pendentes ainda não têm
// processed_at / approved_at.

export type PortalTransferStatus = "PENDING" | "APPROVED" | "PROCESSED" | "FAILED" | "CANCELLED";

export interface PortalTransfer {
  id: string;
  tenant_id: string;
  contract_id: string;
  owner_id: string;
  property_id: string;
  reference_month: string; // "YYYY-MM"
  gross_rent: number;
  admin_fee_percent: number;
  admin_fee_amount: number;
  maintenance_deductions: number;
  other_deductions: number;
  net_amount: number;
  status: PortalTransferStatus;
  processed_at?: string | null;
  approved_at?: string | null;
  bank_account?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface PortalTransferListParams {
  status?: PortalTransferStatus | "";
  year?: number;
  limit?: number;
  offset?: number;
}

// ─────────────────────── Informes de Rendimentos ───────────────────────
// Issue #419/#459 — Owner consulta o Informe de Rendimentos anual
// (declaração para IR). Shape espelha toca-financial fiscal.Informe;
// chega via `/client-portal/informes`, filtrado por account_id → leads.
export interface PortalInforme {
  id: string;
  tenant_id: string;
  year: number;
  owner_id: string;
  owner_name: string;
  total_gross: number;
  total_admin_fee: number;
  total_net: number;
  status: string;
  pdf_url?: string;
  generated_at?: string | null;
  created_at: string;
}

export const portalService = {
  requestOtp: async (contact: string, method: 'email' | 'whatsapp' = 'email'): Promise<void> => {
    await portalApi.post('/auth/otp/request', { contact, method });
  },

  verifyOtp: async (contact: string, code: string): Promise<PortalAuthResponse> => {
    const response = await portalApi.post('/auth/otp/verify', { contact, code });
    return unwrapPortalData<PortalAuthResponse>(response);
  },

  logout: async (): Promise<void> => {
    await portalApi.post('/auth/logout');
  },

  getCurrentUser: async (options?: { silent?: boolean }): Promise<PortalUser> => {
    const response = await portalApi.get('/auth/me', { _silent: options?.silent ?? false } as any);
    return normalizePortalUser(unwrapPortalData<any>(response));
  },

  // Authenticated client portal endpoints (JWT-based)
  getDeals: async () => {
    const response = await portalApi.get('/client-portal/deals');
    return unwrapPortalData(response);
  },

  // Phase 5.1 — consolidated rentals view. Backend resolves the JWT's
  // account_id → leads → rentals where the user is tenant or owner.
  // Returns PortalRentalDTO[] with `my_role` hint so the UI can group
  // "Minhas Locações" (tenant) and "Minhas Propriedades alugadas" (owner)
  // without re-deriving from the rental fields.
  getMyRentals: async (): Promise<PortalRentalDTO[]> => {
    const response = await portalApi.get('/client-portal/rentals');
    return unwrapPortalData<PortalRentalDTO[]>(response);
  },

  getDealById: async (id: string) => {
    const response = await portalApi.get(`/client-portal/deals/${id}`);
    return unwrapPortalData(response);
  },

  getDealProperty: async (id: string): Promise<PortalPropertySummary> => {
    const response = await portalApi.get(`/client-portal/deals/${id}/property`);
    return unwrapPortalData<PortalPropertySummary>(response);
  },

  /**
   * Returns the signature view for the calling portal user — envelope
   * status, my signer record (with Clicksign widget key) and a PII-filtered
   * list of the other signers. Replaces the previous combo of
   * contractService.listByDeal + signatureService.getByContract (which were
   * admin-only and leaked envelope details).
   */
  getDealSignature: async (id: string): Promise<PortalSignatureView | null> => {
    try {
      const response = await portalApi.get(`/client-portal/deals/${id}/signature`);
      return unwrapPortalData<PortalSignatureView>(response);
    } catch (err: any) {
      if (err?.response?.status === 404) return null;
      throw err;
    }
  },

  getDealRecommendations: async (id: string): Promise<PortalPropertySummary[]> => {
    const response = await portalApi.get(`/client-portal/deals/${id}/recommendations`);
    return unwrapPortalData<PortalPropertySummary[]>(response);
  },

  getDealChecklist: async (id: string) => {
    const response = await portalApi.get(`/client-portal/deals/${id}/checklist`);
    return unwrapPortalData(response);
  },

  updateChecklistPartyFields: async (dealId: string, itemId: string, req: PortalPartyFieldsUpdateRequest): Promise<DealDTO> => {
    const response = await portalApi.patch(`/client-portal/deals/${dealId}/checklist/${itemId}/party-fields`, req);
    return unwrapPortalData<DealDTO>(response);
  },

  getDealAppointments: async (id: string) => {
    const response = await portalApi.get(`/client-portal/deals/${id}/appointments`);
    return unwrapPortalData<PortalAppointment[]>(response);
  },

  createDealAppointment: async (id: string, req: CreateAppointmentRequest): Promise<PortalAppointment> => {
    const response = await portalApi.post(`/client-portal/deals/${id}/appointments`, req);
    return unwrapPortalData<PortalAppointment>(response);
  },

  getDealCharges: async (id: string): Promise<PortalCharge[]> => {
    const response = await portalApi.get(`/client-portal/deals/${id}/charges`);
    return unwrapPortalData<PortalCharge[]>(response);
  },

  // Issue #457 — Lista repasses do owner. Backend resolve JWT.account_id
  // → leads → owner_id; só vê o que é seu. Filtros aplicados server-side
  // (status / year / paginação).
  getMyTransfers: async (params?: PortalTransferListParams): Promise<PortalTransfer[]> => {
    const response = await portalApi.get("/client-portal/transfers", { params });
    return unwrapPortalData<PortalTransfer[]>(response);
  },

  // Issue #457 — URL relativa do comprovante PDF de um repasse. Não
  // baixa direto aqui (deixa o caller decidir entre window.open / fetch
  // blob / nova aba). Mantém compatível com cookies do JWT do portal.
  getMyTransferReceiptUrl: (transferId: string): string => {
    // baseURL do axios já inclui /api/v1 — o portal-api expõe getBaseUrl
    // mas para evitar acoplar isso aqui, usamos URL relativa que o
    // browser resolverá com a origin atual + prefixo /api/v1.
    return `/api/v1/client-portal/transfers/${transferId}/receipt`;
  },

  // Issue #419/#459 — Informes de Rendimentos do owner (declaração para
  // IR). Backend resolve JWT.account_id → leads → owner_id. ?year opcional.
  getMyInformes: async (year?: number): Promise<PortalInforme[]> => {
    const response = await portalApi.get("/client-portal/informes", {
      params: year ? { year } : undefined,
    });
    return unwrapPortalData<PortalInforme[]>(response);
  },

  // URL relativa do PDF do informe — mesmo padrão de
  // getMyTransferReceiptUrl (caller baixa via fetch + blob).
  getMyInformePdfUrl: (informeId: string): string => {
    return `/api/v1/client-portal/informes/${informeId}/pdf`;
  },

  getDealMaintenance: async (id: string): Promise<PortalMaintenanceTicket[]> => {
    const response = await portalApi.get(`/client-portal/deals/${id}/maintenance`);
    return unwrapPortalData<PortalMaintenanceTicket[]>(response);
  },

  createDealMaintenance: async (id: string, req: CreateMaintenanceTicketRequest): Promise<PortalMaintenanceTicket> => {
    const response = await portalApi.post(`/client-portal/deals/${id}/maintenance`, req);
    return unwrapPortalData<PortalMaintenanceTicket>(response);
  },

  getDealMaintenanceAttachmentUploadURL: async (id: string, req: { file_name: string; content_type?: string; file_size?: number }): Promise<PortalAttachmentUploadURL> => {
    const response = await portalApi.post(`/client-portal/deals/${id}/maintenance/attachments/upload-url`, req);
    return unwrapPortalData<PortalAttachmentUploadURL>(response);
  },

  completeDealMaintenanceAttachmentUpload: async (id: string, req: { storage_key: string }): Promise<PortalAttachmentUploadComplete> => {
    const response = await portalApi.post(`/client-portal/deals/${id}/maintenance/attachments/upload-complete`, req);
    return unwrapPortalData<PortalAttachmentUploadComplete>(response);
  },

  getDealTickets: async (dealId: string): Promise<PortalTicket[]> => {
    const response = await portalApi.get(`/client-portal/deals/${dealId}/tickets`);
    return unwrapPortalData<PortalTicket[]>(response);
  },

  createDealTicket: async (dealId: string, req: CreateTicketRequest): Promise<PortalTicket> => {
    const response = await portalApi.post(`/client-portal/deals/${dealId}/tickets`, req);
    return unwrapPortalData<PortalTicket>(response);
  },

  getTicketById: async (ticketId: string): Promise<PortalTicket> => {
    const response = await portalApi.get(`/client-portal/tickets/${ticketId}`);
    return unwrapPortalData<PortalTicket>(response);
  },

  addTicketComment: async (
    ticketId: string,
    content: string,
    attachments?: string[],
    clientRequestId?: string,
  ): Promise<PortalTicketComment> => {
    // client_request_id é gerado pelo caller (UUID v4 por intenção do
    // clique "Enviar"). React Query reusa o mesmo crid em retries
    // automáticos de rede, e o backend (toca-ops via toca-deal) dedupa
    // para não criar comentários duplicados. Issue #453.
    const body: Record<string, unknown> = { content, attachments };
    if (clientRequestId) {
      body.client_request_id = clientRequestId;
    }
    const response = await portalApi.post(`/client-portal/tickets/${ticketId}/comments`, body);
    return unwrapPortalData<PortalTicketComment>(response);
  },

  getTicketAttachmentUploadURL: async (ticketId: string, req: { file_name: string; content_type?: string; file_size?: number }): Promise<PortalAttachmentUploadURL> => {
    const response = await portalApi.post(`/client-portal/tickets/${ticketId}/attachments/upload-url`, req);
    return unwrapPortalData<PortalAttachmentUploadURL>(response);
  },

  completeTicketAttachmentUpload: async (ticketId: string, req: { storage_key: string }): Promise<PortalAttachmentUploadComplete> => {
    const response = await portalApi.post(`/client-portal/tickets/${ticketId}/attachments/upload-complete`, req);
    return unwrapPortalData<PortalAttachmentUploadComplete>(response);
  },

  getLeads: async (): Promise<PortalLead[]> => {
    const response = await portalApi.get(`/client-portal/leads`);
    return unwrapPortalData<PortalLead[]>(response);
  },

  searchProperties: async (dealId: string, params: PropertySearchParams = {}): Promise<PortalPropertySummary[]> => {
    const response = await portalApi.get(`/client-portal/deals/${dealId}/properties`, { params });
    return unwrapPortalData<PortalPropertySummary[]>(response);
  },

  uploadChecklistItem: async (dealId: string, itemId: string, file?: File | null) => {
    if (!file) {
      const form = new FormData();
      const response = await portalApi.post(`/client-portal/deals/${dealId}/checklist/${itemId}/upload`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return unwrapPortalData(response);
    }

    try {
      const urlResp = await portalApi.post(`/client-portal/deals/${dealId}/checklist/${itemId}/upload-url`, {
        file_name: file.name,
        content_type: file.type || "application/octet-stream",
        file_size: file.size,
      });
      const urlData = unwrapPortalData<{ upload_url: string; storage_key: string }>(urlResp);

      const putResp = await fetch(urlData.upload_url, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type || "application/octet-stream" },
      });
      if (!putResp.ok) {
        throw new Error(`PUT failed: ${putResp.status}`);
      }

      const completeResp = await portalApi.post(`/client-portal/deals/${dealId}/checklist/${itemId}/upload-complete`, {
        storage_key: urlData.storage_key,
        file_name: file.name,
        content_type: file.type || "application/octet-stream",
        file_size: file.size,
      });
      return unwrapPortalData(completeResp);
    } catch (e) {
      const form = new FormData();
      form.append("file", file);
      const response = await portalApi.post(`/client-portal/deals/${dealId}/checklist/${itemId}/upload`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return unwrapPortalData(response);
    }
  },

  acceptProposal: async (dealId: string, proposalId: string) => {
    const response = await portalApi.post(`/client-portal/deals/${dealId}/proposals/${proposalId}/accept`);
    return unwrapPortalData(response);
  },

  rejectProposal: async (dealId: string, proposalId: string, reason?: string, counterValue?: number) => {
    const response = await portalApi.post(`/client-portal/deals/${dealId}/proposals/${proposalId}/reject`, { reason, counter_value: counterValue });
    return unwrapPortalData(response);
  },

  getDealFavorites: async (dealId: string): Promise<PortalFavoriteIDs> => {
    const response = await portalApi.get(`/client-portal/deals/${dealId}/favorites`);
    return unwrapPortalData<PortalFavoriteIDs>(response);
  },

  addDealFavorite: async (dealId: string, propertyId: string): Promise<void> => {
    await portalApi.post(`/client-portal/deals/${dealId}/favorites`, { property_id: propertyId });
  },

  removeDealFavorite: async (dealId: string, propertyId: string): Promise<void> => {
    await portalApi.delete(`/client-portal/deals/${dealId}/favorites/${propertyId}`);
  },
};
