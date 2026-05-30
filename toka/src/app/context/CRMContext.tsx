import { createContext, useContext, useMemo, useState, ReactNode, useEffect, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Property, Lead, LeadStatus, Appointment, AppointmentPriority, AppointmentStatus, AppointmentType, formatPropertyAddress, DocumentChecklistItem, ChecklistItemStatus, ChecklistTemplateId, DEFAULT_CHECKLIST_TEMPLATES } from "../data";
import { type UpdateLeadDTO } from "../services/lead.service";
import { propertyService, PropertyDTO } from "../services/property.service";
import { maintenanceService, MaintenanceTicket, CreateMaintenanceTicketDTO, UpdateMaintenanceTicketDTO } from "../services/maintenance.service";
import { calendarService, ApiAppointment, CreateAppointmentDTO, UpdateAppointmentDTO } from "../services/calendar.service";
import { brokerService, BrokerDTO } from "../services/broker.service";
import settingsService from "../services/settings.service";
import { unwrapApiData } from "../services/api";
import { notifyApiError } from "../services/errorToast";
import { useAuth } from "./AuthContext";
import { useLeadsContext } from "./LeadsContext";
import { usePropertiesContext } from "./PropertiesContext";
import { useDealsContext } from "./DealsContext";
import { AgentsProvider } from "./AgentsContext";
import { DealChecklistsProvider } from "./DealChecklistsContext";
import { FinanceProvider } from "./FinanceContext";
import { ContractsProvider } from "./ContractsContext";
import { EsteiraDealsProvider } from "./EsteiraDealsContext";
import { CalendarProvider } from "./CalendarContext";
import { MaintenanceProvider } from "./MaintenanceContext";
import { DocumentsProvider } from "./DocumentsContext";
import { type AddProposalDTO, type AddSignerDTO, type ChecklistItemDTO, type ChecklistRequestedFieldDTO, type CreateDealDTO, type CreatePartyDTO, type DealDTO, type DealStatus, type PartyRole, type UpdateDueDiligenceDTO, type UpdateSignerDTO } from "../services/deal.service";
import { chargeService, Charge, CreateChargeDTO, MarkPaidDTO, UpdateChargeDTO } from "../services/charge.service";
import { transferService, OwnerTransfer, CreateTransferDTO } from "../services/transfer.service";
import { collectionService, Collection, CreateCollectionDTO, UpdateCollectionDTO, AddActionDTO } from "../services/collection.service";
import { keyService, Key, CreateKeyDTO } from "../services/key.service";
import { inspectionService, Inspection, CreateInspectionDTO, UpdateInspectionDTO } from "../services/inspection.service";
import { documentService, DocumentDTO, CreateDocumentDTO, UpdateDocumentDTO } from "../services/document.service";

import { contractService } from "../services/contract.service";
import { Contract, ContractStatus, CreateContractRequest } from "../types";
import { transactionService, TransactionDTO, CreateTransactionDTO, UpdateTransactionDTO } from "../services/transaction.service";
import { useWsSubscription } from "../hooks/useWsSubscription";
import { fetchLead, leadQueryKey } from "../queries/leads";
import { dealQueryKey, dealsListQueryKey } from "../queries/deals";
import { mapApiLeadToLead } from "../lib/leads/mappers";
import { mapPropertyDtoToProperty } from "../lib/properties/mappers";
import { getAvatarThumbUrl } from "../lib/media";
import { retry } from "../lib/retry";
import { readAgentsCache, writeAgentsCache } from "../lib/agentsCache";
import { coerceMoneyBR } from "../utils/format";

export interface Agent {
 id: string;
 name: string;
 role: string;
 avatar?: string;
}

export type { Contract } from "../types";

export type DealStage = 'Em Negociação' | 'Proposta' | 'Análise' | 'Contrato' | 'Concluído' | 'Perdido';

export interface EsteiraDeal {
 id: string;
 displayId?: string;
 client: string;
 client_email?: string;
 client_phone?: string;
 client_doc?: string;
 clientId?: string;
 ownerId?: string;
 property: string;
 propertyId?: string;
 type: 'Venda' | 'Locação';
 value: number;
 stage: DealStage;
 date: string;
 created_at?: string;
 alerts?: string[];
 avatarUrl: string;
 brokerId?: string;
 /**
  * Issue #421 — denormalized from `deal.proposals[*].status === 'COUNTER_OFFER'`
  * by the mapper so the Kanban card pode mostrar o alerta visual sem ter
  * que abrir o painel/buscar o DealDTO completo. `latestCounterValue` é
  * o `counter_value` da proposta em COUNTER_OFFER mais recente — usado no
  * badge do card pra contextualizar o ajuste sem clicar.
  */
 hasCounterOffer?: boolean;
 latestCounterValue?: number;
 /**
  * ID da proposta em COUNTER_OFFER (a mais recente quando há várias) —
  * passa adiante para o endpoint POST /deals/:id/accept-counter-offer
  * dispará-lo do botão do card ou da aba Proposta sem segundo round-trip.
  */
 latestCounterProposalId?: string;
}

export interface Transaction {
 id: string;
 contractId: string;
 type: 'receita' | 'despesa' | 'repasse' | 'comissao';
 description: string;
 value: number;
 date: string;
 status: 'Pendente' | 'Pago' | 'Em Atraso';
 // Charge-specific fields
 dueDate?: string;
 paymentDate?: string | null;
 paymentMethod?: string | null;
 category?: string;
 // Repasse-specific fields
 month?: string;
 grossValue?: number;
 adminFee?: number;
 maintenanceDeductions?: number;
 utilityDeductions?: number;
}

// Audit Trail
export interface AuditLogEntry {
 id: string;
 // Tipos refletem as entidades que os microsserviços auditam via pkg/audit:
 //  - lead/roulette_config: toca-crm (PR #491)
 //  - ticket: toca-ops (PR #492)
 //  - auth: toca-auth login/profile/switch (PR #493)
 //  - setting: futuro endpoint de permissões (Sprint 3)
 //  - contract/deal/document: toca-deal
 //  - property: toca-core
 //  - transaction: toca-financial
 entityType:
 | 'transaction'
 | 'contract'
 | 'property'
 | 'document'
 | 'ticket'
 | 'deal'
 | 'lead'
 | 'roulette_config'
 | 'auth'
 | 'setting';
 entityId: string;
 action: 'criacao' | 'edicao' | 'exclusao' | 'status_change';
 changes: { field: string; oldValue: string; newValue: string }[];
 timestamp: string;
 user: string;
}

// Re-exported from lib/documents.ts so the FE has a single source of
// truth aligned with the backend enums in
// `toca-deal/internal/domain/document/document.go`. Add new categories /
// statuses in lib/documents.ts, not here.
import type {
 DocumentCategory,
 DocumentStatus,
 SignerStatus,
 EntityType,
 DocumentSource,
 DocumentPersistenceStatus,
} from "../lib/documents";
import { normalizeBackendStatus } from "../lib/documents";
export type { DocumentCategory, DocumentStatus, SignerStatus, EntityType, DocumentSource, DocumentPersistenceStatus };

export interface DocumentSigner {
 id: string;
 name: string;
 email: string;
 role: string;
 status: SignerStatus;
 signedAt?: string;
}

export interface ContractDocument {
 id: string;
 contractId: string;
 name: string;
 category: DocumentCategory;
 fileType: string;
 fileSize: number;
 uploadDate: string;
 uploadedBy: string;
 status: DocumentStatus;
 signers: DocumentSigner[];
 expiresAt?: string;
 notes?: string;
 // Free-form tag values surfaced from Document.tags. Drives the autocomplete
 // chip filter in the Central de Documentos and the pinned/relevant
 // folder list in the documents sidebar.
 tags?: string[];
 // Populated once a file is actually attached (operator upload OR signed
 // PDF persisted from Clicksign). The Central de Documentos uses its
 // presence to decide whether to enable the download CTA.
 fileUrl?: string;
 // Bookkeeping fields used by auto-save and audit views.
 createdAt?: string;
 updatedAt?: string;
 // ── Aligned with backend Document struct (Fase 2/C4) ──
 // Tenant scoping — used by audit panels and cross-tenant guards in
 // multi-org views (today identical to the operator's tenant).
 tenantId?: string;
 // Entity linking (replaces contractId for non-contract scopes — deals,
 // properties, leads, inspections, …). When `entityType === 'contract'`
 // and `contractId` exists, they point to the same id.
 entityId?: string;
 entityType?: EntityType;
 // Internal storage path inside `toca-documents` Supabase bucket. UI
 // doesn't normally need it but the AuditTrailPanel surfaces it so
 // operators can grep MinIO logs when investigating a stuck upload.
 storageKey?: string;
 // SHA-256 of the stored bytes — added in Fase 1/S2 so the UI can flag
 // signed PDFs whose hash drifts between Clicksign payload and Supabase
 // copy. Empty for legacy rows uploaded before the field existed.
 fileHash?: string;
 // Which microservice (toca-deal/toca-core/portal/…) originated the
 // document. Drives the "Origem" chip in the detail panel.
 source?: DocumentSource;
 // Version chain — Document.Version + Document.ParentID let the UI
 // render a history of replacements (createVersion endpoint creates a
 // new row pointing back to the original).
 version?: number;
 parentId?: string;
 // ── Persistence pipeline (Fase 3/S1) ──
 // Whether the bytes referenced by storageKey are actually present.
 // The UI uses `pending` to surface "Aguardando download da Clicksign"
 // during the brief race between envelope_finished and the persist
 // subscriber catching up. `failed` flags rows the backfill job will
 // retry — see `last_persist_error` for the reason.
 persistenceStatus?: DocumentPersistenceStatus;
 lastPersistError?: string;
 persistAttemptedAt?: string;
}

import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";

interface CRMContextType {
 properties: Property[];
 setProperties: React.Dispatch<React.SetStateAction<Property[]>>;
 // Phase 7.0 — explicit refresh hook for callers that just mutated the
 // properties list out-of-band (e.g. CaptacaoWizard's POST /captacao).
 // Re-fetches the full list so PropertyDetails finds the new id without
 // a hard reload.
 refreshProperties: () => Promise<void>;
 contracts: Contract[];
 setContracts: React.Dispatch<React.SetStateAction<Contract[]>>;
 leads: Lead[];
  setLeads: React.Dispatch<React.SetStateAction<Lead[]>>;
  agents: Agent[];
  refreshBrokers: () => Promise<void>;
  transactions: Transaction[];
 addTransaction: (t: Transaction) => Promise<void>;
 updateTransaction: (id: string, updates: Partial<Transaction>) => Promise<void>;
 deleteTransaction: (id: string) => Promise<void>;
 updatePropertyStatus: (id: string, status: Property['status']) => void;
 // Phase 8 fix — retorna a property criada para upload deferred de imagens.
 addProperty: (property: Omit<Property, 'id'>) => Promise<Property | null>;
 updateProperty: (id: string, property: Partial<Property>) => Promise<void>;
 createContract: (data: CreateContractRequest) => Promise<void>;
 createContractFromDeal: (dealId: string, data: any) => Promise<Contract | void>;

 // Lead Roulette
 isRouletteEnabled: boolean;
 setIsRouletteEnabled: (enabled: boolean, options?: { assignUnassignedLeads?: boolean }) => Promise<void>;
 activeRouletteAgents: string[];
 setActiveRouletteAgents: React.Dispatch<React.SetStateAction<string[]>>;
 addLead: (lead: Lead) => void;
 updateLead: (id: string, updates: Partial<Lead>, apiDto?: UpdateLeadDTO) => void;
 updateLeadStatus: (id: string, status: LeadStatus) => void;
 inviteClient: (id: string) => Promise<void>;

 // Esteira Digital
 deals: EsteiraDeal[];
 addDeal: (deal: Omit<EsteiraDeal, 'id' | 'date'> & { parties?: CreatePartyDTO[] }) => Promise<void>;
 updateDeal: (id: string, updates: Partial<EsteiraDeal>) => Promise<void>;
 deleteDeal: (id: string) => Promise<void>;
 moveDeal: (id: string, toStage: DealStage) => Promise<void>;

 // Deal Details
 addProposal: (dealId: string, proposal: AddProposalDTO) => Promise<void>;
 updateDueDiligence: (dealId: string, data: UpdateDueDiligenceDTO) => Promise<void>;
 updatePartyDueDiligence: (dealId: string, partyId: string, data: UpdateDueDiligenceDTO) => Promise<void>;
 addSigner: (dealId: string, signer: AddSignerDTO) => Promise<void>;
 updateSignerStatus: (dealId: string, signerId: string, status: 'PENDING' | 'SIGNED' | 'REJECTED') => Promise<void>;
 updateSigner: (dealId: string, signerId: string, dto: UpdateSignerDTO) => Promise<void>;
 inviteSigner: (dealId: string, signerId: string) => Promise<void>;
 addPartyToDeal: (dealId: string, party: CreatePartyDTO) => Promise<void>;
 removePartyFromDeal: (dealId: string, partyId: string) => Promise<void>;
 setPartyPrimary: (dealId: string, partyId: string) => Promise<void>;
 updatePartyRole: (dealId: string, partyId: string, role: PartyRole) => Promise<void>;
 updateParty: (dealId: string, partyId: string, data: any) => Promise<void>;

 // Manutenções & Vistorias
 tickets: MaintenanceTicket[];
 isTicketsLoading: boolean;
 ticketsError: string | null;
 reloadTickets: () => Promise<void>;
 addTicket: (ticket: Omit<MaintenanceTicket, 'id' | 'date'>) => void;
 updateTicket: (id: string, updates: Partial<MaintenanceTicket>) => void;

 // Documentos
 documents: ContractDocument[];
 addDocument: (doc: CreateDocumentDTO) => Promise<void>;
 updateDocument: (id: string, updates: UpdateDocumentDTO) => Promise<void>;
 deleteDocument: (id: string) => Promise<void>;
 fetchDocumentsByContract: (contractId: string) => Promise<ContractDocument[]>;
 fetchDocuments: () => Promise<void>;

 // Audit Trail
 auditLog: AuditLogEntry[];
 getAuditLog: (entityId?: string, entityType?: AuditLogEntry['entityType']) => AuditLogEntry[];

 // Appointments / Agenda
 appointments: Appointment[];
 addAppointment: (apt: Omit<Appointment, 'id' | 'createdAt'>) => void;
 updateAppointment: (id: string, updates: Partial<Appointment>) => void;
 deleteAppointment: (id: string) => void;

 // Charges (Cobranças)
 charges: Charge[];
 addCharge: (data: CreateChargeDTO) => Promise<void>;
 markChargePaid: (id: string, data: MarkPaidDTO) => Promise<void>;
 updateCharge: (id: string, data: UpdateChargeDTO) => Promise<void>;
 cancelCharge: (id: string, reason: string) => Promise<void>;
 notifyCharge: (id: string) => Promise<void>;
 overdueCharges: Charge[];

 // Transfers (Repasses)
 transfers: OwnerTransfer[];
 addTransfer: (data: CreateTransferDTO) => Promise<void>;
 approveTransfer: (id: string) => Promise<void>;
 processTransfer: (id: string) => Promise<void>;

 // Collections (Inadimplência)
 collections: Collection[];
 addCollection: (data: CreateCollectionDTO) => Promise<void>;
 updateCollection: (id: string, data: UpdateCollectionDTO) => Promise<void>;
 addCollectionAction: (id: string, data: AddActionDTO) => Promise<void>;
 processDelinquency: () => Promise<any>;
 keys: Key[];
 addKey: (data: CreateKeyDTO) => Promise<void>;
 deleteKey: (id: string) => Promise<void>;
 checkoutKey: (id: string, person: string) => Promise<void>;
 checkinKey: (id: string) => Promise<void>;

 // Inspections (Vistorias)
 inspections: Inspection[];
 addInspection: (data: CreateInspectionDTO) => Promise<void>;
 updateInspection: (id: string, data: UpdateInspectionDTO) => Promise<void>;
 deleteInspection: (id: string) => Promise<void>;

 // Document Checklists (per deal, backed by API)
 dealChecklists: Record<string, DocumentChecklistItem[]>;
 initDealChecklist: (dealId: string, templateId: ChecklistTemplateId) => void;
 addChecklistItem: (dealId: string, item: { name: string; category: DocumentChecklistItem['category']; required: boolean; description?: string; partyId?: string }) => void;
 removeChecklistItem: (dealId: string, itemId: string) => void;
 updateChecklistItemStatus: (dealId: string, itemId: string, status: ChecklistItemStatus, reason?: string) => void;
 solicitChecklistItem: (dealId: string, itemId: string, partyId?: string, requestedFields?: ChecklistRequestedFieldDTO[]) => void;
 solicitAllPending: (dealId: string, partyId?: string) => void;
 updateChecklistFromDeal: (dealId: string, dealData: any) => void;
}

const noop = () => { };

const defaultContextValue: CRMContextType = {
 properties: [],
 setProperties: noop as any,
 refreshProperties: async () => {},
 contracts: [],
 setContracts: noop as any,
 leads: [],
 setLeads: noop as any,
 agents: [],
  refreshBrokers: async () => {},
  transactions: [],
 addTransaction: async () => { },
 updateTransaction: async () => { },
 deleteTransaction: async () => { },
 updatePropertyStatus: noop,
 addProperty: async () => null,
 updateProperty: async () => {},
 createContract: async () => { },
 createContractFromDeal: async () => { },
 isRouletteEnabled: false,
 setIsRouletteEnabled: async () => {},
 activeRouletteAgents: [],
 setActiveRouletteAgents: noop as any,
 addLead: noop,
 updateLead: noop,
 updateLeadStatus: noop,
 inviteClient: async () => { },
 deals: [],
 addDeal: async () => { },
 updateDeal: async () => { },
 deleteDeal: async () => { },
 moveDeal: async () => { },
 updateDueDiligence: async () => { },
 updatePartyDueDiligence: async () => { },
 addSigner: async () => { },
 updateSignerStatus: async () => { },
 updateSigner: async () => { },
 inviteSigner: async () => { },
 addPartyToDeal: async () => { },
 removePartyFromDeal: async () => { },
 setPartyPrimary: async () => { },
 updatePartyRole: async () => { },
 updateParty: async () => { },
 tickets: [],
 isTicketsLoading: false,
 ticketsError: null,
 reloadTickets: async () => {},
 addTicket: noop,
 updateTicket: noop,
 documents: [],
 addDocument: async () => { },
 updateDocument: async () => { },
 deleteDocument: async () => { },
 fetchDocumentsByContract: async () => [],
 fetchDocuments: async () => { },
 auditLog: [],
 getAuditLog: () => [],
 appointments: [],
 addAppointment: noop,
 updateAppointment: noop,
 deleteAppointment: noop,
 charges: [],
 addCharge: async () => { },
 markChargePaid: async () => { },
 updateCharge: async () => { },
 cancelCharge: async () => { },
 notifyCharge: async () => { },
 overdueCharges: [],
 transfers: [],
 addTransfer: async () => { },
 approveTransfer: async () => { },
 processTransfer: async () => { },
 collections: [],
 addCollection: async () => { },
 updateCollection: async () => { },
 addCollectionAction: async () => { },
 processDelinquency: async () => { return {}; },
 keys: [],
 addKey: async () => { },
 deleteKey: async () => { },
 checkoutKey: async () => { },
 checkinKey: async () => { },
 inspections: [],
 addInspection: async () => { },
 updateInspection: async () => { },
 deleteInspection: async () => { },
 dealChecklists: {},
 initDealChecklist: noop,
 addChecklistItem: noop,
 removeChecklistItem: noop,
 updateChecklistItemStatus: noop,
 solicitChecklistItem: noop as any,
 solicitAllPending: noop,
 updateChecklistFromDeal: noop,
 addProposal: async () => {},
};

const CRMContext = createContext<CRMContextType>(defaultContextValue);



const FIELD_LABELS: Record<string, string> = {
 status: 'Status',
 value: 'Valor',
 description: 'Descricao',
 date: 'Data',
 dueDate: 'Data de Vencimento',
 paymentDate: 'Data de Pagamento',
 paymentMethod: 'Metodo de Pagamento',
 category: 'Categoria',
 grossValue: 'Valor Bruto',
 adminFee: 'Taxa Administrativa',
 maintenanceDeductions: 'Deducoes de Manutencao',
 utilityDeductions: 'Deducoes de Consumo',
 type: 'Tipo',
 month: 'Referencia',
 // Contract fields
 client: 'Cliente',
 propertyTitle: 'Imovel',
 commissionPct: 'Comissao (%)',
 index: 'Indice de Reajuste',
 autoIndex: 'Reajuste Automatico',
 nextAdjustment: 'Proximo Reajuste',
 propertyId: 'ID do Imovel',
 // Ticket fields
 priority: 'Prioridade',
 requester: 'Solicitante',
 profile: 'Perfil',
 propertyTitle2: 'Imovel',
 contractId: 'Contrato',
 // Document fields
 name: 'Nome',
 fileType: 'Tipo de Arquivo',
 fileSize: 'Tamanho',
 uploadDate: 'Data de Upload',
 uploadedBy: 'Enviado por',
 expiresAt: 'Expira em',
 notes: 'Observacoes',
 signers: 'Assinantes',
 // Deal fields
 property: 'Imovel',
 stage: 'Etapa',
 alerts: 'Alertas',
 // Property fields
 title: 'Titulo',
 price: 'Preco',
 area: 'Area',
 bedrooms: 'Quartos',
 bathrooms: 'Banheiros',
 garages: 'Vagas',
 address: 'Endereco',
 neighborhood: 'Bairro',
 city: 'Cidade',
};


const dealStatusMap: Record<string, DealStatus> = {
 'Em Negociação': 'NEGOTIATION',
 'Proposta': 'PROPOSAL',
 'Análise': 'ANALYSIS',
 'Contrato': 'CONTRACT',
 'Concluído': 'CONVERTED',
 'Perdido': 'CANCELLED'
};

const dealStatusReverseMap: Record<string, DealStage> = {
 'NEGOTIATION': 'Em Negociação',
 'PROPOSAL': 'Proposta',
 'ANALYSIS': 'Análise',
 'CONTRACT': 'Contrato',
 'CONVERTED': 'Concluído',
 'CANCELLED': 'Perdido'
};

const mapDealToEsteiraDeal = (deal: any, properties: Property[], leads: Lead[]): EsteiraDeal => {
 const property = properties.find(p => p.id === deal.property_id);
 const client = leads.find(l => l.id === deal.customer_id);

 // Issue #421 — detecta a contraproposta mais recente em uma única
 // passada. Pegamos a última proposal em COUNTER_OFFER (mais recente por
 // created_at) para que o card mostre o valor atual da negociação. Em
 // 99% dos casos só há uma proposta em COUNTER_OFFER por vez; o
 // .slice().reverse() resolve o edge case de múltiplas (ex.: cliente
 // mandou outra contraproposta antes do operador aceitar).
 const proposals: Array<{ id?: string; status?: string; counter_value?: number; created_at?: string }> =
   Array.isArray(deal.proposals) ? deal.proposals : [];
 const latestCounter = proposals
   .slice()
   .reverse()
   .find((p) => p.status === 'COUNTER_OFFER');
 const hasCounterOffer = !!latestCounter;

 return {
 id: deal.id,
 displayId: deal.display_id,
 client: client?.name || 'Cliente Desconhecido',
 client_email: client?.email || '',
 client_phone: client?.phone || '',
 client_doc: (client as any)?.document || '',
 clientId: client?.id,
 ownerId: deal.owner_id,
 property: property?.title || 'Imóvel Desconhecido',
 propertyId: property?.id,
 type: deal.type === 'SALE' ? 'Venda' : 'Locação',
 value: deal.value,
 stage: dealStatusReverseMap[deal.status] || 'Em Negociação',
 date: new Date(deal.updated_at).toLocaleDateString('pt-BR'),
 created_at: deal.created_at,
 avatarUrl: client?.avatar || '',
 alerts: [],
 brokerId: deal.broker_id,
 hasCounterOffer,
 latestCounterValue: latestCounter?.counter_value,
 latestCounterProposalId: latestCounter?.id,
 };
};

export function CRMProvider({ children }: { children: ReactNode }) {
 const { isAuthenticated, user } = useAuth();
 const queryClient = useQueryClient();
 const {
  leads,
  setLeads,
  addLead,
  updateLead,
  updateLeadStatus,
  inviteClient,
  isRouletteEnabled,
  setIsRouletteEnabled,
  activeRouletteAgents,
  setActiveRouletteAgents,
 } = useLeadsContext();
 const {
  properties,
  setProperties,
  addProperty,
  updateProperty,
  updatePropertyStatus,
  fetchProperties,
 } = usePropertiesContext();
 const {
  dealDTOs,
  fetchDeals: fetchDealDTOs,
  fetchDealById,
  createDeal: createDealDTO,
  deleteDeal: deleteDealDTO,
  updateDealStatus: updateDealStatusDTO,
  addProposal: addProposalDTO,
  updateDueDiligence: updateDueDiligenceDTO,
  updatePartyDueDiligence: updatePartyDueDiligenceDTO,
  addSigner: addSignerDTO,
  updateSignerStatus: updateSignerStatusDTO,
  updateSigner: updateSignerDTO,
  inviteSigner: inviteSignerDTO,
  addParty: addPartyDTO,
  removeParty: removePartyDTO,
  setPartyPrimary: setPartyPrimaryDTO,
  updateParty: updatePartyDTO,
  initChecklist: initChecklistDTO,
  addChecklistItem: addChecklistItemDTO,
  removeChecklistItem: removeChecklistItemDTO,
  updateChecklistItemStatus: updateChecklistItemStatusDTO,
  solicitChecklistItem: solicitChecklistItemDTO,
 } = useDealsContext();

 const [contracts, setContracts] = useState<Contract[]>([]);
 // `deals` is derived from `dealDTOs` so the Esteira always reflects the
 // canonical React Query cache (mutations + WS invalidations both target it).
 // Previously kept as a separate useState; that caused drift when other paths
 // (panel useQuery, useEsteiraRealtimeSync) updated the cache without notifying
 // this slice.
 const deals = useMemo<EsteiraDeal[]>(
   () => dealDTOs.map((d) => mapDealToEsteiraDeal(d, properties, leads)),
   [dealDTOs, properties, leads],
 );
 const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
 const [isTicketsLoading, setIsTicketsLoading] = useState(false);
 const [ticketsError, setTicketsError] = useState<string | null>(null);
 const [agents, setAgents] = useState<Agent[]>([]);

 const [charges, setCharges] = useState<Charge[]>([]);
 const [overdueCharges, setOverdueCharges] = useState<Charge[]>([]);
 const [transfers, setTransfers] = useState<OwnerTransfer[]>([]);
 const [collections, setCollections] = useState<Collection[]>([]);
 const [keys, setKeys] = useState<Key[]>([]);
 const [inspections, setInspections] = useState<Inspection[]>([]);

 // Document Checklists (backed by API, local cache for UI)
 const [dealChecklists, setDealChecklists] = useState<Record<string, DocumentChecklistItem[]>>({});
 const { can, isLoading: permissionsLoading } = usePermissionsContext();

 const mapChecklistDtoToLocal = useCallback((dto: ChecklistItemDTO): DocumentChecklistItem => ({
 id: dto.id,
 name: dto.name,
 category: dto.category as DocumentChecklistItem['category'],
 partyId: dto.party_id,
 status: dto.status.toLowerCase() as ChecklistItemStatus,
 required: dto.required,
 description: dto.description,
 requestedFields: dto.requested_fields,
 rejectionReason: dto.rejection_reason,
 uploadedAt: dto.uploaded_at,
 reviewedAt: dto.reviewed_at,
 solicited: dto.solicited,
 solicitedAt: dto.solicited_at,
 fileUrl: dto.file_url,
 }), []);

 const updateChecklistFromDeal = useCallback((dealId: string, dealData: any) => {
  if (dealData?.checklist) {
   setDealChecklists((prev) => ({
    ...prev,
    [dealId]: (dealData.checklist as ChecklistItemDTO[]).map(mapChecklistDtoToLocal),
   }));
  }
 }, [mapChecklistDtoToLocal]);

 const initDealChecklist = useCallback(async (dealId: string, templateId: ChecklistTemplateId) => {
 const template = DEFAULT_CHECKLIST_TEMPLATES.find(t => t.id === templateId);
 if (!template) return;
 try {
 const deal = await initChecklistDTO(dealId, {
 items: template.items.map(item => ({
 name: item.name,
 category: item.category,
 required: item.required,
 description: item.description,
 })),
 });
 if (deal) updateChecklistFromDeal(dealId, deal);
 toast.success(`Checklist "${template.label}" aplicado com ${template.items.length} documentos.`);
 } catch (error) {
 console.error("Erro ao inicializar checklist:", error);
 // Fallback: apply locally if API fails
 const items: DocumentChecklistItem[] = template.items.map((item, i) => ({
 id: `chk-${dealId}-${Date.now()}-${i}`,
 name: item.name,
 category: item.category,
 status: 'pending' as const,
 required: item.required,
 description: item.description,
 }));
 setDealChecklists(prev => ({ ...prev, [dealId]: items }));
 toast.success(`Checklist "${template.label}" aplicado localmente (${items.length} documentos).`);
 }
 }, [initChecklistDTO, updateChecklistFromDeal]);

 const addChecklistItem = useCallback(async (dealId: string, item: { name: string; category: DocumentChecklistItem['category']; required: boolean; description?: string; partyId?: string }) => {
 try {
 const deal = await addChecklistItemDTO(dealId, {
 name: item.name,
 category: item.category,
 party_id: item.partyId,
 required: item.required,
 description: item.description,
 });
 if (deal) updateChecklistFromDeal(dealId, deal);
 toast.success(`"${item.name}" adicionado ao checklist.`);
 } catch (error) {
 console.error("Erro ao adicionar item:", error);
 // Fallback local
 const newItem: DocumentChecklistItem = {
 id: `chk-${dealId}-${Date.now()}`,
 name: item.name,
 category: item.category,
 partyId: item.partyId,
 status: 'pending',
 required: item.required,
 description: item.description,
 };
 setDealChecklists(prev => ({
 ...prev,
 [dealId]: [...(prev[dealId] || []), newItem],
 }));
 toast.success(`"${item.name}" adicionado localmente.`);
 }
 }, [addChecklistItemDTO, updateChecklistFromDeal]);

 const removeChecklistItem = useCallback(async (dealId: string, itemId: string) => {
 try {
 const deal = await removeChecklistItemDTO(dealId, itemId);
 if (deal) updateChecklistFromDeal(dealId, deal);
 } catch (error) {
 console.error("Erro ao remover item:", error);
 setDealChecklists(prev => ({
 ...prev,
 [dealId]: (prev[dealId] || []).filter(i => i.id !== itemId),
 }));
 }
 }, [removeChecklistItemDTO, updateChecklistFromDeal]);

 const updateChecklistItemStatus = useCallback(async (dealId: string, itemId: string, status: ChecklistItemStatus, reason?: string) => {
 const statusMap: Record<string, string> = { pending: 'PENDING', uploaded: 'UPLOADED', approved: 'APPROVED', rejected: 'REJECTED' };
 try {
 const deal = await updateChecklistItemStatusDTO(dealId, itemId, {
 status: (statusMap[status] || status.toUpperCase()) as any,
 rejection_reason: reason,
 });
 if (deal) updateChecklistFromDeal(dealId, deal);
 } catch (error) {
 console.error("Erro ao atualizar status:", error);
 setDealChecklists(prev => ({
 ...prev,
 [dealId]: (prev[dealId] || []).map(i =>
 i.id === itemId ? {
 ...i,
 status,
 rejectionReason: status === 'rejected' ? reason : undefined,
 reviewedAt: (status === 'approved' || status === 'rejected') ? new Date().toISOString() : i.reviewedAt,
 uploadedAt: status === 'uploaded' ? new Date().toISOString() : i.uploadedAt,
 } : i
 ),
 }));
 }
 }, [updateChecklistItemStatusDTO, updateChecklistFromDeal]);

 const solicitChecklistItem = useCallback(async (dealId: string, itemId: string, partyId?: string, requestedFields?: ChecklistRequestedFieldDTO[]) => {
 try {
 const deal = await solicitChecklistItemDTO(dealId, itemId, partyId, requestedFields);
 if (deal) updateChecklistFromDeal(dealId, deal);
 toast.success("Solicitação enviada ao cliente via Portal.");
 } catch (error) {
 console.error("Erro ao solicitar item:", error);
 setDealChecklists(prev => ({
 ...prev,
 [dealId]: (prev[dealId] || []).map(i =>
 i.id === itemId ? { ...i, partyId: partyId ?? i.partyId, solicited: true, solicitedAt: new Date().toISOString() } : i
 ),
 }));
 toast.success("Solicitação registrada localmente.");
 }
 }, [solicitChecklistItemDTO, updateChecklistFromDeal]);

 const solicitAllPending = useCallback(async (dealId: string, partyId?: string) => {
 const items = dealChecklists[dealId] || [];
 const pendingItems = items.filter(i => {
  if (i.status !== 'pending' || i.solicited) return false;
  if (partyId === undefined) return true;
  if (partyId === "") return !i.partyId;
  return i.partyId === partyId;
 });
 let successCount = 0;
 for (const item of pendingItems) {
 try {
    await solicitChecklistItemDTO(dealId, item.id, item.partyId);
 successCount++;
 } catch {
 // continue with next
 }
 }
 // Refresh from API
 try {
 const deal = await fetchDealById(dealId);
 updateChecklistFromDeal(dealId, deal);
 } catch {
 // Fallback local
 const now = new Date().toISOString();
 setDealChecklists(prev => ({
 ...prev,
 [dealId]: (prev[dealId] || []).map(i => {
  const matches =
   i.status === 'pending' &&
   !i.solicited &&
   (partyId === undefined ? true : partyId === "" ? !i.partyId : i.partyId === partyId);
  if (matches) {
 return { ...i, solicited: true, solicitedAt: now };
 }
 return i;
 }),
 }));
 }
 toast.success(`${successCount || 'Todas as'} solicitações enviadas ao cliente.`);
 }, [dealChecklists, fetchDealById, solicitChecklistItemDTO, updateChecklistFromDeal]);

 useEffect(() => {
    let isMounted = true;
    if (isAuthenticated && user?.current_company_id && !permissionsLoading) {
      // Reset all per-company derived state before refetching so that switching
      // companies never shows stale data from the previous tenant. Lead/property/
      // deal collections are owned by their own contexts which clear themselves.
      // `deals` is derived from DealsContext.dealDTOs and rebuilds automatically.
      setTickets([]);
      setIsTicketsLoading(false);
      setTicketsError(null);
      setAppointments([]);
      setAgents([]);
      setContracts([]);
      setCharges([]);
      setOverdueCharges([]);
      setTransfers([]);
      setCollections([]);
      setTransactions([]);
      setKeys([]);
      setInspections([]);
      setDealChecklists({});

      // Execute in batches to prevent overwhelming the API (HTTP 429 Too Many Requests)
      const loadInitialData = async () => {
        try {
          if (!isMounted) return;
          // Batch 1: Core CRM data
          if (can('deals:read')) await fetchDeals();
          
          if (!isMounted) return;
          // Wait briefly between batches to allow API rate limits to reset
          await new Promise(resolve => setTimeout(resolve, 100));
          
          // Batch 2: Secondary data
          if (can('rentals:inspect')) await fetchTickets();
          await fetchAppointments();
          if (can('brokers:read')) await fetchBrokers();
          if (can('contracts:read')) await fetchContracts();
          if (can('finance:read')) await fetchTransactions();
          
          if (!isMounted) return;
          await new Promise(resolve => setTimeout(resolve, 100));
          
          // Batch 3: Financial and Operational
          if (can('charges:read')) {
            await fetchCharges();
            await fetchOverdueCharges();
            await fetchCollections();
          }
          if (can('finance:read')) await fetchTransfers();
          if (can('rentals:inspect')) {
            await fetchKeys();
            await fetchInspections();
          }
          if (can('documents:read')) await fetchDocuments();
        } catch (e) {
          console.error("Error loading CRM data batches", e);
        }
      };
      
      loadInitialData();
    } else {
      setLeads([]);
 setProperties([]);
 setTickets([]);
 setIsTicketsLoading(false);
 setTicketsError(null);
 setAppointments([]);
 setAgents([]);
 setContracts([]);
 setCharges([]);
 setOverdueCharges([]);
 setTransfers([]);
 setCollections([]);
 setTransactions([]);
 setKeys([]);
    setInspections([]);
    }
    
    return () => {
      isMounted = false;
    };
  }, [isAuthenticated, user?.current_company_id, permissionsLoading]);

  // Revalida a lista de corretores quando a aba volta a ficar visível (padrão SWR-lite).
  // Cobre o caso em que o usuário edita membros em outra aba (ou em /configuracoes) e volta
  // para /leads — sem precisar reload manual. Throttle de 30s evita refetch excessivo quando
  // o usuário fica alternando rapidamente entre janelas.
  useEffect(() => {
    if (!isAuthenticated || !user?.current_company_id || permissionsLoading) return;
    if (!can('brokers:read')) return;

    let lastRefetchAt = Date.now();
    const MIN_INTERVAL_MS = 30 * 1000;

    const onVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastRefetchAt < MIN_INTERVAL_MS) return;
      lastRefetchAt = now;
      fetchBrokers().catch(() => {
        // fetchBrokers já trata seus próprios erros — só ignoramos aqui.
      });
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onVisibilityChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, user?.current_company_id, permissionsLoading, can]);

  // WebSocket: o backend publica `broker_changed` (mapeado de `broker.updated` em toca-comm)
  // sempre que um corretor é criado/editado/removido. Reagimos chamando `fetchBrokers()`
  // diretamente — o próprio fetchBrokers já é tolerante a re-entrância (cache + retry) e
  // bursts curtos são absorvidos pelo navegador. Fecha a janela de inconsistência que
  // restava entre o revalidate-on-focus (30s).
  const handleBrokerChanged = useCallback(() => {
    if (!isAuthenticated || !user?.current_company_id || permissionsLoading) return;
    if (!can('brokers:read')) return;
    fetchBrokers().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, user?.current_company_id, permissionsLoading, can]);
  useWsSubscription('broker_changed', handleBrokerChanged);

  const appointmentTypes = useMemo<AppointmentType[]>(
   () => ["Visita", "Reuniao", "Reunião", "Ligacao", "Assinatura", "Vistoria", "Lembrete", "Outro"],
   [],
  );
  const appointmentStatuses = useMemo<AppointmentStatus[]>(
   () => ["Pendente", "Confirmado", "Concluido", "Cancelado", "Reagendado", "Agendado"],
   [],
  );
  const defaultPriority: AppointmentPriority = "Media";

 const calcEndTime = useCallback((start: string) => {
 const parts = start.split(":");
 if (parts.length < 2) return "10:00";
 const h = Number(parts[0]);
 const m = Number(parts[1]);
 const endH = (Number.isFinite(h) ? h : 9) + 1;
 const endM = Number.isFinite(m) ? m : 0;
 return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
 }, []);

 const normalizeAppointment = useCallback((apiApt: ApiAppointment, fallback?: Partial<Appointment>): Appointment => {
 const type: AppointmentType = appointmentTypes.includes(apiApt.type as AppointmentType) ? (apiApt.type as AppointmentType) : (fallback?.type || "Outro");
 const rawStatus = apiApt.status === "Concluído" ? "Concluido" : apiApt.status;
 const status: AppointmentStatus = appointmentStatuses.includes(rawStatus as AppointmentStatus) ? (rawStatus as AppointmentStatus) : (fallback?.status || "Agendado");

 const time = apiApt.time || fallback?.time || "09:00";
 const endTime = apiApt.endTime || fallback?.endTime || calcEndTime(time);

 return {
 id: apiApt.id,
 title: apiApt.title || fallback?.title || "",
 client: apiApt.client || fallback?.client || "",
 type,
 date: apiApt.date || fallback?.date || new Date().toISOString().split("T")[0],
 time,
 endTime,
    location: apiApt.property || fallback?.location || "",
 status,
 priority: (apiApt.priority as AppointmentPriority) || fallback?.priority || defaultPriority,
 description: apiApt.description ?? fallback?.description,
 notes: fallback?.notes,
 agentId: apiApt.agentId || fallback?.agentId,
 propertyId: apiApt.propertyId || fallback?.propertyId,
 contractId: fallback?.contractId,
 leadId: apiApt.leadId || fallback?.leadId,
 isAllDay: fallback?.isAllDay,
 reminder: fallback?.reminder,
 createdAt: apiApt.createdAt || fallback?.createdAt || new Date().toISOString(),
 };
 }, [appointmentStatuses, appointmentTypes, calcEndTime]);

 const toUpdateAppointmentDTO = useCallback((updates: Partial<Appointment>): UpdateAppointmentDTO => {
 const dto: UpdateAppointmentDTO = {};
 if (updates.title !== undefined) dto.title = updates.title;
 if (updates.date !== undefined) dto.date = updates.date;
 if (updates.time !== undefined) dto.time = updates.time;
 if (updates.endTime !== undefined) dto.endTime = updates.endTime;
 if (updates.type !== undefined) dto.type = updates.type as any;
 if (updates.client !== undefined) dto.client = updates.client;
 if (updates.propertyId !== undefined) {
 dto.propertyId = updates.propertyId;
 const prop = properties.find(p => p.id === updates.propertyId);
 if (prop) dto.property = `${prop.title} - ${formatPropertyAddress(prop.address)}`;
 }
 if (updates.agentId !== undefined) {
 dto.agentId = updates.agentId;
 const agent = agents.find(a => a.id === updates.agentId);
 if (agent) dto.agent = agent.name;
 }
 if (updates.leadId !== undefined) dto.leadId = updates.leadId;
 if (updates.priority !== undefined) dto.priority = updates.priority;
 if (updates.status !== undefined) dto.status = updates.status as any;
 if (updates.description !== undefined) dto.description = updates.description;
 return dto;
 }, [agents, properties]);

 const fetchTickets = useCallback(async () => {
 setIsTicketsLoading(true);
 setTicketsError(null);
 try {
 const response = await maintenanceService.getAll();
 const ticketsData = unwrapApiData<MaintenanceTicket[]>(response);
 if (Array.isArray(ticketsData)) setTickets(ticketsData);
 } catch {
 setTicketsError("Não foi possível carregar as solicitações de manutenção.");
 } finally {
 setIsTicketsLoading(false);
 }
 }, []);

 const fetchAppointments = useCallback(async () => {
 try {
 const response = await calendarService.getAll();
 const appointmentsData = unwrapApiData<ApiAppointment[]>(response);
 if (Array.isArray(appointmentsData)) setAppointments(appointmentsData.map((a) => normalizeAppointment(a)));
 } catch (error: any) {
 console.error("Erro ao buscar agendamentos:", error.response?.data || error);
 }
 }, [normalizeAppointment]);

 const fetchDeals = useCallback(async () => {
 try {
 const dealsData = await fetchDealDTOs();
 if (Array.isArray(dealsData)) {
     const dealPropertyIds = Array.from(new Set(dealsData.map(d => d?.property_id).filter(Boolean)));
     const dealLeadIds = Array.from(new Set(dealsData.map(d => d?.customer_id).filter(Boolean)));

     const missingPropertyIds = dealPropertyIds.filter(id => !properties.some(p => p.id === id));
     const missingLeadIds = dealLeadIds.filter(id => !leads.some(l => l.id === id));

     let propertiesForMap = properties;
     let leadsForMap = leads;

     if (missingPropertyIds.length > 0) {
       const fetchedProperties: Property[] = [];
       for (const id of missingPropertyIds) {
         try {
           const res = await propertyService.getById(id);
           const dto = unwrapApiData<PropertyDTO>(res);
           if (dto?.id) fetchedProperties.push(mapPropertyDtoToProperty(dto));
         } catch (e) {
           notifyApiError(e, { context: "Carregar imóvel relacionado", silent: true });
         }
       }
       if (fetchedProperties.length > 0) {
         const existing = new Set(properties.map(p => p.id));
         const toAdd = fetchedProperties.filter(p => !existing.has(p.id));
         if (toAdd.length > 0) {
           setProperties(prev => {
             const prevIds = new Set(prev.map(p => p.id));
             const uniqueToAdd = toAdd.filter(p => !prevIds.has(p.id));
             return uniqueToAdd.length > 0 ? [...prev, ...uniqueToAdd] : prev;
           });
           propertiesForMap = [...properties, ...toAdd];
         }
       }
     }

     if (missingLeadIds.length > 0) {
       const fetchedLeads: Lead[] = [];
       for (const id of missingLeadIds) {
         try {
           const apiLead = await queryClient.fetchQuery({
            queryKey: leadQueryKey(id),
            queryFn: () => fetchLead(id),
           });
           if (apiLead?.id) fetchedLeads.push(mapApiLeadToLead(apiLead));
         } catch (e) {
           notifyApiError(e, { context: "Carregar lead relacionado", silent: true });
         }
       }
       if (fetchedLeads.length > 0) {
         const existing = new Set(leads.map(l => l.id));
         const toAdd = fetchedLeads.filter(l => !existing.has(l.id));
         if (toAdd.length > 0) {
           setLeads(prev => {
             const prevIds = new Set(prev.map(l => l.id));
             const uniqueToAdd = toAdd.filter(l => !prevIds.has(l.id));
             return uniqueToAdd.length > 0 ? [...prev, ...uniqueToAdd] : prev;
           });
           leadsForMap = [...leads, ...toAdd];
         }
       }
     }

 // `deals` is derived from DealsContext.dealDTOs via useMemo. The backfill
 // above ensures properties/leads exist locally before the memo re-runs so
 // labels like "Cliente Desconhecido" / "Imóvel Desconhecido" are avoided.

 // Populate checklist cache from deal API responses
 const checklists: Record<string, DocumentChecklistItem[]> = {};
 for (const d of dealsData) {
 if (d.checklist && Array.isArray(d.checklist) && d.checklist.length > 0) {
 checklists[d.id] = (d.checklist as ChecklistItemDTO[]).map(mapChecklistDtoToLocal);
 }
 }
 if (Object.keys(checklists).length > 0) {
 setDealChecklists(prev => ({ ...prev, ...checklists }));
 }
 }
 } catch (error) {
 console.error("Erro ao buscar deals:", error);
 }
 }, [fetchDealDTOs, leads, mapChecklistDtoToLocal, properties, queryClient, setLeads, setProperties]);

 const fetchContracts = useCallback(async () => {
 try {
 const apiContracts = await contractService.getAll();
 if (Array.isArray(apiContracts)) {
 setContracts(apiContracts);
 } else {
 setContracts([]);
 }
 } catch (error) {
 console.error("Erro ao buscar contratos:", error);
 setContracts([]);
 }
 }, []);

 const mapTransactionDtoToTransaction = useCallback((dto: TransactionDTO): Transaction => ({
 id: dto.id,
 contractId: dto.contract_id,
 type: dto.type,
 description: dto.description,
 value: dto.value,
 date: dto.date,
 status: dto.status,
 dueDate: dto.due_date,
 paymentDate: dto.payment_date,
 paymentMethod: dto.payment_method,
 category: dto.category,
 month: dto.month,
 grossValue: dto.gross_value,
 adminFee: dto.admin_fee,
 maintenanceDeductions: dto.maintenance_deductions,
 utilityDeductions: dto.utility_deductions,
 }), []);

 const fetchTransactions = useCallback(async () => {
 try {
 const response = await transactionService.getAll();
 const data = unwrapApiData<TransactionDTO[]>(response);
 if (Array.isArray(data)) {
 setTransactions(data.map(mapTransactionDtoToTransaction));
 } else {
 setTransactions([]);
 }
 } catch (error) {
 console.error("Erro ao buscar transações:", error);
 }
 }, [mapTransactionDtoToTransaction]);

 /**
  * Carrega a lista de corretores em 3 estágios, projetada para minimizar o tempo até
  * o primeiro pixel útil (avatar do corretor no card) e degradar com graça em caso de
  * falha parcial:
  *
  *   Stage 1 — warm start: hidrata `agents` a partir do sessionStorage (instantâneo).
  *   Stage 2 — fetch principal: GET /brokers com retry exponencial; substitui o cache.
  *   Stage 3 — sync com membros: roda em background; um erro aqui NÃO zera os agents.
  *
  * A roleta de leads (`assignLead`) e o `LeadAssigneePicker` continuam funcionando
  * desde que pelo menos o Stage 1 ou Stage 2 tenha populado `agents`.
  */
 const fetchBrokers = useCallback(async () => {
   const companyId = user?.current_company_id || user?.companies?.[0]?.id || "";

   // --- Stage 1: warm start a partir do cache (não bloqueia) ---
   if (companyId) {
     const cached = readAgentsCache(companyId);
     if (cached && cached.length > 0) {
       setAgents(cached);
     }
   }

   // --- Stage 2: GET /brokers com retry; é o source-of-truth público ---
   let brokersData: BrokerDTO[] = [];
   try {
     const response = await retry(
       () => brokerService.getAll(),
       {
         attempts: 3,
         baseDelayMs: 500,
         onRetry: (attempt, err) => {
           console.warn(`[brokers] tentativa ${attempt} falhou, retentando...`, err);
         },
       },
     );
     brokersData = response.data?.data || [];

     const mappedAgents = mapBrokersToAgents(brokersData);
     setAgents(mappedAgents);
     if (companyId) writeAgentsCache(companyId, mappedAgents);
   } catch (error) {
     // Falha definitiva no /brokers — mantém o cache hidratado (se houver) e segue.
     console.error("Erro ao buscar corretores após retries:", error);
     // Se nem cache nem fetch deu certo, agents permanece como estava (provavelmente []).
     // O LeadAssigneePicker mostra "Sem responsável" mas o assign segue funcionando
     // (a request PATCH /leads/:id sai independentemente do estado local).
   }

   // --- Stage 3: sincronização com membros da empresa (fire-and-forget) ---
   if (!companyId) return;
   void syncBrokersWithMembers(companyId, brokersData);
 }, [user]);

 /** Mapeia BrokerDTO[] para Agent[] já com avatar thumb URL resolvida e dedup. */
 const mapBrokersToAgents = (brokers: BrokerDTO[]): Agent[] => {
   const filtered = brokers.filter((b) => b.active !== false);
   const mapped: Agent[] = filtered.map((b) => ({
     id: b.id,
     name: b.name,
     role: b.role,
     avatar: b.avatar ? getAvatarThumbUrl(b.avatar, 64) : undefined,
   }));
   // Deduplica por id ou por nome (cobre o caso de email duplicado em registros antigos).
   return mapped.filter(
     (agent, index, self) =>
       index === self.findIndex((t) => t.id === agent.id || (t.name === agent.name && !!t.name)),
   );
 };

 /**
  * Stage 3 — Reconcilia a tabela `brokers` do toca-crm com o que o toca-auth conhece como
  * membros da empresa (criar novos, atualizar role/avatar, marcar removidos). Roda em
  * background; qualquer erro aqui é logado mas NÃO afeta os `agents` já setados.
  */
 const syncBrokersWithMembers = async (companyId: string, initialBrokers: BrokerDTO[]) => {
   try {
     const members = await settingsService.listCompanyMembers(companyId);

     // Permissões de roleta (best-effort). Usado para futura filtragem por role.
     try {
       await settingsService.getPermissions();
     } catch (e) {
       console.warn("[brokers] permissões não disponíveis para sync de roleta", e);
     }

     let needsRefetch = false;
     // Cada operação rodada com try/catch individual: uma falha não interrompe o resto.
     for (const m of members) {
       const existingBroker = initialBrokers.find(
         (b) => b.id === m.account_id || b.email === m.email,
       );
       try {
         if (existingBroker) {
           const incomingRole = m.functional_role || m.profile;
           const expectedActive = m.profile !== 'removed';
           if (
             existingBroker.role !== incomingRole ||
             existingBroker.name !== (m.name || m.email) ||
             existingBroker.active !== expectedActive ||
             existingBroker.avatar !== m.avatar_url
           ) {
             await brokerService.update(existingBroker.id, {
               name: m.name || m.email,
               role: incomingRole,
               active: expectedActive,
               avatar: m.avatar_url,
             });
             needsRefetch = true;
           }
         } else if (m.profile !== 'removed') {
           await brokerService.create({
             id: m.account_id,
             name: m.name || m.email,
             role: m.functional_role || m.profile || 'corretor',
             email: m.email,
             avatar: m.avatar_url,
             active: true,
           });
           needsRefetch = true;
         }
       } catch (memberErr) {
         console.warn(`[brokers] falha ao sincronizar membro ${m.account_id}`, memberErr);
       }
     }

     // Marca brokers que não estão mais entre os membros como removidos.
     for (const b of initialBrokers) {
       const stillInCompany = members.find(
         (m) => m.account_id === b.id || m.email === b.email,
       );
       if (!stillInCompany && b.active !== false && b.role !== 'removed') {
         try {
           await brokerService.update(b.id, { role: 'removed', active: false });
           needsRefetch = true;
         } catch {
           // ignora — sync best-effort
         }
       }
     }

     // Se houve mudanças, refaz o GET /brokers para refletir o estado pós-sync.
     if (needsRefetch) {
       try {
         const newRes = await retry(() => brokerService.getAll(), {
           attempts: 2,
           baseDelayMs: 500,
         });
         const newBrokersData: BrokerDTO[] = newRes.data?.data || [];
         const mapped = mapBrokersToAgents(newBrokersData);
         setAgents(mapped);
         writeAgentsCache(companyId, mapped);
       } catch (e) {
         console.warn("[brokers] refetch pós-sync falhou; mantendo agents anteriores", e);
       }
     }
   } catch (e) {
     console.warn("[brokers] sync com membros da empresa falhou (silencioso)", e);
   }
 };

 const [transactions, setTransactions] = useState<Transaction[]>([]);
 const [documents, setDocuments] = useState<ContractDocument[]>([]);

 // Audit Trail State
 const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);

 const addTransaction = useCallback(async (t: Transaction) => {
 try {
 const dto: CreateTransactionDTO = {
 contract_id: t.contractId,
 type: t.type,
 description: t.description,
 value: coerceMoneyBR((t as any).value),
 date: new Date(t.date).toISOString(),
 status: t.status,
 due_date: t.dueDate ? new Date(t.dueDate).toISOString() : undefined,
 payment_date: t.paymentDate ? new Date(t.paymentDate).toISOString() : undefined,
 payment_method: t.paymentMethod || undefined,
 category: t.category,
 month: t.month,
 gross_value: t.grossValue !== undefined ? coerceMoneyBR((t as any).grossValue) : undefined,
 admin_fee: t.adminFee !== undefined ? coerceMoneyBR((t as any).adminFee) : undefined,
 maintenance_deductions: t.maintenanceDeductions !== undefined ? coerceMoneyBR((t as any).maintenanceDeductions) : undefined,
 utility_deductions: t.utilityDeductions !== undefined ? coerceMoneyBR((t as any).utilityDeductions) : undefined,
 };
 const response = await transactionService.create(dto);
 const created = unwrapApiData<TransactionDTO>(response);
 const mapped = mapTransactionDtoToTransaction(created);
 setTransactions(prev => [...prev, mapped]);
 // Log creation
 setAuditLog(prev => [...prev, {
 id: `AUD-${Date.now()}`,
 entityType: 'transaction',
 entityId: mapped.id,
 action: 'criacao',
 changes: [{ field: 'status', oldValue: '', newValue: mapped.status }],
 timestamp: new Date().toISOString(),
 user: 'Usuario Atual',
 }]);
 } catch (error) {
 console.error("Erro ao criar transação:", error);
 toast.error("Erro ao criar transação.");
 }
 }, [mapTransactionDtoToTransaction]);

 const updateTransaction = useCallback(async (id: string, updates: Partial<Transaction>) => {
 // Optimistic update
 const oldTx = transactions.find(t => t.id === id);
 setTransactions(prev => prev.map(t => t.id === id ? { ...t, ...updates } : t));

 try {
 const dto: UpdateTransactionDTO = {};
 if (updates.type !== undefined) dto.type = updates.type;
 if (updates.description !== undefined) dto.description = updates.description;
 if (updates.value !== undefined) dto.value = coerceMoneyBR((updates as any).value);
 if (updates.date !== undefined) dto.date = updates.date;
 if (updates.status !== undefined) dto.status = updates.status;
 if (updates.dueDate !== undefined) dto.due_date = updates.dueDate;
 if (updates.paymentDate !== undefined) dto.payment_date = updates.paymentDate;
 if (updates.paymentMethod !== undefined) dto.payment_method = updates.paymentMethod;
 if (updates.category !== undefined) dto.category = updates.category;
 if (updates.month !== undefined) dto.month = updates.month;
 if (updates.grossValue !== undefined) dto.gross_value = coerceMoneyBR((updates as any).grossValue);
 if (updates.adminFee !== undefined) dto.admin_fee = coerceMoneyBR((updates as any).adminFee);
 if (updates.maintenanceDeductions !== undefined) dto.maintenance_deductions = coerceMoneyBR((updates as any).maintenanceDeductions);
 if (updates.utilityDeductions !== undefined) dto.utility_deductions = coerceMoneyBR((updates as any).utilityDeductions);

 await transactionService.update(id, dto);

 // Audit log
 if (oldTx) {
 const changes: { field: string; oldValue: string; newValue: string }[] = [];
 const isStatusChange = 'status' in updates && updates.status !== oldTx.status;
 for (const key of Object.keys(updates) as (keyof Transaction)[]) {
 const oldVal = oldTx[key];
 const newVal = updates[key];
 if (String(oldVal ?? '') !== String(newVal ?? '')) {
 const label = FIELD_LABELS[key] || key;
 changes.push({ field: label, oldValue: oldVal != null ? String(oldVal) : '', newValue: newVal != null ? String(newVal) : '' });
 }
 }
 if (changes.length > 0) {
 setAuditLog(prevLog => [...prevLog, {
 id: `AUD-${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36).substring(0, 6)}`,
 entityType: 'transaction',
 entityId: id,
 action: isStatusChange ? 'status_change' : 'edicao',
 changes,
 timestamp: new Date().toISOString(),
 user: 'Usuario Atual',
 }]);
 }
 }
 } catch (error) {
 console.error("Erro ao atualizar transação:", error);
 // Revert optimistic update
 fetchTransactions();
 toast.error("Erro ao atualizar transação.");
 }
 }, [fetchTransactions, transactions]);

 const deleteTransaction = useCallback(async (id: string) => {
 // Optimistic update
 setTransactions(prev => prev.filter(t => t.id !== id));
 try {
 await transactionService.delete(id);
 setAuditLog(prev => [...prev, {
 id: `AUD-${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36).substring(0, 6)}`,
 entityType: 'transaction',
 entityId: id,
 action: 'exclusao',
 changes: [{ field: 'Transacao', oldValue: id, newValue: 'Removida' }],
 timestamp: new Date().toISOString(),
 user: 'Usuario Atual',
 }]);
 } catch (error) {
 console.error("Erro ao excluir transação:", error);
 fetchTransactions(); // Revert
 toast.error("Erro ao excluir transação.");
 }
 }, [fetchTransactions]);

 const createContract = useCallback(async (contractData: CreateContractRequest) => {
 try {
 const newApiContract = await contractService.create(contractData);
 setContracts(prev => [...prev, newApiContract]);

 // Update property status
 if (contractData.property_id) {
 updatePropertyStatus(
 contractData.property_id,
 contractData.type === 'venda' || contractData.type === 'SALE' ? 'Vendido' : 'Alugado'
 );
 }

 toast.success("Contrato criado com sucesso!");
 } catch (error) {
 console.error("Erro ao criar contrato:", error);
 toast.error("Erro ao criar contrato.");
 }
 }, [updatePropertyStatus]);

 const addDeal = useCallback(async (deal: Omit<EsteiraDeal, 'id' | 'date'> & { parties?: CreatePartyDTO[] }) => {
 // Find IDs (try by ID first, then by Name/Title for backward compatibility)
 const property = properties.find(p => p.id === deal.property || p.title === deal.property);
 const client = leads.find(l => l.id === deal.client || l.name === deal.client);

 if (!property || !client) {
 toast.error("Imóvel ou Cliente não encontrado para criar o negócio.");
 return;
 }

 try {
 // Onda 9 — co-corretagem. Para um imóvel/lead compartilhado por um
 // parceiro, os dados do proprietário foram removidos pela projeção de
 // privacidade do backend. Nesse caso pulamos o guard de owner local —
 // o toca-deal resolve o proprietário pelo lado da imobiliária dona.
 const isCoBrokering = !!property.sharedFrom || !!client.sharedFrom;
 const ownerId = property.ownerId || property.owners?.[0]?.id;
 if (!ownerId && !isCoBrokering) {
  toast.error("Imóvel sem proprietário vinculado. Cadastre um proprietário antes de criar o negócio.");
  return;
 }
 if (!deal.value || deal.value <= 0) {
  toast.error("O valor do negócio precisa ser maior que zero.");
  return;
 }
 // Hidrata o owner Party direto do lead já carregado — sem isso o backend
 // depende de uma chamada service-to-service ao toca-crm que pode falhar
 // silenciosamente e deixar "Cadastro pendente" no painel de partes.
 const ownerLead = ownerId ? leads.find((l) => l.id === ownerId) : undefined;
 const dto: CreateDealDTO = {
      type: deal.type === 'Venda' ? 'SALE' : 'RENT',
      property_id: property.id,
      owner_id: ownerId || '',
      customer_id: client.id,
      broker_id: user?.id || 'unknown',
      value: deal.value,
      customer_name: client.name,
      customer_email: client.email,
      customer_account_id: client.accountId,
      customer_role: client.role === 'buyer' ? 'comprador' : (client.role === 'tenant' ? 'locatario' : undefined),
      owner_name: ownerLead?.name || undefined,
      owner_email: ownerLead?.email || undefined,
      owner_phone: ownerLead?.phone || undefined,
      owner_account_id: ownerLead?.accountId || undefined,
    };

    if (deal.parties && deal.parties.length > 0) {
      dto.parties = deal.parties;
    }

 await createDealDTO(dto);
 fetchDeals();
 toast.success("Negócio criado com sucesso!");
 } catch (error: any) {
 console.error("Erro ao criar negócio:", error);
 const raw =
  error.response?.data?.message ||
  error.response?.data?.error ||
  error.message ||
  "Erro ao criar negócio.";
 // Onda 9 — co-corretagem. O backend devolve 403 quando o imóvel/lead
 // pertence a um parceiro e não há parceria ativa que autorize operar
 // (ex.: acordo sem co-corretagem habilitada ou parceria inativa).
 if (error.response?.status === 403) {
  toast.error(
   "Você não tem permissão para iniciar este negócio. A parceria de co-corretagem com a imobiliária dona não está ativa.",
  );
  return;
 }
 if (typeof raw === "string" && raw.includes("CreateDealRequest.Value") && raw.includes("required")) {
  toast.error("Informe o valor do negócio para criar a proposta.");
  return;
 }
 if (typeof raw === "string" && raw.includes("CreateDealRequest.Value") && raw.includes("gt=0")) {
  toast.error("O valor do negócio precisa ser maior que zero.");
  return;
 }
 toast.error(raw);
 }
 }, [createDealDTO, fetchDeals, leads, properties, user?.id]);

 const moveDeal = useCallback(async (id: string, toStage: DealStage) => {
  const status = dealStatusMap[toStage];
  if (!status) return;

  const prevDeal = queryClient.getQueryData<DealDTO>(dealQueryKey(id));
  const prevList = queryClient.getQueryData<DealDTO[]>(dealsListQueryKey());
  if (prevDeal) {
   queryClient.setQueryData<DealDTO>(dealQueryKey(id), { ...prevDeal, status });
  }
  if (prevList) {
   queryClient.setQueryData<DealDTO[]>(
    dealsListQueryKey(),
    prevList.map((d) => (d.id === id ? { ...d, status } : d)),
   );
  }

  try {
   await updateDealStatusDTO(id, { status });
  } catch (error: any) {
   console.error("Erro ao mover negócio:", error);
   if (prevDeal !== undefined) queryClient.setQueryData(dealQueryKey(id), prevDeal);
   if (prevList !== undefined) queryClient.setQueryData(dealsListQueryKey(), prevList);
   const raw =
    error.response?.data?.message ||
    error.response?.data?.error ||
    error.message ||
    "Erro ao atualizar etapa.";
   if (typeof raw === "string" && raw === "proposal must be accepted before advancing") {
    toast.error("A proposta precisa estar aprovada pelas partes antes de avançar.");
    return;
   }
   if (typeof raw === "string" && raw === "proposal must be accepted by all required parties") {
    toast.error("Todas as partes obrigatórias precisam aceitar a proposta antes de avançar.");
    return;
   }
   if (typeof raw === "string" && raw === "spouse required before advancing") {
    toast.error("É necessário cadastrar o cônjuge (ou marcar “Sem cônjuge”) para as partes primárias antes de avançar.");
    return;
   }
   if (typeof raw === "string" && raw === "all required signers must sign before completing") {
    toast.error("Todos os signatários obrigatórios precisam assinar antes de concluir.");
    return;
   }
   toast.error(raw);
  }
 }, [queryClient, updateDealStatusDTO]);

 const updateDeal = useCallback(async (id: string, updates: Partial<EsteiraDeal>) => {
  if (updates.stage) {
   moveDeal(id, updates.stage);
  }
 }, [moveDeal]);

 const deleteDeal = useCallback(async (id: string) => {
  try {
   await deleteDealDTO(id);
   toast.success("Negócio removido.");
  } catch (error) {
   console.error("Erro ao remover negócio:", error);
   toast.error("Erro ao remover negócio.");
  }
 }, [deleteDealDTO]);

 const createContractFromDeal = useCallback(async (dealId: string, data: any) => {
  try {
   const deal = await fetchDealById(dealId);
   if (!deal) throw new Error("Deal not found");

   const signers = deal.signers || [];

   const contractData = data || {
    deal_id: dealId,
    type: deal.type === 'SALE' ? 'venda' : 'locacao',
    signatories: signers.map((s: any) => ({
     id: s.id,
     name: s.name,
     email: s.email,
     role: s.role.toLowerCase(),
     status: 'PENDING'
    })),
    content: `Contrato de ${deal.type === 'SALE' ? 'Venda e Compra' : 'Locação'} referente ao imóvel...`,
    start_date: new Date().toISOString(),
    status: 'ACTIVE'
   };

   const newApiContract = await contractService.create(contractData as any);
   setContracts(prev => [...prev, newApiContract]);

   await moveDeal(dealId, 'Concluído');

   if (deal.property_id) {
    updatePropertyStatus(
     deal.property_id,
     deal.type === 'SALE' ? 'Vendido' : 'Alugado'
    );
   }

   toast.success("Contrato gerado com sucesso! Financeiro será gerado automaticamente ao assinar.");
   return newApiContract;
  } catch (error) {
   console.error("Erro ao gerar contrato:", error);
   toast.error("Erro ao gerar contrato.");
  }
 }, [fetchDealById, moveDeal, updatePropertyStatus]);

 const addProposal = useCallback(async (dealId: string, proposal: AddProposalDTO) => {
 try {
 await addProposalDTO(dealId, proposal);
 toast.success("Proposta adicionada com sucesso!");
 // Optionally refresh deals if needed, though proposals aren't in the list view
 } catch (error) {
 console.error("Erro ao adicionar proposta:", error);
 toast.error("Erro ao adicionar proposta.");
 }
 }, [addProposalDTO]);

 const updateDueDiligence = useCallback(async (dealId: string, data: UpdateDueDiligenceDTO) => {
 try {
 await updateDueDiligenceDTO(dealId, data);
 toast.success("Due Diligence atualizada!");
 } catch (error) {
 console.error("Erro ao atualizar Due Diligence:", error);
 toast.error("Erro ao atualizar Due Diligence.");
 }
 }, [updateDueDiligenceDTO]);

 const updatePartyDueDiligence = useCallback(async (dealId: string, partyId: string, data: UpdateDueDiligenceDTO) => {
  try {
   await updatePartyDueDiligenceDTO(dealId, partyId, data);
   toast.success("Due Diligence atualizada!");
  } catch (error) {
   console.error("Erro ao atualizar Due Diligence:", error);
   toast.error("Erro ao atualizar Due Diligence.");
  }
 }, [updatePartyDueDiligenceDTO]);

 const addSigner = useCallback(async (dealId: string, signer: AddSignerDTO) => {
 try {
 await addSignerDTO(dealId, signer);
 toast.success("Assinante adicionado!");
 } catch (error) {
 console.error("Erro ao adicionar assinante:", error);
 toast.error("Erro ao adicionar assinante.");
 }
 }, [addSignerDTO]);

 const updateSignerStatus = useCallback(async (dealId: string, signerId: string, status: 'PENDING' | 'SIGNED' | 'REJECTED') => {
 try {
 await updateSignerStatusDTO(dealId, signerId, { status });
 toast.success("Status do assinante atualizado!");
 } catch (error) {
 console.error("Erro ao atualizar status do assinante:", error);
 toast.error("Erro ao atualizar status do assinante.");
 }
 }, [updateSignerStatusDTO]);

 const updateSigner = useCallback(async (dealId: string, signerId: string, dto: UpdateSignerDTO) => {
 try {
 await updateSignerDTO(dealId, signerId, dto);
 } catch (error) {
 notifyApiError(error, { context: 'Atualizar assinante' });
 throw error;
 }
 }, [updateSignerDTO]);

 const inviteSigner = useCallback(async (dealId: string, signerId: string) => {
 try {
 await inviteSignerDTO(dealId, signerId);
 toast.success("Convite enviado com sucesso para o portal do cliente!");
 } catch (error: any) {
 console.error("Erro ao enviar convite:", error);
 const message =
  error.response?.data?.message ||
  error.response?.data?.error ||
  error.message ||
  "Erro ao enviar convite.";
 toast.error(message);
 }
 }, [inviteSignerDTO]);

 const addPartyToDeal = useCallback(async (dealId: string, party: CreatePartyDTO) => {
  try {
   await addPartyDTO(dealId, party);
   toast.success("Parte adicionada!");
  } catch (error) {
   console.error("Erro ao adicionar parte:", error);
   toast.error("Erro ao adicionar parte.");
  }
 }, [addPartyDTO]);

 const removePartyFromDeal = useCallback(async (dealId: string, partyId: string) => {
  try {
   await removePartyDTO(dealId, partyId);
   toast.success("Parte removida!");
  } catch (error: any) {
   console.error("Erro ao remover parte:", error);
   const raw =
    error.response?.data?.message ||
    error.response?.data?.error ||
    error.message ||
    "Erro ao remover parte.";
   if (typeof raw === "string" && raw.includes("cannot remove the only primary party for role")) {
    const role = raw.split("'")[1] || "";
    const roleLabel =
     role === "tenant" ? "Inquilino" :
     role === "buyer" ? "Comprador" :
     role === "owner" ? "Proprietário" :
     role === "guarantor" ? "Fiador/Avalista" :
     role === "witness" ? "Testemunha" :
     role || "parte";
    toast.error(`Não é possível remover o único primário de ${roleLabel}. Defina outra parte como primária antes de remover.`);
    return;
   }
   toast.error(raw);
  }
 }, [removePartyDTO]);

 const setPartyPrimary = useCallback(async (dealId: string, partyId: string) => {
  try {
   await setPartyPrimaryDTO(dealId, partyId);
   toast.success("Parte primária atualizada!");
  } catch (error) {
   console.error("Erro ao atualizar parte primária:", error);
   toast.error("Erro ao atualizar parte primária.");
  }
 }, [setPartyPrimaryDTO]);

 const updateParty = useCallback(async (dealId: string, partyId: string, data: any) => {
  try {
   await updatePartyDTO(dealId, partyId, data);
   toast.success("Parte atualizada!");
  } catch (error: any) {
   console.error("Erro ao atualizar parte:", error);
   const message =
    error.response?.data?.message ||
    error.response?.data?.error ||
    error.message ||
    "Erro ao atualizar parte.";
   toast.error(message);
  }
 }, [updatePartyDTO]);

 const updatePartyRole = useCallback(async (dealId: string, partyId: string, role: PartyRole) => {
  await updateParty(dealId, partyId, { role });
 }, [updateParty]);

 const addTicket = useCallback(async (ticket: Omit<MaintenanceTicket, 'id' | 'date'>) => {
 try {
 // Map frontend model to backend DTO
 const dto: CreateMaintenanceTicketDTO = {
 type: ticket.type,
 category: ticket.category,
 property_id: ticket.property_id,
 contract_id: ticket.contract_id,
 property_title: ticket.property_title,
 requester: ticket.requester,
 profile: ticket.profile,
 priority: ticket.priority,
 description: ticket.description
 };

 const response = await maintenanceService.create(dto);
 const newTicket = unwrapApiData<MaintenanceTicket>(response);

 setTickets(prev => [newTicket, ...prev]);

 toast.success("Ticket criado com sucesso!");
 } catch (error) {
 console.error("Erro ao criar ticket:", error);
 toast.error("Erro ao criar ticket.");
 }
 }, []);

 const updateTicket = useCallback(async (id: string, updates: Partial<MaintenanceTicket>) => {
 setTickets(prev => prev.map(t => t.id === id ? { ...t, ...updates } : t));

 try {
 const { status, ...rest } = updates as Partial<MaintenanceTicket> & { status?: string };
 if (status) {
 await maintenanceService.changeStatus(id, status);
 }
 if (Object.keys(rest).length > 0) {
 const dto: UpdateMaintenanceTicketDTO = { ...rest };
 await maintenanceService.update(id, dto);
 }
 } catch (error) {
 console.error("Erro ao atualizar ticket:", error);
 fetchTickets();
 toast.error("Erro ao atualizar ticket.");
 }
 }, [fetchTickets]);

 // Keep in lockstep with `mapDtoToDocument` in pages/Documents.tsx —
 // both build ContractDocument from the same DocumentDTO and must
 // populate every field the UI reads (the AuditTrailPanel and the
 // detail panel both rely on entityId/storageKey/fileHash/source/
 // version being present).
 const mapDocDTO = useCallback((d: DocumentDTO): ContractDocument => ({
 id: d.id,
 contractId: d.contract_id || '',
 name: d.name,
 category: d.category as DocumentCategory,
 fileType: d.file_type,
 fileSize: d.file_size,
 uploadDate: d.upload_date,
 uploadedBy: d.uploaded_by,
 status: normalizeBackendStatus(d.status),
 signers: (d.signers || []).map(s => ({ ...s, signedAt: s.signed_at })),
 expiresAt: d.expires_at,
 notes: d.notes,
 tags: d.tags ?? [],
 fileUrl: d.file_url,
 createdAt: d.created_at,
 updatedAt: d.updated_at,
 tenantId: d.tenant_id,
 entityId: d.entity_id,
 entityType: d.entity_type,
 storageKey: d.storage_key,
 fileHash: d.file_hash,
 source: d.source,
 version: d.version,
 parentId: d.parent_id,
 persistenceStatus: d.persistence_status,
 lastPersistError: d.last_persist_error,
 persistAttemptedAt: d.persist_attempted_at,
 }), []);

 const fetchDocumentsByContract = useCallback(async (contractId: string): Promise<ContractDocument[]> => {
 try {
 const res = await documentService.getByContract(contractId);
 const raw = unwrapApiData<DocumentDTO[]>(res) ?? [];
 const mapped = raw.map(mapDocDTO);
 setDocuments(prev => {
 const otherDocs = prev.filter(d => d.contractId !== contractId);
 return [...otherDocs, ...mapped];
 });
 return mapped;
 } catch (error) {
 console.error("Erro ao buscar documentos:", error);
 return [];
 }
 }, [mapDocDTO]);

 const fetchDocuments = useCallback(async () => {
 try {
 const res = await documentService.getAll();
 const raw = unwrapApiData<DocumentDTO[]>(res);
 if (Array.isArray(raw)) {
 const mapped = raw.map(mapDocDTO);
 setDocuments(mapped);
 } else {
 setDocuments([]);
 }
 } catch (error) {
 console.error("Erro ao buscar documentos:", error);
 setDocuments([]);
 }
 }, [mapDocDTO]);

 const addDocument = useCallback(async (dto: CreateDocumentDTO) => {
 try {
 const res = await documentService.create(dto);
 const created = unwrapApiData<DocumentDTO>(res);
 if (created) {
 const doc = mapDocDTO(created);
 setDocuments(prev => [...prev, doc]);
 setAuditLog(prev => [...prev, {
 id: `AUD-${Date.now()}-d`,
 entityType: 'document',
 entityId: doc.id,
 action: 'criacao',
 changes: [
 { field: 'Nome', oldValue: '', newValue: doc.name },
 { field: 'Categoria', oldValue: '', newValue: doc.category },
 ],
 timestamp: new Date().toISOString(),
 user: 'Usuario Atual',
 }]);
 toast.success("Documento adicionado com sucesso!");
 }
 } catch (error) {
 console.error("Erro ao criar documento:", error);
 toast.error("Erro ao adicionar documento.");
 }
 }, [mapDocDTO]);

 const updateDocument = useCallback(async (id: string, updates: UpdateDocumentDTO) => {
 const oldDoc = documents.find(d => d.id === id);
 try {
 const res = await documentService.update(id, updates);
 const updated = unwrapApiData<DocumentDTO>(res);
 if (updated) {
 const mapped = mapDocDTO(updated);
 setDocuments(prev => prev.map(d => d.id === id ? mapped : d));
 if (oldDoc) {
 const changes: { field: string; oldValue: string; newValue: string }[] = [];
 if (updates.name && updates.name !== oldDoc.name) changes.push({ field: 'Nome', oldValue: oldDoc.name, newValue: updates.name });
 if (updates.status && updates.status !== oldDoc.status) changes.push({ field: 'Status', oldValue: oldDoc.status, newValue: updates.status });
 if (updates.category && updates.category !== oldDoc.category) changes.push({ field: 'Categoria', oldValue: oldDoc.category, newValue: updates.category });
 if (changes.length > 0) {
 setAuditLog(prev => [...prev, {
 id: `AUD-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
 entityType: 'document',
 entityId: id,
 action: updates.status ? 'status_change' : 'edicao',
 changes,
 timestamp: new Date().toISOString(),
 user: 'Usuario Atual',
 }]);
 }
 }
 }
 } catch (error) {
 console.error("Erro ao atualizar documento:", error);
 toast.error("Erro ao atualizar documento.");
 }
 }, [documents, mapDocDTO]);

 const deleteDocument = useCallback(async (id: string) => {
 const doc = documents.find(d => d.id === id);
 try {
 await documentService.delete(id);
 setDocuments(prev => prev.filter(d => d.id !== id));
 if (doc) {
 setAuditLog(prev => [...prev, {
 id: `AUD-${Date.now()}-dd`,
 entityType: 'document',
 entityId: id,
 action: 'exclusao',
 changes: [
 { field: 'Nome', oldValue: doc.name, newValue: '' },
 { field: 'Categoria', oldValue: doc.category, newValue: '' },
 ],
 timestamp: new Date().toISOString(),
 user: 'Usuario Atual',
 }]);
 toast.success("Documento removido.");
 }
 } catch (error) {
 console.error("Erro ao excluir documento:", error);
 toast.error("Erro ao excluir documento.");
 }
 }, [documents]);

 const getAuditLog = useCallback((entityId?: string, entityType?: AuditLogEntry['entityType']): AuditLogEntry[] => {
 if (!entityId && !entityType) return [...auditLog].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
 return auditLog
 .filter(e => (!entityId || e.entityId === entityId) && (!entityType || e.entityType === entityType))
 .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
 }, [auditLog]);

 // === Charges (Cobranças) ===
 const fetchCharges = async () => {
 try {
 const response = await chargeService.getAll();
 const data = unwrapApiData<Charge[]>(response);
 if (Array.isArray(data)) setCharges(data);
 } catch (error) {
 console.error("Erro ao buscar cobranças:", error);
 }
 };

 const fetchOverdueCharges = async () => {
 try {
 const response = await chargeService.getOverdue();
 const data = unwrapApiData<Charge[]>(response);
 if (Array.isArray(data)) setOverdueCharges(data);
 } catch (error) {
 console.error("Erro ao buscar cobranças em atraso:", error);
 }
 };

 const addCharge = useCallback(async (data: CreateChargeDTO) => {
 try {
 const normalized: CreateChargeDTO = {
  ...data,
  amount: coerceMoneyBR((data as any).amount),
  discount: data.discount !== undefined ? coerceMoneyBR((data as any).discount) : undefined,
 };
 const response = await chargeService.create(normalized);
 const newCharge = unwrapApiData<Charge>(response);
 setCharges(prev => [newCharge, ...prev]);
 toast.success("Cobrança criada com sucesso!");
 } catch (error) {
 console.error("Erro ao criar cobrança:", error);
 toast.error("Erro ao criar cobrança.");
 }
 }, []);

 const markChargePaid = useCallback(async (id: string, data: MarkPaidDTO) => {
 try {
 const normalized: MarkPaidDTO = { ...data, paid_amount: coerceMoneyBR((data as any).paid_amount) };
 const response = await chargeService.markPaid(id, normalized);
 const updated = unwrapApiData<Charge>(response);
 setCharges(prev => prev.map(c => c.id === id ? updated : c));
 setOverdueCharges(prev => prev.filter(c => c.id !== id));
 toast.success("Pagamento registrado!");
 } catch (error) {
 console.error("Erro ao registrar pagamento:", error);
 toast.error("Erro ao registrar pagamento.");
 throw error;
 }
 }, []);

 const updateCharge = useCallback(async (id: string, data: UpdateChargeDTO) => {
 try {
 const normalized: UpdateChargeDTO = {
   ...data,
   amount: data.amount !== undefined ? coerceMoneyBR((data as any).amount) : undefined,
   discount: data.discount !== undefined ? coerceMoneyBR((data as any).discount) : undefined,
   late_fee: data.late_fee !== undefined ? coerceMoneyBR((data as any).late_fee) : undefined,
   interest: data.interest !== undefined ? coerceMoneyBR((data as any).interest) : undefined,
 };
 const response = await chargeService.update(id, normalized);
 const updated = unwrapApiData<Charge>(response);
 setCharges(prev => prev.map(c => c.id === id ? updated : c));
 toast.success("Cobrança atualizada!");
 } catch (error) {
 console.error("Erro ao atualizar cobrança:", error);
 toast.error("Erro ao atualizar cobrança.");
 throw error;
 }
 }, []);

 const cancelCharge = useCallback(async (id: string, reason: string) => {
 try {
 const response = await chargeService.cancel(id, reason);
 const updated = unwrapApiData<Charge>(response);
 // Optimistic-ish: refletimos o status retornado em vez de remover da
 // lista — usuário deve continuar vendo a cobrança cancelada para fins
 // de auditoria/comprovação. O filtro de status na UI esconde-a quando
 // o operador não quer ver canceladas.
 setCharges(prev => prev.map(c => c.id === id ? updated : c));
 setOverdueCharges(prev => prev.filter(c => c.id !== id));
 toast.success("Cobrança cancelada.");
 } catch (error: any) {
 console.error("Erro ao cancelar cobrança:", error);
 const status = error?.response?.status;
 const message = error?.response?.data?.message || "Erro ao cancelar cobrança.";
 if (status === 409) {
   toast.error(message); // já paga / já cancelada
 } else {
   toast.error(message);
 }
 throw error;
 }
 }, []);

 const notifyCharge = useCallback(async (id: string) => {
 try {
 const response = await chargeService.notify(id);
 const result = unwrapApiData<{ channels_sent?: string[] }>(response);
 const channels = result?.channels_sent?.join(", ") || "lembrete";
 toast.success(`Lembrete enviado (${channels}).`);
 } catch (error) {
 console.error("Erro ao notificar cobrança:", error);
 toast.error("Erro ao enviar lembrete.");
 throw error;
 }
 }, []);

 // === Transfers (Repasses) ===
 const fetchTransfers = async () => {
 try {
 const response = await transferService.getAll();
 const data = unwrapApiData<OwnerTransfer[]>(response);
 if (Array.isArray(data)) setTransfers(data);
 } catch (error) {
 console.error("Erro ao buscar repasses:", error);
 }
 };

 const addTransfer = useCallback(async (data: CreateTransferDTO) => {
 try {
 const normalized: CreateTransferDTO = {
  ...data,
  gross_rent: coerceMoneyBR((data as any).gross_rent),
  admin_fee_percent: Number((data as any).admin_fee_percent) || 0,
  maintenance_deductions:
    data.maintenance_deductions !== undefined ? coerceMoneyBR((data as any).maintenance_deductions) : undefined,
  other_deductions: data.other_deductions !== undefined ? coerceMoneyBR((data as any).other_deductions) : undefined,
  deduction_details: data.deduction_details?.map((d) => ({ ...d, amount: coerceMoneyBR((d as any).amount) })),
 };
 const response = await transferService.create(normalized);
 const newTransfer = unwrapApiData<OwnerTransfer>(response);
 setTransfers(prev => [newTransfer, ...prev]);
 toast.success("Repasse criado com sucesso!");
 } catch (error) {
 console.error("Erro ao criar repasse:", error);
 toast.error("Erro ao criar repasse.");
 }
 }, []);

 const approveTransfer = useCallback(async (id: string) => {
 try {
 const response = await transferService.approve(id);
 const updated = unwrapApiData<OwnerTransfer>(response);
 setTransfers(prev => prev.map(t => t.id === id ? updated : t));
 toast.success("Repasse aprovado!");
 } catch (error) {
 console.error("Erro ao aprovar repasse:", error);
 toast.error("Erro ao aprovar repasse.");
 }
 }, []);

 const processTransfer = useCallback(async (id: string) => {
 try {
 const response = await transferService.process(id);
 const updated = unwrapApiData<OwnerTransfer>(response);
 setTransfers(prev => prev.map(t => t.id === id ? updated : t));
 toast.success("Repasse processado!");
 } catch (error) {
 console.error("Erro ao processar repasse:", error);
 toast.error("Erro ao processar repasse.");
 }
 }, []);

 // === Collections (Inadimplência) ===
 const fetchCollections = useCallback(async () => {
 try {
 const response = await collectionService.getAll();
 const data = unwrapApiData<Collection[]>(response);
 if (Array.isArray(data)) setCollections(data);
 } catch (error) {
 console.error("Erro ao buscar inadimplências:", error);
 }
 }, []);

 const addCollection = useCallback(async (data: CreateCollectionDTO) => {
 try {
 const normalized: CreateCollectionDTO = {
  ...data,
  total_debt: coerceMoneyBR((data as any).total_debt),
 };
 const response = await collectionService.create(normalized);
 const newCollection = unwrapApiData<Collection>(response);
 setCollections(prev => [newCollection, ...prev]);
 toast.success("Caso de inadimplência criado!");
 } catch (error) {
 console.error("Erro ao criar inadimplência:", error);
 toast.error("Erro ao criar caso de inadimplência.");
 }
 }, []);

 const updateCollectionFn = useCallback(async (id: string, data: UpdateCollectionDTO) => {
 try {
 const normalized: UpdateCollectionDTO = {
  ...data,
  total_debt: data.total_debt !== undefined ? coerceMoneyBR((data as any).total_debt) : undefined,
  negotiated_amount: data.negotiated_amount !== undefined ? coerceMoneyBR((data as any).negotiated_amount) : undefined,
 };
 const response = await collectionService.update(id, normalized);
 const updated = unwrapApiData<Collection>(response);
 setCollections(prev => prev.map(c => c.id === id ? updated : c));
 toast.success("Inadimplência atualizada!");
 } catch (error) {
 console.error("Erro ao atualizar inadimplência:", error);
 toast.error("Erro ao atualizar inadimplência.");
 }
 }, []);

 const addCollectionAction = useCallback(async (id: string, data: AddActionDTO) => {
 try {
 const response = await collectionService.addAction(id, data);
 const updated = unwrapApiData<Collection>(response);
 setCollections(prev => prev.map(c => c.id === id ? updated : c));
 toast.success("Ação registrada!");
 } catch (error) {
 console.error("Erro ao adicionar ação:", error);
 toast.error("Erro ao registrar ação.");
 }
 }, []);

 const processDelinquency = useCallback(async () => {
 try {
 const response = await collectionService.processDelinquency();
 const result = unwrapApiData<any>(response);
 
 // If collections were created or updated, fetch them again
 if (result && (result.collections_created > 0 || result.collections_updated > 0)) {
 await fetchCollections();
 }
 return result;
 } catch (error) {
 console.error("Erro ao processar inadimplência:", error);
 throw error;
 }
 }, [fetchCollections]);

 // === Keys (Chaves) ===
 const fetchKeys = async () => {
 try {
 const response = await keyService.getAll();
 const data = unwrapApiData<Key[]>(response);
 if (Array.isArray(data)) setKeys(data);
 } catch (error) {
 console.error("Erro ao buscar chaves:", error);
 }
 };

 const addKey = useCallback(async (data: CreateKeyDTO) => {
 try {
 const response = await keyService.create(data);
 const newKey = unwrapApiData<Key>(response);
 setKeys(prev => [newKey, ...prev]);
 toast.success("Chave cadastrada!");
 } catch (error) {
 console.error("Erro ao cadastrar chave:", error);
 toast.error("Erro ao cadastrar chave.");
 }
 }, []);

 const deleteKeyFn = useCallback(async (id: string) => {
 try {
 await keyService.delete(id);
 setKeys(prev => prev.filter(k => k.id !== id));
 toast.success("Chave removida.");
 } catch (error) {
 console.error("Erro ao remover chave:", error);
 toast.error("Erro ao remover chave.");
 }
 }, []);

 const checkoutKey = useCallback(async (id: string, person: string) => {
 try {
 const response = await keyService.checkout(id, person);
 const updated = unwrapApiData<Key>(response);
 setKeys(prev => prev.map(k => k.id === id ? updated : k));
 toast.success("Chave retirada!");
 } catch (error) {
 console.error("Erro ao retirar chave:", error);
 toast.error("Erro ao retirar chave.");
 }
 }, []);

 const checkinKey = useCallback(async (id: string) => {
 try {
 const response = await keyService.checkin(id);
 const updated = unwrapApiData<Key>(response);
 setKeys(prev => prev.map(k => k.id === id ? updated : k));
 toast.success("Chave devolvida!");
 } catch (error) {
 console.error("Erro ao devolver chave:", error);
 toast.error("Erro ao devolver chave.");
 }
 }, []);

 // === Inspections (Vistorias) ===
 const fetchInspections = async () => {
 try {
 const response = await inspectionService.getAll();
 const data = unwrapApiData<Inspection[]>(response);
 if (Array.isArray(data)) setInspections(data);
 } catch (error) {
 console.error("Erro ao buscar vistorias:", error);
 }
 };

 const addInspection = useCallback(async (data: CreateInspectionDTO) => {
 try {
 const response = await inspectionService.create(data);
 const newInspection = unwrapApiData<Inspection>(response);
 setInspections(prev => [newInspection, ...prev]);
 toast.success("Vistoria criada!");
 } catch (error) {
 console.error("Erro ao criar vistoria:", error);
 toast.error("Erro ao criar vistoria.");
 }
 }, []);

 const updateInspectionFn = useCallback(async (id: string, data: UpdateInspectionDTO) => {
 try {
 const response = await inspectionService.update(id, data);
 const updated = unwrapApiData<Inspection>(response);
 setInspections(prev => prev.map(i => i.id === id ? updated : i));
 toast.success("Vistoria atualizada!");
 } catch (error) {
 console.error("Erro ao atualizar vistoria:", error);
 toast.error("Erro ao atualizar vistoria.");
 }
 }, []);

 const deleteInspectionFn = useCallback(async (id: string) => {
 try {
 await inspectionService.delete(id);
 setInspections(prev => prev.filter(i => i.id !== id));
 toast.success("Vistoria removida.");
 } catch (error) {
 console.error("Erro ao remover vistoria:", error);
 toast.error("Erro ao remover vistoria.");
 }
 }, []);

 // === Appointments / Agenda ===
 const [appointments, setAppointments] = useState<Appointment[]>([]);

 // Enrich QUALIFIED leads with "Visita Agendada" when appointments load
 useEffect(() => {
 if (appointments.length > 0 && leads.length > 0) {
 setLeads(prev => prev.map(lead => {
 if (lead.status === 'Qualificado') {
 const hasVisit = appointments.some(
 a => a.leadId === lead.id && a.type === 'Visita' && a.status !== 'Cancelado' && a.status !== 'Concluido'
 );
 if (hasVisit) return { ...lead, status: 'Visita Agendada' as LeadStatus };
 }
 return lead;
 }));
 }
 }, [appointments.length]);

 const addAppointment = useCallback(async (apt: Omit<Appointment, 'id' | 'createdAt'>) => {
 try {
 // Resolve agent name from agentId (single source of truth)
 const agent = agents.find(a => a.id === apt.agentId);
 const agentName = agent?.name || apt.client || '';

 // Resolve property name from propertyId (single source of truth)
 const prop = apt.propertyId ? properties.find(p => p.id === apt.propertyId) : undefined;
 const propertyName = prop ? `${prop.title} - ${formatPropertyAddress(prop.address)}` : undefined;

 const dto: CreateAppointmentDTO = {
 title: apt.title,
 date: apt.date,
 time: apt.time,
 endTime: apt.endTime,
 type: apt.type,
 client: apt.client,
 agent: agentName,
 agentId: apt.agentId,
 property: propertyName,
 propertyId: apt.propertyId,
 leadId: apt.leadId,
 priority: apt.priority,
 description: apt.description,
 status: apt.status,
 };

 const response = await calendarService.create(dto);
 const apiApt = unwrapApiData<ApiAppointment>(response);
 const newApt = normalizeAppointment(apiApt, apt);

 setAppointments(prev => [newApt, ...prev]);

 toast.success("Agendamento criado!");
 } catch (error: any) {
 console.error("Erro ao criar agendamento:", error);
 if (error.response?.status === 409) {
 toast.error("Conflito de horário: já existe um agendamento nesse período para este corretor.");
 } else {
 toast.error("Erro ao criar agendamento.");
 }
 }
 }, [agents, normalizeAppointment, properties]);

 const updateAppointment = useCallback(async (id: string, updates: Partial<Appointment>) => {
 setAppointments(prev => prev.map(a => a.id === id ? { ...a, ...updates } : a));

 try {
 const dto: UpdateAppointmentDTO = toUpdateAppointmentDTO(updates);
 const response = await calendarService.update(id, dto);
 const apiApt = unwrapApiData<ApiAppointment>(response);
 if (apiApt?.id) {
 setAppointments(prev => prev.map(a => a.id === id ? normalizeAppointment(apiApt, a) : a));
 }
 } catch (error) {
 console.error("Erro ao atualizar agendamento:", error);
 fetchAppointments();
 toast.error("Erro ao atualizar agendamento.");
 }
 }, [fetchAppointments, normalizeAppointment, toUpdateAppointmentDTO]);

 const deleteAppointment = useCallback(async (id: string) => {
 try {
 await calendarService.delete(id);
 setAppointments(prev => prev.filter(a => a.id !== id));
 toast.success("Agendamento removido.");
 } catch (error) {
 console.error("Erro ao remover agendamento:", error);
 toast.error("Erro ao remover agendamento.");
 }
 }, []);

 const value = useMemo<CRMContextType>(
  () => ({
   properties,
   setProperties,
   refreshProperties: fetchProperties,
   contracts,
   setContracts,
   leads,
   setLeads,
   agents,
   refreshBrokers: fetchBrokers,
   transactions,
   addTransaction,
   updateTransaction,
   deleteTransaction,
   updatePropertyStatus,
   createContract,
   createContractFromDeal,
   addProperty,
   updateProperty,
   isRouletteEnabled,
   setIsRouletteEnabled,
   activeRouletteAgents,
   setActiveRouletteAgents,
   addLead,
   updateLead,
   updateLeadStatus,
   inviteClient,
   deals,
   addDeal,
   updateDeal,
   deleteDeal,
   moveDeal,
   addProposal,
   updateDueDiligence,
   updatePartyDueDiligence,
   addSigner,
   updateSignerStatus,
   updateSigner,
   inviteSigner,
   addPartyToDeal,
   removePartyFromDeal,
   setPartyPrimary,
   updatePartyRole,
   updateParty,
   tickets,
   isTicketsLoading,
   ticketsError,
   reloadTickets: fetchTickets,
   addTicket,
   updateTicket,
   documents,
   addDocument,
   updateDocument,
   deleteDocument,
   fetchDocumentsByContract,
   fetchDocuments,
   auditLog,
   getAuditLog,
   appointments,
   addAppointment,
   updateAppointment,
   deleteAppointment,
   charges,
   addCharge,
   markChargePaid,
   updateCharge,
   cancelCharge,
   notifyCharge,
   overdueCharges,
   transfers,
   addTransfer,
   approveTransfer,
   processTransfer,
   collections,
   addCollection,
   updateCollection: updateCollectionFn,
   addCollectionAction,
   processDelinquency,
   keys,
   addKey,
   deleteKey: deleteKeyFn,
   checkoutKey,
   checkinKey,
   inspections,
   addInspection,
   updateInspection: updateInspectionFn,
   deleteInspection: deleteInspectionFn,
   dealChecklists,
   initDealChecklist,
   addChecklistItem,
   removeChecklistItem,
   updateChecklistItemStatus,
   solicitChecklistItem,
   solicitAllPending,
   updateChecklistFromDeal,
  }),
  [
   activeRouletteAgents,
   addChecklistItem,
   addCharge,
   addCollection,
   addCollectionAction,
   addDeal,
   addDocument,
   addInspection,
   addKey,
   addLead,
   addPartyToDeal,
   addProposal,
   addSigner,
   addTicket,
   addTransaction,
   addTransfer,
   addAppointment,
   agents,
   appointments,
   approveTransfer,
   auditLog,
   cancelCharge,
   charges,
   checkinKey,
   checkoutKey,
   collections,
   contracts,
   createContract,
   createContractFromDeal,
   deals,
   dealChecklists,
   deleteAppointment,
   deleteDeal,
   deleteDocument,
   deleteInspectionFn,
   deleteKeyFn,
   deleteTransaction,
   documents,
   fetchBrokers,
   fetchDocuments,
   fetchDocumentsByContract,
   fetchProperties,
   fetchTickets,
   getAuditLog,
   initDealChecklist,
   inspections,
   inviteClient,
   inviteSigner,
   isRouletteEnabled,
   isTicketsLoading,
   keys,
   leads,
   markChargePaid,
   moveDeal,
   notifyCharge,
   overdueCharges,
   processDelinquency,
   processTransfer,
   properties,
   removeChecklistItem,
   removePartyFromDeal,
   setActiveRouletteAgents,
   setContracts,
   setIsRouletteEnabled,
   setLeads,
   setPartyPrimary,
   setProperties,
   solicitAllPending,
   solicitChecklistItem,
   tickets,
   ticketsError,
   transactions,
   transfers,
   updateAppointment,
   updateCharge,
   updateChecklistFromDeal,
   updateChecklistItemStatus,
   updateCollectionFn,
   updateDeal,
   updateDocument,
   updateDueDiligence,
   updateInspectionFn,
   updateLead,
   updateLeadStatus,
   updateParty,
   updatePartyDueDiligence,
   updatePartyRole,
   updateProperty,
   updatePropertyStatus,
   updateSigner,
   updateSignerStatus,
   updateTicket,
   updateTransaction,
  ],
 );

 return (
  <AgentsProvider agents={agents} refreshBrokers={fetchBrokers}>
   <DealChecklistsProvider
    dealChecklists={dealChecklists}
    updateChecklistFromDeal={updateChecklistFromDeal}
    initDealChecklist={initDealChecklist}
    addChecklistItem={addChecklistItem}
    removeChecklistItem={removeChecklistItem}
    updateChecklistItemStatus={updateChecklistItemStatus}
    solicitChecklistItem={solicitChecklistItem}
    solicitAllPending={solicitAllPending}
   >
    <ContractsProvider contracts={contracts} setContracts={setContracts} refreshContracts={fetchContracts}>
     <FinanceProvider
      transactions={transactions}
      addTransaction={addTransaction}
      updateTransaction={updateTransaction}
      deleteTransaction={deleteTransaction}
      charges={charges}
      overdueCharges={overdueCharges}
      addCharge={addCharge}
      markChargePaid={markChargePaid}
      updateCharge={updateCharge}
      cancelCharge={cancelCharge}
      notifyCharge={notifyCharge}
      transfers={transfers}
      addTransfer={addTransfer}
      approveTransfer={approveTransfer}
      processTransfer={processTransfer}
      collections={collections}
      addCollection={addCollection}
      updateCollection={updateCollectionFn}
      addCollectionAction={addCollectionAction}
      processDelinquency={processDelinquency}
     >
      <CalendarProvider
       appointments={appointments}
       addAppointment={addAppointment}
       updateAppointment={updateAppointment}
       deleteAppointment={deleteAppointment}
      >
       <MaintenanceProvider
        tickets={tickets}
        isTicketsLoading={isTicketsLoading}
        ticketsError={ticketsError}
        reloadTickets={fetchTickets}
        addTicket={addTicket}
        updateTicket={updateTicket}
       >
        <DocumentsProvider
         documents={documents}
         addDocument={addDocument}
         updateDocument={updateDocument}
         deleteDocument={deleteDocument}
         fetchDocumentsByContract={fetchDocumentsByContract}
         fetchDocuments={fetchDocuments}
        >
         <EsteiraDealsProvider deals={deals}>
          <CRMContext.Provider value={value}>{children}</CRMContext.Provider>
         </EsteiraDealsProvider>
        </DocumentsProvider>
       </MaintenanceProvider>
      </CalendarProvider>
     </FinanceProvider>
    </ContractsProvider>
   </DealChecklistsProvider>
  </AgentsProvider>
 );
}

export function useCRM() {
 return useContext(CRMContext);
}

export type LeadsDomain = Pick<
 CRMContextType,
 | "leads"
 | "setLeads"
 | "addLead"
 | "updateLead"
 | "updateLeadStatus"
 | "isRouletteEnabled"
 | "setIsRouletteEnabled"
 | "activeRouletteAgents"
 | "setActiveRouletteAgents"
>;

export function useLeadsDomain(): LeadsDomain {
 const {
 leads,
 setLeads,
 addLead,
 updateLead,
 updateLeadStatus,
 isRouletteEnabled,
 setIsRouletteEnabled,
 activeRouletteAgents,
 setActiveRouletteAgents,
 } = useCRM();
 return {
 leads,
 setLeads,
 addLead,
 updateLead,
 updateLeadStatus,
 isRouletteEnabled,
 setIsRouletteEnabled,
 activeRouletteAgents,
 setActiveRouletteAgents,
 };
}

export type PropertiesDomain = Pick<
 CRMContextType,
 | "properties"
 | "setProperties"
 | "addProperty"
 | "updateProperty"
 | "updatePropertyStatus"
>;

export function usePropertiesDomain(): PropertiesDomain {
 const { properties, setProperties, addProperty, updateProperty, updatePropertyStatus } = useCRM();
 return { properties, setProperties, addProperty, updateProperty, updatePropertyStatus };
}

export type DealsDomain = Pick<
 CRMContextType,
 | "deals"
 | "addDeal"
 | "updateDeal"
 | "deleteDeal"
 | "moveDeal"
 | "addProposal"
 | "updateDueDiligence"
 | "addSigner"
 | "updateSignerStatus"
 | "inviteSigner"
>;

export function useDealsDomain(): DealsDomain {
 const {
 deals,
 addDeal,
 updateDeal,
 deleteDeal,
 moveDeal,
 addProposal,
 updateDueDiligence,
 addSigner,
 updateSignerStatus,
 inviteSigner,
 } = useCRM();
 return {
 deals,
 addDeal,
 updateDeal,
 deleteDeal,
 moveDeal,
 addProposal,
 updateDueDiligence,
 addSigner,
 updateSignerStatus,
 inviteSigner,
 };
}

export type CalendarDomain = Pick<
 CRMContextType,
 "appointments" | "addAppointment" | "updateAppointment" | "deleteAppointment"
>;

export function useCalendarDomain(): CalendarDomain {
 const { appointments, addAppointment, updateAppointment, deleteAppointment } = useCRM();
 return { appointments, addAppointment, updateAppointment, deleteAppointment };
}

export type MaintenanceDomain = Pick<CRMContextType, "tickets" | "addTicket" | "updateTicket">;

export function useMaintenanceDomain(): MaintenanceDomain {
 const { tickets, addTicket, updateTicket } = useCRM();
 return { tickets, addTicket, updateTicket };
}
