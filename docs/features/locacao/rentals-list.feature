# lang: pt-BR

Funcionalidade: Listagem de Locações (Contratos)
Como gestor, corretor, financeiro ou operações
Quero acompanhar todos os contratos de locação ativos
Para gerenciar a operação contínua, cobranças e reajustes

Contexto: Acessar a listagem de locações
Dado que estou autenticado com permissão "rentals:read"
E acesso "https://app.suitee.com.br/locacao"
Então vejo o título "Contratos"
E vejo o subtítulo "Gerencie todos os contratos de locação e configurações"
E vejo o botão "Novo Contrato" no header

# ────────────────────────────────────────────────────────────────────────────
# KPIs
# ────────────────────────────────────────────────────────────────────────────

@kpis
Cenário: 3 KPIs principais aparecem no topo
Dado que a página foi carregada
Então vejo os KPIs:
  | kpi                    | fonte                                              |
  | Contratos Ativos       | activeContracts.length                             |
  | Receita Mensal         | monthlyRevenue formatado em BRL                    |
  | Renovações Próximas    | upcomingAdjustments                                |

# ────────────────────────────────────────────────────────────────────────────
# FILTROS, BUSCA E ORDENAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@filtros @busca
Cenário: Buscar contrato por inquilino, imóvel ou ID
Dado que o campo de busca tem placeholder "Buscar por inquilino ou imóvel..."
Quando digito um termo
Então a tabela filtra por `client`, `property_title` ou `display_id`

@filtros @tipo
Esquema do Cenário: Filtrar contratos por tipo
Quando seleciono "<tipo>" no dropdown
Então a tabela mostra apenas contratos do tipo selecionado
Exemplos:
  | tipo     |
  | Todos    |
  | locacao  |

@filtros @status
Esquema do Cenário: Filtrar contratos por status
Quando seleciono "<status>" no dropdown
Então a tabela mostra apenas contratos com `status` correspondente
Exemplos:
  | status   | filtro_aplicado                          |
  | Todos    | sem filtro                               |
  | Ativos   | ContractStatus em (SIGNED, ACTIVE)       |

@filtros @ordenacao
Esquema do Cenário: Ordenar contratos
Quando seleciono "<ordem>"
Então os contratos são ordenados conforme "<criterio>"
Exemplos:
  | ordem      | criterio                       |
  | Inquilino  | nome do cliente, A-Z           |
  | Valor      | valor mensal, decrescente      |

@filtros @contador
Cenário: Contador "X contratos" aparece ao lado dos filtros
Dado que o filtro produz 12 resultados
Então vejo "12 contratos" no canto direito

@filtros @status-excluidos
Cenário: Contratos em DRAFT, PENDING_SIGNATURE, EXPIRED ou TERMINATED não aparecem aqui
Dado que existem contratos em outros estados
Então a lista oculta esses estados por padrão
E para vê-los, é preciso buscar pelo módulo de Contratos diretamente

# ────────────────────────────────────────────────────────────────────────────
# TABELA DESKTOP
# ────────────────────────────────────────────────────────────────────────────

@tabela @colunas
Cenário: Tabela desktop tem 9 colunas
Dado que estou em viewport desktop
Então vejo as colunas:
  | coluna             | conteudo                                           |
  | Tipo               | ícone (Home = locação, DollarSign = venda)         |
  | Número             | display_id ou primeiros 8 chars de id              |
  | Cliente            | avatar + nome (fallback de lead.name)              |
  | Imóvel             | ícone MapPin + título (fallback de property.title) |
  | Valor              | valor formatado em BRL                             |
  | Índice/Cond.       | adjust_index (default "IGPM") + badge "Auto"       |
  | Prox. Reajuste     | data formatada ou "-"                              |
  | Status             | badge verde (ACTIVE/SIGNED)                        |
  | Ações              | 4 botões                                           |

@tabela @cliente-fallback
Cenário: Cliente usa fallback do CRM Context se contract.client está vazio
Dado que `contract.client` está nulo
Então o nome do inquilino vem de `lead.name` (via CRMContext)

@tabela @imovel-fallback
Cenário: Imóvel usa fallback de Properties se property_title está vazio
Dado que `contract.property_title` está nulo
Então o título do imóvel vem de `property.title`

@tabela @auto-adjust
Cenário: Badge "Auto" aparece para contratos com reajuste automático
Dado que `contract.auto_adjust = true`
Então o badge "Auto" aparece ao lado do índice

# ────────────────────────────────────────────────────────────────────────────
# AÇÕES POR LINHA
# ────────────────────────────────────────────────────────────────────────────

@acoes @cobrancas @admin @financeiro @operacoes
Cenário: Botão "Cobranças" abre NovaCobrancaModal
Dado que tenho permissão "charges:write"
Quando clico no ícone Settings (tooltip "Cobranças")
Então `openModal('cobrancas', contract)` é chamado
E o `NovaCobrancaModal` abre com `contract` pré-preenchido

@acoes @reajuste @admin @gestor @operacoes
Cenário: Botão "Reajustar" abre fluxo de reajuste (somente locação)
Dado que `contract.type === 'locacao'` e tenho permissão "contracts:write"
Quando clico no ícone TrendingUp
Então `openModal('reajuste', contract)` é chamado
E vejo o formulário inline de reajuste com índice, percentual e data

@acoes @reajuste @oculto-venda
Cenário: Botão "Reajustar" não aparece para contratos de venda
Dado que `contract.type === 'venda'`
Então o ícone TrendingUp fica oculto

@acoes @ver
Cenário: Botão "Ver" abre sidebar de detalhe
Dado que clico no ícone Eye
Então o painel `RentalDetailSidebar` abre lateralmente

@acoes @locacao
Cenário: Botão "Locação" navega para detalhe completo
Dado que `contract.type === 'locacao'`
Quando clico no ícone ExternalLink
Então sou levado para "/locacao/{id}"

# ────────────────────────────────────────────────────────────────────────────
# CARDS MOBILE
# ────────────────────────────────────────────────────────────────────────────

@mobile @cards
Cenário: Em mobile cada contrato é renderizado como card
Dado que estou em viewport pequeno
Então cada contrato aparece como card com:
  | bloco                                    |
  | Tipo/Número no topo com status badge     |
  | Cliente (negrito) + Imóvel (cinza)       |
  | Valor + "Reajuste: DATA"                  |
  | 3 botões flutuantes (Cobranças, Reajustar, Ver) |

# ────────────────────────────────────────────────────────────────────────────
# CRIAR NOVO CONTRATO
# ────────────────────────────────────────────────────────────────────────────

@criar @admin @gestor @operacoes @financeiro
Cenário: Criar novo contrato abre fluxo dedicado
Dado que tenho permissão "contracts:write"
Quando clico em "Novo Contrato"
Então `openModal('novoContrato')` é chamado
E posso vincular a um deal existente ou criar do zero

@criar @vinculo-deal
Cenário: Criar contrato a partir de deal concluído pré-preenche dados
Dado que tenho um deal em "Concluído"
Quando inicio criação vinculando ao deal
Então cliente, imóvel e valores vêm pré-preenchidos do deal

# ────────────────────────────────────────────────────────────────────────────
# ESTADOS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: 4 skeleton rows aparecem durante carregamento
Dado que acabei de acessar a página
E `rentalQuery.isLoading` é true
Então vejo 4 linhas com `animate-pulse`

@vazio
Cenário: Estado vazio com mensagem contextual
Dado que não há contratos
Então vejo o `EmptyState` com ícone FileText
E vejo o título "Nenhum contrato encontrado"
E vejo a mensagem "Crie o primeiro contrato a partir de um negócio."

@vazio @com-filtros
Cenário: Estado vazio quando filtros não retornam nada
Dado que filtros retornam 0 contratos
Então a mensagem se adapta para indicar ajuste de filtros

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê lista mas sem botões de ação
Dado que sou auditor (apenas "rentals:read")
Então vejo todas as linhas e KPIs
E os ícones de "Cobranças", "Reajustar" ficam ocultos

@permissoes @cliente
Cenário: Cliente é redirecionado para o Portal
Dado que sou cliente autenticado
Quando acesso "/locacao"
Então sou redirecionado para "/portal/locacao"

@permissoes @marketing @parceiro
Cenário: Perfis sem "rentals:read" são bloqueados
Dado que sou marketing ou parceiro
Quando acesso "/locacao"
Então sou redirecionado para "/access-denied"

@permissoes @corretor
Cenário: Corretor vê locações onde participou da intermediação
Dado que sou corretor
Então vejo apenas contratos vinculados aos meus deals

# ────────────────────────────────────────────────────────────────────────────
# AUDITORIA
# ────────────────────────────────────────────────────────────────────────────

@audit @historico
Cenário: Audit trail acessível pelo detalhe
Dado que abri o detalhe de uma locação
Então posso acionar "Histórico" e ver o AuditTrailPanel filtrado por `entityType="contract"` ou `entityType="rental"`
