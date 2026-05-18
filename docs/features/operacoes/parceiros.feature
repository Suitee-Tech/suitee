# lang: pt-BR

Funcionalidade: Parceiros & Franquias
Como admin, gestor ou operações
Quero gerenciar a rede de imobiliárias parceiras e franquias
Para compartilhar imóveis, encaminhar leads e calcular comissões cruzadas

Contexto: Acessar a página de parceiros
Dado que estou autenticado e tenho acesso ao módulo Inteligência & Expansão
E acesso "https://app.suitee.com.br/parceiros"
Então vejo o título "Parceiros & Franquias"
E vejo o subtítulo "Gestão da rede de imobiliárias parceiras e franquias suitee."
E vejo o campo de busca com placeholder "Buscar parceiro..."
E vejo o botão "Filtros"
E vejo o botão "Novo Parceiro"

# ────────────────────────────────────────────────────────────────────────────
# KPIs
# ────────────────────────────────────────────────────────────────────────────

@kpis
Cenário: 3 KPIs aparecem (a menos que focusMode esteja ativo)
Dado que o modo focus está desativado
Então vejo os KPIs:
  | kpi                       | fonte                              | icone     | bg                       |
  | Imóveis Compartilhados    | sum(partner.sharedProperties)       | Building2 | primary-100              |
  | Parcerias Ativas          | count(p.status === 'active')        | Share2    | status-ok-soft           |
  | Corretores em Rede        | sum(partner.agentCount)             | Users     | status-warning-soft      |

@kpis @focus-mode
Cenário: KPIs ocultam quando focusMode está ativo
Dado que `focusMode = true`
Então a faixa de KPIs não é renderizada

# ────────────────────────────────────────────────────────────────────────────
# TABS DE FILTRO
# ────────────────────────────────────────────────────────────────────────────

@tabs
Esquema do Cenário: Tabs filtram parceiros por status/tipo
Quando clico na tab "<tab>"
Então a lista mostra apenas parceiros que casam com "<filtro>"
Exemplos:
  | tab                | filtro                                          |
  | Todos              | sem filtro                                      |
  | Parcerias Ativas   | type === 'partner' && status === 'active'       |
  | Franquias          | type === 'franchise'                            |
  | Em Análise         | status === 'pending'                            |

# ────────────────────────────────────────────────────────────────────────────
# TIPOS E STATUS
# ────────────────────────────────────────────────────────────────────────────

@tipos
Esquema do Cenário: Tipo do parceiro tem badge e cor
Dado que um parceiro tem tipo "<tipo_raw>"
Então vejo o badge "<label>" com cor "<cor>"
Exemplos:
  | tipo_raw  | label                 | cor                                           |
  | partner   | Imobiliária Parceira  | bg-primary-50 / text-primary-700              |
  | franchise | Franquia              | bg-stage-contract/10 / text-stage-contract    |

@status
Esquema do Cenário: Status do parceiro tem badge e cor
Dado que um parceiro está em status "<status_raw>"
Então vejo o badge "<label>" com cor "<cor>"
Exemplos:
  | status_raw | label       | cor                                          |
  | active     | Ativo       | bg-status-ok-soft / text-status-ok           |
  | pending    | Em Análise  | bg-status-warning-soft / text-status-warning |
  | inactive   | Inativo     | bg-muted / text-muted-foreground             |

# ────────────────────────────────────────────────────────────────────────────
# CARD DE PARCEIRO
# ────────────────────────────────────────────────────────────────────────────

@card @grid
Cenário: Grid 3 colunas em desktop, 2 em md, 1 em mobile
Dado que existem 6 parceiros
Então vejo grid responsivo com cards uniformes

@card @conteudo
Cenário: Card mostra dados consolidados do parceiro
Dado que vejo um card
Então observo:
  | bloco         | conteudo                                           |
  | Logo          | imagem 56×56 com `rounded-xl` e border             |
  | Nome          | nome da empresa                                    |
  | Localização   | ícone MapPin + cidade + estado                     |
  | Type badge    | "Imobiliária Parceira" ou "Franquia"               |
  | Status badge  | "Ativo" / "Em Análise" / "Inativo"                 |

@card @metricas
Cenário: 3 métricas aparecem em ícones
Então vejo:
  | metrica            | icone    | valor                                     |
  | Imóveis em Rede    | Share2   | `sharedProperties` (placeholder 0)         |
  | Regra Financeira   | Percent  | `financial_config?.commission_split` ou "N/A"|
  | Corretores         | Users    | `agentCount` (placeholder 0)               |

@card @logo-fallback
Cenário: Sem logo cadastrado, usa fallback
Dado que `p.target_company_logo` está vazio
Então o card usa fallback `ui-avatars.com` com inicial do nome

@card @footer
Cenário: Card tem 2 botões no rodapé
Então vejo:
  | botao              | variante                              |
  | Ver Portfólio      | outline                               |
  | Gerenciar Acordo   | bg-primary-50 / text-primary-700      |

# ────────────────────────────────────────────────────────────────────────────
# BUSCA
# ────────────────────────────────────────────────────────────────────────────

@busca
Cenário: Buscar parceiro por nome ou localização
Quando digito no campo "Buscar parceiro..."
Então a lista filtra em tempo real por nome ou localização

# ────────────────────────────────────────────────────────────────────────────
# ENRIQUECIMENTO DE DADOS
# ────────────────────────────────────────────────────────────────────────────

@enriquecimento
Cenário: Cada parceiro tem dados enriquecidos via getCompany
Dado que existe um partnership com `target_id`
Quando a lista carrega
Então `auth.service.getCompany(target_id)` é chamado para cada
E extraio `name`, `location.city`, `location.state` para exibir

# ────────────────────────────────────────────────────────────────────────────
# ESTADOS
# ────────────────────────────────────────────────────────────────────────────

@loading
Cenário: Indicador de carregamento aparece
Dado que `partnership.list()` ainda não retornou
Então vejo "Carregando parceiros..."

@vazio
Cenário: Empty state quando filtros não retornam
Dado que aplico filtros que retornam 0 parceiros
Então vejo o ícone Users
E vejo o título "Nenhum parceiro encontrado"
E vejo a mensagem "Tente ajustar os filtros de busca ou adicione um novo parceiro."

# ────────────────────────────────────────────────────────────────────────────
# NOVO PARCEIRO
# ────────────────────────────────────────────────────────────────────────────

@criar @admin @gestor @operacoes
Cenário: Botão "Novo Parceiro" abre fluxo de cadastro
Dado que tenho permissão "brokers:write"
Quando clico em "Novo Parceiro"
Então um formulário/modal abre com campos:
  | campo                |
  | nome                 |
  | tipo                 |
  | localização          |
  | logo (upload)        |
  | regra financeira     |
  | observações          |

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê parceiros em modo leitura
Dado que sou auditor
Então o botão "Novo Parceiro" e "Gerenciar Acordo" ficam ocultos
E posso ver/explorar normalmente

@permissoes @corretor @financeiro @marketing
Cenário: Sem permissão de gestão, leitura limitada
Dado que sou corretor, financeiro ou marketing
Então vejo a listagem em modo leitura sem botões de edição

@permissoes @cliente
Cenário: Cliente é redirecionado
Dado que sou cliente autenticado
Quando acesso "/parceiros"
Então sou redirecionado para "/access-denied"

# ────────────────────────────────────────────────────────────────────────────
# AÇÕES NO CARD
# ────────────────────────────────────────────────────────────────────────────

@acao @ver-portfolio
Cenário: "Ver Portfólio" abre lista de imóveis do parceiro
Quando clico em "Ver Portfólio"
Então sou levado para listagem filtrada por aquele parceiro

@acao @gerenciar-acordo @admin @gestor
Cenário: "Gerenciar Acordo" abre detalhe do parceiro
Quando clico em "Gerenciar Acordo"
Então vejo regras financeiras, imóveis compartilhados e histórico

# ────────────────────────────────────────────────────────────────────────────
# ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @rede
Cenário: Falha de rede ao listar mostra retry
Dado que `partnership.list()` falha
Então a lista exibe estado de erro
E posso tentar novamente
