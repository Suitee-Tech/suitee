import { createContext, useContext, useState, ReactNode, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { Property, Lead, LeadStatus, Appointment, AppointmentPriority, AppointmentStatus, AppointmentType, formatPropertyAddress, DocumentChecklistItem, ChecklistItemStatus, ChecklistTemplateId, DEFAULT_CHECKLIST_TEMPLATES } from "../data";
import { leadService, ApiLead, CreateLeadDTO, UpdateLeadDTO } from "../services/lead.service";
import { propertyService, PropertyDTO, CreatePropertyDTO, UpdatePropertyDTO, PropertyStatus as BackendPropertyStatus } from "../services/property.service";
import { maintenanceService, MaintenanceTicket, CreateMaintenanceTicketDTO, UpdateMaintenanceTicketDTO } from "../services/maintenance.service";
import { calendarService, ApiAppointment, CreateAppointmentDTO, UpdateAppointmentDTO } from "../services/calendar.service";
import { brokerService, BrokerDTO } from "../services/broker.service";
import settingsService from "../services/settings.service";
import { unwrapApiData } from "../services/api";
import { useAuth } from "./AuthContext";
import { dealService, DealDTO, AddProposalDTO, UpdateDueDiligenceDTO, AddSignerDTO, ChecklistItemDTO, PartyDTO, CreatePartyDTO, PartyRole } from "../services/deal.service";
import { chargeService, Charge, CreateChargeDTO, MarkPaidDTO } from "../services/charge.service";
import { transferService, OwnerTransfer, CreateTransferDTO } from "../services/transfer.service";
import { collectionService, Collection, CreateCollectionDTO, UpdateCollectionDTO, AddActionDTO } from "../services/collection.service";
import { keyService, Key, CreateKeyDTO } from "../services/key.service";
import { inspectionService, Inspection, CreateInspectionDTO, UpdateInspectionDTO } from "../services/inspection.service";
import { documentService, DocumentDTO, CreateDocumentDTO, UpdateDocumentDTO } from "../services/document.service";

import { contractService } from "../services/contract.service";
import { Contract, ContractStatus, CreateContractRequest } from "../types";
import { transactionService, TransactionDTO, CreateTransactionDTO, UpdateTransactionDTO } from "../services/transaction.service";
import { useWsSubscription } from "../hooks/useWsSubscription";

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
 entityType: 'transaction' | 'contract' | 'property' | 'document' | 'ticket' | 'deal';
 entityId: string;
 action: 'criacao' | 'edicao' | 'exclusao' | 'status_change';
 changes: { field: string; oldValue: string; newValue: string }[];
 timestamp: string;
 user: string;
}

export type DocumentCategory = 'contrato' | 'aditivo' | 'laudo' | 'vistoria' | 'procuracao' | 'recibo' | 'notificacao' | 'outros';
export type DocumentStatus = 'rascunho' | 'pendente_assinatura' | 'parcialmente_assinado' | 'assinado' | 'expirado' | 'cancelado';
export type SignerStatus = 'pendente' | 'assinado' | 'recusado';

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
}

import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";

interface CRMContextType {
 properties: Property[];
 setProperties: React.Dispatch<React.SetStateAction<Property[]>>;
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
 addProperty: (property: Omit<Property, 'id'>) => Promise<void>;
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
 solicitChecklistItem: (dealId: string, itemId: string, partyId?: string) => void;
 solicitAllPending: (dealId: string, partyId?: string) => void;
 updateChecklistFromDeal: (dealId: string, dealData: any) => void;
}

const noop = () => { };

const defaultContextValue: CRMContextType = {
 properties: [],
 setProperties: noop as any,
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
 addProperty: async () => {},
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
 solicitChecklistItem: noop,
 solicitAllPending: noop,
 updateChecklistFromDeal: noop,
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


const statusMapReverse: Record<string, LeadStatus> = {
 'NEW': 'Novo',
 'CONTACTED': 'Em Atendimento',
 'QUALIFIED': 'Qualificado',
 'PROPOSAL': 'Proposta Enviada',
 'NEGOTIATION': 'Em Negociação',
 'CONVERTED': 'Convertido',
 'LOST': 'Perdido'
};

const statusMap: Record<string, string> = {
 'Novo': 'NEW',
 'Em Atendimento': 'CONTACTED',
 'Qualificado': 'QUALIFIED',
 'Visita Agendada': 'QUALIFIED', // Visita agendada implica lead qualificado; backend não tem status VISIT_SCHEDULED
 'Em Negociação': 'NEGOTIATION',
 'Proposta Enviada': 'PROPOSAL',
 'Convertido': 'CONVERTED',
 'Perdido': 'LOST'
};

const roleToLeadType: Record<string, 'captacao' | 'compra_venda' | 'locacao'> = {
 owner: 'captacao',
 buyer: 'compra_venda',
 tenant: 'locacao',
};

const sourceMapReverse: Record<string, Lead['source']> = {
 'WEBSITE': 'Site',
 'REFERRAL': 'Indicacao',
 'SOCIAL': 'Redes Sociais',
 'MANUAL': 'Manual',
 'CAMPAIGN': 'Campanha',
 'OTHER': 'Outros',
};

const sourceMap: Record<string, string> = {
 'Site': 'WEBSITE',
 'Indicacao': 'REFERRAL',
 'Redes Sociais': 'SOCIAL',
 'Manual': 'MANUAL',
 'Campanha': 'CAMPAIGN',
 'Outros': 'OTHER',
};

const mapApiLeadToLead = (apiLead: ApiLead): Lead => {
 return {
 id: apiLead.id,
 displayId: apiLead.display_id,
 name: apiLead.name,
 email: apiLead.email,
 phone: apiLead.phone,
 property: apiLead.property_interest?.preferred_location || 'Interesse Geral',
 budget: apiLead.property_interest?.price_range?.max || 0,
 status: statusMapReverse[apiLead.status] || 'Novo',
 avatar: apiLead.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(apiLead.name)}&background=random`,
 date: apiLead.created_at,
 agentId: apiLead.assigned_broker_id,
 role: apiLead.role,
    isClient: apiLead.is_client,
    accountId: apiLead.account_id,
    leadType: apiLead.role ? roleToLeadType[apiLead.role] : undefined,
 source: apiLead.source ? sourceMapReverse[apiLead.source] : undefined,
 };
};

const propertyStatusMapReverse: Record<string, Property['status']> = {
 'prospecting': 'Em Captação',
 'in_portfolio': 'Em Portfólio',
 'published': 'Anunciado',
 'attending': 'Em Atendimento',
 'negotiating': 'Em Negociação',
 'proposal': 'Em Proposta',
 'analysis': 'Em Análise',
 'contract': 'Em Contrato',
 'rented': 'Alugado',
 'sold': 'Vendido',
 'administered': 'Em Administração',
 'rescission': 'Em Rescisão',
 'available': 'Disponível',
 'inactive': 'Inativo'
};

const propertyStatusMap: Record<string, BackendPropertyStatus> = {
 'Em Captação': 'prospecting',
 'Em Portfólio': 'in_portfolio',
 'Anunciado': 'published',
 'Em Atendimento': 'attending',
 'Em Negociação': 'negotiating',
 'Em Proposta': 'proposal',
 'Em Análise': 'analysis',
 'Em Contrato': 'contract',
 'Alugado': 'rented',
 'Vendido': 'sold',
 'Em Administração': 'administered',
 'Em Rescisão': 'rescission',
 'Disponível': 'available',
 'Inativo': 'inactive'
};

const extractPropertyImageFilename = (url?: string): string | undefined => {
 if (!url) return;
 try {
 const u = new URL(url, window.location.origin);
 const parts = u.pathname.split('/').filter(Boolean);
 const idx = parts.indexOf('toca-property-images');
 if (idx === -1) return;
 const rest = parts.slice(idx + 1).join('/');
 return rest || undefined;
 } catch {
 return;
 }
};

const mapPropertyDtoToProperty = (dto: PropertyDTO): Property => {
 const images = dto.media?.images?.map((img, idx) => ({
 url: img.url,
 description: img.description,
 order: img.order ?? idx,
 filename: img.filename ?? extractPropertyImageFilename(img.url),
 })) || [];

 return {
 id: dto.id,
 displayId: dto.display_id,
 title: dto.title,
 description: dto.description,
 address: {
 street: dto.address.street || '',
 number: dto.address.number || '',
 complement: dto.address.complement || '',
 neighborhood: dto.address.neighborhood || '',
 city: dto.address.city || '',
 state: dto.address.state || '',
 stateCode: dto.address.state_code || dto.address.stateCode || '',
 postalCode: dto.address.postal_code || '',
 country: dto.address.country || 'Brasil',
 countryCode: dto.address.country_code || dto.address.countryCode || 'BR',
 },
 price: dto.listing_type === 'sale' ? (dto.pricing.sale_price?.current_amount || 0) : (dto.pricing.rent_price?.current_amount || 0),
 condominiumFee: dto.pricing.condominium_fee?.current_amount || 0,
 propertyTax: dto.pricing.property_tax?.current_amount || 0,
 type: dto.property_type.charAt(0).toUpperCase() + dto.property_type.slice(1), // Capitalize
 status: propertyStatusMapReverse[dto.status] || 'Disponível',
 beds: dto.features.bedrooms,
 baths: dto.features.bathrooms,
 suites: dto.features.suites,
 parkingSpaces: dto.features.parking_spaces,
 area: dto.areas.total_area_m2,
 amenities: dto.amenities || [],
 image: images[0]?.url || dto.media?.images?.[0]?.url || 'https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&q=80&w=800&h=500', // Fallback
 images,
 videos: dto.media?.videos || [],
 ownerId: dto.owner?.id,
 owners: dto.owners?.map(o => ({ id: o.id, percentage: o.percentage })),
 capturingBrokers: dto.capturing_brokers?.map(b => ({ id: b.id, role: b.role, creci: b.creci })),
 intermediationContractId: dto.intermediation_contract_id,
 availableFor: dto.available_for,
 interestedLeads: dto.interested_leads?.map(l => ({ id: l.lead_id, date: l.interested_at, source: l.source })),
 activeDealId: dto.active_deal_id,
 partnershipPortfolio: dto.partnership_portfolio,
 publicationStatus: dto.publication_status || 'draft',
 listingType: dto.listing_type || 'sale',
 condition: dto.condition || 'used'
 };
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

 return {
 id: deal.id,
 displayId: deal.display_id,
 client: client?.name || 'Cliente Desconhecido',
 client_email: client?.email || '',
 client_phone: client?.phone || '',
 client_doc: (client as any)?.document || '',
 clientId: client?.id,
 property: property?.title || 'Imóvel Desconhecido',
 propertyId: property?.id,
 type: deal.type === 'SALE' ? 'Venda' : 'Locação',
 value: deal.value,
 stage: dealStatusReverseMap[deal.status] || 'Em Negociação',
 date: new Date(deal.updated_at).toLocaleDateString('pt-BR'),
 created_at: deal.created_at,
 avatarUrl: client?.avatar || '',
 alerts: [],
 brokerId: deal.broker_id
 };
};

export function CRMProvider({ children }: { children: ReactNode }) {
 const { isAuthenticated, user } = useAuth();

 const [properties, setProperties] = useState<Property[]>([]);
 const [contracts, setContracts] = useState<Contract[]>([]);
 const [deals, setDeals] = useState<EsteiraDeal[]>([]);
 const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
 const [isTicketsLoading, setIsTicketsLoading] = useState(false);
 const [ticketsError, setTicketsError] = useState<string | null>(null);
 const [leads, setLeads] = useState<Lead[]>([]);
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

 const mapChecklistDtoToLocal = (dto: ChecklistItemDTO): DocumentChecklistItem => ({
 id: dto.id,
 name: dto.name,
 category: dto.category as DocumentChecklistItem['category'],
 partyId: dto.party_id,
 status: dto.status.toLowerCase() as ChecklistItemStatus,
 required: dto.required,
 description: dto.description,
 rejectionReason: dto.rejection_reason,
 uploadedAt: dto.uploaded_at,
 reviewedAt: dto.reviewed_at,
 solicited: dto.solicited,
 solicitedAt: dto.solicited_at,
 fileUrl: dto.file_url,
 });

 const updateChecklistFromDeal = (dealId: string, dealData: any) => {
 if (dealData?.checklist) {
 setDealChecklists(prev => ({
 ...prev,
 [dealId]: (dealData.checklist as ChecklistItemDTO[]).map(mapChecklistDtoToLocal),
 }));
 }
 };

 const initDealChecklist = async (dealId: string, templateId: ChecklistTemplateId) => {
 const template = DEFAULT_CHECKLIST_TEMPLATES.find(t => t.id === templateId);
 if (!template) return;
 try {
 const response = await dealService.initChecklist(dealId, {
 items: template.items.map(item => ({
 name: item.name,
 category: item.category,
 required: item.required,
 description: item.description,
 })),
 });
 const deal = unwrapApiData<any>(response);
 updateChecklistFromDeal(dealId, deal);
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
 };

 const addChecklistItem = async (dealId: string, item: { name: string; category: DocumentChecklistItem['category']; required: boolean; description?: string; partyId?: string }) => {
 try {
 const response = await dealService.addChecklistItem(dealId, {
 name: item.name,
 category: item.category,
 party_id: item.partyId,
 required: item.required,
 description: item.description,
 });
 const deal = unwrapApiData<any>(response);
 updateChecklistFromDeal(dealId, deal);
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
 };

 const removeChecklistItem = async (dealId: string, itemId: string) => {
 try {
 const response = await dealService.removeChecklistItem(dealId, itemId);
 const deal = unwrapApiData<any>(response);
 updateChecklistFromDeal(dealId, deal);
 } catch (error) {
 console.error("Erro ao remover item:", error);
 setDealChecklists(prev => ({
 ...prev,
 [dealId]: (prev[dealId] || []).filter(i => i.id !== itemId),
 }));
 }
 };

 const updateChecklistItemStatus = async (dealId: string, itemId: string, status: ChecklistItemStatus, reason?: string) => {
 const statusMap: Record<string, string> = { pending: 'PENDING', uploaded: 'UPLOADED', approved: 'APPROVED', rejected: 'REJECTED' };
 try {
 const response = await dealService.updateChecklistItemStatus(dealId, itemId, {
 status: (statusMap[status] || status.toUpperCase()) as any,
 rejection_reason: reason,
 });
 const deal = unwrapApiData<any>(response);
 updateChecklistFromDeal(dealId, deal);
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
 };

 const solicitChecklistItem = async (dealId: string, itemId: string, partyId?: string) => {
 try {
 const response = await dealService.solicitChecklistItem(dealId, itemId, partyId);
 const deal = unwrapApiData<any>(response);
 updateChecklistFromDeal(dealId, deal);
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
 };

 const solicitAllPending = async (dealId: string, partyId?: string) => {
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
    await dealService.solicitChecklistItem(dealId, item.id, item.partyId);
 successCount++;
 } catch {
 // continue with next
 }
 }
 // Refresh from API
 try {
 const response = await dealService.getById(dealId);
 const deal = unwrapApiData<any>(response);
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
 };

 useEffect(() => {
    let isMounted = true;
    if (isAuthenticated && user?.current_company_id && !permissionsLoading) {
      // Execute in batches to prevent overwhelming the API (HTTP 429 Too Many Requests)
      const loadInitialData = async () => {
        try {
          if (!isMounted) return;
          // Batch 1: Core CRM data
          if (can('leads:read')) await fetchLeads();
          if (can('properties:read')) await fetchProperties();
          if (can('deals:read')) await fetchDeals();
          
          if (!isMounted) return;
          // Wait briefly between batches to allow API rate limits to reset
          await new Promise(resolve => setTimeout(resolve, 100));
          
          // Batch 2: Secondary data
          if (can('rentals:inspect')) await fetchTickets();
          await fetchAppointments();
          if (can('company:read_members')) await fetchBrokers();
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
 setDeals([]);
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

  const appointmentTypes: AppointmentType[] = ["Visita", "Reuniao", "Reunião", "Ligacao", "Assinatura", "Vistoria", "Lembrete", "Outro"];
 const appointmentStatuses: AppointmentStatus[] = ["Pendente", "Confirmado", "Concluido", "Cancelado", "Reagendado", "Agendado"];
 const defaultPriority: AppointmentPriority = "Media";

 const calcEndTime = (start: string) => {
 const parts = start.split(":");
 if (parts.length < 2) return "10:00";
 const h = Number(parts[0]);
 const m = Number(parts[1]);
 const endH = (Number.isFinite(h) ? h : 9) + 1;
 const endM = Number.isFinite(m) ? m : 0;
 return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
 };

 const normalizeAppointment = (apiApt: ApiAppointment, fallback?: Partial<Appointment>): Appointment => {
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
 location: fallback?.location || "",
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
 };

 const toUpdateAppointmentDTO = (updates: Partial<Appointment>): UpdateAppointmentDTO => {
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
 };

 const fetchTickets = async () => {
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
 };

 const fetchAppointments = async () => {
 try {
 const response = await calendarService.getAll();
 const appointmentsData = unwrapApiData<ApiAppointment[]>(response);
 if (Array.isArray(appointmentsData)) setAppointments(appointmentsData.map((a) => normalizeAppointment(a)));
 } catch (error: any) {
 console.error("Erro ao buscar agendamentos:", error.response?.data || error);
 }
 };

 const fetchDeals = async () => {
 try {
 const response = await dealService.getAll();
 const dealsData = unwrapApiData<any[]>(response);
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
         } catch {}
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
           const apiLead = await leadService.getById(id);
           if (apiLead?.id) fetchedLeads.push(mapApiLeadToLead(apiLead));
         } catch {}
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

 const mappedDeals = dealsData.map((d) => mapDealToEsteiraDeal(d, propertiesForMap, leadsForMap));
 setDeals(mappedDeals);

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
 };

 // Re-map deals when properties or leads change
  useEffect(() => {
    if (isAuthenticated && can('deals:read') && (properties.length > 0 || leads.length > 0)) {
      fetchDeals();
    }
  }, [properties.length, leads.length]); // Simple dependency check

 const fetchLeads = async () => {
 try {
 const response = await leadService.getAll({ limit: 1000, offset: 0 });
 const leadsData = unwrapApiData<ApiLead[]>(response);
 const mappedLeads = Array.isArray(leadsData) ? leadsData.map(l => mapApiLeadToLead(l)) : [];
 setLeads(mappedLeads);
 } catch (error) {
 console.error("Erro ao buscar leads:", error);
 }
 };

 const fetchProperties = async () => {
 try {
 const response = await propertyService.getAll({ limit: 1000, offset: 0 });
 const propertiesData = unwrapApiData<PropertyDTO[]>(response);
 if (Array.isArray(propertiesData)) {
 const mappedProperties = propertiesData.map(mapPropertyDtoToProperty);
 setProperties(mappedProperties);
 } else {
 console.error("Formato de resposta inesperado:", response.data);
 setProperties([]);
 }
 } catch (error) {
 console.error("Erro ao buscar propriedades:", error);
 }
 };

 const fetchContracts = async () => {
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
 };

 const mapTransactionDtoToTransaction = (dto: TransactionDTO): Transaction => ({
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
 });

 const fetchTransactions = async () => {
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
 };

 const createContractFromDeal = async (dealId: string, data: any) => {
 try {
 // Fetch deal to get details
 const response = await dealService.getById(dealId);
 const deal = unwrapApiData<any>(response);
 if (!deal) throw new Error("Deal not found");

 // Extract details
 const signers = deal.signers || [];
 const brokers = deal.broker_participations || [];
 const commissionPct = deal.commission || 6;
 const dealValue = deal.value || 0;
 const propertyId = deal.property_id;
 const ownerId = deal.owner_id;
 const clientId = deal.customer_id; // Mapping to tenant_party_id

 // 1. Create Contract
 const contractData = data || {
 deal_id: dealId,
 property_id: propertyId,
 client: clientId,
 value: dealValue,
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
 commission_pct: commissionPct,
 status: 'ACTIVE' // Start as active for simplicity in this flow
 };

 const newApiContract = await contractService.create(contractData as any);
 setContracts(prev => [...prev, newApiContract]);

 // 2. Update Deal Stage
 await moveDeal(dealId, 'Concluído');

 // 3. Update property status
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
 };

 const fetchBrokers = async () => {
    try {
      const response = await brokerService.getAll();
      const brokersData: BrokerDTO[] = response.data?.data || [];
      
            let mappedAgents: Agent[] = brokersData
              .map((b) => ({
                id: b.id,
                name: b.name,
                role: b.role,
                avatar: b.avatar,
              }));
            
          // If we had duplicate users with same email or something, deduplicate them
          mappedAgents = mappedAgents.filter((agent, index, self) =>
            index === self.findIndex((t) => (
              t.id === agent.id || (t.name === agent.name && t.name)
            ))
          );

      if (user?.current_company_id || user?.companies?.[0]?.id) {
        const companyId = user?.current_company_id || user?.companies?.[0]?.id;
        try {
          const members = await settingsService.listCompanyMembers(companyId);
          let allowedRoles = ['corretor']; // default fallback
          try {
            const rolePerms = await settingsService.getPermissions();
            const roulettePerm = rolePerms.permissions.find(p => p.id === 'leads:receive_roulette');
            if (roulettePerm) {
              allowedRoles = Object.entries(roulettePerm.roles)
                .filter(([_, hasPerm]) => hasPerm)
                .map(([role]) => {
                  // Admin and owner are always implicitly mapped if not explicitly defined
                  return role.toLowerCase();
                });
                
              // Manually push owner to allowedRoles if admin is there, to cover edge cases
              if (allowedRoles.includes('admin') && !allowedRoles.includes('owner')) {
                allowedRoles.push('owner');
              }
            }
          } catch (e) {
            console.error("Failed to fetch permissions for roulette roles", e);
          }
          
          let needsRefetch = false;
          
          // Sync profile changes and check for duplicates by email
          for (const m of members) {
            const existingBroker = brokersData.find(b => b.id === m.account_id || b.email === m.email);
            
            // Sync roles and names if they changed in Auth
            if (existingBroker) {
              const incomingRole = m.functional_role || m.profile;
              const expectedActive = m.profile !== 'removed'; // Any active member is a valid agent
              if (existingBroker.role !== incomingRole || existingBroker.name !== (m.name || m.email) || existingBroker.active !== expectedActive || existingBroker.avatar !== m.avatar_url) {
                await brokerService.update(existingBroker.id, {
                  name: m.name || m.email,
                  role: incomingRole, // Always sync the exact role from Auth
                  active: expectedActive,
                  avatar: m.avatar_url
                });
                needsRefetch = true;
              }
            } else if (
              m.profile !== 'removed'
            ) {
              await brokerService.create({
                id: m.account_id,
                name: m.name || m.email,
                role: m.functional_role || m.profile || 'corretor',
                email: m.email,
                avatar: m.avatar_url,
                active: true
              });
              needsRefetch = true;
            }
          }

          // Check for removed members
          for (const b of brokersData) {
            const stillInCompany = members.find(m => m.account_id === b.id || m.email === b.email);
            if (!stillInCompany && b.active !== false && b.role !== 'removed') {
              try {
                await brokerService.update(b.id, { role: 'removed', active: false });
                needsRefetch = true;
              } catch(e) {}
            }
          }
          
          if (needsRefetch) {
            const newRes = await brokerService.getAll();
            const newBrokersData = newRes.data?.data || [];
            mappedAgents = newBrokersData
                .filter((b) => b.active !== false)
              .map((b) => ({
                id: b.id,
                name: b.name,
                role: b.role,
                avatar: b.avatar,
              }));
          } else {
            // Apply filtering if no refetch was needed
            mappedAgents = mappedAgents.filter((b) => brokersData.find(br => br.id === b.id)?.active !== false);
          }
          
          // Re-sync active roulette agents directly with the latest state of eligible brokers
          try {
            const config = await leadService.getRouletteConfig();
            if (config && config.active_brokers) {
               // Only keep brokers that are still in the mappedAgents and allowed to receive roulette leads
               const validActiveBrokers = config.active_brokers.filter(brokerId => 
                 mappedAgents.some(agent => agent.id === brokerId && allowedRoles.includes((agent.role || '').toLowerCase()))
               );
               
               if (validActiveBrokers.length !== config.active_brokers.length) {
                await leadService.updateRouletteConfig({ active_brokers: validActiveBrokers });
              }
              // Update state to match backend
              setActiveRouletteAgentsState(validActiveBrokers);
            }
          } catch (e) {
            console.error("Failed to sync roulette active brokers", e);
          }
        } catch (e) {
          console.error("Failed to sync auth members to crm brokers", e);
        }
      }

      setAgents(mappedAgents);
    } catch (error) {
      console.error("Erro ao buscar corretores:", error);
    }
  };

 const [transactions, setTransactions] = useState<Transaction[]>([]);
 const [documents, setDocuments] = useState<ContractDocument[]>([]);

 // Audit Trail State
 const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);

 // Lead Roulette State
 const [isRouletteEnabled, setIsRouletteEnabledState] = useState(true);
 const [activeRouletteAgents, setActiveRouletteAgentsState] = useState<string[]>([]);

 // Fetch roulette config on auth
  useEffect(() => {
    if (isAuthenticated && can('leads:configure_roulette')) {
      fetchRouletteConfig();
    }
  }, [isAuthenticated, can]);

 const handleLeadAssigned = useCallback((event: any) => {
   if (!isAuthenticated) return;
   if (event.type !== "lead_assigned") return;

   const leadId = event.payload?.lead_id as string | undefined;
   const brokerId = event.payload?.broker_id as string | undefined;

   if (!leadId || !brokerId) return;

   setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, agentId: brokerId } : l)));
 }, [isAuthenticated, setLeads]);

 useWsSubscription("lead_assigned", handleLeadAssigned);

 const fetchRouletteConfig = async () => {
 try {
 const config = await leadService.getRouletteConfig();
 if (config) {
 setIsRouletteEnabledState(config.enabled);
 setActiveRouletteAgentsState(config.active_brokers || []);
 }
 } catch (error) {
 console.error("Erro ao buscar configuração da roleta:", error);
 }
 };

 const setIsRouletteEnabled = async (enabled: boolean, options?: { assignUnassignedLeads?: boolean }) => {
 setIsRouletteEnabledState(enabled);
 try {
 const payload: any = { enabled };
 if (enabled && options?.assignUnassignedLeads !== undefined) {
 payload.assign_unassigned_leads = options.assignUnassignedLeads;
 }
 await leadService.updateRouletteConfig(payload);
 } catch (error) {
 console.error("Erro ao atualizar status da roleta:", error);
 fetchRouletteConfig(); // Revert on error
 }
 };

 const setActiveRouletteAgents: React.Dispatch<React.SetStateAction<string[]>> = (action) => {
    setActiveRouletteAgentsState(prev => {
      const newAgents = typeof action === 'function' ? action(prev) : action;
      
      // Update backend optimistically without awaiting
      leadService.updateRouletteConfig({ active_brokers: newAgents }).catch(error => {
        console.error("Erro ao atualizar agentes da roleta:", error);
        fetchRouletteConfig(); // Revert on error
      });
      
      return newAgents;
    });
  };

 const addLead = async (lead: Lead) => {
 // Logic moved to backend. Frontend only sends data.
 // If agentId is not provided, backend handles roulette if enabled.

 try {
 // Map leadType to backend role
 const leadTypeToRole: Record<string, 'owner' | 'buyer' | 'tenant' | undefined> = {
 captacao: 'owner',
 compra_venda: 'buyer',
 locacao: 'tenant',
 };

 const dto: CreateLeadDTO = {
 name: lead.name,
 email: lead.email,
 phone: lead.phone,
 avatar: lead.avatar,
 status: (statusMap[lead.status as string] || 'NEW') as any,
 source: (lead.source ? sourceMap[lead.source] || 'MANUAL' : 'MANUAL') as any,
 assigned_broker_id: lead.agentId || undefined, // Send the selected agentId, or let backend decide
 role: lead.leadType ? leadTypeToRole[lead.leadType] : undefined,
 property_interest: {
 type: 'OTHER',
 preferred_location: lead.property || 'Interesse Geral',
 price_range: { min: 0, max: lead.budget }
 }
 };

 // Unwrap the response if needed (service might return the wrapper)
 const newApiLead = await leadService.create(dto);
 const leadData = unwrapApiData<ApiLead>(newApiLead);
 const newLead = mapApiLeadToLead(leadData);
 setLeads(prev => [newLead, ...prev]);

 // Show success notification
 toast.success(`Lead "${newLead.name}" criado com sucesso!`);
 } catch (error: any) {
 console.error("Erro ao criar lead:", error);

 // Handle specific error cases
 if (error.response?.status === 403) {
 toast.error("Você não tem permissão para criar leads. Verifique se está logado com uma empresa selecionada.");
 } else if (error.response?.status === 401) {
 toast.error("Sessão expirada. Por favor, faça login novamente.");
 // Optionally redirect to login
 setTimeout(() => {
 window.location.href = '/login';
 }, 3000);
 } else if (error.response?.status === 400) {
 toast.error("Dados inválidos. Verifique os campos preenchidos.");
 } else {
 toast.error("Erro ao criar lead. Tente novamente mais tarde.");
 }
 }
 };

 const updateLead = async (id: string, updates: Partial<Lead>, apiDto?: UpdateLeadDTO) => {
 setLeads(prev => prev.map(lead => lead.id === id ? { ...lead, ...updates } : lead));

 try {
 // If caller provides a pre-built API DTO, use it directly (avoids double API calls)
 if (apiDto) {
 await leadService.update(id, apiDto);
 return;
 }

 // Otherwise, build DTO from frontend Lead fields
 const dto: UpdateLeadDTO = {};
 if (updates.name) dto.name = updates.name;
 if (updates.email) dto.email = updates.email;
 if (updates.phone) dto.phone = updates.phone;
 if (updates.source) dto.source = (sourceMap[updates.source] || 'MANUAL') as any;
 if (updates.status) dto.status = (statusMap[updates.status as string] || 'NEW') as any;
 if (updates.agentId !== undefined) dto.assigned_broker_id = updates.agentId;

 // Map leadType → role for backend
 if (updates.leadType) {
 const leadTypeToRole: Record<string, 'owner' | 'buyer' | 'tenant'> = {
 captacao: 'owner', compra_venda: 'buyer', locacao: 'tenant',
 };
 dto.role = leadTypeToRole[updates.leadType];
 }

 if (updates.budget !== undefined || updates.property !== undefined) {
 const currentLead = leads.find(l => l.id === id);
 const isCaptacao = updates.leadType === 'captacao' || currentLead?.leadType === 'captacao';

 if (isCaptacao) {
 dto.captacao_property_id = updates.property || currentLead?.property;
 // Also set the role to owner if not set
 dto.role = 'owner';
 } else {
 dto.property_interest = {
 type: 'OTHER',
 preferred_location: updates.property || currentLead?.property,
 price_range: { min: 0, max: updates.budget || currentLead?.budget || 0 }
 };
 }
 }

 await leadService.update(id, dto);
 } catch (error) {
 console.error("Erro ao atualizar lead:", error);
 fetchLeads();
 }
 };

 const updateLeadStatus = async (id: string, status: LeadStatus) => {
 setLeads(prev => prev.map(lead => {
 if (lead.id === id) {
 return { ...lead, status };
 }
 return lead;
 }));

 try {
 await leadService.updateStatus(id, (statusMap[status] || 'NEW') as any);
 } catch (error) {
 console.error("Erro ao atualizar status do lead:", error);
 fetchLeads();
 }
 };

 const inviteClient = async (id: string) => {
 try {
 await leadService.inviteClient(id);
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
 };

 const addTransaction = async (t: Transaction) => {
 try {
 const dto: CreateTransactionDTO = {
 contract_id: t.contractId,
 type: t.type,
 description: t.description,
 value: t.value,
 date: new Date(t.date).toISOString(),
 status: t.status,
 due_date: t.dueDate ? new Date(t.dueDate).toISOString() : undefined,
 payment_date: t.paymentDate ? new Date(t.paymentDate).toISOString() : undefined,
 payment_method: t.paymentMethod || undefined,
 category: t.category,
 month: t.month,
 gross_value: t.grossValue,
 admin_fee: t.adminFee,
 maintenance_deductions: t.maintenanceDeductions,
 utility_deductions: t.utilityDeductions,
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
 };

 const updateTransaction = async (id: string, updates: Partial<Transaction>) => {
 // Optimistic update
 const oldTx = transactions.find(t => t.id === id);
 setTransactions(prev => prev.map(t => t.id === id ? { ...t, ...updates } : t));

 try {
 const dto: UpdateTransactionDTO = {};
 if (updates.type !== undefined) dto.type = updates.type;
 if (updates.description !== undefined) dto.description = updates.description;
 if (updates.value !== undefined) dto.value = updates.value;
 if (updates.date !== undefined) dto.date = updates.date;
 if (updates.status !== undefined) dto.status = updates.status;
 if (updates.dueDate !== undefined) dto.due_date = updates.dueDate;
 if (updates.paymentDate !== undefined) dto.payment_date = updates.paymentDate;
 if (updates.paymentMethod !== undefined) dto.payment_method = updates.paymentMethod;
 if (updates.category !== undefined) dto.category = updates.category;
 if (updates.month !== undefined) dto.month = updates.month;
 if (updates.grossValue !== undefined) dto.gross_value = updates.grossValue;
 if (updates.adminFee !== undefined) dto.admin_fee = updates.adminFee;
 if (updates.maintenanceDeductions !== undefined) dto.maintenance_deductions = updates.maintenanceDeductions;
 if (updates.utilityDeductions !== undefined) dto.utility_deductions = updates.utilityDeductions;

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
 };

 const deleteTransaction = async (id: string) => {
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
 };

 const updatePropertyStatus = async (id: string, status: Property['status']) => {
 await updateProperty(id, { status });
 };

 const propertyTypeMap: Record<string, string> = {
 'Apartamento': 'apartment',
 'Casa': 'house',
 'Terreno': 'land',
 'Comercial': 'commercial',
 // Fallbacks for direct lowercase matches
 'apartment': 'apartment',
 'house': 'house',
 'land': 'land',
 'commercial': 'commercial'
 };

 const addProperty = async (property: Omit<Property, 'id'>) => {
 // Optimistic update
 const tempId = `P-TEMP-${Date.now()}`;
 const newProperty: Property = {
 ...property,
 id: tempId,
 };
 setProperties(prev => [newProperty, ...prev]);

 try {
 // Map frontend type to backend type
 const backendType = propertyTypeMap[property.type] || 'apartment';

 const dto: CreatePropertyDTO = {
 title: property.title,
 description: property.description || property.title,
 status: propertyStatusMap[property.status] || 'prospecting',
 property_type: backendType as any,
 listing_type: 'sale', // Default or add to frontend interface
 condition: 'used', // Default
 publication_status: 'draft', // Default
 address: {
 street: property.address.street,
 number: property.address.number,
 complement: property.address.complement || '',
 neighborhood: property.address.neighborhood,
 city: property.address.city,
 state: property.address.state,
 stateCode: property.address.stateCode,
 postal_code: property.address.postalCode,
 country: property.address.country || 'Brasil',
 countryCode: property.address.countryCode || 'BR',
 formatted_address: formatPropertyAddress(property.address)
 } as any,
 pricing: {
 sale_price: {
 current_amount: property.price,
 original_amount: property.price, // Required by backend
 currency: 'BRL' // Required by backend
 },
 condominium_fee: property.condominiumFee ? {
 current_amount: property.condominiumFee,
 original_amount: property.condominiumFee,
 currency: 'BRL'
 } : undefined,
 property_tax: property.propertyTax ? {
 current_amount: property.propertyTax,
 original_amount: property.propertyTax,
 currency: 'BRL'
 } : undefined
 },
 areas: {
 total_area_m2: property.area,
 usable_area_m2: property.area
 },
 features: {
 bedrooms: property.beds,
 bathrooms: property.baths,
 suites: property.suites || 0,
 parking_spaces: property.parkingSpaces || 0
 },
 amenities: property.amenities || [],
 media: {
 images: (() => {
 const imgs = (property.images || [])
 .filter(img => img.url && !img.url.startsWith('blob:'))
 .map((img, idx) => ({
 url: img.url,
 description: img.description,
 order: img.order ?? idx,
 }));
 if (imgs.length > 0) return imgs;
 if (property.image) return [{ url: property.image, order: 0 }];
 return [];
 })(),
 videos: (property.videos || []).filter(v => v.url),
 },
 owners: property.owners?.map(o => ({ id: o.id, type: 'person', percentage: o.percentage })),
 capturing_brokers: property.capturingBrokers?.map(b => ({ id: b.id, role: b.role as any, creci: b.creci })),
 intermediation_contract_id: property.intermediationContractId,
 available_for: property.availableFor as any,
 partnership_portfolio: property.partnershipPortfolio
 };

 const response = await propertyService.create(dto);
 const responseData = unwrapApiData<PropertyDTO>(response);
 const createdProp = mapPropertyDtoToProperty(responseData);

 // Replace temp with real
 setProperties(prev => prev.map(p => p.id === tempId ? createdProp : p));

 // Sincronizar o lead (proprietário) com o imóvel recém criado
 if (dto.owners && dto.owners.length > 0) {
 for (const owner of dto.owners) {
 const ownerLead = leads.find(l => l.id === owner.id);
 // Atualiza o lead com o ID do imóvel recém-criado
 if (ownerLead && ownerLead.property !== createdProp.id) {
 await updateLead(owner.id, { property: createdProp.id, leadType: 'captacao' });
 }
 }
 }

 setAuditLog(prev => [...prev, {
 id: `AUD-${Date.now()}-pa`,
 entityType: 'property',
 entityId: createdProp.id,
 action: 'criacao',
 changes: [
 { field: 'Titulo', oldValue: '', newValue: createdProp.title },
 { field: 'Status', oldValue: '', newValue: createdProp.status },
 { field: 'Tipo', oldValue: '', newValue: createdProp.type },
 ],
 timestamp: new Date().toISOString(),
 user: 'Usuario Atual',
 }]);

 toast.success("Imóvel criado com sucesso!");
 } catch (error) {
 console.error("Erro ao criar imóvel:", error);
 setProperties(prev => prev.filter(p => p.id !== tempId));
 toast.error("Erro ao criar imóvel. Verifique os dados.");
 }
 };

 const updateProperty = async (id: string, updates: Partial<Property>) => {
 setProperties(prev => {
 const oldProp = prev.find(p => p.id === id);
 if (oldProp) {
 const changes: { field: string; oldValue: string; newValue: string }[] = [];
 const skipFields = ['id', 'image', 'images', 'videos', 'avatarUrl'];
 for (const key of Object.keys(updates)) {
 if (skipFields.includes(key)) continue;
 const oldVal = (oldProp as any)[key];
 const newVal = (updates as any)[key];
 if (String(oldVal ?? '') !== String(newVal ?? '')) {
 const label = FIELD_LABELS[key] || key;
 changes.push({
 field: label,
 oldValue: oldVal != null ? String(oldVal) : '',
 newValue: newVal != null ? String(newVal) : '',
 });
 }
 }
 if (changes.length > 0) {
 const isStatusChange = 'status' in updates && updates.status !== oldProp.status;
 setAuditLog(prevLog => [...prevLog, {
 id: `AUD-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
 entityType: 'property',
 entityId: id,
 action: isStatusChange ? 'status_change' : 'edicao',
 changes,
 timestamp: new Date().toISOString(),
 user: 'Usuario Atual',
 }]);
 }
 }
 return prev.map(p => p.id === id ? { ...p, ...updates } : p);
 });

 try {
 const oldProp = properties.find(p => p.id === id);
 if (!oldProp) throw new Error("Property not found");

 // The backend uses the same struct for Create and Update (UpdatePropertyRequest = CreatePropertyRequest)
 // This means all `binding:"required"` fields from creation must be provided in the PUT request.
 // So we build a full DTO instead of a partial one.

 const dto: UpdatePropertyDTO = {
 title: updates.title !== undefined ? updates.title : oldProp.title,
 description: updates.description !== undefined ? updates.description : (oldProp.description || oldProp.title),
 status: propertyStatusMap[updates.status !== undefined ? updates.status : oldProp.status] || 'prospecting',
 publication_status: updates.publicationStatus !== undefined ? updates.publicationStatus : (oldProp.publicationStatus || 'draft'),
 property_type: (propertyTypeMap[updates.type !== undefined ? updates.type : oldProp.type] || 'apartment') as any,
 listing_type: updates.listingType !== undefined ? updates.listingType : (oldProp.listingType || 'sale'),
 condition: updates.condition !== undefined ? updates.condition : (oldProp.condition || 'used'),
 address: updates.address ? {
 street: updates.address.street,
 number: updates.address.number,
 complement: updates.address.complement || '',
 neighborhood: updates.address.neighborhood,
 city: updates.address.city,
 state: updates.address.state,
 stateCode: updates.address.stateCode,
 postal_code: updates.address.postalCode,
 country: updates.address.country || 'Brasil',
 countryCode: updates.address.countryCode || 'BR',
 formatted_address: formatPropertyAddress(updates.address)
 } as any : {
 street: oldProp.address.street,
 number: oldProp.address.number,
 complement: oldProp.address.complement || '',
 neighborhood: oldProp.address.neighborhood,
 city: oldProp.address.city,
 state: oldProp.address.state,
 stateCode: oldProp.address.stateCode,
 postal_code: oldProp.address.postalCode,
 country: oldProp.address.country || 'Brasil',
 countryCode: oldProp.address.countryCode || 'BR',
 } as any,
 pricing: {
 sale_price: { current_amount: updates.price ?? oldProp.price, original_amount: updates.price ?? oldProp.price, currency: 'BRL' },
 condominium_fee: (updates.condominiumFee !== undefined || oldProp.condominiumFee !== undefined) ? { current_amount: updates.condominiumFee ?? oldProp.condominiumFee ?? 0, original_amount: updates.condominiumFee ?? oldProp.condominiumFee ?? 0, currency: 'BRL' } : undefined,
 property_tax: (updates.propertyTax !== undefined || oldProp.propertyTax !== undefined) ? { current_amount: updates.propertyTax ?? oldProp.propertyTax ?? 0, original_amount: updates.propertyTax ?? oldProp.propertyTax ?? 0, currency: 'BRL' } : undefined,
 },
 areas: {
 total_area_m2: updates.area !== undefined ? updates.area : oldProp.area,
 usable_area_m2: updates.area !== undefined ? updates.area : oldProp.area
 },
 features: {
 bedrooms: updates.beds !== undefined ? updates.beds : oldProp.beds,
 bathrooms: updates.baths !== undefined ? updates.baths : oldProp.baths,
 suites: updates.suites !== undefined ? updates.suites : (oldProp.suites || 0),
 parking_spaces: updates.parkingSpaces !== undefined ? updates.parkingSpaces : (oldProp.parkingSpaces || 0)
 } as any,
 amenities: updates.amenities !== undefined ? updates.amenities : oldProp.amenities,
 };

 const finalImages = updates.images !== undefined ? updates.images : oldProp.images;
 const finalVideos = updates.videos !== undefined ? updates.videos : oldProp.videos;
 dto.media = {
 images: (() => {
 const imgs = (finalImages || [])
 .filter(img => img.url && !img.url.startsWith('blob:'))
 .map((img, idx) => ({
 url: img.url,
 description: img.description,
 order: img.order ?? idx,
 }));
 if (imgs.length > 0) return imgs;
 if (updates.image || oldProp.image) return [{ url: updates.image ?? oldProp.image, order: 0 }];
 return [];
 })(),
 videos: (finalVideos || []).filter(v => v.url),
 };

 const finalOwners = updates.owners !== undefined ? updates.owners : oldProp.owners;
 if (finalOwners && finalOwners.length > 0) {
 dto.owners = finalOwners.map(o => ({
 id: o.id,
 type: "person",
 percentage: o.percentage || 0
 }));
 dto.owner = {
 id: finalOwners[0].id,
 type: "person",
 percentage: finalOwners[0].percentage || 0
 };
 } else {
 dto.owners = [];
 dto.owner = { id: "", type: "person" };
 }

 const finalBrokers = updates.capturingBrokers !== undefined ? updates.capturingBrokers : oldProp.capturingBrokers;
 if (finalBrokers && finalBrokers.length > 0) {
 dto.capturing_brokers = finalBrokers.map(b => ({
 id: b.id,
 role: b.role as any,
 captured_at: new Date().toISOString()
 }));
 dto.broker = { id: finalBrokers[0].id };
 } else {
 dto.capturing_brokers = [];
 dto.broker = { id: "" };
 }

 await propertyService.update(id, dto);

 // Sincronizar o lead (proprietário) com o imóvel recém adicionado
 if (dto.owners && dto.owners.length > 0) {
 for (const owner of dto.owners) {
 const ownerLead = leads.find(l => l.id === owner.id);
 // Atualiza apenas se o lead ainda não estiver vinculado a este imóvel
 if (ownerLead && ownerLead.property !== id) {
 await updateLead(owner.id, { property: id, leadType: 'captacao' });
 }
 }
 }

 // Re-fetch to guarantee latest sync
 await fetchProperties();

 toast.success("Imóvel atualizado com sucesso!");
 } catch (error) {
 console.error("Erro ao atualizar imóvel:", error);
 toast.error("Erro ao atualizar imóvel.");
 fetchProperties();
 }
 };

 const createContract = async (contractData: CreateContractRequest) => {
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
 };

 const addDeal = async (deal: Omit<EsteiraDeal, 'id' | 'date'> & { parties?: CreatePartyDTO[] }) => {
 // Find IDs (try by ID first, then by Name/Title for backward compatibility)
 const property = properties.find(p => p.id === deal.property || p.title === deal.property);
 const client = leads.find(l => l.id === deal.client || l.name === deal.client);

 if (!property || !client) {
 toast.error("Imóvel ou Cliente não encontrado para criar o negócio.");
 return;
 }

 try {
 const dto: CreateDealDTO = {
      type: deal.type === 'Venda' ? 'SALE' : 'RENT',
      property_id: property.id,
      owner_id: property.ownerId || 'unknown',
      customer_id: client.id,
      broker_id: user?.id || 'unknown',
      value: deal.value,
      customer_name: client.name,
      customer_email: client.email,
      customer_account_id: client.accountId,
      customer_role: client.role === 'buyer' ? 'comprador' : (client.role === 'tenant' ? 'locatario' : undefined)
    };

    if (deal.parties && deal.parties.length > 0) {
      dto.parties = deal.parties;
    }

 await dealService.create(dto);
 fetchDeals();
 toast.success("Negócio criado com sucesso!");
 } catch (error: any) {
 console.error("Erro ao criar negócio:", error);
 const raw =
  error.response?.data?.message ||
  error.response?.data?.error ||
  error.message ||
  "Erro ao criar negócio.";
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
 };

 const updateDeal = async (id: string, updates: Partial<EsteiraDeal>) => {
 // Only status update is supported via API currently for this simplified flow
 if (updates.stage) {
 moveDeal(id, updates.stage);
 }
 // Other updates would require a full update endpoint in backend
 };

 const deleteDeal = async (id: string) => {
 try {
 await dealService.delete(id);
 setDeals(prev => prev.filter(d => d.id !== id));
 toast.success("Negócio removido.");
 } catch (error) {
 console.error("Erro ao remover negócio:", error);
 toast.error("Erro ao remover negócio.");
 }
 };

 const moveDeal = async (id: string, toStage: DealStage) => {
 setDeals(prev => prev.map(d => d.id === id ? { ...d, stage: toStage } : d));

 try {
 const status = dealStatusMap[toStage];
 if (status) {
 await dealService.updateStatus(id, { status });
 }
 } catch (error: any) {
  console.error("Erro ao mover negócio:", error);
  fetchDeals(); // Revert
  const raw =
   error.response?.data?.message ||
   error.response?.data?.error ||
   error.message ||
   "Erro ao atualizar etapa.";
  if (typeof raw === "string" && raw === "proposal must be accepted before advancing") {
   toast.error("A proposta precisa estar aprovada pelas partes antes de avançar.");
   return;
  }
  if (typeof raw === "string" && raw === "spouse required before advancing") {
   toast.error("É necessário cadastrar o cônjuge (ou marcar “Sem cônjuge”) para as partes primárias antes de avançar.");
   return;
  }
  toast.error(raw);
 }
 };

 const addProposal = async (dealId: string, proposal: AddProposalDTO) => {
 try {
 await dealService.addProposal(dealId, proposal);
 toast.success("Proposta adicionada com sucesso!");
 // Optionally refresh deals if needed, though proposals aren't in the list view
 } catch (error) {
 console.error("Erro ao adicionar proposta:", error);
 toast.error("Erro ao adicionar proposta.");
 }
 };

 const updateDueDiligence = async (dealId: string, data: UpdateDueDiligenceDTO) => {
 try {
 await dealService.updateDueDiligence(dealId, data);
 toast.success("Due Diligence atualizada!");
 } catch (error) {
 console.error("Erro ao atualizar Due Diligence:", error);
 toast.error("Erro ao atualizar Due Diligence.");
 }
 };

 const updatePartyDueDiligence = async (dealId: string, partyId: string, data: UpdateDueDiligenceDTO) => {
  try {
   await dealService.updatePartyDueDiligence(dealId, partyId, data);
   toast.success("Due Diligence atualizada!");
  } catch (error) {
   console.error("Erro ao atualizar Due Diligence:", error);
   toast.error("Erro ao atualizar Due Diligence.");
  }
 };

 const addSigner = async (dealId: string, signer: AddSignerDTO) => {
 try {
 await dealService.addSigner(dealId, signer);
 toast.success("Assinante adicionado!");
 } catch (error) {
 console.error("Erro ao adicionar assinante:", error);
 toast.error("Erro ao adicionar assinante.");
 }
 };

 const updateSignerStatus = async (dealId: string, signerId: string, status: 'PENDING' | 'SIGNED' | 'REJECTED') => {
 try {
 await dealService.updateSignerStatus(dealId, signerId, { status });
 toast.success("Status do assinante atualizado!");
 } catch (error) {
 console.error("Erro ao atualizar status do assinante:", error);
 toast.error("Erro ao atualizar status do assinante.");
 }
 };

 const inviteSigner = async (dealId: string, signerId: string) => {
 try {
 await dealService.inviteSigner(dealId, signerId);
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
 };

 const addPartyToDeal = async (dealId: string, party: CreatePartyDTO) => {
  try {
   await dealService.addParty(dealId, party);
   toast.success("Parte adicionada!");
  } catch (error) {
   console.error("Erro ao adicionar parte:", error);
   toast.error("Erro ao adicionar parte.");
  }
 };

 const removePartyFromDeal = async (dealId: string, partyId: string) => {
  try {
   await dealService.removeParty(dealId, partyId);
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
 };

 const setPartyPrimary = async (dealId: string, partyId: string) => {
  try {
   await dealService.setPartyPrimary(dealId, partyId);
   toast.success("Parte primária atualizada!");
  } catch (error) {
   console.error("Erro ao atualizar parte primária:", error);
   toast.error("Erro ao atualizar parte primária.");
  }
 };

 const updateParty = async (dealId: string, partyId: string, data: any) => {
  try {
   await dealService.updateParty(dealId, partyId, data);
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
 };

 const updatePartyRole = async (dealId: string, partyId: string, role: PartyRole) => {
  await updateParty(dealId, partyId, { role });
 };

 const addTicket = async (ticket: Omit<MaintenanceTicket, 'id' | 'date'>) => {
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
 };

 const updateTicket = async (id: string, updates: Partial<MaintenanceTicket>) => {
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
 };

 const mapDocDTO = (d: DocumentDTO): ContractDocument => ({
 id: d.id,
 contractId: d.contract_id || '',
 name: d.name,
 category: d.category as DocumentCategory,
 fileType: d.file_type,
 fileSize: d.file_size,
 uploadDate: d.upload_date,
 uploadedBy: d.uploaded_by,
 status: (d.status === 'pendente' ? 'pendente_assinatura' : d.status) as DocumentStatus,
 signers: (d.signers || []).map(s => ({ ...s, signedAt: s.signed_at })),
 expiresAt: d.expires_at,
 notes: d.notes,
 });

 const fetchDocumentsByContract = async (contractId: string): Promise<ContractDocument[]> => {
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
 };

 const fetchDocuments = async () => {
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
 };

 const addDocument = async (dto: CreateDocumentDTO) => {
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
 };

 const updateDocument = async (id: string, updates: UpdateDocumentDTO) => {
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
 };

 const deleteDocument = async (id: string) => {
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
 };

 const getAuditLog = (entityId?: string, entityType?: AuditLogEntry['entityType']): AuditLogEntry[] => {
 if (!entityId && !entityType) return [...auditLog].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
 return auditLog
 .filter(e => (!entityId || e.entityId === entityId) && (!entityType || e.entityType === entityType))
 .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
 };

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

 const addCharge = async (data: CreateChargeDTO) => {
 try {
 const response = await chargeService.create(data);
 const newCharge = unwrapApiData<Charge>(response);
 setCharges(prev => [newCharge, ...prev]);
 toast.success("Cobrança criada com sucesso!");
 } catch (error) {
 console.error("Erro ao criar cobrança:", error);
 toast.error("Erro ao criar cobrança.");
 }
 };

 const markChargePaid = async (id: string, data: MarkPaidDTO) => {
 try {
 const response = await chargeService.markPaid(id, data);
 const updated = unwrapApiData<Charge>(response);
 setCharges(prev => prev.map(c => c.id === id ? updated : c));
 setOverdueCharges(prev => prev.filter(c => c.id !== id));
 toast.success("Pagamento registrado!");
 } catch (error) {
 console.error("Erro ao registrar pagamento:", error);
 toast.error("Erro ao registrar pagamento.");
 }
 };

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

 const addTransfer = async (data: CreateTransferDTO) => {
 try {
 const response = await transferService.create(data);
 const newTransfer = unwrapApiData<OwnerTransfer>(response);
 setTransfers(prev => [newTransfer, ...prev]);
 toast.success("Repasse criado com sucesso!");
 } catch (error) {
 console.error("Erro ao criar repasse:", error);
 toast.error("Erro ao criar repasse.");
 }
 };

 const approveTransfer = async (id: string) => {
 try {
 const response = await transferService.approve(id);
 const updated = unwrapApiData<OwnerTransfer>(response);
 setTransfers(prev => prev.map(t => t.id === id ? updated : t));
 toast.success("Repasse aprovado!");
 } catch (error) {
 console.error("Erro ao aprovar repasse:", error);
 toast.error("Erro ao aprovar repasse.");
 }
 };

 const processTransfer = async (id: string) => {
 try {
 const response = await transferService.process(id);
 const updated = unwrapApiData<OwnerTransfer>(response);
 setTransfers(prev => prev.map(t => t.id === id ? updated : t));
 toast.success("Repasse processado!");
 } catch (error) {
 console.error("Erro ao processar repasse:", error);
 toast.error("Erro ao processar repasse.");
 }
 };

 // === Collections (Inadimplência) ===
 const fetchCollections = async () => {
 try {
 const response = await collectionService.getAll();
 const data = unwrapApiData<Collection[]>(response);
 if (Array.isArray(data)) setCollections(data);
 } catch (error) {
 console.error("Erro ao buscar inadimplências:", error);
 }
 };

 const addCollection = async (data: CreateCollectionDTO) => {
 try {
 const response = await collectionService.create(data);
 const newCollection = unwrapApiData<Collection>(response);
 setCollections(prev => [newCollection, ...prev]);
 toast.success("Caso de inadimplência criado!");
 } catch (error) {
 console.error("Erro ao criar inadimplência:", error);
 toast.error("Erro ao criar caso de inadimplência.");
 }
 };

 const updateCollectionFn = async (id: string, data: UpdateCollectionDTO) => {
 try {
 const response = await collectionService.update(id, data);
 const updated = unwrapApiData<Collection>(response);
 setCollections(prev => prev.map(c => c.id === id ? updated : c));
 toast.success("Inadimplência atualizada!");
 } catch (error) {
 console.error("Erro ao atualizar inadimplência:", error);
 toast.error("Erro ao atualizar inadimplência.");
 }
 };

 const addCollectionAction = async (id: string, data: AddActionDTO) => {
 try {
 const response = await collectionService.addAction(id, data);
 const updated = unwrapApiData<Collection>(response);
 setCollections(prev => prev.map(c => c.id === id ? updated : c));
 toast.success("Ação registrada!");
 } catch (error) {
 console.error("Erro ao adicionar ação:", error);
 toast.error("Erro ao registrar ação.");
 }
 };

 const processDelinquency = async () => {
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
 };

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

 const addKey = async (data: CreateKeyDTO) => {
 try {
 const response = await keyService.create(data);
 const newKey = unwrapApiData<Key>(response);
 setKeys(prev => [newKey, ...prev]);
 toast.success("Chave cadastrada!");
 } catch (error) {
 console.error("Erro ao cadastrar chave:", error);
 toast.error("Erro ao cadastrar chave.");
 }
 };

 const deleteKeyFn = async (id: string) => {
 try {
 await keyService.delete(id);
 setKeys(prev => prev.filter(k => k.id !== id));
 toast.success("Chave removida.");
 } catch (error) {
 console.error("Erro ao remover chave:", error);
 toast.error("Erro ao remover chave.");
 }
 };

 const checkoutKey = async (id: string, person: string) => {
 try {
 const response = await keyService.checkout(id, person);
 const updated = unwrapApiData<Key>(response);
 setKeys(prev => prev.map(k => k.id === id ? updated : k));
 toast.success("Chave retirada!");
 } catch (error) {
 console.error("Erro ao retirar chave:", error);
 toast.error("Erro ao retirar chave.");
 }
 };

 const checkinKey = async (id: string) => {
 try {
 const response = await keyService.checkin(id);
 const updated = unwrapApiData<Key>(response);
 setKeys(prev => prev.map(k => k.id === id ? updated : k));
 toast.success("Chave devolvida!");
 } catch (error) {
 console.error("Erro ao devolver chave:", error);
 toast.error("Erro ao devolver chave.");
 }
 };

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

 const addInspection = async (data: CreateInspectionDTO) => {
 try {
 const response = await inspectionService.create(data);
 const newInspection = unwrapApiData<Inspection>(response);
 setInspections(prev => [newInspection, ...prev]);
 toast.success("Vistoria criada!");
 } catch (error) {
 console.error("Erro ao criar vistoria:", error);
 toast.error("Erro ao criar vistoria.");
 }
 };

 const updateInspectionFn = async (id: string, data: UpdateInspectionDTO) => {
 try {
 const response = await inspectionService.update(id, data);
 const updated = unwrapApiData<Inspection>(response);
 setInspections(prev => prev.map(i => i.id === id ? updated : i));
 toast.success("Vistoria atualizada!");
 } catch (error) {
 console.error("Erro ao atualizar vistoria:", error);
 toast.error("Erro ao atualizar vistoria.");
 }
 };

 const deleteInspectionFn = async (id: string) => {
 try {
 await inspectionService.delete(id);
 setInspections(prev => prev.filter(i => i.id !== id));
 toast.success("Vistoria removida.");
 } catch (error) {
 console.error("Erro ao remover vistoria:", error);
 toast.error("Erro ao remover vistoria.");
 }
 };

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

 const addAppointment = async (apt: Omit<Appointment, 'id' | 'createdAt'>) => {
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
 };

 const updateAppointment = async (id: string, updates: Partial<Appointment>) => {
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
 };

 const deleteAppointment = async (id: string) => {
 try {
 await calendarService.delete(id);
 setAppointments(prev => prev.filter(a => a.id !== id));
 toast.success("Agendamento removido.");
 } catch (error) {
 console.error("Erro ao remover agendamento:", error);
 toast.error("Erro ao remover agendamento.");
 }
 };

 return (
 <CRMContext.Provider value={{
 properties, setProperties,
 contracts, setContracts,
 leads,
    setLeads,
    agents,
    refreshBrokers: fetchBrokers,
    transactions, addTransaction, updateTransaction, deleteTransaction,
 updatePropertyStatus, createContract, createContractFromDeal, addProperty, updateProperty,
 isRouletteEnabled, setIsRouletteEnabled,
 activeRouletteAgents, setActiveRouletteAgents,
 addLead, updateLead, updateLeadStatus, inviteClient,
 deals, addDeal, updateDeal, deleteDeal, moveDeal,
 addProposal, updateDueDiligence, updatePartyDueDiligence, addSigner, updateSignerStatus, inviteSigner,
 addPartyToDeal, removePartyFromDeal, setPartyPrimary, updatePartyRole, updateParty,
 tickets, isTicketsLoading, ticketsError, reloadTickets: fetchTickets, addTicket, updateTicket,
 documents, addDocument, updateDocument, deleteDocument, fetchDocumentsByContract, fetchDocuments,
 auditLog, getAuditLog,
 appointments, addAppointment, updateAppointment, deleteAppointment,
 charges, addCharge, markChargePaid, overdueCharges,
 transfers, addTransfer, approveTransfer, processTransfer,
 collections, addCollection, updateCollection: updateCollectionFn, addCollectionAction, processDelinquency,
 keys, addKey, deleteKey: deleteKeyFn, checkoutKey, checkinKey,
 inspections, addInspection, updateInspection: updateInspectionFn, deleteInspection: deleteInspectionFn,
 dealChecklists, initDealChecklist, addChecklistItem, removeChecklistItem, updateChecklistItemStatus, solicitChecklistItem, solicitAllPending, updateChecklistFromDeal,
 }}>
 {children}
 </CRMContext.Provider>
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
