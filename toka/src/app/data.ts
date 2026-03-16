export type LeadStatus =
  | 'Novo'
  | 'Em Atendimento'
  | 'Qualificado'
  | 'Visita Agendada'
  | 'Em Negociação'
  | 'Proposta Enviada'
  | 'Convertido'
  | 'Perdido';

export type LeadType = 'captacao' | 'compra_venda' | 'locacao';

export type LeadSource = 'Site' | 'Indicacao' | 'Redes Sociais' | 'Manual' | 'Campanha' | 'Outros';

export interface Lead {
  id: string;
  name: string;
  email: string;
  phone: string;
  property: string;
  budget: number;
  status: LeadStatus;
  avatar: string;
  date: string;
  agentId?: string;
  role?: string;
  isClient?: boolean;
  leadType?: LeadType;
  source?: LeadSource;
}

export const initialLeads: Lead[] = [
  {
    id: 'L-101',
    name: 'Carlos Silva',
    email: 'carlos.silva@email.com',
    phone: '(11) 98765-4321',
    property: 'Cobertura Jardins',
    budget: 2500000,
    status: 'Novo',
    avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=150&h=150',
    date: '2023-10-15T10:30:00Z',
  },
  {
    id: 'L-102',
    name: 'Ana Mendes',
    email: 'ana.mendes@email.com',
    phone: '(21) 98877-6655',
    property: 'Apto Leblon 3 Quartos',
    budget: 1200000,
    status: 'Em Atendimento',
    avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=150&h=150',
    date: '2023-10-14T14:20:00Z',
  },
  {
    id: 'L-103',
    name: 'Roberto Costa',
    email: 'roberto.c@email.com',
    phone: '(31) 99123-5678',
    property: 'Casa em Condomínio',
    budget: 1800000,
    status: 'Visita Agendada',
    avatar: 'https://images.unsplash.com/photo-1556631508-3cb3e69108dc?auto=format&fit=crop&q=80&w=150&h=150',
    date: '2023-10-13T09:15:00Z',
  },
  {
    id: 'L-104',
    name: 'Mariana Lima',
    email: 'mari.lima@email.com',
    phone: '(41) 98888-1111',
    property: 'Studio Vila Madalena',
    budget: 650000,
    status: 'Proposta Enviada',
    avatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?auto=format&fit=crop&q=80&w=150&h=150',
    date: '2023-10-10T16:45:00Z',
  },
  {
    id: 'L-105',
    name: 'Fernando Souza',
    email: 'fernando.s@email.com',
    phone: '(11) 97777-2222',
    property: 'Terreno Alphaville',
    budget: 1000000,
    status: 'Qualificado',
    avatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&q=80&w=150&h=150',
    date: '2023-10-16T08:10:00Z',
  },
  {
    id: 'L-106',
    name: 'Juliana Castro',
    email: 'ju.castro@email.com',
    phone: '(21) 96666-3333',
    property: 'Casa Barra da Tijuca',
    budget: 4000000,
    status: 'Convertido',
    avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&q=80&w=150&h=150',
    date: '2023-09-28T11:00:00Z',
  },
  {
    id: 'L-107',
    name: 'Diego Martins',
    email: 'diego.m@email.com',
    phone: '(51) 95555-4444',
    property: 'Apto Centro Histórico',
    budget: 450000,
    status: 'Em Negociação',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=150&h=150',
    date: '2023-10-11T13:20:00Z',
  },
];

export const metricsData = [
  { name: 'Jan', leads: 40, fechados: 24 },
  { name: 'Fev', leads: 30, fechados: 13 },
  { name: 'Mar', leads: 20, fechados: 48 },
  { name: 'Abr', leads: 27, fechados: 39 },
  { name: 'Mai', leads: 18, fechados: 48 },
  { name: 'Jun', leads: 23, fechados: 38 },
  { name: 'Jul', leads: 34, fechados: 43 },
];

export type PropertyStatus =
  | 'Em Captação'
  | 'Em Portfólio'
  | 'Anunciado'
  | 'Em Atendimento'
  | 'Em Negociação'
  | 'Em Proposta'
  | 'Em Análise'
  | 'Em Contrato'
  | 'Alugado'
  | 'Vendido'
  | 'Em Administração'
  | 'Em Rescisão'
  | 'Disponível'
  | 'Inativo';

export interface PropertyAddress {
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  stateCode: string;
  postalCode: string;
  country?: string;
  countryCode?: string;
}

export function formatPropertyAddress(address: PropertyAddress): string {
  const parts = [
    address.street,
    address.number,
    address.complement,
  ].filter(Boolean).join(', ');
  return `${parts} - ${address.neighborhood}, ${address.city} - ${address.stateCode}`;
}

export interface Property {
  id: string;
  title: string;
  address: PropertyAddress;
  price: number;
  type: string;
  status: PropertyStatus;
  beds: number;
  baths: number;
  area: number;
  image: string;
  ownerId?: string;
  owners?: { id: string; percentage?: number }[];
  capturingBrokers?: { id: string; role: string; creci?: string }[];
  intermediationContractId?: string;
  availableFor?: string[];
  interestedLeads?: { id: string; date: string; source?: string }[];
  activeDealId?: string;
  partnershipPortfolio?: boolean;
}

export const initialProperties: Property[] = [
  {
    id: 'P-001',
    title: 'Cobertura Duplex com Vista',
    address: { street: 'Rua Oscar Freire', number: '1000', neighborhood: 'Jardins', city: 'São Paulo', state: 'São Paulo', stateCode: 'SP', postalCode: '01426-001' },
    price: 2500000,
    type: 'Cobertura',
    status: 'Anunciado',
    beds: 4,
    baths: 5,
    area: 320,
    image: 'https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&q=80&w=800&h=500',
  },
  {
    id: 'P-002',
    title: 'Apartamento Moderno 3 Quartos',
    address: { street: 'Av. Delfim Moreira', number: '200', neighborhood: 'Leblon', city: 'Rio de Janeiro', state: 'Rio de Janeiro', stateCode: 'RJ', postalCode: '22441-900' },
    price: 1200000,
    type: 'Apartamento',
    status: 'Em Proposta',
    beds: 3,
    baths: 2,
    area: 145,
    image: 'https://images.unsplash.com/photo-1493809842364-4c81cbac9fc0?auto=format&fit=crop&q=80&w=800&h=500',
  },
  {
    id: 'P-003',
    title: 'Casa em Condomínio Fechado',
    address: { street: 'Alameda Rio Negro', number: '500', neighborhood: 'Alphaville', city: 'Barueri', state: 'São Paulo', stateCode: 'SP', postalCode: '06454-000' },
    price: 1800000,
    type: 'Casa',
    status: 'Em Captação',
    beds: 4,
    baths: 4,
    area: 280,
    image: 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&q=80&w=800&h=500',
  },
  {
    id: 'P-004',
    title: 'Studio Mobiliado',
    address: { street: 'Rua Harmonia', number: '45', neighborhood: 'Vila Madalena', city: 'São Paulo', state: 'São Paulo', stateCode: 'SP', postalCode: '05435-000' },
    price: 650000,
    type: 'Studio',
    status: 'Em Contrato',
    beds: 1,
    baths: 1,
    area: 45,
    image: 'https://images.unsplash.com/photo-1536376072261-38c75010e6c9?auto=format&fit=crop&q=80&w=800&h=500',
  },
  {
    id: 'P-005',
    title: 'Mansão Contemporânea',
    address: { street: 'Av. Lúcio Costa', number: '3000', neighborhood: 'Barra da Tijuca', city: 'Rio de Janeiro', state: 'Rio de Janeiro', stateCode: 'RJ', postalCode: '22630-010' },
    price: 8500000,
    type: 'Casa',
    status: 'Em Administração',
    beds: 5,
    baths: 7,
    area: 850,
    image: 'https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&q=80&w=800&h=500',
  },
  {
    id: 'P-006',
    title: 'Loft Industrial',
    address: { street: 'Rua dos Andradas', number: '800', neighborhood: 'Centro Histórico', city: 'Porto Alegre', state: 'Rio Grande do Sul', stateCode: 'RS', postalCode: '90020-000' },
    price: 450000,
    type: 'Loft',
    status: 'Vendido',
    beds: 1,
    baths: 2,
    area: 75,
    image: 'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&q=80&w=800&h=500',
  },
];

export interface ChatMessage {
  id: string;
  text: string;
  sender: 'me' | 'other';
  time: string;
}

export interface Conversation {
  id: string;
  contactName: string;
  avatar: string;
  lastMessage: string;
  time: string;
  unread: number;
  messages: ChatMessage[];
  propertyInterest: string;
}

export const initialConversations: Conversation[] = [
  {
    id: 'C-1',
    contactName: 'Carlos Silva',
    avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=150&h=150',
    lastMessage: 'Podemos agendar a visita para sábado?',
    time: '10:32',
    unread: 2,
    propertyInterest: 'Cobertura Jardins',
    messages: [
      { id: 'm1', text: 'Olá Carlos, como vai? O apartamento em Jardins ainda está disponível.', sender: 'me', time: '10:15' },
      { id: 'm2', text: 'Tudo bem! Tenho interesse sim.', sender: 'other', time: '10:20' },
      { id: 'm3', text: 'Gostaria de ver algumas fotos a mais se possível.', sender: 'other', time: '10:21' },
      { id: 'm4', text: 'Claro, vou te enviar o tour virtual agora mesmo.', sender: 'me', time: '10:25' },
      { id: 'm5', text: 'Perfeito, gostei muito do que vi.', sender: 'other', time: '10:28' },
      { id: 'm6', text: 'Podemos agendar a visita para sábado?', sender: 'other', time: '10:30' },
    ]
  },
  {
    id: 'C-2',
    contactName: 'Ana Mendes',
    avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=150&h=150',
    lastMessage: 'Obrigada pelas informações!',
    time: 'Ontem',
    unread: 0,
    propertyInterest: 'Apto Leblon',
    messages: [
      { id: 'm1', text: 'Olá Ana, a documentação do imóvel já está pronta.', sender: 'me', time: '14:00' },
      { id: 'm2', text: 'Ótimo, vou encaminhar para o meu advogado.', sender: 'other', time: '14:30' },
      { id: 'm3', text: 'Obrigada pelas informações!', sender: 'other', time: '14:31' },
    ]
  },
  {
    id: 'C-3',
    contactName: 'Roberto Costa',
    avatar: 'https://images.unsplash.com/photo-1556631508-3cb3e69108dc?auto=format&fit=crop&q=80&w=150&h=150',
    lastMessage: 'Estou chegando no local.',
    time: 'Segunda',
    unread: 0,
    propertyInterest: 'Casa em Condomínio',
    messages: [
      { id: 'm1', text: 'Bom dia Roberto, confirmo nossa visita às 10h.', sender: 'me', time: '08:00' },
      { id: 'm2', text: 'Combinado.', sender: 'other', time: '08:15' },
      { id: 'm3', text: 'Estou chegando no local.', sender: 'other', time: '09:55' },
    ]
  },
];

export type AppointmentType = 'Visita' | 'Reuniao' | 'Reunião' | 'Ligacao' | 'Assinatura' | 'Vistoria' | 'Lembrete' | 'Outro';
export type AppointmentStatus = 'Pendente' | 'Confirmado' | 'Concluido' | 'Cancelado' | 'Reagendado' | 'Agendado';
export type AppointmentPriority = 'Alta' | 'Media' | 'Baixa';

export interface Appointment {
  id: string;
  title: string;
  client: string;
  type: AppointmentType;
  date: string; // ISO YYYY-MM-DD
  time: string; // HH:mm
  endTime: string; // HH:mm
  location: string;
  status: AppointmentStatus;
  priority: AppointmentPriority;
  description?: string;
  notes?: string;
  agentId?: string;
  propertyId?: string;
  contractId?: string;
  leadId?: string;
  isAllDay?: boolean;
  reminder?: number; // minutes before
  createdAt: string;
}

const today = () => new Date().toISOString().split('T')[0];
const dayOffset = (d: number) => new Date(Date.now() + d * 86400000).toISOString().split('T')[0];

export const initialAppointments: Appointment[] = [
  // Today
  {
    id: 'APT-001', title: 'Visita Cobertura Jardins', client: 'Carlos Silva', type: 'Visita',
    date: today(), time: '09:00', endTime: '10:00', location: 'Rua Oscar Freire, 1000 - Jardins, SP',
    status: 'Confirmado', priority: 'Alta', description: 'Cliente interessado em cobertura duplex 280m2. Segunda visita.',
    agentId: 'A-1', propertyId: 'P-001', reminder: 30, createdAt: '2026-03-10T10:00:00',
  },
  {
    id: 'APT-002', title: 'Reuniao de Proposta - Apto Vila Nova', client: 'Carlos Almeida', type: 'Reuniao',
    date: today(), time: '11:00', endTime: '12:00', location: 'Escritorio Central - Sala 3',
    status: 'Confirmado', priority: 'Alta', description: 'Apresentacao de contraproposta do proprietario.',
    agentId: 'A-1', leadId: 'L-1', reminder: 15, createdAt: '2026-03-09T14:00:00',
  },
  {
    id: 'APT-003', title: 'Assinatura Contrato Leblon', client: 'Ana Mendes', type: 'Assinatura',
    date: today(), time: '14:30', endTime: '15:30', location: 'Escritorio ImobCRM - Sala VIP',
    status: 'Pendente', priority: 'Alta', description: 'Assinatura digital do contrato de locacao. Todos os documentos ja conferidos.',
    agentId: 'A-2', contractId: 'CTR-004', reminder: 60, createdAt: '2026-03-08T16:00:00',
  },
  {
    id: 'APT-004', title: 'Ligacao Follow-up Investidor', client: 'Roberto Nogueira', type: 'Ligacao',
    date: today(), time: '16:00', endTime: '16:30', location: 'Remoto',
    status: 'Pendente', priority: 'Media', description: 'Retorno sobre interesse em sala comercial no Centro.',
    agentId: 'A-1', reminder: 10, createdAt: '2026-03-11T09:00:00',
  },
  {
    id: 'APT-005', title: 'Vistoria de Saida - Green Park', client: 'Sistema', type: 'Vistoria',
    date: today(), time: '17:00', endTime: '18:30', location: 'Residencial Green Park - Casa 12',
    status: 'Confirmado', priority: 'Media', description: 'Vistoria de saida do inquilino. Verificar estado de conservacao.',
    agentId: 'A-3', contractId: 'CTR-003', propertyId: 'P-003', reminder: 60, createdAt: '2026-03-07T08:00:00',
  },
  // Tomorrow
  {
    id: 'APT-006', title: 'Call de Alinhamento Semanal', client: 'Fernando Souza', type: 'Ligacao',
    date: dayOffset(1), time: '10:00', endTime: '10:45', location: 'Google Meet',
    status: 'Confirmado', priority: 'Media', description: 'Alinhamento semanal sobre pipeline de vendas.',
    agentId: 'A-2', reminder: 15, createdAt: '2026-03-10T11:00:00',
  },
  {
    id: 'APT-007', title: 'Visita Casa Alphaville', client: 'Mariana Lima', type: 'Visita',
    date: dayOffset(1), time: '14:00', endTime: '15:30', location: 'Residencial 2, Alphaville - Lote 45',
    status: 'Pendente', priority: 'Media', description: 'Primeira visita. Cliente busca casa com 4 quartos, piscina e seguranca 24h.',
    agentId: 'A-1', propertyId: 'P-005', reminder: 30, createdAt: '2026-03-11T16:00:00',
  },
  {
    id: 'APT-008', title: 'Reuniao de Fechamento TechCorp', client: 'TechCorp S.A.', type: 'Reuniao',
    date: dayOffset(1), time: '16:00', endTime: '17:00', location: 'Escritorio Central - Sala de Reunioes',
    status: 'Confirmado', priority: 'Alta', description: 'Revisao final do contrato de locacao da sala comercial.',
    agentId: 'A-2', contractId: 'CTR-005', reminder: 30, createdAt: '2026-03-09T10:00:00',
  },
  // Day after tomorrow
  {
    id: 'APT-009', title: 'Vistoria de Entrada - Studio Centro', client: 'Fernanda Lima', type: 'Vistoria',
    date: dayOffset(2), time: '09:30', endTime: '11:00', location: 'Rua Augusta, 1500 - Apto 1201',
    status: 'Confirmado', priority: 'Media', description: 'Vistoria de entrada. Documentacao fotografica completa.',
    agentId: 'A-3', contractId: 'CTR-004', propertyId: 'P-004', reminder: 60, createdAt: '2026-03-08T14:00:00',
  },
  {
    id: 'APT-010', title: 'Visita Lote Jardins - Ana Paula', client: 'Ana Paula', type: 'Visita',
    date: dayOffset(2), time: '15:00', endTime: '16:00', location: 'Loteamento Jardins - Lote 5',
    status: 'Pendente', priority: 'Baixa', description: 'Terceira visita. Cliente pediu desconto, aguardando posicionamento.',
    agentId: 'A-1', leadId: 'L-3', propertyId: 'P-002', reminder: 30, createdAt: '2026-03-10T17:00:00',
  },
  // 3 days from now
  {
    id: 'APT-011', title: 'Ligacao Proprietario - Reajuste', client: 'Joao Silva', type: 'Ligacao',
    date: dayOffset(3), time: '11:00', endTime: '11:30', location: 'Remoto',
    status: 'Pendente', priority: 'Media', description: 'Discutir reajuste anual do contrato CTR-003.',
    agentId: 'A-1', contractId: 'CTR-003', reminder: 15, createdAt: '2026-03-11T10:00:00',
  },
  {
    id: 'APT-012', title: 'Reuniao Parceiro - Imobiliaria Premium', client: 'Imobiliaria Premium', type: 'Reuniao',
    date: dayOffset(3), time: '14:00', endTime: '15:00', location: 'Restaurante Fasano - Jardins',
    status: 'Confirmado', priority: 'Baixa', description: 'Almoco para discutir parceria de indicacao mutua.',
    agentId: 'A-2', reminder: 60, createdAt: '2026-03-09T11:00:00',
  },
  // 5 days from now
  {
    id: 'APT-013', title: 'Assinatura Digital - Contrato Locacao', client: 'Maria Santos', type: 'Assinatura',
    date: dayOffset(5), time: '10:00', endTime: '10:30', location: 'Remoto - DocuSign',
    status: 'Pendente', priority: 'Alta', description: 'Envio do contrato via DocuSign. Garantia por caucao ja confirmada.',
    agentId: 'A-2', contractId: 'CTR-002', reminder: 120, createdAt: '2026-03-10T09:00:00',
  },
  // Past events
  {
    id: 'APT-014', title: 'Visita Apartamento Centro', client: 'Pedro Henrique', type: 'Visita',
    date: dayOffset(-1), time: '10:00', endTime: '11:00', location: 'Av. Paulista, 1578 - Apto 802',
    status: 'Concluido', priority: 'Media', description: 'Visita realizada com sucesso. Cliente gostou mas pediu prazo para pensar.',
    agentId: 'A-1', reminder: 30, createdAt: '2026-03-08T10:00:00',
  },
  {
    id: 'APT-015', title: 'Reuniao Equipe - Review Mensal', client: 'Equipe Interna', type: 'Reuniao',
    date: dayOffset(-1), time: '15:00', endTime: '16:30', location: 'Escritorio Central - Sala Principal',
    status: 'Concluido', priority: 'Baixa', description: 'Revisao mensal de metas e pipeline.',
    agentId: 'A-2', reminder: 30, createdAt: '2026-03-05T11:00:00',
  },
  {
    id: 'APT-016', title: 'Ligacao Cancelada - Sr. Marcos', client: 'Marcos Pereira', type: 'Ligacao',
    date: dayOffset(-2), time: '14:00', endTime: '14:30', location: 'Remoto',
    status: 'Cancelado', priority: 'Baixa', description: 'Cliente cancelou por viagem de ultima hora. Reagendar.',
    agentId: 'A-3', reminder: 15, createdAt: '2026-03-06T09:00:00',
  },
  // 7 days from now
  {
    id: 'APT-017', title: 'Open House - Cobertura Duplex', client: 'Publico Geral', type: 'Visita',
    date: dayOffset(7), time: '10:00', endTime: '16:00', location: 'Rua Haddock Lobo, 500 - Cobertura',
    status: 'Confirmado', priority: 'Alta', description: 'Evento de open house para lancamento da cobertura. Marketing ja confirmado.',
    agentId: 'A-1', propertyId: 'P-001', isAllDay: true, reminder: 1440, createdAt: '2026-03-01T09:00:00',
  },
  {
    id: 'APT-018', title: 'Lembrete: Vencimento Contrato CTR-003', client: 'Carlos Oliveira', type: 'Lembrete',
    date: dayOffset(10), time: '08:00', endTime: '08:00', location: '',
    status: 'Pendente', priority: 'Alta', description: 'Contrato vence em 30 dias. Iniciar processo de renovacao.',
    agentId: 'A-1', contractId: 'CTR-003', reminder: 0, createdAt: '2026-03-01T08:00:00',
  },
];

// ── Document Checklist Types ──────────────────────────────────────

export type ChecklistItemStatus = 'pending' | 'uploaded' | 'approved' | 'rejected';

export type ChecklistItemCategory = 'pessoal' | 'financeiro' | 'imovel' | 'juridico' | 'outros';

export const CHECKLIST_CATEGORY_LABELS: Record<ChecklistItemCategory, string> = {
  pessoal: 'Pessoal',
  financeiro: 'Financeiro',
  imovel: 'Imóvel',
  juridico: 'Jurídico',
  outros: 'Outros',
};

export interface DocumentChecklistItem {
  id: string;
  name: string;
  category: ChecklistItemCategory;
  status: ChecklistItemStatus;
  required: boolean;
  description?: string;
  rejectionReason?: string;
  uploadedAt?: string;
  reviewedAt?: string;
  ocrValidated?: boolean;
  solicited?: boolean;
  solicitedAt?: string;
}

export type ChecklistTemplateId = 'pf_compra_financiamento' | 'pf_compra_avista' | 'pj_compra' | 'locacao_pf' | 'locacao_pj';

export interface ChecklistTemplate {
  id: ChecklistTemplateId;
  label: string;
  items: { name: string; category: ChecklistItemCategory; required: boolean; description?: string }[];
}

export const DEFAULT_CHECKLIST_TEMPLATES: ChecklistTemplate[] = [
  {
    id: 'pf_compra_financiamento',
    label: 'PF — Compra com Financiamento',
    items: [
      { name: 'Documento de Identidade (RG/CNH)', category: 'pessoal', required: true },
      { name: 'CPF', category: 'pessoal', required: true },
      { name: 'Certidão de Nascimento ou Casamento', category: 'pessoal', required: true },
      { name: 'Comprovante de Residência', category: 'pessoal', required: true },
      { name: 'Comprovante de Renda (3 últimos meses)', category: 'financeiro', required: true },
      { name: 'Declaração de Imposto de Renda Completa', category: 'financeiro', required: true },
      { name: 'Extrato do FGTS', category: 'financeiro', required: true },
      { name: 'Carteira de Trabalho (páginas de identificação)', category: 'financeiro', required: false },
    ],
  },
  {
    id: 'pf_compra_avista',
    label: 'PF — Compra à Vista',
    items: [
      { name: 'Documento de Identidade (RG/CNH)', category: 'pessoal', required: true },
      { name: 'CPF', category: 'pessoal', required: true },
      { name: 'Certidão de Nascimento ou Casamento', category: 'pessoal', required: true },
      { name: 'Comprovante de Residência', category: 'pessoal', required: true },
      { name: 'Comprovante de Renda ou Declaração de IR', category: 'financeiro', required: true },
    ],
  },
  {
    id: 'pj_compra',
    label: 'PJ — Compra',
    items: [
      { name: 'Contrato Social e Alterações', category: 'juridico', required: true },
      { name: 'Cartão CNPJ', category: 'juridico', required: true },
      { name: 'Procuração do Representante Legal', category: 'juridico', required: true },
      { name: 'Documentos dos Sócios (RG/CPF)', category: 'pessoal', required: true },
      { name: 'Balanço Patrimonial (último exercício)', category: 'financeiro', required: true },
      { name: 'Certidões Negativas (Federal, Estadual, Municipal)', category: 'juridico', required: true },
    ],
  },
  {
    id: 'locacao_pf',
    label: 'PF — Locação',
    items: [
      { name: 'Documento de Identidade (RG/CNH)', category: 'pessoal', required: true },
      { name: 'CPF', category: 'pessoal', required: true },
      { name: 'Comprovante de Residência Atual', category: 'pessoal', required: true },
      { name: 'Comprovante de Renda (3 últimos meses)', category: 'financeiro', required: true },
      { name: 'Documentos do Fiador (RG, CPF, Renda, Matrícula do Imóvel)', category: 'pessoal', required: false, description: 'Caso a garantia seja fiança' },
    ],
  },
  {
    id: 'locacao_pj',
    label: 'PJ — Locação',
    items: [
      { name: 'Contrato Social e Última Alteração', category: 'juridico', required: true },
      { name: 'Cartão CNPJ', category: 'juridico', required: true },
      { name: 'Balanço Patrimonial ou DRE', category: 'financeiro', required: true },
      { name: 'Documentos dos Sócios (RG/CPF)', category: 'pessoal', required: true },
      { name: 'Comprovante de Endereço da Empresa', category: 'pessoal', required: true },
    ],
  },
];