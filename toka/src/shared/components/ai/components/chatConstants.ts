// ── Ferramentas do sistema (MCP): rótulo amigável + prompt que dispara a
// ferramenta no backend (roteamento automático read-only ou chamada do
// modelo) — mesmo padrão dos cards do chat_service.
export const TOOL_LABELS: Record<string, string> = {
  search_leads: "Buscar leads",
  get_lead_by_id: "Detalhar lead",
  get_lead_by_email: "Lead por e-mail",
  get_lead_by_phone: "Lead por telefone",
  get_lead_by_display_id: "Lead por código",
  create_lead: "Criar lead",
  add_lead_note: "Adicionar nota ao lead",
  add_lead_note_from_screen: "Nota ao lead da tela",
  update_lead: "Atualizar lead",
  search_properties: "Buscar imóveis",
  get_property_by_id: "Detalhar imóvel",
  create_property: "Criar imóvel",
  search_brokers: "Buscar corretores",
  get_brokers: "Corretores",
  search_deals: "Buscar negócios",
  get_deal_by_id: "Detalhar negócio",
  get_deals_pipeline: "Pipeline de negócios",
  create_deal: "Criar negócio",
  create_deal_from_lead_and_property: "Negócio de lead + imóvel",
  get_calendar_events: "Compromissos",
  search_appointments: "Buscar compromissos",
  create_appointment: "Criar compromisso",
  search_charges: "Buscar cobranças",
  search_transactions: "Buscar transações",
  search_transfers: "Buscar repasses",
  get_financial_dashboard: "Resumo financeiro",
  get_financial_transactions: "Transações financeiras",
  get_financial_charges: "Cobranças financeiras",
  get_financial_transfers: "Repasses financeiros",
  get_documents: "Acessar documentos",
  get_contracts: "Contratos",
  create_contract: "Criar contrato",
  get_fiscal_reports: "Relatórios fiscais",
  get_delinquency_aging: "Inadimplência",
};

export const toolLabel = (name: string): string => TOOL_LABELS[name] ?? name.replace(/_/g, " ");

export const toolPrompt = (name: string): string => {
  switch (name) {
    case "search_leads":
      return "Liste os 10 leads mais recentes com nome, telefone, status e corretor.";
    case "search_properties":
      return "Liste os imóveis com status, valor, tipo e bairro.";
    case "get_calendar_events":
      return "Mostre meus compromissos de hoje e amanhã.";
    case "get_deals_pipeline":
      return "Mostre o pipeline completo com quantidade e valor por etapa.";
    case "get_financial_dashboard":
      return "Mostre o resumo financeiro do mês corrente.";
    case "get_lead_by_id":
      return "Resuma este lead em detalhes, incluindo notas e próxima ação.";
    case "get_property_by_id":
      return "Resuma este imóvel em detalhes, incluindo status, valor e condições.";
    case "get_deal_by_id":
      return "Resuma este negócio em detalhes, incluindo proposta e checklist.";
    case "search_charges":
      return "Mostre as cobranças em atraso com valor, cliente e dias de atraso.";
    case "search_transfers":
      return "Mostre os repasses pendentes com valor, proprietário e competência.";
    default:
      return `Use a ferramenta ${name} para me ajudar e resuma o resultado.`;
  }
};
