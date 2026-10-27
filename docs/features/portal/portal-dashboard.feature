# lang: pt-BR

Funcionalidade: Dashboard do Portal Cliente
Como cliente ou parceiro autenticado no Portal
Quero uma visão imediata da minha transação ativa, lembretes e atalhos
Para identificar próximas ações e acessar funções rápidas

Contexto: Acessar o dashboard do portal
Dado que estou autenticado no Portal (PortalAuthContext + PortalDealsContext)
E acesso "https://app.suitee.com.br/portal"
Então o layout é mobile-first com max-width de 512px e fundo `#fafafa`
E vejo o header sticky com saudação + `NotificationCenter` (ícone sino)
E vejo o `RelationshipSwitcher` com meus negócios e atendimentos

# ────────────────────────────────────────────────────────────────────────────
# SAUDAÇÃO E IDENTIDADE
# ────────────────────────────────────────────────────────────────────────────

@saudacao
Cenário: Saudação personalizada com primeiro nome
Dado que meu `firstname` é "Carlos"
Então vejo "Olá Carlos, seu novo lar está quase pronto."

# ────────────────────────────────────────────────────────────────────────────
# DEAL ATIVO E STAGE STEPPER
# ────────────────────────────────────────────────────────────────────────────

@deal @stage-stepper
Cenário: Stepper exibe 5 estágios do funil do cliente
Dado que tenho um deal ativo
Então vejo o `DealStageStepper` com:
  | estagio        | label_pt_br        |
  | NEGOTIATION    | Em Negociação      |
  | PROPOSAL       | Proposta           |
  | ANALYSIS       | Análise            |
  | CONTRACT       | Contrato           |
  | CONVERTED      | Concluído          |

@deal @card-resumo
Cenário: Card principal mostra imóvel + status + progresso
Dado que o deal ativo está em "ANALYSIS"
Então vejo o card com imagem carrossel (192px)
E vejo o badge "Em andamento" (dot verde + label)
E vejo a localização "Bairro, Cidade, Estado"
E vejo o badge de papel (Inquilino/Comprador/Proprietário/Fiador)
E vejo a progress bar com "Etapa 3 de 5 — 60% concluído"

@deal @switcher @multi-tenant
Cenário: Seletor de relações mostra imobiliária, imóvel e etapa
Dado que tenho negócios ou atendimentos
Então o seletor mostra a imobiliária, o imóvel, o papel e a etapa
E consigo alternar entre negócios e atendimentos
E cada item mantém o vínculo com o tenant correto

@lead @contexto
Cenário: Atendimento lead-only tem identidade e próxima ação
Dado que não tenho negócio ativo
Então vejo a imobiliária, o corretor e o status do atendimento
E vejo a próxima ação e a jornada (contato, atendimento, visita, proposta, negócio)
E uma visita confirmada aparece como etapa "Visita", mesmo que o status do CRM ainda seja CONTACTED

@deal @lead @outros
Cenário: Negócio ativo não esconde outros atendimentos
Dado que tenho um negócio e um lead sem negócio
Então a home mostra "Seus outros atendimentos"
E consigo abrir o atendimento sem trocar o negócio ativo

@lead @lista
Cenário: Meus atendimentos reúne leads com contexto
Quando acesso /portal/leads
Então cada card mostra imóvel, imobiliária, corretor, status e data
E "Abrir atendimento" leva a /portal/atendimentos/:id
E uma lista vazia oferece "Explorar imóveis"

@lead @detalhe
Cenário: Detalhe do atendimento mantém todos os fluxos
Quando abro /portal/atendimentos/:id
Então vejo agência, jornada, recomendação, site e imóveis do atendimento
E posso falar com o corretor, agendar/alterar/cancelar visita e abrir o negócio quando existir
E existe apenas um botão "Voltar", no header padrão do portal
E o título da página é "Atendimento", sem repetir o título do imóvel no header e no card

# ────────────────────────────────────────────────────────────────────────────
# LEMBRETES
# ────────────────────────────────────────────────────────────────────────────

@lembretes
Cenário: Lembretes contextuais aparecem baseados no checklist
Dado que tenho 2 documentos pendentes na análise
Então vejo o lembrete "2 documentos pendentes"
Dado que o contrato está pronto para assinatura
Então vejo "Contrato disponível para assinatura"

@lembretes @singular-plural
Esquema do Cenário: Lembrete respeita singular/plural
Dado que tenho "<n>" documentos pendentes
Então vejo "<texto>"
Exemplos:
  | n | texto                  |
  | 1 | 1 documento pendente   |
  | 2 | 2 documentos pendentes |

# ────────────────────────────────────────────────────────────────────────────
# AÇÃO PRIMÁRIA CONTEXTUAL
# ────────────────────────────────────────────────────────────────────────────

@acao @primaria
Esquema do Cenário: Botão primário muda conforme estágio (getPrimaryActionLabel)
Dado que meu deal está no estágio "<estagio>"
Então vejo o botão "<label>" navegando para "/portal/deals/{id}"
Exemplos:
  | estagio     | label                |
  | CONTRACT    | Assinar contrato     |
  | ANALYSIS    | Enviar documentos    |
  | PROPOSAL    | Ver proposta         |
  | (outros)    | Acompanhar           |

# ────────────────────────────────────────────────────────────────────────────
# ACESSO RÁPIDO (6 TILES)
# ────────────────────────────────────────────────────────────────────────────

@acesso-rapido
Cenário: 6 tiles de acesso rápido
Dado que estou na seção "Acesso rápido"
Então vejo os tiles:
  | tile               | navega_para        |
  | Minhas locações    | /portal/locacao    |
  | Meus imóveis       | /portal/imoveis    |
  | Agendar visita     | /portal/buscar     |
  | Meus boletos       | /portal/finance    |
  | Chamado            | /portal/chamados   |
  | Falar com IA       | /portal/mensagens  |

# ────────────────────────────────────────────────────────────────────────────
# SELECIONADOS PARA VOCÊ (RECOMENDAÇÕES)
# ────────────────────────────────────────────────────────────────────────────

@recomendacoes
Cenário: Carrossel horizontal de recomendações
Dado que existem recomendações via `portalService.getDealRecommendations(dealId)`
Então vejo o carrossel com badge "Match" em cada card
E posso favoritar via ícone Heart

@recomendacoes @favoritar
Cenário: Toggle de favorito é otimista
Dado que vejo um imóvel recomendado
Quando clico no Heart
Então `portalService.toggleDealFavorite(dealId, propertyId)` é chamado
E o estado de favorito muda imediatamente
E em caso de erro, faz rollback

# ────────────────────────────────────────────────────────────────────────────
# ESTADOS
# ────────────────────────────────────────────────────────────────────────────

@vazio @sem-deal
Cenário: Sem negócio ativo exibe a jornada de atendimento
Dado que não tenho negócio nem lead
Então vejo a jornada de boas-vindas
E posso explorar imóveis ou falar com a imobiliária

@loading
Cenário: Skeleton com 4 rows aparece durante carregamento
Dado que as queries ainda não retornaram
Então vejo placeholders animados

@refresh
Cenário: Botão Atualizar refaz o fetch do checklist
Quando clico em "Atualizar" (ícone RefreshCw)
Então `getDealChecklist(dealId)` é re-executado

# ────────────────────────────────────────────────────────────────────────────
# ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @checklist
Cenário: Falha ao carregar checklist mostra toast
Dado que `getDealChecklist()` falha
Então vejo o toast "Erro ao carregar checklist."

@erro @imovel
Cenário: Falha ao carregar imóvel mostra toast
Dado que `getDealProperty()` falha
Então vejo o toast "Erro ao carregar imóvel."

@erro @recomendacoes
Cenário: Falha ao carregar recomendações mostra toast
Dado que `getDealRecommendations()` falha
Então vejo o toast "Erro ao carregar recomendações."

# ────────────────────────────────────────────────────────────────────────────
# REAL-TIME
# ────────────────────────────────────────────────────────────────────────────

@realtime @notificacoes
Cenário: NotificationCenter recebe eventos em tempo real
Dado que o WebSocket está conectado
Quando uma nova notificação chega
Então o badge do sino atualiza
E o popover lista a notificação

@realtime @deal-switch
Cenário: Trocar de deal pelo switcher invalida queries
Dado que clico em outro deal no `DealSwitcher`
Então `activeDealId` muda
E o dashboard re-renderiza com dados do novo deal

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @cliente @parceiro
Cenário: Cliente e Parceiro acessam o portal
Dado que estou autenticado como cliente ou parceiro
Então a página carrega normalmente

@permissoes @nao-autenticado
Cenário: Sem autenticação redireciona para login
Dado que NÃO estou autenticado no Portal
Quando acesso "/portal"
Então sou redirecionado para "/portal/login"
