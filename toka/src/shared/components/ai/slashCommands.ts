export type SlashCommandKind = "prompt" | "action";
export type SlashCommandCategory = "Contexto" | "Consultas" | "Ações" | "Ajuda";

export interface SlashCommand {
  command: string;
  label: string;
  description: string;
  kind: SlashCommandKind;
  category?: SlashCommandCategory;
  expand?: string;
  template?: string;
  submitOnSelect?: boolean;
  requiresTool?: string;
  entityScopes?: Array<"lead" | "property" | "deal" | "contract">;
  requireActiveEntity?: boolean;
  routeHints?: string[];
  keywords?: string[];
  action?: "clear";
}

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    command: "resumo",
    label: "/resumo",
    description: "Resumir tela ou registro aberto",
    kind: "prompt",
    category: "Contexto",
    entityScopes: ["lead", "property", "deal", "contract"],
    routeHints: ["/leads", "/imoveis", "/esteira", "/contratos"],
    keywords: ["resumir", "detalhes", "contexto", "pendencias", "proximos passos"],
    expand: "Resuma o contexto atual desta tela ou registro aberto, destacando pendências e os 3 próximos passos recomendados.",
  },
  {
    command: "match",
    label: "/match",
    description: "Encontrar imóveis compatíveis com o lead",
    kind: "prompt",
    category: "Contexto",
    requiresTool: "get_matched_properties",
    entityScopes: ["lead"],
    requireActiveEntity: true,
    routeHints: ["/leads"],
    keywords: ["compativel", "compativeis", "combinar", "recomendados", "imoveis"],
    expand: "Encontre os imóveis mais compatíveis com o perfil e faixa de interesse deste lead.",
  },
  {
    command: "nota",
    label: "/nota",
    description: "Registrar anotação rápida no lead aberto",
    kind: "prompt",
    category: "Contexto",
    requiresTool: "add_lead_note_from_screen",
    entityScopes: ["lead"],
    requireActiveEntity: true,
    routeHints: ["/leads"],
    submitOnSelect: false,
    template: "Registre esta nota no histórico do lead atual: ",
    keywords: ["observacao", "comentario", "historico", "anotacao"],
  },
  {
    command: "checklist",
    label: "/checklist",
    description: "Ver pendências do checklist da negociação",
    kind: "prompt",
    category: "Contexto",
    requiresTool: "get_deal_by_id",
    entityScopes: ["deal"],
    requireActiveEntity: true,
    routeHints: ["/esteira"],
    keywords: ["documentos", "pendencias", "esteira", "aprovacao"],
    expand: "Liste todos os itens e pendências do checklist desta negociação e sugira o próximo passo.",
  },
  {
    command: "avancar",
    label: "/avancar",
    description: "Mover etapa da negociação na esteira",
    kind: "prompt",
    category: "Contexto",
    requiresTool: "update_deal_status",
    entityScopes: ["deal"],
    requireActiveEntity: true,
    routeHints: ["/esteira"],
    keywords: ["etapa", "mover", "proposta", "fechar", "esteira"],
    expand: "Analise o estágio atual desta negociação e prepare a movimentação para a próxima etapa da Esteira Digital.",
  },
  {
    command: "leads",
    label: "/leads",
    description: "Liste os leads recentes",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_leads",
    routeHints: ["/leads", "/roleta"],
    keywords: ["crm", "clientes", "contatos"],
    expand: "Liste os 10 leads mais recentes com nome, telefone, corretor e status.",
  },
  {
    command: "leads novos",
    label: "/leads novos",
    description: "Leads em status novo",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_leads",
    routeHints: ["/leads", "/roleta"],
    keywords: ["atendimento", "triagem"],
    expand: "Liste os 10 leads mais recentes com status novo, mostrando nome, telefone e corretor responsável.",
  },
  {
    command: "leads sem corretor",
    label: "/leads sem corretor",
    description: "Leads sem responsável",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_leads",
    routeHints: ["/leads", "/roleta"],
    keywords: ["roleta", "sem dono", "nao atribuidos"],
    expand: "Liste os leads que ainda não têm corretor designado, ordenados pelos mais recentes.",
  },
  {
    command: "imoveis",
    label: "/imoveis",
    description: "Inventário de imóveis",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_properties",
    routeHints: ["/imoveis", "/captacoes"],
    keywords: ["catalogo", "unidades", "portfolio"],
    expand: "Mostre um resumo do meu inventário de imóveis: total por status (disponível, reservado, vendido, alugado).",
  },
  {
    command: "imoveis disponiveis",
    label: "/imoveis disponíveis",
    description: "Imóveis para venda",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_properties",
    routeHints: ["/imoveis"],
    keywords: ["venda", "disponivel"],
    expand: "Liste os imóveis disponíveis para venda, mostrando título, valor, bairro e quartos.",
  },
  {
    command: "imoveis aluguel",
    label: "/imoveis aluguel",
    description: "Imóveis para locação",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_properties",
    routeHints: ["/imoveis", "/locacao"],
    keywords: ["alugar", "locacao"],
    expand: "Liste os imóveis disponíveis para aluguel, mostrando título, valor mensal, bairro e quartos.",
  },
  {
    command: "agenda",
    label: "/agenda",
    description: "Compromissos de hoje e amanhã",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_appointments",
    routeHints: ["/agenda"],
    keywords: ["calendario", "visitas", "reunioes"],
    expand: "Mostre meus compromissos de hoje e amanhã com horário, tipo e contraparte.",
  },
  {
    command: "agenda hoje",
    label: "/agenda hoje",
    description: "Compromissos de hoje",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_appointments",
    routeHints: ["/agenda"],
    keywords: ["hoje", "dia"],
    expand: "Mostre meus compromissos de hoje com horário, tipo e contraparte.",
  },
  {
    command: "pipeline",
    label: "/pipeline",
    description: "Visão do pipeline de deals",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "get_deals_pipeline",
    routeHints: ["/esteira"],
    keywords: ["esteira", "negocios", "deals", "funil"],
    expand: "Mostre o pipeline de deals com total e valor por etapa.",
  },
  {
    command: "contratos",
    label: "/contratos",
    description: "Contratos ativos e minutas",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "get_contracts",
    routeHints: ["/contratos", "/modelos-contrato"],
    keywords: ["assinatura", "locacao", "venda", "minuta"],
    expand: "Liste os contratos recentes mostrando imóvel, cliente, tipo, status e valor.",
  },
  {
    command: "documentos",
    label: "/documentos",
    description: "Arquivos e certidões na central",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "get_documents",
    routeHints: ["/documentos", "/esteira", "/contratos"],
    keywords: ["arquivos", "anexos", "certidao"],
    expand: "Liste os documentos recentes cadastrados na central de arquivos.",
  },
  {
    command: "vistorias",
    label: "/vistorias",
    description: "Vistorias agendadas e em andamento",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_inspections",
    routeHints: ["/manutencao", "/locacao", "/agenda"],
    keywords: ["inspecao", "laudo", "entrada", "saida"],
    expand: "Liste as vistorias agendadas ou em andamento com imóvel, vistoriador e data.",
  },
  {
    command: "chamados",
    label: "/chamados",
    description: "Chamados e solicitações de suporte",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_tickets",
    routeHints: ["/chamados", "/manutencao"],
    keywords: ["tickets", "manutencao", "ocorrencias", "suporte"],
    expand: "Liste os chamados em aberto ordenados por prioridade.",
  },
  {
    command: "corretores",
    label: "/corretores",
    description: "Equipe de corretores da imobiliária",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_brokers",
    routeHints: ["/roleta", "/relatorios", "/configuracoes"],
    keywords: ["equipe", "agentes", "time"],
    expand: "Liste os corretores cadastrados com papel e disponibilidade.",
  },
  {
    command: "financeiro",
    label: "/financeiro",
    description: "Resumo financeiro do mês",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "get_financial_summary",
    routeHints: ["/financeiro", "/relatorios"],
    keywords: ["receita", "despesa", "caixa", "saldo"],
    expand: "Mostre o resumo financeiro consolidado e os principais indicadores do mês.",
  },
  {
    command: "fiscal",
    label: "/fiscal",
    description: "Relatórios fiscais (DIMOB e DRE)",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "get_fiscal_reports",
    routeHints: ["/fiscal", "/relatorios"],
    keywords: ["dimob", "dre", "imposto", "sped"],
    expand: "Mostre os relatórios fiscais disponíveis (DIMOB/DRE) e o status de cada um.",
  },
  {
    command: "cobrancas",
    label: "/cobrancas",
    description: "Cobranças a receber e boletos",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_charges",
    routeHints: ["/financeiro"],
    keywords: ["boleto", "pix", "aluguel", "parcela"],
    expand: "Liste as cobranças recentes e pendentes com cliente, vencimento, valor e status.",
  },
  {
    command: "repasses",
    label: "/repasses",
    description: "Repasses a proprietários",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "search_transfers",
    routeHints: ["/financeiro"],
    keywords: ["proprietario", "transferencia", "payout"],
    expand: "Liste os repasses a proprietários pendentes ou recentes com competência, valor e status.",
  },
  {
    command: "inadimplencia",
    label: "/inadimplencia",
    description: "Inadimplência por faixa de atraso",
    kind: "prompt",
    category: "Consultas",
    requiresTool: "get_delinquency_aging",
    routeHints: ["/financeiro", "/inadimplencia"],
    keywords: ["atraso", "vencido", "devedores", "aging"],
    expand: "Mostre a inadimplência por faixa de atraso e destaque os casos prioritários.",
  },
  {
    command: "criar lead",
    label: "/criar lead",
    description: "Iniciar criação de lead",
    kind: "prompt",
    category: "Ações",
    requiresTool: "create_lead",
    routeHints: ["/leads"],
    submitOnSelect: false,
    template: "Criar novo lead: nome , e-mail , telefone ",
    keywords: ["novo lead", "cadastrar", "cliente"],
    expand: "Quero criar um novo lead. Peça nome, e-mail completo e telefone completo (obrigatórios), além de origem opcional, e prepare a confirmação.",
  },
  {
    command: "criar agendamento",
    label: "/criar agendamento",
    description: "Agendar visita ou reunião",
    kind: "prompt",
    category: "Ações",
    requiresTool: "create_appointment",
    routeHints: ["/agenda", "/leads", "/imoveis"],
    submitOnSelect: false,
    template: "Agendar visita para ",
    keywords: ["agendar", "visita", "reuniao", "compromisso"],
    expand: "Quero agendar uma visita. Pergunte os dados necessários (lead/cliente, imóvel, data e horário) e prepare a confirmação.",
  },
  {
    command: "criar deal",
    label: "/criar deal",
    description: "Iniciar negociação",
    kind: "prompt",
    category: "Ações",
    requiresTool: "create_deal_from_lead_and_property",
    routeHints: ["/esteira", "/leads", "/imoveis"],
    keywords: ["nova negociacao", "proposta", "deal"],
    expand: "Quero criar um novo deal. Pergunte os dados necessários (lead, imóvel, valor, etapa) e prepare a confirmação.",
  },
  {
    command: "help",
    label: "/help",
    description: "O que posso fazer aqui",
    kind: "prompt",
    category: "Ajuda",
    keywords: ["comandos", "capacidades", "opcoes"],
    expand: "Liste de forma resumida o que posso fazer com você (consultas, criações, ações), agrupado por domínio.",
  },
  {
    command: "ajuda",
    label: "/ajuda",
    description: "Como usar a plataforma (Central de Ajuda)",
    kind: "prompt",
    category: "Ajuda",
    requiresTool: "search_help",
    submitOnSelect: false,
    template: "Como faço para ",
    keywords: ["manual", "tutorial", "passo a passo", "dimob", "roleta"],
  },
  {
    command: "clear",
    label: "/clear",
    description: "Iniciar nova conversa",
    kind: "action",
    category: "Ajuda",
    keywords: ["limpar", "nova conversa", "reiniciar", "reset"],
    action: "clear",
  },
];

function normalizeCommandText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export interface FilterSlashCommandsOptions {
  availableToolNames?: string[];
  entity?: string | null;
  screenPath?: string;
}

export function filterSlashCommands(
  query: string,
  options?: FilterSlashCommandsOptions,
): SlashCommand[] {
  const available = options?.availableToolNames ?? [];
  const restrictByTools = available.length > 0;
  const activeEntity = (options?.entity ?? "").trim().toLowerCase();
  const activePath = (options?.screenPath ?? "").trim().toLowerCase();

  const eligible = SLASH_COMMANDS.filter((c) => {
    if (restrictByTools && c.requiresTool && !available.includes(c.requiresTool)) {
      return false;
    }
    if (
      c.requireActiveEntity &&
      (!activeEntity || !c.entityScopes?.includes(activeEntity as NonNullable<SlashCommand["entityScopes"]>[number]))
    ) {
      return false;
    }
    return true;
  });

  const q = normalizeCommandText(query);
  const filtered = !q
    ? eligible
    : eligible.filter((c) => {
        const hay = [
          c.command,
          c.label,
          c.description,
          c.category ?? "",
          ...(c.keywords ?? []),
        ]
          .map(normalizeCommandText)
          .join(" ");
        return hay.includes(q);
      });

  if (!activeEntity && !activePath) {
    return filtered;
  }

  return [...filtered].sort((a, b) => {
    const score = (c: SlashCommand): number => {
      let s = 0;
      if (q) {
        const cmdNorm = normalizeCommandText(c.command);
        if (cmdNorm === q) s += 100;
        else if (cmdNorm.startsWith(q)) s += 50;
      }
      if (activeEntity && c.entityScopes?.includes(activeEntity as NonNullable<SlashCommand["entityScopes"]>[number])) {
        s += 30;
      }
      if (activePath && c.routeHints?.some((r) => activePath.startsWith(r))) {
        s += 15;
      }
      return s;
    };
    return score(b) - score(a);
  });
}

