import { createContext, useContext, useState, ReactNode, useEffect } from "react";
import { toast } from "sonner";
import { Property, Lead, LeadStatus, Appointment, AppointmentPriority, AppointmentStatus, AppointmentType, initialAppointments } from "../data";
import { leadService, ApiLead, CreateLeadDTO, UpdateLeadDTO } from "../services/lead.service";
import { propertyService, PropertyDTO, CreatePropertyDTO, UpdatePropertyDTO, PropertyStatus as BackendPropertyStatus } from "../services/property.service";
import { maintenanceService, MaintenanceTicket, CreateMaintenanceTicketDTO, UpdateMaintenanceTicketDTO } from "../services/maintenance.service";
import { calendarService, ApiAppointment, CreateAppointmentDTO, UpdateAppointmentDTO } from "../services/calendar.service";
import { unwrapApiData } from "../services/api";
import { useAuth } from "./AuthContext";
import { dealService, CreateDealDTO, DealStatus, AddProposalDTO, UpdateDueDiligenceDTO, AddSignerDTO } from "../services/deal.service";

export interface Agent {
  id: string;
  name: string;
  role: string;
  avatar?: string;
}

export interface Contract {
  id: string;
  propertyId: string;
  type: 'venda' | 'locacao';
  client: string;
  propertyTitle: string;
  value: number;
  commissionPct: number;
  status: 'Ativo' | 'Encerrado';
  date: string;
  // Rental-specific fields
  index?: string;
  autoIndex?: boolean;
  nextAdjustment?: string;
}

export type DealStage = 'Em Negociação' | 'Proposta' | 'Análise' | 'Contrato' | 'Concluído';

export interface EsteiraDeal {
  id: string;
  client: string;
  clientId?: string;
  property: string;
  propertyId?: string;
  type: 'Venda' | 'Locação';
  value: number;
  stage: DealStage;
  date: string;
  alerts?: string[];
  avatarUrl: string;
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

interface CRMContextType {
  properties: Property[];
  setProperties: React.Dispatch<React.SetStateAction<Property[]>>;
  contracts: Contract[];
  setContracts: React.Dispatch<React.SetStateAction<Contract[]>>;
  leads: Lead[];
  setLeads: React.Dispatch<React.SetStateAction<Lead[]>>;
  agents: Agent[];
  transactions: Transaction[];
  addTransaction: (t: Transaction) => void;
  updateTransaction: (id: string, updates: Partial<Transaction>) => void;
  deleteTransaction: (id: string) => void;
  updatePropertyStatus: (id: string, status: Property['status']) => void;
  addProperty: (property: Omit<Property, 'id'>) => void;
  updateProperty: (id: string, property: Partial<Property>) => void;
  createContract: (contract: Omit<Contract, 'id' | 'date' | 'status'>) => void;

  // Lead Roulette
  isRouletteEnabled: boolean;
  setIsRouletteEnabled: (enabled: boolean) => void;
  activeRouletteAgents: string[];
  setActiveRouletteAgents: React.Dispatch<React.SetStateAction<string[]>>;
  addLead: (lead: Omit<Lead, 'agentId'>) => void;
  updateLead: (id: string, updates: Partial<Lead>) => void;
  updateLeadStatus: (id: string, status: LeadStatus) => void;

  // Esteira Digital
  deals: EsteiraDeal[];
  addDeal: (deal: Omit<EsteiraDeal, 'id' | 'date'>) => void;
  updateDeal: (id: string, updates: Partial<EsteiraDeal>) => void;
  deleteDeal: (id: string) => void;
  moveDeal: (id: string, toStage: DealStage) => void;

  // Deal Details
  addProposal: (dealId: string, proposal: AddProposalDTO) => Promise<void>;
  updateDueDiligence: (dealId: string, data: UpdateDueDiligenceDTO) => Promise<void>;
  addSigner: (dealId: string, signer: AddSignerDTO) => Promise<void>;
  updateSignerStatus: (dealId: string, signerId: string, status: 'PENDING' | 'SIGNED' | 'REJECTED') => Promise<void>;

  // Manutenções & Vistorias
  tickets: MaintenanceTicket[];
  addTicket: (ticket: Omit<MaintenanceTicket, 'id' | 'date'>) => void;
  updateTicket: (id: string, updates: Partial<MaintenanceTicket>) => void;

  // Documentos
  documents: ContractDocument[];
  addDocument: (doc: ContractDocument) => void;
  updateDocument: (id: string, updates: Partial<ContractDocument>) => void;
  deleteDocument: (id: string) => void;

  // Audit Trail
  auditLog: AuditLogEntry[];
  getAuditLog: (entityId?: string, entityType?: AuditLogEntry['entityType']) => AuditLogEntry[];

  // Appointments / Agenda
  appointments: Appointment[];
  addAppointment: (apt: Omit<Appointment, 'id' | 'createdAt'>) => void;
  updateAppointment: (id: string, updates: Partial<Appointment>) => void;
  deleteAppointment: (id: string) => void;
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
  transactions: [],
  addTransaction: noop,
  updateTransaction: noop,
  deleteTransaction: noop,
  updatePropertyStatus: noop,
  addProperty: noop,
  updateProperty: noop,
  createContract: noop,
  isRouletteEnabled: false,
  setIsRouletteEnabled: noop,
  activeRouletteAgents: [],
  setActiveRouletteAgents: noop as any,
  addLead: noop,
  updateLead: noop,
  updateLeadStatus: noop,
  deals: [],
  addDeal: noop,
  updateDeal: noop,
  deleteDeal: noop,
  moveDeal: noop,
  addProposal: async () => { },
  updateDueDiligence: async () => { },
  addSigner: async () => { },
  updateSignerStatus: async () => { },
  tickets: [],
  addTicket: noop,
  updateTicket: noop,
  documents: [],
  addDocument: noop,
  updateDocument: noop,
  deleteDocument: noop,
  auditLog: [],
  getAuditLog: () => [],
  appointments: [],
  addAppointment: noop,
  updateAppointment: noop,
  deleteAppointment: noop,
};

const CRMContext = createContext<CRMContextType>(defaultContextValue);

const initialAgents: Agent[] = [
  { id: 'A-1', name: 'João Corretor', role: 'Corretor Captador' },
  { id: 'A-2', name: 'Maria Silva', role: 'Corretor Atendente' },
  { id: 'A-3', name: 'Ana Souza', role: 'Corretor Parceiro' },
];

const initialContractsMock: Contract[] = [
  { id: 'CTR-001', propertyId: 'P-001', type: 'venda', client: 'João Silva', propertyTitle: 'Cobertura Duplex com Vista', value: 2500000, commissionPct: 6, status: 'Ativo', date: '2023-10-01' },
  { id: 'CTR-002', propertyId: 'P-002', type: 'venda', client: 'Maria Santos', propertyTitle: 'Apartamento Moderno 3 Quartos', value: 1200000, commissionPct: 5, status: 'Ativo', date: '2023-10-15' },
  { id: 'CTR-003', propertyId: 'P-003', type: 'locacao', client: 'Carlos Oliveira', propertyTitle: 'Casa em Condominio Fechado', value: 15000, commissionPct: 100, status: 'Ativo', date: '2023-10-20', index: 'IGPM', autoIndex: false, nextAdjustment: '20/10/2026' },
  { id: 'CTR-004', propertyId: 'P-004', type: 'locacao', client: 'Fernanda Lima', propertyTitle: 'Studio Mobiliado', value: 3500, commissionPct: 100, status: 'Ativo', date: '2024-01-10', index: 'IPCA', autoIndex: true, nextAdjustment: '10/01/2027' },
  { id: 'CTR-005', propertyId: 'P-005', type: 'locacao', client: 'Empresa XYZ', propertyTitle: 'Mansao Contemporanea', value: 35000, commissionPct: 100, status: 'Ativo', date: '2024-02-05', index: 'IGPM', autoIndex: true, nextAdjustment: '05/02/2027' },
];

const initialEsteiraDeals: EsteiraDeal[] = [
  { id: 'NEG-2025-001', client: 'Carlos Almeida', property: 'Apto 402 - Vila Nova', type: 'Venda', value: 850000, stage: 'Proposta', date: 'Hoje', avatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=150&h=150' },
  { id: 'NEG-2025-002', client: 'Mariana Silva', property: 'Casa Cond. Giverny', type: 'Venda', value: 1250000, stage: 'Análise', date: 'Ontem', alerts: ['Aguardando CND Estadual'], avatarUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=150&h=150' },
  { id: 'NEG-2025-003', client: 'TechCorp S.A.', property: 'Sala Comercial 12', type: 'Locação', value: 4500, stage: 'Contrato', date: 'Há 2 dias', avatarUrl: 'https://images.unsplash.com/photo-1560250097-0b93528c311a?auto=format&fit=crop&q=80&w=150&h=150' },
  { id: 'NEG-2025-004', client: 'Roberto Nogueira', property: 'Apto 101 - Centro', type: 'Venda', value: 520000, stage: 'Concluído', date: 'Há 5 dias', avatarUrl: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&q=80&w=150&h=150' },
  { id: 'NEG-2025-005', client: 'Ana Paula', property: 'Lote 5 - Jardins', type: 'Venda', value: 320000, stage: 'Em Negociação', date: 'Hoje', alerts: ['Cliente pediu desconto'], avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=150&h=150' },
  { id: 'NEG-2025-006', client: 'Fernando Costa', property: 'Cobertura Duplex', type: 'Venda', value: 2150000, stage: 'Em Negociação', date: 'Há 1 dia', avatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=150&h=150' },
];

const initialTickets: MaintenanceTicket[] = [
  { id: 'OS-2026-142', type: 'Manutenção', category: 'Infiltração', propertyId: 'P-001', propertyTitle: 'Apt 904 - Ed. Ville de France', contractId: 'CTR-2024-018', requester: 'Ricardo Tavares', profile: 'Inquilino', status: 'Em Análise', date: '10/03/2026', priority: 'Alta' },
  { id: 'VIS-2026-088', type: 'Vistoria', category: 'Saída', propertyId: 'P-002', propertyTitle: 'Casa 3 Dorm - Residencial Green...', contractId: 'CTR-2023-087', requester: 'Automático', profile: 'Sistema', status: 'Agendado', date: '12/03/2026', priority: 'Média' },
  { id: 'OS-2026-135', type: 'Manutenção', category: 'Elétrica', propertyId: 'P-003', propertyTitle: 'Loja Térrea 450m² - Av. Central', contractId: 'CTR-2024-053', requester: 'Supermercado Compra Fácil', profile: 'Inquilino', status: 'Aguardando Aprovação', date: '08/03/2026', priority: 'Alta' },
  { id: 'VIS-2026-082', type: 'Vistoria', category: 'Entrada', propertyId: 'P-004', propertyTitle: 'Sala Médica 201 - Centro Clínico...', contractId: 'CTR-2024-099', requester: 'Automático', profile: 'Sistema', status: 'Concluído', date: '05/03/2026', priority: 'Baixa' },
  { id: 'OS-2026-120', type: 'Manutenção', category: 'Pintura', propertyId: 'P-005', propertyTitle: 'Cobertura Linear - Ed. Vista...', contractId: 'CTR-2023-112', requester: 'Larissa Fernandes', profile: 'Proprietário', status: 'Orçamento Aprovado', date: '01/03/2026', priority: 'Baixa' },
];

const initialTransactions: Transaction[] = [
  { id: 'TX-1001', contractId: 'CTR-001', type: 'receita', description: 'Aluguel - Outubro', value: 2500, date: '2025-10-05', status: 'Pago' },
  { id: 'TX-1002', contractId: 'CTR-002', type: 'receita', description: 'Aluguel - Outubro', value: 3200, date: '2025-10-10', status: 'Pendente' },
  { id: 'TX-1003', contractId: 'CTR-001', type: 'despesa', description: 'Serviço de Hidráulica - OS OS-2026-142', value: 350, date: '2025-10-12', status: 'Pendente' },
  { id: 'TX-1004', contractId: 'CTR-003', type: 'despesa', description: 'Manutenção Elétrica - Troca de Fiação', value: 1200, date: '2025-10-15', status: 'Pendente' },
  // --- Cobranças (charges) for rental contracts ---
  // CTR-003 charges
  { id: 'COB-003-001', contractId: 'CTR-003', type: 'receita', description: 'Aluguel - Marco/2026', category: 'Aluguel', value: 15000, date: '2026-03-10', dueDate: '10/03/2026', paymentDate: '08/03/2026', paymentMethod: 'PIX', status: 'Pago' },
  { id: 'COB-003-002', contractId: 'CTR-003', type: 'receita', description: 'Aluguel - Abril/2026', category: 'Aluguel', value: 15000, date: '2026-04-10', dueDate: '10/04/2026', paymentDate: null, paymentMethod: null, status: 'Pendente' },
  { id: 'COB-003-003', contractId: 'CTR-003', type: 'receita', description: 'Condominio - Marco/2026', category: 'Condominio', value: 850, date: '2026-03-05', dueDate: '05/03/2026', paymentDate: '05/03/2026', paymentMethod: 'Boleto', status: 'Pago' },
  { id: 'COB-003-004', contractId: 'CTR-003', type: 'receita', description: 'Condominio - Abril/2026', category: 'Condominio', value: 850, date: '2026-04-05', dueDate: '05/04/2026', paymentDate: null, paymentMethod: null, status: 'Pendente' },
  { id: 'COB-003-005', contractId: 'CTR-003', type: 'receita', description: 'IPTU - Marco/2026', category: 'IPTU', value: 420, date: '2026-03-10', dueDate: '10/03/2026', paymentDate: '10/03/2026', paymentMethod: 'Debito Automatico', status: 'Pago' },
  { id: 'COB-003-006', contractId: 'CTR-003', type: 'receita', description: 'Aluguel - Fevereiro/2026', category: 'Aluguel', value: 15000, date: '2026-02-10', dueDate: '10/02/2026', paymentDate: null, paymentMethod: null, status: 'Em Atraso' },
  { id: 'COB-003-007', contractId: 'CTR-003', type: 'receita', description: 'Multa Atraso - Fevereiro/2026', category: 'Multa', value: 300, date: '2026-02-11', dueDate: '11/02/2026', paymentDate: null, paymentMethod: null, status: 'Em Atraso' },
  { id: 'COB-003-008', contractId: 'CTR-003', type: 'receita', description: 'Energia - Fevereiro/2026', category: 'Energia', value: 320, date: '2026-02-20', dueDate: '20/02/2026', paymentDate: null, paymentMethod: null, status: 'Em Atraso' },
  // CTR-004 charges
  { id: 'COB-004-001', contractId: 'CTR-004', type: 'receita', description: 'Aluguel - Marco/2026', category: 'Aluguel', value: 3500, date: '2026-03-10', dueDate: '10/03/2026', paymentDate: '09/03/2026', paymentMethod: 'PIX', status: 'Pago' },
  { id: 'COB-004-002', contractId: 'CTR-004', type: 'receita', description: 'Aluguel - Abril/2026', category: 'Aluguel', value: 3500, date: '2026-04-10', dueDate: '10/04/2026', paymentDate: null, paymentMethod: null, status: 'Pendente' },
  { id: 'COB-004-003', contractId: 'CTR-004', type: 'receita', description: 'Condominio - Marco/2026', category: 'Condominio', value: 450, date: '2026-03-05', dueDate: '05/03/2026', paymentDate: '05/03/2026', paymentMethod: 'Boleto', status: 'Pago' },
  // CTR-005 charges
  { id: 'COB-005-001', contractId: 'CTR-005', type: 'receita', description: 'Aluguel - Marco/2026', category: 'Aluguel', value: 35000, date: '2026-03-05', dueDate: '05/03/2026', paymentDate: '04/03/2026', paymentMethod: 'Transferencia', status: 'Pago' },
  { id: 'COB-005-002', contractId: 'CTR-005', type: 'receita', description: 'Aluguel - Abril/2026', category: 'Aluguel', value: 35000, date: '2026-04-05', dueDate: '05/04/2026', paymentDate: null, paymentMethod: null, status: 'Pendente' },
  // --- Repasses for rental contracts ---
  // CTR-003 repasses
  { id: 'REP-003-001', contractId: 'CTR-003', type: 'repasse', description: 'Repasse - Marco/2026', value: 12420, date: '2026-03-15', status: 'Pago', month: 'Marco/2026', grossValue: 15000, adminFee: 1200, maintenanceDeductions: 0, utilityDeductions: 1380, paymentDate: '15/03/2026' },
  { id: 'REP-003-002', contractId: 'CTR-003', type: 'repasse', description: 'Repasse - Fevereiro/2026', value: 12070, date: '2026-02-15', status: 'Pago', month: 'Fevereiro/2026', grossValue: 15000, adminFee: 1200, maintenanceDeductions: 350, utilityDeductions: 1380, paymentDate: '15/02/2026' },
  { id: 'REP-003-003', contractId: 'CTR-003', type: 'repasse', description: 'Repasse - Janeiro/2026', value: 12420, date: '2026-01-15', status: 'Pago', month: 'Janeiro/2026', grossValue: 15000, adminFee: 1200, maintenanceDeductions: 0, utilityDeductions: 1380, paymentDate: '15/01/2026' },
  { id: 'REP-003-004', contractId: 'CTR-003', type: 'repasse', description: 'Repasse - Abril/2026', value: 12420, date: '2026-04-15', status: 'Pendente', month: 'Abril/2026', grossValue: 15000, adminFee: 1200, maintenanceDeductions: 0, utilityDeductions: 1380, paymentDate: null },
  // CTR-004 repasses
  { id: 'REP-004-001', contractId: 'CTR-004', type: 'repasse', description: 'Repasse - Marco/2026', value: 2870, date: '2026-03-15', status: 'Pago', month: 'Marco/2026', grossValue: 3500, adminFee: 280, maintenanceDeductions: 0, utilityDeductions: 350, paymentDate: '15/03/2026' },
  { id: 'REP-004-002', contractId: 'CTR-004', type: 'repasse', description: 'Repasse - Abril/2026', value: 2870, date: '2026-04-15', status: 'Pendente', month: 'Abril/2026', grossValue: 3500, adminFee: 280, maintenanceDeductions: 0, utilityDeductions: 350, paymentDate: null },
  // CTR-005 repasses
  { id: 'REP-005-001', contractId: 'CTR-005', type: 'repasse', description: 'Repasse - Marco/2026', value: 29200, date: '2026-03-15', status: 'Pago', month: 'Marco/2026', grossValue: 35000, adminFee: 2800, maintenanceDeductions: 0, utilityDeductions: 3000, paymentDate: '15/03/2026' },
  { id: 'REP-005-002', contractId: 'CTR-005', type: 'repasse', description: 'Repasse - Abril/2026', value: 29200, date: '2026-04-15', status: 'Pendente', month: 'Abril/2026', grossValue: 35000, adminFee: 2800, maintenanceDeductions: 0, utilityDeductions: 3000, paymentDate: null },
];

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

const initialAuditLog: AuditLogEntry[] = [
  // Transaction audit entries
  { id: 'AUD-001', entityType: 'transaction', entityId: 'COB-003-001', action: 'criacao', changes: [{ field: 'status', oldValue: '', newValue: 'Pendente' }], timestamp: '2026-03-01T09:00:00', user: 'Joao Corretor' },
  { id: 'AUD-002', entityType: 'transaction', entityId: 'COB-003-001', action: 'status_change', changes: [{ field: 'status', oldValue: 'Pendente', newValue: 'Pago' }, { field: 'paymentDate', oldValue: '', newValue: '08/03/2026' }, { field: 'paymentMethod', oldValue: '', newValue: 'PIX' }], timestamp: '2026-03-08T14:32:00', user: 'Maria Silva' },
  { id: 'AUD-003', entityType: 'transaction', entityId: 'REP-003-001', action: 'criacao', changes: [{ field: 'status', oldValue: '', newValue: 'Pendente' }], timestamp: '2026-03-10T10:00:00', user: 'Sistema' },
  { id: 'AUD-004', entityType: 'transaction', entityId: 'REP-003-001', action: 'status_change', changes: [{ field: 'status', oldValue: 'Pendente', newValue: 'Pago' }, { field: 'paymentDate', oldValue: '', newValue: '15/03/2026' }], timestamp: '2026-03-15T11:20:00', user: 'Joao Corretor' },
  { id: 'AUD-005', entityType: 'transaction', entityId: 'COB-003-006', action: 'criacao', changes: [{ field: 'status', oldValue: '', newValue: 'Pendente' }], timestamp: '2026-02-01T09:00:00', user: 'Sistema' },
  { id: 'AUD-006', entityType: 'transaction', entityId: 'COB-003-006', action: 'status_change', changes: [{ field: 'status', oldValue: 'Pendente', newValue: 'Em Atraso' }], timestamp: '2026-02-11T00:00:00', user: 'Sistema' },
  { id: 'AUD-007', entityType: 'transaction', entityId: 'COB-003-003', action: 'edicao', changes: [{ field: 'value', oldValue: 'R$ 800,00', newValue: 'R$ 850,00' }], timestamp: '2026-03-04T16:45:00', user: 'Maria Silva' },
  { id: 'AUD-008', entityType: 'transaction', entityId: 'REP-003-002', action: 'edicao', changes: [{ field: 'maintenanceDeductions', oldValue: 'R$ 0,00', newValue: 'R$ 350,00' }, { field: 'value', oldValue: 'R$ 12.420,00', newValue: 'R$ 12.070,00' }], timestamp: '2026-02-14T09:30:00', user: 'Joao Corretor' },

  // Contract audit entries
  { id: 'AUD-C01', entityType: 'contract', entityId: 'CTR-003', action: 'criacao', changes: [{ field: 'Tipo', oldValue: '', newValue: 'Locacao' }, { field: 'Cliente', oldValue: '', newValue: 'Carlos Oliveira' }, { field: 'Valor', oldValue: '', newValue: 'R$ 15.000,00' }], timestamp: '2023-10-20T10:00:00', user: 'Joao Corretor' },
  { id: 'AUD-C02', entityType: 'contract', entityId: 'CTR-003', action: 'edicao', changes: [{ field: 'Indice de Reajuste', oldValue: 'IPCA', newValue: 'IGPM' }], timestamp: '2024-06-15T14:20:00', user: 'Maria Silva' },
  { id: 'AUD-C03', entityType: 'contract', entityId: 'CTR-004', action: 'criacao', changes: [{ field: 'Tipo', oldValue: '', newValue: 'Locacao' }, { field: 'Cliente', oldValue: '', newValue: 'Fernanda Lima' }, { field: 'Valor', oldValue: '', newValue: 'R$ 3.500,00' }], timestamp: '2024-01-10T09:00:00', user: 'Joao Corretor' },
  { id: 'AUD-C04', entityType: 'contract', entityId: 'CTR-005', action: 'criacao', changes: [{ field: 'Tipo', oldValue: '', newValue: 'Locacao' }, { field: 'Cliente', oldValue: '', newValue: 'Empresa XYZ' }, { field: 'Valor', oldValue: '', newValue: 'R$ 35.000,00' }], timestamp: '2024-02-05T11:30:00', user: 'Joao Corretor' },
  { id: 'AUD-C05', entityType: 'contract', entityId: 'CTR-001', action: 'criacao', changes: [{ field: 'Tipo', oldValue: '', newValue: 'Venda' }, { field: 'Cliente', oldValue: '', newValue: 'Joao Silva' }, { field: 'Valor', oldValue: '', newValue: 'R$ 2.500.000,00' }], timestamp: '2023-10-01T08:30:00', user: 'Joao Corretor' },
  { id: 'AUD-C06', entityType: 'contract', entityId: 'CTR-004', action: 'edicao', changes: [{ field: 'Reajuste Automatico', oldValue: 'Nao', newValue: 'Sim' }], timestamp: '2025-01-10T16:00:00', user: 'Ana Souza' },

  // Document audit entries
  { id: 'AUD-D01', entityType: 'document', entityId: 'DOC-003-001', action: 'criacao', changes: [{ field: 'Nome', oldValue: '', newValue: 'Contrato de Locacao Residencial' }, { field: 'Categoria', oldValue: '', newValue: 'contrato' }], timestamp: '2023-10-20T10:30:00', user: 'Joao Corretor' },
  { id: 'AUD-D02', entityType: 'document', entityId: 'DOC-003-001', action: 'status_change', changes: [{ field: 'Status', oldValue: 'pendente_assinatura', newValue: 'assinado' }], timestamp: '2023-10-22T10:05:00', user: 'Sistema' },
  { id: 'AUD-D03', entityType: 'document', entityId: 'DOC-003-004', action: 'criacao', changes: [{ field: 'Nome', oldValue: '', newValue: 'Aditivo de Reajuste 2026' }, { field: 'Categoria', oldValue: '', newValue: 'aditivo' }], timestamp: '2026-03-01T09:15:00', user: 'Joao Corretor' },
  { id: 'AUD-D04', entityType: 'document', entityId: 'DOC-003-007', action: 'criacao', changes: [{ field: 'Nome', oldValue: '', newValue: 'Notificacao de Debito - Fevereiro' }, { field: 'Categoria', oldValue: '', newValue: 'notificacao' }], timestamp: '2026-02-25T11:00:00', user: 'Sistema' },
  { id: 'AUD-D05', entityType: 'document', entityId: 'DOC-003-007', action: 'edicao', changes: [{ field: 'Observacoes', oldValue: '', newValue: 'Notificacao extrajudicial referente a inadimplencia de Fevereiro/2026' }], timestamp: '2026-02-25T11:15:00', user: 'Maria Silva' },
  { id: 'AUD-D06', entityType: 'document', entityId: 'DOC-004-002', action: 'status_change', changes: [{ field: 'Status', oldValue: 'pendente_assinatura', newValue: 'parcialmente_assinado' }], timestamp: '2024-01-10T16:05:00', user: 'Sistema' },
  { id: 'AUD-D07', entityType: 'document', entityId: 'DOC-005-001', action: 'criacao', changes: [{ field: 'Nome', oldValue: '', newValue: 'Contrato de Locacao Comercial' }, { field: 'Categoria', oldValue: '', newValue: 'contrato' }], timestamp: '2024-02-05T14:00:00', user: 'Joao Corretor' },

  // Ticket audit entries
  { id: 'AUD-T01', entityType: 'ticket', entityId: 'OS-2026-142', action: 'criacao', changes: [{ field: 'Tipo', oldValue: '', newValue: 'Manutencao' }, { field: 'Categoria', oldValue: '', newValue: 'Infiltracao' }, { field: 'Prioridade', oldValue: '', newValue: 'Alta' }], timestamp: '2026-03-10T08:00:00', user: 'Ricardo Tavares' },
  { id: 'AUD-T02', entityType: 'ticket', entityId: 'VIS-2026-088', action: 'criacao', changes: [{ field: 'Tipo', oldValue: '', newValue: 'Vistoria' }, { field: 'Categoria', oldValue: '', newValue: 'Saida' }, { field: 'Prioridade', oldValue: '', newValue: 'Media' }], timestamp: '2026-03-11T09:00:00', user: 'Sistema' },
  { id: 'AUD-T03', entityType: 'ticket', entityId: 'OS-2026-135', action: 'criacao', changes: [{ field: 'Tipo', oldValue: '', newValue: 'Manutencao' }, { field: 'Categoria', oldValue: '', newValue: 'Eletrica' }, { field: 'Prioridade', oldValue: '', newValue: 'Alta' }], timestamp: '2026-03-08T10:30:00', user: 'Supermercado Compra Facil' },
  { id: 'AUD-T04', entityType: 'ticket', entityId: 'OS-2026-135', action: 'status_change', changes: [{ field: 'Status', oldValue: 'Em Analise', newValue: 'Aguardando Aprovacao' }], timestamp: '2026-03-09T15:00:00', user: 'Joao Corretor' },
  { id: 'AUD-T05', entityType: 'ticket', entityId: 'VIS-2026-082', action: 'status_change', changes: [{ field: 'Status', oldValue: 'Agendado', newValue: 'Concluido' }], timestamp: '2026-03-05T17:00:00', user: 'Ana Souza' },
  { id: 'AUD-T06', entityType: 'ticket', entityId: 'OS-2026-120', action: 'edicao', changes: [{ field: 'Prioridade', oldValue: 'Media', newValue: 'Baixa' }, { field: 'Status', oldValue: 'Aguardando Aprovacao', newValue: 'Orcamento Aprovado' }], timestamp: '2026-03-02T14:30:00', user: 'Larissa Fernandes' },

  // Deal audit entries
  { id: 'AUD-N01', entityType: 'deal', entityId: 'NEG-2025-001', action: 'criacao', changes: [{ field: 'Cliente', oldValue: '', newValue: 'Carlos Almeida' }, { field: 'Imovel', oldValue: '', newValue: 'Apto 402 - Vila Nova' }, { field: 'Tipo', oldValue: '', newValue: 'Venda' }, { field: 'Valor', oldValue: '', newValue: 'R$ 850.000' }], timestamp: '2026-03-10T08:00:00', user: 'Joao Corretor' },
  { id: 'AUD-N02', entityType: 'deal', entityId: 'NEG-2025-001', action: 'status_change', changes: [{ field: 'Etapa', oldValue: 'Em Negociacao', newValue: 'Proposta' }], timestamp: '2026-03-11T10:30:00', user: 'Joao Corretor' },
  { id: 'AUD-N03', entityType: 'deal', entityId: 'NEG-2025-002', action: 'criacao', changes: [{ field: 'Cliente', oldValue: '', newValue: 'Mariana Silva' }, { field: 'Imovel', oldValue: '', newValue: 'Casa Cond. Giverny' }, { field: 'Tipo', oldValue: '', newValue: 'Venda' }, { field: 'Valor', oldValue: '', newValue: 'R$ 1.250.000' }], timestamp: '2026-03-09T14:00:00', user: 'Maria Silva' },
  { id: 'AUD-N04', entityType: 'deal', entityId: 'NEG-2025-002', action: 'status_change', changes: [{ field: 'Etapa', oldValue: 'Proposta', newValue: 'Analise' }], timestamp: '2026-03-10T16:00:00', user: 'Maria Silva' },
  { id: 'AUD-N05', entityType: 'deal', entityId: 'NEG-2025-003', action: 'criacao', changes: [{ field: 'Cliente', oldValue: '', newValue: 'TechCorp S.A.' }, { field: 'Imovel', oldValue: '', newValue: 'Sala Comercial 12' }, { field: 'Tipo', oldValue: '', newValue: 'Locacao' }], timestamp: '2026-03-08T09:00:00', user: 'Ana Souza' },
  { id: 'AUD-N06', entityType: 'deal', entityId: 'NEG-2025-003', action: 'status_change', changes: [{ field: 'Etapa', oldValue: 'Analise', newValue: 'Contrato' }], timestamp: '2026-03-10T11:00:00', user: 'Ana Souza' },
  { id: 'AUD-N07', entityType: 'deal', entityId: 'NEG-2025-004', action: 'status_change', changes: [{ field: 'Etapa', oldValue: 'Contrato', newValue: 'Concluido' }], timestamp: '2026-03-07T17:30:00', user: 'Joao Corretor' },
  { id: 'AUD-N08', entityType: 'deal', entityId: 'NEG-2025-005', action: 'criacao', changes: [{ field: 'Cliente', oldValue: '', newValue: 'Ana Paula' }, { field: 'Imovel', oldValue: '', newValue: 'Lote 5 - Jardins' }, { field: 'Tipo', oldValue: '', newValue: 'Venda' }], timestamp: '2026-03-12T08:30:00', user: 'Joao Corretor' },
  { id: 'AUD-N09', entityType: 'deal', entityId: 'NEG-2025-006', action: 'edicao', changes: [{ field: 'Valor', oldValue: 'R$ 2.000.000', newValue: 'R$ 2.150.000' }], timestamp: '2026-03-11T15:00:00', user: 'Joao Corretor' },

  // Property audit entries
  { id: 'AUD-P01', entityType: 'property', entityId: 'P-001', action: 'criacao', changes: [{ field: 'Titulo', oldValue: '', newValue: 'Cobertura Duplex com Vista' }, { field: 'Tipo', oldValue: '', newValue: 'Apartamento' }, { field: 'Status', oldValue: '', newValue: 'Disponivel' }], timestamp: '2023-08-15T10:00:00', user: 'Joao Corretor' },
  { id: 'AUD-P02', entityType: 'property', entityId: 'P-001', action: 'status_change', changes: [{ field: 'Status', oldValue: 'Disponivel', newValue: 'Vendido' }], timestamp: '2023-10-01T09:00:00', user: 'Sistema' },
  { id: 'AUD-P03', entityType: 'property', entityId: 'P-002', action: 'criacao', changes: [{ field: 'Titulo', oldValue: '', newValue: 'Apartamento Moderno 3 Quartos' }, { field: 'Tipo', oldValue: '', newValue: 'Apartamento' }], timestamp: '2023-09-01T11:00:00', user: 'Maria Silva' },
  { id: 'AUD-P04', entityType: 'property', entityId: 'P-003', action: 'status_change', changes: [{ field: 'Status', oldValue: 'Disponivel', newValue: 'Alugado' }], timestamp: '2023-10-20T10:30:00', user: 'Sistema' },
  { id: 'AUD-P05', entityType: 'property', entityId: 'P-003', action: 'edicao', changes: [{ field: 'Preco', oldValue: 'R$ 14.000', newValue: 'R$ 15.000' }], timestamp: '2023-10-18T14:00:00', user: 'Joao Corretor' },
  { id: 'AUD-P06', entityType: 'property', entityId: 'P-004', action: 'criacao', changes: [{ field: 'Titulo', oldValue: '', newValue: 'Studio Mobiliado' }, { field: 'Tipo', oldValue: '', newValue: 'Apartamento' }, { field: 'Status', oldValue: '', newValue: 'Disponivel' }], timestamp: '2023-12-01T09:00:00', user: 'Ana Souza' },
  { id: 'AUD-P07', entityType: 'property', entityId: 'P-005', action: 'edicao', changes: [{ field: 'Area', oldValue: '450', newValue: '480' }, { field: 'Quartos', oldValue: '4', newValue: '5' }], timestamp: '2024-01-20T16:30:00', user: 'Joao Corretor' },
];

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
  'Visita Agendada': 'PROPOSAL',
  'Em Negociação': 'NEGOTIATION',
  'Proposta Enviada': 'PROPOSAL',
  'Convertido': 'CONVERTED',
  'Perdido': 'LOST'
};

const mapApiLeadToLead = (apiLead: ApiLead): Lead => {
  return {
    id: apiLead.id,
    name: apiLead.name,
    email: apiLead.email,
    phone: apiLead.phone,
    // Mapping "Property" from frontend to "PreferredLocation" in backend
    property: apiLead.property_interest?.preferred_location || 'Interesse Geral',
    // Mapping "Budget" from frontend to "PriceRange.Max" in backend
    budget: apiLead.property_interest?.price_range?.max || 0,
    status: statusMapReverse[apiLead.status] || 'Novo',
    // Use persisted avatar or fallback to generator
    avatar: apiLead.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(apiLead.name)}&background=random`,
    date: apiLead.created_at,
    agentId: apiLead.assigned_broker_id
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

const mapPropertyDtoToProperty = (dto: PropertyDTO): Property => {
  return {
    id: dto.id,
    title: dto.title,
    address: dto.address.formatted_address || `${dto.address.street}, ${dto.address.number} - ${dto.address.city}`,
    price: dto.listing_type === 'sale' ? (dto.pricing.sale_price?.current_amount || 0) : (dto.pricing.rent_price?.current_amount || 0),
    type: dto.property_type.charAt(0).toUpperCase() + dto.property_type.slice(1), // Capitalize
    status: propertyStatusMapReverse[dto.status] || 'Disponível',
    beds: dto.features.bedrooms,
    baths: dto.features.bathrooms,
    area: dto.areas.total_area_m2,
    image: dto.media?.images?.[0]?.url || 'https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&q=80&w=800&h=500', // Fallback
    ownerId: dto.owner?.id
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
  'CANCELLED': 'Concluído'
};

const mapDealToEsteiraDeal = (deal: any, properties: Property[], leads: Lead[]): EsteiraDeal => {
  const property = properties.find(p => p.id === deal.property_id);
  const client = leads.find(l => l.id === deal.customer_id);

  return {
    id: deal.id,
    client: client?.name || 'Cliente Desconhecido',
    clientId: client?.id,
    property: property?.title || 'Imóvel Desconhecido',
    propertyId: property?.id,
    type: deal.type === 'SALE' ? 'Venda' : 'Locação',
    value: deal.value,
    stage: dealStatusReverseMap[deal.status] || 'Em Negociação',
    date: new Date(deal.updated_at).toLocaleDateString('pt-BR'),
    avatarUrl: client?.avatar || '',
    alerts: []
  };
};

export function CRMProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();

  const [properties, setProperties] = useState<Property[]>([]);
  const [contracts, setContracts] = useState<Contract[]>(initialContractsMock);
  const [deals, setDeals] = useState<EsteiraDeal[]>(initialEsteiraDeals);
  const [tickets, setTickets] = useState<MaintenanceTicket[]>(initialTickets);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [agents] = useState<Agent[]>(initialAgents);

  useEffect(() => {
    if (isAuthenticated && user?.current_company_id) {
      fetchLeads();
      fetchProperties();
      fetchDeals();
      fetchTickets();
      fetchAppointments();
    } else {
      setLeads([]);
      setProperties([]);
      setDeals([]);
      setTickets([]);
      setAppointments([]);
    }
  }, [isAuthenticated, user?.current_company_id]);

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
      priority: fallback?.priority || defaultPriority,
      description: apiApt.description ?? fallback?.description,
      notes: fallback?.notes,
      agentId: apiApt.agentId || fallback?.agentId,
      propertyId: apiApt.propertyId || fallback?.propertyId,
      contractId: fallback?.contractId,
      leadId: fallback?.leadId,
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
    if (updates.propertyId !== undefined) dto.propertyId = updates.propertyId;
    if (updates.agentId !== undefined) dto.agentId = updates.agentId;
    if (updates.status !== undefined) dto.status = updates.status as any;
    if (updates.description !== undefined) dto.description = updates.description;
    return dto;
  };

  const fetchTickets = async () => {
    try {
      const response = await maintenanceService.getAll();
      const ticketsData = unwrapApiData<MaintenanceTicket[]>(response);
      if (Array.isArray(ticketsData)) setTickets(ticketsData);
    } catch (error) {
      console.error("Erro ao buscar tickets:", error);
    }
  };

  const fetchAppointments = async () => {
    try {
      const response = await calendarService.getAll();
      const appointmentsData = unwrapApiData<ApiAppointment[]>(response);
      if (Array.isArray(appointmentsData)) setAppointments(appointmentsData.map((a) => normalizeAppointment(a)));
    } catch (error) {
      console.error("Erro ao buscar agendamentos:", error);
    }
  };

  const fetchDeals = async () => {
    try {
      const response = await dealService.getAll();
      const dealsData = unwrapApiData<any[]>(response);
      if (Array.isArray(dealsData)) {
        // Need to ensure properties and leads are loaded or we might have missing names
        // But for now, we map with what we have. If leads/props are async, this might be racy.
        // Ideally we should wait for all or use a memoized selector.
        // For simplicity, we just set the raw data and let the UI or a helper map it,
        // BUT the context exposes EsteiraDeal which is already mapped.
        // So we need to map here.
        // Re-mapping when dependencies change (leads, properties) would be better.
        // For now, let's map here and maybe re-fetch or use a useEffect on [leads, properties] to re-map?
        // Let's store raw deals internally? No, let's keep it simple.

        // We can't map here effectively if leads/properties aren't loaded.
        // Let's just store them and map them.

        const mappedDeals = dealsData.map((d) => mapDealToEsteiraDeal(d, properties, leads));
        setDeals(mappedDeals);
      }
    } catch (error) {
      console.error("Erro ao buscar deals:", error);
    }
  };

  // Re-map deals when properties or leads change
  useEffect(() => {
    if (isAuthenticated && (properties.length > 0 || leads.length > 0)) {
      fetchDeals();
    }
  }, [properties.length, leads.length]); // Simple dependency check


  const fetchLeads = async () => {
    try {
      const response = await leadService.getAll();
      const leadsData = unwrapApiData<ApiLead[]>(response);
      const mappedLeads = Array.isArray(leadsData) ? leadsData.map(mapApiLeadToLead) : [];
      setLeads(mappedLeads);
    } catch (error) {
      console.error("Erro ao buscar leads:", error);
    }
  };

  const fetchProperties = async () => {
    try {
      const response = await propertyService.getAll();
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

  const [transactions, setTransactions] = useState<Transaction[]>(initialTransactions);
  const [documents, setDocuments] = useState<ContractDocument[]>([
    // CTR-003 documents
    {
      id: 'DOC-003-001', contractId: 'CTR-003', name: 'Contrato de Locacao Residencial', category: 'contrato', fileType: 'PDF', fileSize: 2450000, uploadDate: '20/10/2023', uploadedBy: 'Joao Corretor', status: 'assinado', signers: [
        { id: 'S-001', name: 'Carlos Oliveira', email: 'carlos@email.com', role: 'Inquilino', status: 'assinado', signedAt: '21/10/2023 14:32' },
        { id: 'S-002', name: 'Roberto Mendes', email: 'roberto@email.com', role: 'Proprietario', status: 'assinado', signedAt: '22/10/2023 09:15' },
        { id: 'S-003', name: 'Joao Corretor', email: 'joao@imobiliaria.com', role: 'Testemunha', status: 'assinado', signedAt: '22/10/2023 10:00' },
      ]
    },
    {
      id: 'DOC-003-002', contractId: 'CTR-003', name: 'Laudo de Vistoria de Entrada', category: 'vistoria', fileType: 'PDF', fileSize: 8900000, uploadDate: '19/10/2023', uploadedBy: 'Joao Corretor', status: 'assinado', signers: [
        { id: 'S-004', name: 'Carlos Oliveira', email: 'carlos@email.com', role: 'Inquilino', status: 'assinado', signedAt: '20/10/2023 11:00' },
        { id: 'S-005', name: 'Roberto Mendes', email: 'roberto@email.com', role: 'Proprietario', status: 'assinado', signedAt: '20/10/2023 15:30' },
      ]
    },
    {
      id: 'DOC-003-003', contractId: 'CTR-003', name: 'Aditivo de Reajuste 2025', category: 'aditivo', fileType: 'PDF', fileSize: 540000, uploadDate: '15/10/2025', uploadedBy: 'Maria Silva', status: 'assinado', signers: [
        { id: 'S-006', name: 'Carlos Oliveira', email: 'carlos@email.com', role: 'Inquilino', status: 'assinado', signedAt: '16/10/2025 08:45' },
        { id: 'S-007', name: 'Roberto Mendes', email: 'roberto@email.com', role: 'Proprietario', status: 'assinado', signedAt: '17/10/2025 14:20' },
      ]
    },
    {
      id: 'DOC-003-004', contractId: 'CTR-003', name: 'Aditivo de Reajuste 2026', category: 'aditivo', fileType: 'PDF', fileSize: 580000, uploadDate: '01/03/2026', uploadedBy: 'Joao Corretor', status: 'pendente_assinatura', signers: [
        { id: 'S-008', name: 'Carlos Oliveira', email: 'carlos@email.com', role: 'Inquilino', status: 'pendente' },
        { id: 'S-009', name: 'Roberto Mendes', email: 'roberto@email.com', role: 'Proprietario', status: 'pendente' },
      ], expiresAt: '31/03/2026'
    },
    { id: 'DOC-003-005', contractId: 'CTR-003', name: 'Seguro Incendio - Apolice 2026', category: 'outros', fileType: 'PDF', fileSize: 1200000, uploadDate: '05/01/2026', uploadedBy: 'Maria Silva', status: 'assinado', signers: [] },
    {
      id: 'DOC-003-006', contractId: 'CTR-003', name: 'Procuracao para Administracao', category: 'procuracao', fileType: 'PDF', fileSize: 320000, uploadDate: '18/10/2023', uploadedBy: 'Joao Corretor', status: 'assinado', signers: [
        { id: 'S-010', name: 'Roberto Mendes', email: 'roberto@email.com', role: 'Proprietario', status: 'assinado', signedAt: '19/10/2023 16:00' },
      ]
    },
    { id: 'DOC-003-007', contractId: 'CTR-003', name: 'Notificacao de Debito - Fevereiro', category: 'notificacao', fileType: 'PDF', fileSize: 180000, uploadDate: '25/02/2026', uploadedBy: 'Sistema', status: 'rascunho', signers: [], notes: 'Notificacao extrajudicial referente a inadimplencia de Fevereiro/2026' },
    // CTR-004 documents
    {
      id: 'DOC-004-001', contractId: 'CTR-004', name: 'Contrato de Locacao - Studio', category: 'contrato', fileType: 'PDF', fileSize: 2100000, uploadDate: '10/01/2024', uploadedBy: 'Joao Corretor', status: 'assinado', signers: [
        { id: 'S-011', name: 'Fernanda Lima', email: 'fernanda@email.com', role: 'Inquilino', status: 'assinado', signedAt: '11/01/2024 10:30' },
        { id: 'S-012', name: 'Andre Costa', email: 'andre@email.com', role: 'Proprietario', status: 'assinado', signedAt: '12/01/2024 09:00' },
      ]
    },
    {
      id: 'DOC-004-002', contractId: 'CTR-004', name: 'Laudo de Vistoria de Entrada', category: 'vistoria', fileType: 'PDF', fileSize: 6500000, uploadDate: '09/01/2024', uploadedBy: 'Ana Souza', status: 'parcialmente_assinado', signers: [
        { id: 'S-013', name: 'Fernanda Lima', email: 'fernanda@email.com', role: 'Inquilino', status: 'assinado', signedAt: '10/01/2024 16:00' },
        { id: 'S-014', name: 'Andre Costa', email: 'andre@email.com', role: 'Proprietario', status: 'pendente' },
      ]
    },
    // CTR-005 documents
    {
      id: 'DOC-005-001', contractId: 'CTR-005', name: 'Contrato de Locacao Comercial', category: 'contrato', fileType: 'PDF', fileSize: 3800000, uploadDate: '05/02/2024', uploadedBy: 'Joao Corretor', status: 'assinado', signers: [
        { id: 'S-015', name: 'Empresa XYZ', email: 'juridico@xyz.com', role: 'Inquilino', status: 'assinado', signedAt: '06/02/2024 11:00' },
        { id: 'S-016', name: 'Patricia Alves', email: 'patricia@email.com', role: 'Proprietario', status: 'assinado', signedAt: '07/02/2024 14:30' },
      ]
    },
    { id: 'DOC-005-002', contractId: 'CTR-005', name: 'Recibo de Caucao', category: 'recibo', fileType: 'PDF', fileSize: 95000, uploadDate: '05/02/2024', uploadedBy: 'Joao Corretor', status: 'assinado', signers: [] },
  ]);

  // Audit Trail State
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>(initialAuditLog);

  // Lead Roulette State
  const [isRouletteEnabled, setIsRouletteEnabledState] = useState(true);
  const [activeRouletteAgents, setActiveRouletteAgentsState] = useState<string[]>(initialAgents.map(a => a.id));

  // Fetch roulette config on auth
  useEffect(() => {
    if (isAuthenticated) {
      fetchRouletteConfig();
    }
  }, [isAuthenticated]);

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

  const setIsRouletteEnabled = async (enabled: boolean) => {
    setIsRouletteEnabledState(enabled);
    try {
      await leadService.updateRouletteConfig({ enabled });
    } catch (error) {
      console.error("Erro ao atualizar status da roleta:", error);
      fetchRouletteConfig(); // Revert on error
    }
  };

  const setActiveRouletteAgents: React.Dispatch<React.SetStateAction<string[]>> = async (action) => {
    // Calculate new state
    let newAgents: string[];
    if (typeof action === 'function') {
      newAgents = action(activeRouletteAgents);
    } else {
      newAgents = action;
    }

    setActiveRouletteAgentsState(newAgents);
    try {
      await leadService.updateRouletteConfig({ active_brokers: newAgents });
    } catch (error) {
      console.error("Erro ao atualizar agentes da roleta:", error);
      fetchRouletteConfig(); // Revert on error
    }
  };

  const addLead = async (lead: Omit<Lead, 'agentId'>) => {
    // Logic moved to backend. Frontend only sends data.
    // If agentId is not provided, backend handles roulette if enabled.

    try {
      const dto: CreateLeadDTO = {
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        avatar: lead.avatar,
        status: (statusMap[lead.status as string] || 'NEW') as any,
        source: 'WEBSITE',
        assigned_broker_id: undefined, // Let backend decide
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

  const updateLead = async (id: string, updates: Partial<Lead>) => {
    setLeads(prev => prev.map(lead => lead.id === id ? { ...lead, ...updates } : lead));

    try {
      const dto: UpdateLeadDTO = {};
      if (updates.name) dto.name = updates.name;
      if (updates.email) dto.email = updates.email;
      if (updates.phone) dto.phone = updates.phone;
      if (updates.status) dto.status = (statusMap[updates.status as string] || 'NEW') as any;
      if (updates.agentId !== undefined) dto.assigned_broker_id = updates.agentId;

      if (updates.budget !== undefined || updates.property !== undefined) {
        const currentLead = leads.find(l => l.id === id);
        dto.property_interest = {
          type: 'OTHER',
          preferred_location: updates.property || currentLead?.property,
          price_range: { min: 0, max: updates.budget || currentLead?.budget || 0 }
        };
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

  const addTransaction = (t: Transaction) => {
    setTransactions(prev => [...prev, t]);
    // Log creation
    setAuditLog(prev => [...prev, {
      id: `AUD-${Date.now()}`,
      entityType: 'transaction',
      entityId: t.id,
      action: 'criacao',
      changes: [{ field: 'status', oldValue: '', newValue: t.status }],
      timestamp: new Date().toISOString(),
      user: 'Usuario Atual',
    }]);
  };

  const updateTransaction = (id: string, updates: Partial<Transaction>) => {
    setTransactions(prev => {
      const oldTx = prev.find(t => t.id === id);
      if (oldTx) {
        const changes: { field: string; oldValue: string; newValue: string }[] = [];
        const isStatusChange = 'status' in updates && updates.status !== oldTx.status;

        for (const key of Object.keys(updates) as (keyof Transaction)[]) {
          const oldVal = oldTx[key];
          const newVal = updates[key];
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
          setAuditLog(prevLog => [...prevLog, {
            id: `AUD-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            entityType: 'transaction',
            entityId: id,
            action: isStatusChange ? 'status_change' : 'edicao',
            changes,
            timestamp: new Date().toISOString(),
            user: 'Usuario Atual',
          }]);
        }
      }
      return prev.map(t => t.id === id ? { ...t, ...updates } : t);
    });
  };

  const deleteTransaction = (id: string) => {
    setTransactions(prev => prev.filter(t => t.id !== id));
    setAuditLog(prev => [...prev, {
      id: `AUD-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      entityType: 'transaction',
      entityId: id,
      action: 'exclusao',
      changes: [{ field: 'Transacao', oldValue: id, newValue: 'Removida (undo)' }],
      timestamp: new Date().toISOString(),
      user: 'Usuario Atual',
    }]);
  };

  const updatePropertyStatus = async (id: string, status: Property['status']) => {
    setProperties(prev => {
      const oldProp = prev.find(p => p.id === id);
      if (oldProp && oldProp.status !== status) {
        setAuditLog(prevLog => [...prevLog, {
          id: `AUD-${Date.now()}-ps`,
          entityType: 'property',
          entityId: id,
          action: 'status_change',
          changes: [{ field: 'Status', oldValue: oldProp.status, newValue: status }],
          timestamp: new Date().toISOString(),
          user: 'Usuario Atual',
        }]);
      }
      return prev.map(p => p.id === id ? { ...p, status } : p);
    });

    try {
      // Map frontend status to backend status
      const backendStatus = propertyStatusMap[status];
      if (backendStatus) {
        await propertyService.update(id, { status: backendStatus });
      } else {
        console.warn(`Status desconhecido: ${status}`);
      }
    } catch (error) {
      console.error("Erro ao atualizar status da propriedade:", error);
      fetchProperties(); // Revert on error
    }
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
        description: property.title, // Use title as description fallback
        status: propertyStatusMap[property.status] || 'prospecting',
        property_type: backendType as any,
        listing_type: 'sale', // Default or add to frontend interface
        condition: 'used', // Default
        publication_status: 'draft', // Default
        address: {
          street: property.address, // Simplifying for now
          number: 'S/N',
          neighborhood: 'Centro', // Required field
          city: 'São Paulo', // Required field
          state: 'São Paulo', // Required field
          stateCode: 'SP', // Required field
          postal_code: '00000-000', // Required field
          country: 'Brasil', // Required field
          countryCode: 'BR', // Required field
          formatted_address: property.address
        } as any, // Cast to avoid strict type checking on frontend if types are slightly different
        pricing: {
          sale_price: {
            current_amount: property.price,
            original_amount: property.price, // Required by backend
            currency: 'BRL' // Required by backend
          }
        },
        areas: {
          total_area_m2: property.area,
          usable_area_m2: property.area
        },
        features: {
          bedrooms: property.beds,
          bathrooms: property.baths,
          suites: 0,
          parking_spaces: 0
        },
        media: {
          images: [{ url: property.image, order: 0 }]
        }
      };

      const response = await propertyService.create(dto);
      const responseData = unwrapApiData<PropertyDTO>(response);
      const createdProp = mapPropertyDtoToProperty(responseData);

      // Replace temp with real
      setProperties(prev => prev.map(p => p.id === tempId ? createdProp : p));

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
        const skipFields = ['id', 'image', 'images', 'avatarUrl'];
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
      const dto: UpdatePropertyDTO = {};
      if (updates.title) dto.title = updates.title;
      if (updates.status) dto.status = propertyStatusMap[updates.status];
      if (updates.price) {
        dto.pricing = { sale_price: { current_amount: updates.price } };
      }
      if (updates.area) {
        dto.areas = { total_area_m2: updates.area, usable_area_m2: updates.area };
      }
      if (updates.beds) {
        dto.features = { ...dto.features, bedrooms: updates.beds } as any;
      }
      if (updates.baths) {
        dto.features = { ...dto.features, bathrooms: updates.baths } as any;
      }

      await propertyService.update(id, dto);
    } catch (error) {
      console.error("Erro ao atualizar imóvel:", error);
      fetchProperties();
    }
  };

  const createContract = (contractData: Omit<Contract, 'id' | 'date' | 'status'>) => {
    const newContract: Contract = {
      ...contractData,
      id: `CTR-${Math.floor(Math.random() * 10000).toString().padStart(4, '0')}`,
      status: 'Ativo',
      date: new Date().toISOString().split('T')[0],
    };
    setContracts(prev => [...prev, newContract]);

    // Audit log for contract creation
    setAuditLog(prev => [...prev, {
      id: `AUD-${Date.now()}-c`,
      entityType: 'contract',
      entityId: newContract.id,
      action: 'criacao',
      changes: [
        { field: 'Tipo', oldValue: '', newValue: contractData.type === 'venda' ? 'Venda' : 'Locacao' },
        { field: 'Cliente', oldValue: '', newValue: contractData.client },
        { field: 'Imovel', oldValue: '', newValue: contractData.propertyTitle },
        { field: 'Valor', oldValue: '', newValue: String(contractData.value) },
      ],
      timestamp: new Date().toISOString(),
      user: 'Usuario Atual',
    }]);

    // Automatically update property status
    updatePropertyStatus(
      contractData.propertyId,
      contractData.type === 'venda' ? 'Vendido' : 'Alugado'
    );
  };

  const addDeal = async (deal: Omit<EsteiraDeal, 'id' | 'date'>) => {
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
        value: deal.value
      };

      await dealService.create(dto);
      fetchDeals();
      toast.success("Negócio criado com sucesso!");
    } catch (error) {
      console.error("Erro ao criar negócio:", error);
      toast.error("Erro ao criar negócio.");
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
    } catch (error) {
      console.error("Erro ao mover negócio:", error);
      fetchDeals(); // Revert
      toast.error("Erro ao atualizar etapa.");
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

  const addTicket = async (ticket: Omit<MaintenanceTicket, 'id' | 'date'>) => {
    try {
      // Map frontend model to backend DTO
      const dto: CreateMaintenanceTicketDTO = {
        type: ticket.type,
        category: ticket.category,
        propertyId: ticket.propertyId,
        contractId: ticket.contractId,
        propertyTitle: ticket.propertyTitle,
        requester: ticket.requester,
        profile: ticket.profile,
        status: ticket.status,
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
      const dto: UpdateMaintenanceTicketDTO = { ...updates };
      await maintenanceService.update(id, dto);
    } catch (error) {
      console.error("Erro ao atualizar ticket:", error);
      fetchTickets();
      toast.error("Erro ao atualizar ticket.");
    }
  };

  const addDocument = (doc: ContractDocument) => {
    setDocuments(prev => [...prev, doc]);
    // Audit log for document creation
    setAuditLog(prev => [...prev, {
      id: `AUD-${Date.now()}-d`,
      entityType: 'document',
      entityId: doc.id,
      action: 'criacao',
      changes: [
        { field: 'Nome', oldValue: '', newValue: doc.name },
        { field: 'Categoria', oldValue: '', newValue: doc.category },
        { field: 'Enviado por', oldValue: '', newValue: doc.uploadedBy },
      ],
      timestamp: new Date().toISOString(),
      user: 'Usuario Atual',
    }]);
  };

  const updateDocument = (id: string, updates: Partial<ContractDocument>) => {
    setDocuments(prev => {
      const oldDoc = prev.find(d => d.id === id);
      if (oldDoc) {
        const changes: { field: string; oldValue: string; newValue: string }[] = [];
        const isStatusChange = 'status' in updates && updates.status !== oldDoc.status;
        const skipFields = ['id', 'contractId', 'signers'];

        for (const key of Object.keys(updates) as (keyof ContractDocument)[]) {
          if (skipFields.includes(key)) continue;
          const oldVal = oldDoc[key];
          const newVal = updates[key];
          if (String(oldVal ?? '') !== String(newVal ?? '')) {
            const label = FIELD_LABELS[key] || key;
            changes.push({
              field: label,
              oldValue: oldVal != null ? String(oldVal) : '',
              newValue: newVal != null ? String(newVal) : '',
            });
          }
        }

        // Check signers changes
        if ('signers' in updates && updates.signers) {
          const oldSignedCount = oldDoc.signers.filter(s => s.status === 'assinado').length;
          const newSignedCount = updates.signers.filter(s => s.status === 'assinado').length;
          if (oldSignedCount !== newSignedCount) {
            changes.push({
              field: 'Assinantes',
              oldValue: `${oldSignedCount}/${oldDoc.signers.length} assinados`,
              newValue: `${newSignedCount}/${updates.signers.length} assinados`,
            });
          }
        }

        if (changes.length > 0) {
          setAuditLog(prevLog => [...prevLog, {
            id: `AUD-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            entityType: 'document',
            entityId: id,
            action: isStatusChange ? 'status_change' : 'edicao',
            changes,
            timestamp: new Date().toISOString(),
            user: 'Usuario Atual',
          }]);
        }
      }
      return prev.map(d => d.id === id ? { ...d, ...updates } : d);
    });
  };

  const deleteDocument = (id: string) => {
    const doc = documents.find(d => d.id === id);
    setDocuments(prev => prev.filter(d => d.id !== id));
    // Audit log for document deletion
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
    }
  };

  const getAuditLog = (entityId?: string, entityType?: AuditLogEntry['entityType']): AuditLogEntry[] => {
    if (!entityId && !entityType) return [...auditLog].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return auditLog
      .filter(e => (!entityId || e.entityId === entityId) && (!entityType || e.entityType === entityType))
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  };

  // === Appointments / Agenda ===
  const [appointments, setAppointments] = useState<Appointment[]>(initialAppointments);

  const addAppointment = async (apt: Omit<Appointment, 'id' | 'createdAt'>) => {
    try {
      const dto: CreateAppointmentDTO = {
        title: apt.title,
        date: apt.date,
        time: apt.time,
        endTime: apt.endTime,
        type: apt.type as any,
        client: apt.client,
        propertyId: apt.propertyId,
        agentId: apt.agentId,
        description: apt.description,
        status: apt.status as any
      };

      const response = await calendarService.create(dto);
      const apiApt = unwrapApiData<ApiAppointment>(response);
      const newApt = normalizeAppointment(apiApt, apt);

      setAppointments(prev => [newApt, ...prev]);

      toast.success("Agendamento criado!");
    } catch (error) {
      console.error("Erro ao criar agendamento:", error);
      toast.error("Erro ao criar agendamento.");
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
      leads, setLeads,
      agents,
      transactions, addTransaction, updateTransaction, deleteTransaction,
      updatePropertyStatus, createContract, addProperty, updateProperty,
      isRouletteEnabled, setIsRouletteEnabled,
      activeRouletteAgents, setActiveRouletteAgents,
      addLead, updateLead, updateLeadStatus,
      deals, addDeal, updateDeal, deleteDeal, moveDeal,
      addProposal, updateDueDiligence, addSigner, updateSignerStatus,
      tickets, addTicket, updateTicket,
      documents, addDocument, updateDocument, deleteDocument,
      auditLog, getAuditLog,
      appointments, addAppointment, updateAppointment, deleteAppointment,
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
