import { formatTimestampBR } from "../../../utils/format";

// ── Ferramentas do sistema (MCP): rótulo amigável em pt-BR + prompt natural
// que dispara a ferramenta no backend com cobertura de todas as ferramentas MCP.
export const TOOL_LABELS: Record<string, string> = {
  get_company_settings: "Configurações da empresa",
  search_leads: "Buscar leads",
  get_lead_by_id: "Detalhar lead",
  get_lead_by_email: "Lead por e-mail",
  get_lead_by_phone: "Lead por telefone",
  get_lead_by_display_id: "Lead por código",
  get_matched_properties: "Imóveis compatíveis",
  create_lead: "Criar lead",
  add_lead_note: "Adicionar nota ao lead",
  add_lead_note_from_screen: "Nota ao lead da tela",
  update_lead: "Atualizar lead",
  search_properties: "Buscar imóveis",
  get_property_by_id: "Detalhar imóvel",
  create_property: "Cadastrar imóvel",
  add_property_owner: "Vincular proprietário",
  link_lead_to_property: "Vincular interessado ao imóvel",
  unlink_lead_from_property: "Desvincular interessado do imóvel",
  set_property_active_deal: "Definir negócio ativo",
  search_brokers: "Buscar corretores",
  get_brokers: "Corretores",
  get_broker_by_id: "Detalhar corretor",
  get_broker_performance: "Desempenho do corretor",
  search_deals: "Buscar negócios",
  get_deal_by_id: "Detalhar negócio",
  get_deal_stats: "Indicadores de negócios",
  get_deals_pipeline: "Pipeline de negócios",
  create_deal: "Criar negócio",
  create_deal_from_lead_and_property: "Negócio de lead + imóvel",
  update_deal_status: "Mover etapa do negócio",
  list_checklist_templates: "Templates de checklist",
  init_deal_checklist: "Iniciar checklist do negócio",
  add_deal_checklist_item: "Adicionar item ao checklist",
  solicit_deal_checklist_item: "Solicitar item do checklist",
  update_deal_checklist_item_status: "Atualizar status do checklist",
  remove_deal_checklist_item: "Remover item do checklist",
  get_calendar_events: "Compromissos",
  search_appointments: "Buscar compromissos",
  get_appointment_by_id: "Detalhar compromisso",
  create_appointment: "Agendar compromisso",
  update_appointment: "Atualizar compromisso",
  search_charges: "Buscar cobranças",
  search_transactions: "Buscar transações",
  search_transfers: "Buscar repasses",
  search_invoices: "Buscar faturas",
  get_financial_summary: "Indicadores financeiros",
  get_financial_dashboard: "Painel de inadimplência",
  get_financial_transactions: "Transações financeiras",
  get_financial_charges: "Cobranças financeiras",
  get_financial_transfers: "Repasses financeiros",
  get_financial_invoices: "Faturas financeiras",
  get_documents: "Acessar documentos",
  get_contracts: "Contratos",
  get_contract_by_id: "Detalhar contrato",
  list_contract_templates: "Modelos de contrato",
  get_contract_template_by_id: "Detalhar modelo de contrato",
  create_contract: "Gerar contrato",
  get_fiscal_reports: "Relatórios fiscais",
  get_delinquency_aging: "Inadimplência",
  search_inspections: "Buscar vistorias",
  get_inspection_by_id: "Detalhar vistoria",
  create_inspection: "Criar vistoria",
  update_inspection: "Atualizar vistoria",
  search_tickets: "Buscar chamados",
  search_help: "Central de Ajuda",
  get_help_topic: "Guia da plataforma",
};

const STATUS_WORDS_PT: Record<string, string> = {
  PENDING: "pendente",
  PAID: "pago",
  SIGNED: "assinado",
  OVERDUE: "em atraso",
  TRANSFERRED: "transferido",
  COMPLETED: "concluído",
  APPROVED: "aprovado",
  REJECTED: "recusado",
  UPLOADED: "enviado",
  DRAFT: "rascunho",
  ACTIVE: "ativo",
  INACTIVE: "inativo",
  CANCELLED: "cancelado",
  FAILED: "com falha",
  NEGOTIATION: "em negociação",
  PROPOSAL: "proposta",
  ANALYSIS: "em análise",
  CONTRACT: "contrato",
  CONVERTED: "convertido",
  NEW: "novo",
  CONTACTED: "em atendimento",
  QUALIFIED: "qualificado",
  LOST: "perdido",
  SALE: "venda",
  RENT: "locação",
  VISIT: "visita",
  MEETING: "reunião",
  CALL: "ligação",
  BUYER: "comprador",
  SELLER: "vendedor",
  TENANT: "inquilino",
  OWNER: "proprietário",
  GUARANTOR: "fiador",
  LANDLORD: "proprietário (locação)",
  APARTMENT: "apartamento",
  HOUSE: "casa",
  COMMERCIAL: "comercial",
  LAND: "terreno",
  OTHER: "outro",
  IDENTITY: "identidade",
  INCOME: "renda",
  PROPERTY: "imóvel",
  DUE_DILIGENCE: "diligência",
  SOLICITED: "solicitado",
  PENDING_ACCEPTANCE: "aguardando aceite",
  VISIT_SCHEDULED: "visita agendada",
  DISQUALIFIED: "desqualificado",
  STATUS_CHANGED: "status alterado",
  CREATED: "criado",
  NOTE_ADDED: "anotação adicionada",
  ASSIGNED: "corretor atribuído",
  UNASSIGNED: "sem corretor",
  QUALIFICATION_UPDATED: "qualificação atualizada",
  APPOINTMENT_SCHEDULED: "compromisso agendado",
  WEBSITE: "site",
  REFERRAL: "indicação",
  SOCIAL: "redes sociais",
  WHATSAPP: "WhatsApp",
  CAMPAIGN: "campanha",
  MANUAL: "cadastro manual",
  HIGH: "alta",
  MEDIUM: "média",
  LOW: "baixa",
  URGENT: "urgente",
  ENTRADA: "entrada",
  SAIDA: "saída",
  MANUTENCAO: "manutenção",
  RESIDENTIAL: "residencial",
  AVAILABLE: "disponível",
  SOLD: "vendido",
  RENTED: "alugado",
  PIX: "Pix",
  BOLETO: "Boleto",
  TRANSFER: "Transferência",
  CREDIT_CARD: "Cartão de crédito",
  ACCEPTED: "aceito",
  DECLINED: "recusado",
  REFUSED: "recusado",
  EXPIRED: "expirado",
  OPEN: "aberto",
  IN_PROGRESS: "em andamento",
  RESOLVED: "resolvido",
  CLOSED: "fechado",
  PARTIAL: "parcial",
  PARTIALLY_PAID: "parcialmente pago",
  TERMINATED: "encerrado",
  RENEWED: "renovado",
  PUBLISHED: "publicado",
  UNPUBLISHED: "não publicado",
  IN_PORTFOLIO: "na carteira",
  PROSPECTING: "em captação",
  WAITING: "aguardando",
  QUEUED: "na fila",
  PROCESSING: "em processamento",
  CONFIRMED: "confirmado",
  SCHEDULED: "agendado",
  RESERVED: "reservado",
  DELINQUENT: "inadimplente",
  UPCOMING: "a vencer",
  DUE: "vencido",
  SETTLED: "liquidado",
  CLEARED: "compensado",
  VOID: "anulado",
  SKIPPED: "ignorado",
  PENDING_SIGNATURE: "aguardando assinatura",
  CANCELED: "cancelado",
  ENTRY: "entrada",
  EXIT: "saída",
  PERIODIC: "periódica",
  CHECKED: "conferido",
  VERIFIED: "verificado",
  PASSED: "aprovado",
  ENABLED: "ativado",
  DISABLED: "desativado",
};

export const FIELD_LABELS_PT: Record<string, string> = {
  title: "Título",
  name: "Nome",
  nome: "Nome",
  email: "E-mail",
  phone: "Telefone",
  client: "Cliente",
  client_name: "Cliente",
  customer_id: "Cliente",
  customer_name: "Cliente",
  owner: "Proprietário",
  owner_id: "Proprietário",
  owner_lead_id: "Proprietário (lead)",
  tenant_id: "Inquilino",
  property: "Imóvel",
  property_id: "Imóvel",
  property_title: "Imóvel",
  captacao_property_id: "Imóvel de captação",
  contract_id: "Contrato",
  template_id: "Modelo de contrato",
  lead_id: "Lead",
  deal_id: "Negócio",
  item_id: "Item do checklist",
  appointment_id: "Compromisso",
  inspection_id: "Vistoria",
  reference_id: "Referência",
  entity_type: "Tipo de registro",
  entity_id: "Registro",
  broker: "Corretor",
  broker_id: "Corretor",
  assigned_broker_id: "Corretor responsável",
  inspector_id: "Vistoriador",
  inspector_name: "Nome do vistoriador",
  agent_id: "Corretor",
  agent_name: "Corretor",
  party_id: "Parte / signatário",
  date: "Data",
  time: "Horário",
  end_time: "Horário de término",
  start_date: "Data inicial",
  end_date: "Data final",
  due_date: "Vencimento",
  scheduled_date: "Data agendada",
  completed_date: "Data de conclusão",
  created_at: "Cadastro",
  updated_at: "Atualizado em",
  amount: "Valor",
  value: "Valor",
  total: "Total",
  price: "Preço",
  sale_price: "Preço de venda",
  rent_price: "Valor do aluguel",
  min_price: "Preço mínimo (R$)",
  max_price: "Preço máximo (R$)",
  min_amount: "Valor mínimo (R$)",
  max_amount: "Valor máximo (R$)",
  min_value: "Valor mínimo (R$)",
  max_value: "Valor máximo (R$)",
  net_amount: "Valor líquido",
  gross_amount: "Valor bruto",
  percentage: "Percentual (%)",
  status: "Status",
  stage: "Etapa",
  type: "Tipo",
  listing_type: "Finalidade",
  category: "Categoria",
  role: "Papel",
  priority: "Prioridade",
  source: "Origem",
  reason: "Motivo",
  rejection_reason: "Motivo da recusa",
  content: "Conteúdo da anotação",
  subtitle: "Detalhe",
  note: "Observação",
  notes: "Observações",
  description: "Descrição",
  descricao: "Descrição",
  address: "Endereço",
  neighborhood: "Bairro",
  city: "Cidade",
  state: "Estado",
  zip_code: "CEP",
  bedrooms: "Quartos",
  bathrooms: "Banheiros",
  parking: "Vagas",
  area: "Área (m²)",
  area_min: "Área mínima (m²)",
  area_max: "Área máxima (m²)",
  min_bedrooms: "Mínimo de quartos",
  min_bathrooms: "Mínimo de banheiros",
  required: "Obrigatório",
  link_interested: "Vincular lead como interessado",
  set_active_deal: "Definir como negócio ativo",
  qualification_json: "Qualificação detalhada",
  property_interest_json: "Perfil de interesse do imóvel",
  property_interest: "Perfil de interesse do imóvel",
  items_json: "Itens do checklist",
  qualification: "Qualificação",
  interest_min_price: "Valor mínimo de interesse (R$)",
  interest_max_price: "Valor máximo de interesse (R$)",
  interest_type: "Tipo de imóvel de interesse",
  interest_location: "Localização de interesse",
  interest_bedrooms_min: "Mínimo de quartos",
  interest_bathrooms_min: "Mínimo de banheiros",
  interest_parking_min: "Mínimo de vagas",
  interest_area_min: "Área mínima (m²)",
  interest_area_max: "Área máxima (m²)",
  preferred_location: "Localização desejada",
  price_range: "Faixa de preço",
  min: "Mínimo",
  max: "Máximo",
  features: "Características",
  budget: "Orçamento (R$)",
  purpose: "Finalidade",
  financing: "Financiamento",
  payment_method: "Forma de pagamento",
  urgency: "Urgência",
  timeframe: "Prazo",
  timeline: "Prazo",
  income: "Renda (R$)",
  monthly_income: "Renda mensal (R$)",
  profession: "Profissão",
  profissao: "Profissão",
  nationality: "Nacionalidade",
  nacionalidade: "Nacionalidade",
  marital_status: "Estado civil",
  cpf: "CPF",
  cnpj: "CNPJ",
  rg: "RG",
  document: "CPF / CNPJ",
  cpf_cnpj: "CPF / CNPJ",
  cep: "CEP",
  whatsapp: "WhatsApp",
  celular: "Celular",
  telefone: "Telefone",
  commission_pct: "Comissão (%)",
  late_fee_pct: "Multa por atraso (%)",
  monthly_interest_pct: "Juros mensais (%)",
  discount: "Desconto",
  new_status: "Novo status",
  previous_status: "Status anterior",
  action: "Ação",
  details: "Detalhes",
  user_id: "Responsável",
  timestamp: "Data e hora",
  display_id: "Código",
  is_client: "Já é cliente",
  history: "Histórico",
  id: "Identificador",
  kind: "Tipo",
  label: "Rótulo",
  tone: "Indicador visual",
  change: "Variação",
  items: "Itens",
  badges: "Destaques",
  metadata: "Metadados",
  components: "Componentes",
  surface_id: "Identificador do painel",
  surfaceid: "Identificador do painel",
  trailing: "Valor complementar",
  account_id: "Conta",
  assignee_id: "Responsável",
  company_name: "Empresa",
  condition: "Condição",
  dry_run: "Simulação (sem gravar)",
  year: "Ano",
  scope: "Escopo",
  paused: "Pausado",
  region: "Região",
  due_from: "Vencimento inicial",
  due_to: "Vencimento final",
  issued_from: "Emissão inicial",
  issued_to: "Emissão final",
  paid_from: "Pagamento inicial",
  paid_to: "Pagamento final",
  created_from: "Criado a partir de",
  created_to: "Criado até",
  updated_from: "Atualizado a partir de",
  updated_to: "Atualizado até",
  assigned_from: "Atribuído a partir de",
  assigned_to: "Atribuído até",
  last_interaction_from: "Última interação desde",
  last_interaction_to: "Última interação até",
  expires_after: "Válido após",
  expires_before: "Válido antes de",
  date_from: "Data inicial",
  date_to: "Data final",
  from: "De",
  to: "Até",
  stale_days: "Dias sem atualização",
  roulette_retries_min: "Mínimo de repasses na roleta",
  escalation_level_min: "Nível mínimo de escalonamento",
  is_captacao: "Captação",
  is_priority: "Prioritário",
  qualified: "Qualificado",
  active: "Ativo",
  unassigned: "Sem corretor",
  status_in: "Status incluídos",
  source_in: "Origens incluídas",
  tag: "Etiqueta",
  topic_id: "Tópico",
  tier_id: "Plano",
  specialty: "Especialidade",
  reference_month: "Mês de referência",
  report_url: "URL do laudo",
  property_address: "Endereço do imóvel",
  party_name: "Nome da parte",
  party_email: "E-mail da parte",
  owner_type: "Tipo de proprietário",
  findings_json: "Apontamentos da vistoria",
  q: "Busca",
  search: "Busca",
  query: "Consulta",
  note_search: "Buscar nas anotações",
  limit: "Limite",
  offset: "Deslocamento",
  time_zone: "Fuso horário",
  publication_status: "Status de publicação",
  open_path: "Ação de navegação",
};

export const isCurrencyFieldKey = (key: string): boolean => {
  const k = (key || "").toLowerCase();
  if (/pct|percent|area|bedroom|bathroom|parking|vaga|quarto|banheiro/.test(k)) return false;
  return /price|budget|amount|value|valor|income|renda|salary|salario/.test(k);
};

const ISO_TIMESTAMP_WITH_TIME_RE = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?\b/;

/** Formata timestamps ISO em horário local e traduz tokens/enumerações comuns em pt-BR. */
export const formatAiDetailValuePtBR = (raw: string): string => {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  if (ISO_TIMESTAMP_WITH_TIME_RE.test(trimmed)) {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/.test(trimmed)) {
      const formatted = formatTimestampBR(trimmed);
      if (formatted) return formatted.replace(",", "");
    }
    return trimmed.replace(ISO_TIMESTAMP_WITH_TIME_RE, (iso) => {
      const formatted = formatTimestampBR(iso);
      return formatted ? formatted.replace(",", "") : iso;
    });
  }
  return translateStatusTextPtBR(trimmed);
};

export const formatCurrencyBRLPtBR = (num: number): string =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(num);

export const translateFieldLabelPtBR = (key: string, schemaTitle?: string): string => {
  const rawKey = (key || "").trim();
  const norm = rawKey.toLowerCase();
  if (norm && FIELD_LABELS_PT[norm]) return FIELD_LABELS_PT[norm];

  const snakeNorm = rawKey.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[\s-]+/g, "_").toLowerCase();
  if (snakeNorm && FIELD_LABELS_PT[snakeNorm]) return FIELD_LABELS_PT[snakeNorm];

  const cleanTitle = typeof schemaTitle === "string" ? schemaTitle.trim().replace(/\s*\(JSON\)\s*$/i, "").trim() : "";
  if (cleanTitle) {
    const titleAsKey = cleanTitle.toLowerCase().replace(/[\s-]+/g, "_");
    if (FIELD_LABELS_PT[titleAsKey]) return FIELD_LABELS_PT[titleAsKey];
    return cleanTitle;
  }

  return rawKey.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
};

const UI_BUTTON_LABELS_PT: Record<string, string> = {
  execute: "Executar",
  run: "Executar",
  submit: "Enviar",
  send: "Enviar",
  edit: "Editar",
  "edit json": "Editar JSON",
  confirm: "Confirmar",
  cancel: "Cancelar",
  save: "Salvar",
  close: "Fechar",
  open: "Abrir",
  view: "Visualizar",
  "view details": "Ver detalhes",
  details: "Detalhes",
  apply: "Aplicar",
  reset: "Redefinir",
  copy: "Copiar",
  copied: "Copiado",
  filter: "Filtrar",
  search: "Buscar",
  refresh: "Atualizar",
  update: "Atualizar",
  approve: "Aprovar",
  reject: "Reprovar",
  create: "Criar",
  delete: "Excluir",
  remove: "Remover",
  next: "Avançar",
  previous: "Voltar",
  back: "Voltar",
  download: "Baixar",
  export: "Exportar",
};

export const translateUiButtonLabelPtBR = (label: string): string => {
  const clean = (label || "").trim();
  const mapped = UI_BUTTON_LABELS_PT[clean.toLowerCase()];
  return mapped ?? clean;
};

export interface SemanticSelectOption {
  value: string;
  label: string;
}

const LEAD_STATUS_OPTIONS: SemanticSelectOption[] = [
  { value: "NEW", label: "Novo" },
  { value: "CONTACTED", label: "Em atendimento" },
  { value: "QUALIFIED", label: "Qualificado" },
  { value: "VISIT_SCHEDULED", label: "Visita agendada" },
  { value: "PROPOSAL", label: "Proposta enviada" },
  { value: "NEGOTIATION", label: "Em negociação" },
  { value: "CONVERTED", label: "Convertido" },
  { value: "LOST", label: "Perdido" },
  { value: "DISQUALIFIED", label: "Desqualificado" },
];

const DEAL_STATUS_OPTIONS: SemanticSelectOption[] = [
  { value: "NEGOTIATION", label: "Em negociação" },
  { value: "PROPOSAL", label: "Proposta" },
  { value: "ANALYSIS", label: "Em análise" },
  { value: "CONTRACT", label: "Contrato" },
  { value: "CONVERTED", label: "Convertido" },
  { value: "CANCELLED", label: "Cancelado" },
];

const CHECKLIST_STATUS_OPTIONS: SemanticSelectOption[] = [
  { value: "pending", label: "Pendente" },
  { value: "solicited", label: "Solicitado" },
  { value: "uploaded", label: "Enviado" },
  { value: "approved", label: "Aprovado" },
  { value: "rejected", label: "Recusado" },
];

const APPOINTMENT_STATUS_OPTIONS: SemanticSelectOption[] = [
  { value: "Agendado", label: "Agendado" },
  { value: "Confirmado", label: "Confirmado" },
  { value: "Concluido", label: "Concluído" },
  { value: "Cancelado", label: "Cancelado" },
];

const INSPECTION_STATUS_OPTIONS: SemanticSelectOption[] = [
  { value: "Agendada", label: "Agendada" },
  { value: "Em Andamento", label: "Em andamento" },
  { value: "Concluida", label: "Concluída" },
  { value: "Cancelada", label: "Cancelada" },
];

const LEAD_ROLE_OPTIONS: SemanticSelectOption[] = [
  { value: "buyer", label: "Comprador" },
  { value: "owner", label: "Proprietário (captação)" },
  { value: "tenant", label: "Inquilino" },
  { value: "seller", label: "Vendedor" },
  { value: "landlord", label: "Proprietário (locação)" },
  { value: "guarantor", label: "Fiador" },
];

const PROPERTY_TYPE_OPTIONS: SemanticSelectOption[] = [
  { value: "apartment", label: "Apartamento" },
  { value: "house", label: "Casa" },
  { value: "commercial", label: "Comercial" },
  { value: "land", label: "Terreno" },
  { value: "other", label: "Outro" },
];

const DEAL_TYPE_OPTIONS: SemanticSelectOption[] = [
  { value: "SALE", label: "Venda" },
  { value: "RENT", label: "Locação" },
];

const APPOINTMENT_TYPE_OPTIONS: SemanticSelectOption[] = [
  { value: "visit", label: "Visita" },
  { value: "meeting", label: "Reunião" },
  { value: "call", label: "Ligação" },
];

const INSPECTION_TYPE_OPTIONS: SemanticSelectOption[] = [
  { value: "Entrada", label: "Entrada" },
  { value: "Saida", label: "Saída" },
  { value: "Manutencao", label: "Manutenção" },
];

const PRIORITY_OPTIONS: SemanticSelectOption[] = [
  { value: "LOW", label: "Baixa" },
  { value: "MEDIUM", label: "Média" },
  { value: "HIGH", label: "Alta" },
  { value: "URGENT", label: "Urgente" },
];

const LEAD_SOURCE_OPTIONS: SemanticSelectOption[] = [
  { value: "WEBSITE", label: "Site" },
  { value: "REFERRAL", label: "Indicação" },
  { value: "SOCIAL", label: "Redes sociais" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "MANUAL", label: "Manual" },
  { value: "CAMPAIGN", label: "Campanha" },
  { value: "OTHER", label: "Outros" },
];

const CHECKLIST_CATEGORY_OPTIONS: SemanticSelectOption[] = [
  { value: "identity", label: "Identidade" },
  { value: "income", label: "Renda" },
  { value: "property", label: "Imóvel" },
  { value: "contract", label: "Contrato" },
  { value: "other", label: "Outro" },
];

export const getSemanticSelectOptions = (
  fieldKey: string,
  toolName?: string,
  schemaEnum?: string[],
): SemanticSelectOption[] | null => {
  const key = (fieldKey || "").trim().toLowerCase();
  const tool = (toolName || "").trim().toLowerCase();

  if (Array.isArray(schemaEnum) && schemaEnum.length > 0) {
    return schemaEnum.map((v) => ({
      value: v,
      label: translateStatusTokenPtBR(v, tool.includes("lead") ? "lead" : undefined),
    }));
  }

  if (key === "status") {
    if (tool.includes("lead")) return LEAD_STATUS_OPTIONS;
    if (tool.includes("checklist")) return CHECKLIST_STATUS_OPTIONS;
    if (tool.includes("deal")) return DEAL_STATUS_OPTIONS;
    if (tool.includes("appointment")) return APPOINTMENT_STATUS_OPTIONS;
    if (tool.includes("inspection")) return INSPECTION_STATUS_OPTIONS;
    return null;
  }
  if (key === "role") return LEAD_ROLE_OPTIONS;
  if (key === "source") return LEAD_SOURCE_OPTIONS;
  if (key === "priority" || key === "urgency") return PRIORITY_OPTIONS;
  if (key === "category") return CHECKLIST_CATEGORY_OPTIONS;
  if (key === "interest_type") return PROPERTY_TYPE_OPTIONS;
  if (key === "listing_type" || key === "purpose") return DEAL_TYPE_OPTIONS;
  if (key === "type") {
    if (tool.includes("lead")) return LEAD_ROLE_OPTIONS;
    if (tool.includes("property")) return PROPERTY_TYPE_OPTIONS;
    if (tool.includes("deal")) return DEAL_TYPE_OPTIONS;
    if (tool.includes("appointment")) return APPOINTMENT_TYPE_OPTIONS;
    if (tool.includes("inspection")) return INSPECTION_TYPE_OPTIONS;
  }
  return null;
};

const LEAD_STATUS_PT_OVERRIDES: Record<string, string> = {
  PROPOSAL: "proposta enviada",
  CONTACTED: "em atendimento",
  PENDING_ACCEPTANCE: "aguardando aceite",
};

const STATUS_ALIASES_TO_CANONICAL: Record<string, string> = {
  novo: "NEW",
  contato: "CONTACTED",
  "em atendimento": "CONTACTED",
  qualificado: "QUALIFIED",
  "visita agendada": "VISIT_SCHEDULED",
  agendado: "VISIT_SCHEDULED",
  "proposta enviada": "PROPOSAL",
  proposta: "PROPOSAL",
  "em negociacao": "NEGOTIATION",
  "em negociação": "NEGOTIATION",
  convertido: "CONVERTED",
  perdido: "LOST",
  desqualificado: "DISQUALIFIED",
};

export const normalizeSemanticOptionValue = (
  raw: string,
  options: SemanticSelectOption[],
): string => {
  const clean = (raw || "").trim();
  if (!clean) return "";
  const exact = options.find((o) => o.value === clean);
  if (exact) return exact.value;
  const ci = options.find((o) => o.value.toLowerCase() === clean.toLowerCase());
  if (ci) return ci.value;
  const alias = STATUS_ALIASES_TO_CANONICAL[clean.toLowerCase()];
  if (alias) {
    const matched = options.find((o) => o.value === alias);
    if (matched) return matched.value;
  }
  return clean;
};

const TOOL_MESSAGE_PT: Array<[RegExp, string]> = [
  [/^Contracts retrieved successfully/i, "Contratos carregados com sucesso"],
  [/^Contract retrieved successfully/i, "Contrato carregado com sucesso"],
  [/^Contract templates retrieved successfully/i, "Modelos de contrato carregados"],
  [/^Leads retrieved successfully/i, "Leads carregados com sucesso"],
  [/^Lead retrieved successfully/i, "Lead carregado com sucesso"],
  [/^Properties retrieved successfully/i, "Imóveis carregados com sucesso"],
  [/^Property retrieved successfully/i, "Imóvel carregado com sucesso"],
  [/^Deals retrieved successfully/i, "Negócios carregados com sucesso"],
  [/^Deal retrieved successfully/i, "Negócio carregado com sucesso"],
  [/^Appointments retrieved successfully/i, "Compromissos carregados com sucesso"],
  [/^Transactions retrieved successfully/i, "Transações carregadas com sucesso"],
  [/^Charges retrieved successfully/i, "Cobranças carregadas com sucesso"],
  [/^Transfers retrieved successfully/i, "Repasses carregados com sucesso"],
  [/^Invoices retrieved successfully/i, "Faturas carregadas com sucesso"],
  [/^Brokers retrieved successfully/i, "Corretores carregados com sucesso"],
  [/^Broker performance retrieved successfully/i, "Desempenho do corretor carregado"],
  [/^Documents retrieved successfully/i, "Documentos carregados com sucesso"],
  [/^Inspections retrieved successfully/i, "Vistorias carregadas com sucesso"],
  [/^Inspection retrieved successfully/i, "Vistoria carregada com sucesso"],
  [/^Tickets retrieved successfully/i, "Chamados carregados com sucesso"],
  [/^Ticket retrieved successfully/i, "Chamado carregado com sucesso"],
  [/^Checklist retrieved successfully/i, "Checklist carregado com sucesso"],
  [/^Settings retrieved successfully/i, "Configurações carregadas com sucesso"],
  [/^Tenant settings retrieved successfully/i, "Configurações da imobiliária carregadas"],
  [/^Portfolio overview retrieved successfully/i, "Resumo do portfólio carregado"],
  [/^Pipeline summary retrieved successfully/i, "Resumo da esteira carregado"],
  [/^Financial summary retrieved successfully/i, "Resumo financeiro carregado"],
  [/^Delinquency report retrieved successfully/i, "Relatório de inadimplência carregado"],
  [/^Dimob data retrieved successfully/i, "Dados da DIMOB carregados"],
  [/^tool\s+.+\s+timed out/i, "Tempo limite excedido ao consultar o serviço"],
  [/^permission denied/i, "Permissão insuficiente para executar esta consulta"],
  [/^unauthorized/i, "Sessão não autorizada para esta consulta"],
  [/^forbidden/i, "Acesso negado para esta operação"],
  [/^not found/i, "Registro não encontrado"],
  [/^no records found/i, "Nenhum registro encontrado"],
  [/^invalid parameters?/i, "Parâmetros inválidos na consulta"],
  [/^service unavailable/i, "Serviço temporariamente indisponível"],
];

const STATUS_PROSE_KEYS = Object.keys(STATUS_WORDS_PT)
  .filter((k) => !["PIX", "BOLETO", "TRANSFER", "CREDIT_CARD", "OTHER", "CALL", "LAND", "LOW", "HIGH", "MEDIUM", "NEW", "SALE", "RENT", "EXIT", "ENTRY", "DUE"].includes(k))
  .sort((a, b) => b.length - a.length);

const STATUS_PROSE_RE = new RegExp(`(?<![/._-])\\b(${STATUS_PROSE_KEYS.join("|")})\\b(?![/._-])`, "g");

export const translateStatusTokenPtBR = (raw: string, domain?: "lead"): string => {
  const key = raw.trim().toUpperCase();
  const mapped = (domain === "lead" ? LEAD_STATUS_PT_OVERRIDES[key] : undefined) ?? STATUS_WORDS_PT[key];
  if (!mapped) return raw;
  return mapped.charAt(0).toUpperCase() + mapped.slice(1);
};

export const translateStatusTextPtBR = (text: string): string => {
  if (!text) return text;
  const trimmed = text.trim();
  const direct = STATUS_WORDS_PT[trimmed.toUpperCase()];
  if (direct && trimmed === trimmed.toUpperCase()) {
    return direct.charAt(0).toUpperCase() + direct.slice(1);
  }
  return text
    .replace(STATUS_PROSE_RE, (match) => STATUS_WORDS_PT[match] ?? match)
    .replace(/\bem\s+em\s+(negociação|análise|atendimento|atraso|andamento|captação|processamento)\b/gi, "em $1");
};

export const translateToolMessagePtBR = (msg: string): string => {
  const trimmed = msg.trim();
  for (const [re, pt] of TOOL_MESSAGE_PT) {
    if (re.test(trimmed)) return pt;
  }
  return translateStatusTextPtBR(trimmed);
};

export const toolLabel = (name: string): string => {
  const clean = (name || "").trim();
  if (TOOL_LABELS[clean]) return TOOL_LABELS[clean];
  return clean.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
};

export const toolPrompt = (name: string): string => {
  switch (name) {
    case "search_leads":
      return "Liste os 10 leads mais recentes com nome, telefone, status e corretor.";
    case "search_properties":
      return "Liste os imóveis com status, valor, tipo e bairro.";
    case "get_calendar_events":
    case "search_appointments":
      return "Mostre meus compromissos de hoje e amanhã.";
    case "get_deals_pipeline":
    case "search_deals":
      return "Mostre o pipeline completo com quantidade e valor por etapa.";
    case "get_matched_properties":
      return "Encontre os imóveis compatíveis com o perfil e faixa de interesse deste lead.";
    case "get_deal_stats":
      return "Mostre os indicadores de propostas e vendas da Esteira Digital.";
    case "get_financial_summary":
      return "Mostre o resumo financeiro consolidado (recebimentos, repasses e inadimplência).";
    case "get_financial_dashboard":
      return "Mostre o painel e os indicadores de inadimplência.";
    case "get_lead_by_id":
      return "Resuma este lead em detalhes, incluindo notas e próxima ação.";
    case "get_lead_by_email":
    case "get_lead_by_phone":
    case "get_lead_by_display_id":
      return "Quero localizar um lead específico. Pergunte o e-mail, telefone ou código.";
    case "get_property_by_id":
      return "Resuma este imóvel em detalhes, incluindo status, valor e condições.";
    case "get_deal_by_id":
      return "Resuma este negócio em detalhes, incluindo proposta e checklist.";
    case "get_contract_by_id":
      return "Resuma os detalhes, partes e vigência deste contrato.";
    case "get_contract_template_by_id":
      return "Mostre as variáveis e detalhes deste modelo de contrato.";
    case "get_appointment_by_id":
      return "Mostre os detalhes deste compromisso da agenda.";
    case "search_charges":
    case "get_financial_charges":
      return "Mostre as cobranças recentes e pendentes com cliente, vencimento, valor e status.";
    case "search_transfers":
    case "get_financial_transfers":
      return "Mostre os repasses pendentes com valor, proprietário e competência.";
    case "search_transactions":
    case "get_financial_transactions":
      return "Mostre as movimentações financeiras mais recentes do mês.";
    case "search_invoices":
    case "get_financial_invoices":
      return "Liste as faturas financeiras e seus respectivos vencimentos.";
    case "get_contracts":
      return "Quais contratos temos cadastrados, com partes, status e valor?";
    case "list_contract_templates":
      return "Liste os modelos de contrato disponíveis para emissão.";
    case "list_checklist_templates":
      return "Liste os templates de checklist disponíveis para negociações.";
    case "get_documents":
      return "Liste os documentos vinculados a este contexto (ou os mais recentes na central de arquivos).";
    case "get_fiscal_reports":
      return "Mostre os relatórios fiscais disponíveis (DIMOB/DRE).";
    case "get_delinquency_aging":
      return "Mostre o detalhamento da inadimplência por faixa de atraso.";
    case "get_company_settings":
      return "Mostre as configurações e identidade visual ativa da empresa.";
    case "get_brokers":
    case "search_brokers":
      return "Liste os corretores ativos da equipe.";
    case "get_broker_by_id":
      return "Resuma os dados e disponibilidade deste corretor.";
    case "get_broker_performance":
      return "Mostre os indicadores de desempenho do corretor.";
    case "search_inspections":
    case "get_inspection_by_id":
      return "Liste as vistorias agendadas ou em andamento com imóvel e responsável.";
    case "search_tickets":
      return "Liste os chamados de manutenção e suporte em aberto.";
    case "search_help":
    case "get_help_topic":
      return "Como posso executar um fluxo específico na plataforma? Consulte a Central de Ajuda.";
    case "create_lead":
      return "Quero criar um novo lead. Me pergunte os dados e prepare a confirmação.";
    case "create_property":
      return "Quero cadastrar um novo imóvel. Me pergunte os dados essenciais e prepare a confirmação.";
    case "add_property_owner":
      return "Quero vincular um proprietário a este imóvel.";
    case "link_lead_to_property":
      return "Quero vincular um lead interessado a este imóvel.";
    case "unlink_lead_from_property":
      return "Quero remover um lead interessado deste imóvel.";
    case "create_deal":
    case "create_deal_from_lead_and_property":
      return "Quero abrir uma nova negociação. Me oriente com os dados necessários.";
    case "create_contract":
      return "Quero gerar um contrato. Liste os dados necessários e prepare a ação.";
    case "create_appointment":
      return "Quero agendar um compromisso. Pergunte cliente, imóvel, data e horário.";
    case "update_appointment":
      return "Quero reagendar ou atualizar o status de um compromisso.";
    case "create_inspection":
      return "Quero agendar uma nova vistoria para um imóvel.";
    case "update_inspection":
      return "Quero atualizar o status ou observações de uma vistoria.";
    case "update_deal_status":
      return "Quero avançar a etapa deste negócio. Me mostre as opções de status.";
    case "init_deal_checklist":
      return "Quero inicializar o checklist desta negociação a partir de um template.";
    case "add_deal_checklist_item":
      return "Quero adicionar um item ao checklist desta negociação.";
    case "solicit_deal_checklist_item":
      return "Quero solicitar ao cliente um item pendente do checklist.";
    case "update_deal_checklist_item_status":
      return "Quero atualizar o status de um item do checklist desta negociação.";
    case "remove_deal_checklist_item":
      return "Quero remover um item do checklist desta negociação.";
    case "add_lead_note":
    case "add_lead_note_from_screen":
      return "Quero registrar uma nova anotação para este lead.";
    case "update_lead":
      return "Quero atualizar os dados ou status deste lead.";
    case "set_property_active_deal":
      return "Quero definir ou atualizar o negócio ativo deste imóvel.";
    default:
      return `Consulte "${toolLabel(name)}" no contexto atual e me apresente um resumo.`;
  }
};
