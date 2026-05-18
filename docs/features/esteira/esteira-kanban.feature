# lang: pt-BR

Funcionalidade: Esteira de Negócios (Kanban)
Como um usuário com acesso ao módulo de Negócios
Quero acompanhar e mover deals pelas etapas do funil
Para fechar vendas e contratos com agilidade

Contexto: Acessar a Esteira
Dado que estou autenticado com permissão "deals:read"
E acesso a página "https://app.suitee.com.br/esteira"
Então vejo o título "Esteira Digital"
E vejo o subtítulo "Gestão de propostas, due diligence e assinaturas."
E vejo o badge de status do WebSocket no header
E vejo o seletor de visualização (Kanban / Lista) em desktop
E vejo o campo de busca com placeholder "Buscar negócio..."
E vejo o seletor de tipo "Todos", "Venda", "Locação"
E vejo o botão "Filtros"
E vejo o botão "Nova Proposta"
E vejo a tab "Visão Consolidada" ativa por padrão
E vejo as seguintes tabs de estágio, em ordem:
  | label_tab        | id_dealstage   | permissao_aprovar |
  | Em Negociação    | Em Negociação  | deals:write       |
  | Proposta         | Proposta       | deals:write       |
  | Análise (Doc)    | Análise        | deals:approve     |
  | Contrato         | Contrato       | deals:write       |
  | Concluído        | Concluído      | deals:write       |
  | Perdido          | Perdido        | deals:write       |

# ────────────────────────────────────────────────────────────────────────────
# VISUALIZAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@kanban @visualizacao @admin @gestor @corretor @operacoes @financeiro @auditor
Cenário: Visualizar colunas do funil com cards de deals
Dado que estou na "Visão Consolidada" em modo Kanban
Quando a lista de deals é carregada
Então vejo uma coluna por estágio com o respectivo ícone e cor
E cada coluna mostra o nome do estágio e a contagem total de deals
E cada coluna mostra "Vol. Negociado:" com o valor total formatado em BRL
E a coluna "Perdido" é ocultada se estiver vazia
E cada card mostra o ID curto do deal, o avatar/inicial do cliente, o nome do cliente e o imóvel

@kanban @visualizacao @vazio
Cenário: Estado vazio quando não há deals criados
Dado que não existem deals cadastrados na empresa
E estou em modo Lista
Então vejo o estado vazio com ícone de busca
E vejo o título "Nenhum negócio encontrado"
E vejo a mensagem "Tente ajustar os filtros ou os termos de busca."

@kanban @visualizacao @loading
Cenário: Skeleton de cards aparece durante o carregamento inicial
Dado que acabei de acessar "/esteira"
E a requisição inicial de deals ainda não retornou
Então vejo placeholders de carregamento nas colunas
E os botões de ação ficam desabilitados até o carregamento concluir

@kanban @vista @lista @mobile
Cenário: Alternar entre visualização Kanban e lista
Dado que estou em viewport desktop (≥ md)
E o modo atual é "Kanban"
Quando clico no botão de visualização "Lista"
Então o conteúdo passa a exibir tabela com colunas "Negócio", "Cliente", "Estágio", "Valor", "Ações"
E minha preferência fica salva via ViewPreferences

@kanban @vista @mobile-forcado
Cenário: Viewport menor que md força visualização em lista
Dado que minha preferência salva é "kanban"
Quando reduzo o viewport para abaixo de md
Então a esteira é exibida em modo Lista
E a preferência salva continua "kanban" para quando voltar ao desktop

@kanban @visualizacao @badge
Cenário: Cada coluna exibe contagem e valor total agregado dos deals
Dado que existem 3 deals na coluna "Proposta" com valores R$ 100k, R$ 200k e R$ 300k
Então a coluna "Proposta" mostra contagem "3"
E mostra "Vol. Negociado: R$ 600.000"

@kanban @realtime-badge
Esquema do Cenário: Badge de WebSocket reflete estado de conexão
Dado que o WebSocket de deals está no estado "<estado>"
Então vejo o badge "<label>" com cor "<cor>"
E o tooltip diz "<tooltip>"
Exemplos:
  | estado      | label    | cor             | tooltip                                                                |
  | conectado   | ao vivo  | status-ok-soft  | Atualizações em tempo real ativas                                      |
  | desconectado| offline  | muted           | Sem conexão em tempo real — eventos chegarão após o reconnect          |

# ────────────────────────────────────────────────────────────────────────────
# FILTROS E BUSCA
# ────────────────────────────────────────────────────────────────────────────

@filtros @tipo
Esquema do Cenário: Filtrar deals por tipo
Dado que existem deals dos tipos "Venda" e "Locação"
Quando clico no botão "<tipo>" no seletor
Então apenas deals com `type === "<tipo>"` aparecem (ou todos, se "Todos")
E o filtro é persistido em ViewPreferences
Exemplos:
  | tipo    |
  | Todos   |
  | Venda   |
  | Locação |

@filtros @periodo
Esquema do Cenário: Filtrar deals por janela de "atualizado em"
Dado que cliquei no botão "Filtros"
E vejo a seção "Data de Atualização" com 3 opções
Quando seleciono "<label>"
Então apenas deals que casam com "<criterio>" são exibidos
E um ponto vermelho aparece no botão "Filtros" indicando filtro ativo (exceto para "Qualquer data")
Exemplos:
  | label            | criterio                                                |
  | Qualquer data    | sem filtro de data                                      |
  | Hoje             | deal.date === "Hoje"                                    |
  | Últimos 7 dias   | deal.date in ("Hoje", "Ontem", ou contendo "dias")      |

@filtros @ordenacao
Esquema do Cenário: Ordenar deals por valor
Dado que abri o painel de "Filtros"
Quando seleciono "<label>"
Então os cards são ordenados conforme "<criterio>"
Exemplos:
  | label          | criterio                          |
  | Mais recentes  | ordem padrão (cronológica desc)   |
  | Maior valor    | sort por `value` desc             |
  | Menor valor    | sort por `value` asc              |

@busca
Esquema do Cenário: Buscar deal por texto livre
Dado que existe um deal com client "Maria Silva", property "Apto Vila Olímpia 78m²" e displayId "DEAL-2026-0042"
Quando digito "<termo>" no campo "Buscar negócio..."
Então o deal "DEAL-2026-0042" "<resultado>"
Exemplos:
  | termo            | resultado     |
  | maria            | é exibido     |
  | Vila Olímpia     | é exibido     |
  | DEAL-2026        | é exibido     |
  | inexistente-x99  | não é exibido |

@filtros @persistencia
Cenário: Filtros aplicados são preservados ao recarregar a página
Dado que apliquei filtro "Locação", data "Últimos 7 dias" e ordenação "Maior valor"
Quando recarrego "/esteira"
Então as seleções de tipo, data e ordenação são restauradas via ViewPreferences

# ────────────────────────────────────────────────────────────────────────────
# DRAG-AND-DROP
# ────────────────────────────────────────────────────────────────────────────

@kanban @drag-drop @admin @gestor @corretor @operacoes
Cenário: Arrastar deal entre colunas atualiza o estágio
Dado que existe um deal "DEAL-001" na coluna "Em Negociação"
E tenho permissão "deals:write"
Quando arrasto o card "DEAL-001" para a coluna "Proposta"
Então o card aparece imediatamente na coluna "Proposta" (optimistic update)
E o backend recebe `moveDeal("DEAL-001", "Proposta")`
E a coluna "Proposta" incrementa contagem e "Vol. Negociado"

@kanban @drag-drop @feedback-visual
Cenário: Card em drag e coluna alvo recebem feedback visual
Dado que inicio o drag de um card
Então o card fica com classe "opacity-50 shadow-lg scale-105 rotate-2 z-50"
E ao passar sobre uma coluna alvo, a coluna fica com "border-primary-400 bg-primary-50/30"

@kanban @drag-drop @rollback @erro @rede
Cenário: Falha de rede durante drag exibe mensagem e reverte o card
Dado que arrasto o card "DEAL-001" de "Em Negociação" para "Proposta"
E a requisição PATCH /deals/DEAL-001 falha por erro de rede
Quando o erro é detectado
Então o card volta para a coluna "Em Negociação" (snapshot rollback)
E vejo um toast de erro descrevendo a falha

@kanban @drag-drop @permissoes @auditor
Cenário: Auditor visualiza esteira mas não consegue mover deals
Dado que estou autenticado como auditor (apenas "deals:read")
Então o card NÃO é arrastável (`<Can permission="deals:write">` oculta handlers)
E ao tentar abrir o menu de ações do card só vejo "Histórico de Alterações"

@kanban @drag-drop @bloqueio @aprovacao
Cenário: Mover deal para "Contrato" a partir de "Análise" exige "deals:approve"
Dado que sou corretor (sem "deals:approve")
E tento arrastar um card de "Análise" para "Contrato"
Então a ação é bloqueada
E o card permanece em "Análise"

@kanban @drag-drop @validacao-backend
Esquema do Cenário: Backend bloqueia transição com motivo específico
Dado que arrasto um deal para outro estágio
E o backend retorna erro de validação "<codigo>"
Quando o erro chega ao frontend
Então vejo o toast "<mensagem>"
E o card volta para o estágio original
Exemplos:
  | codigo                 | mensagem                                                              |
  | proposal_not_approved  | A proposta precisa estar aprovada pelas partes antes de avançar.      |
  | parties_pending        | Todas as partes obrigatórias precisam aceitar a proposta…             |
  | spouse_missing         | É necessário cadastrar o cônjuge…                                     |

# ────────────────────────────────────────────────────────────────────────────
# AÇÕES NO CARD (MENU DE 3 PONTOS)
# ────────────────────────────────────────────────────────────────────────────

@card @abrir
Cenário: Clicar em card abre o detalhe do deal em painel
Dado que vejo o card "DEAL-001" na coluna "Em Negociação"
Quando clico no card
Então o painel "EsteiraDealDetails" abre com os dados do deal

@card @criar @admin @gestor @corretor @operacoes
Cenário: Criar novo deal a partir do botão "Nova Proposta"
Dado que tenho permissão "deals:write"
Quando clico em "Nova Proposta"
Então o modal "EsteiraDealModal" abre em modo de criação (sem dealToEdit)
E posso preencher os campos do novo deal

@card @menu @acoes-por-estagio
Esquema do Cenário: Menu contextual exibe ações específicas do estágio
Dado que abro o menu de três pontos de um card no estágio "<estagio>"
Então vejo o título "Ações do Estágio"
E vejo a ação "<acao>" que exige permissão "<permissao>" e dispara "<efeito>"
E vejo "Histórico de Alterações" no rodapé (requer "system:view_audit_trail")
Exemplos:
  | estagio        | acao                          | permissao      | efeito                              |
  | Em Negociação  | Editar Negócio                | deals:write    | abre EsteiraDealModal               |
  | Em Negociação  | Avançar para Proposta         | deals:write    | moveDeal(id, "Proposta")            |
  | Em Negociação  | Marcar como Perdido           | deals:write    | moveDeal(id, "Perdido")             |
  | Proposta       | Editar Proposta               | deals:write    | abre EsteiraDealModal               |
  | Proposta       | Avançar para Análise          | deals:write    | moveDeal(id, "Análise")             |
  | Proposta       | Voltar para Negociação        | deals:write    | moveDeal(id, "Em Negociação")       |
  | Proposta       | Marcar como Perdido           | deals:write    | moveDeal(id, "Perdido")             |
  | Análise        | Editar Análise                | deals:write    | abre EsteiraDealModal               |
  | Análise        | Aprovar Análise               | deals:approve  | moveDeal(id, "Contrato")            |
  | Análise        | Reprovar Análise (Perdido)    | deals:approve  | moveDeal(id, "Perdido")             |
  | Contrato       | Editar Contrato               | deals:write    | abre EsteiraDealModal               |
  | Contrato       | Concluir Negócio              | deals:write    | moveDeal(id, "Concluído")           |
  | Contrato       | Cancelar (Perdido)            | deals:write    | moveDeal(id, "Perdido")             |
  | Concluído      | Editar Registro               | deals:write    | abre EsteiraDealModal               |
  | Concluído      | Arquivar Negócio              | deals:delete   | deleteDeal(id)                      |
  | Perdido        | Reativar Negócio              | deals:write    | moveDeal(id, "Em Negociação")       |
  | Perdido        | Excluir Definitivamente       | deals:delete   | deleteDeal(id)                      |

@card @menu @fora-do-card
Cenário: Clicar fora do menu fecha o popover
Dado que abri o menu de ações de um card
Quando clico em qualquer área fora do menu
Então o menu fecha automaticamente

# ────────────────────────────────────────────────────────────────────────────
# TABS DE ESTÁGIO (DASHBOARD POR ESTÁGIO)
# ────────────────────────────────────────────────────────────────────────────

@tabs @stage-dashboard
Cenário: Selecionar tab de estágio mostra dashboard dedicado
Dado que clico na tab "Proposta"
Então a visualização muda para o "StageDashboard"
E vejo o ícone, label "Proposta" e contagem total no header
E vejo "X negócios nesta etapa, totalizando R$ Y"
E os cards aparecem em grid responsivo

@tabs @stage-dashboard @vazio
Cenário: Tab de estágio sem deals exibe empty state contextual
Dado que clico na tab "Concluído"
E não há deals concluídos
Então vejo o título "Nenhum negócio"
E a mensagem "Não há negócios na etapa Concluído no momento."

@tabs @consolidada
Cenário: Selecionar "Visão Consolidada" volta ao Kanban completo
Dado que estou no dashboard de uma tab de estágio
Quando clico em "Visão Consolidada"
Então a visualização volta para Kanban (ou Lista, conforme preferência)

# ────────────────────────────────────────────────────────────────────────────
# AÇÕES EM MODO LISTA
# ────────────────────────────────────────────────────────────────────────────

@lista @acoes @editar @admin @gestor @corretor @operacoes
Cenário: Botão de editar aparece na linha quando tenho "deals:write"
Dado que estou em modo Lista com permissão "deals:write"
Então vejo o ícone de caneta com tooltip "Editar Negócio"
Quando clico no ícone
Então o modal "EsteiraDealModal" abre com `dealToEdit` preenchido

@lista @acoes @auditoria @admin @gestor @operacoes @financeiro @auditor
Cenário: Botão de histórico abre painel de audit trail
Dado que tenho permissão "system:view_audit_trail"
Quando clico no ícone "Histórico de Alterações" da linha
Então o painel "AuditTrailPanel" abre com `entityType="deal"` e `entityId` do deal

@lista @acoes @marcar-perdido
Cenário: Marcar como perdido a partir da lista
Dado que tenho permissão "deals:write" e o deal não está em "Perdido"
Quando clico no ícone "Marcar como Perdido" na linha
Então o backend recebe `moveDeal(id, "Perdido")`
E o deal muda de coluna na atualização local

@lista @acoes @excluir-perdido
Cenário: Excluir definitivamente a partir de um deal Perdido
Dado que o deal está em "Perdido" e tenho permissão "deals:delete"
Quando clico no ícone "Excluir Definitivamente" na linha
Então o backend recebe `deleteDeal(id)`
E o deal some da lista

# ────────────────────────────────────────────────────────────────────────────
# REAL-TIME (WEBSOCKET) — VISÃO RESUMIDA AQUI
# ────────────────────────────────────────────────────────────────────────────

@realtime @websocket @eventos
Esquema do Cenário: Receber evento WebSocket invalida cache e atualiza UI
Dado que o WebSocket está conectado
Quando o evento "<evento>" chega com payload contendo "<payload>"
Então o cache "<cache>" é invalidado
E "<efeito_ui>"
Exemplos:
  | evento                 | payload                                      | cache              | efeito_ui                                                          |
  | deal_created           | deal_id                                      | dealsListQueryKey  | novo card aparece na coluna correspondente                         |
  | deal_status_changed    | deal_id, new_status, actor_user_id           | dealQueryKey       | card move-se de coluna; toast "Negócio movido para X" se actor ≠ eu |
  | deal_contract_signed   | deal_id                                      | dealQueryKey       | estado de assinatura atualizado no card                            |
  | proposal_update        | deal_id                                      | dealQueryKey       | aba "Propostas" no detalhe é re-renderizada                        |
  | checklist_solicited    | deal_id                                      | dealQueryKey       | badge da aba "Documentos" no detalhe atualiza                      |
  | signature_update       | deal_id                                      | dealQueryKey       | aba "Assinatura" no detalhe é re-renderizada                       |

@realtime @websocket @sem-toast-proprio
Cenário: Não exibir toast quando o próprio usuário move um deal
Dado que eu (currentUser) movo um deal
Quando o evento `deal_status_changed` retorna com `actor_user_id === currentUserId`
Então nenhum toast é exibido (apenas a atualização silenciosa do cache)

> Cenários detalhados de real-time, reconexão e deduplicação estão em [deal-realtime.feature](./deal-realtime.feature).

# ────────────────────────────────────────────────────────────────────────────
# AUDITORIA
# ────────────────────────────────────────────────────────────────────────────

@audit @historico
Cenário: Histórico de mudança de estágio fica disponível no audit trail
Dado que movi o deal "DEAL-001" de "Em Negociação" para "Proposta"
Quando abro "Histórico de Alterações" do mesmo deal
Então vejo a entrada com autor, timestamp e diff de `stage`

@audit @permissoes
Cenário: Apenas perfis com "system:view_audit_trail" veem o ícone de histórico
Dado que estou autenticado como corretor (sem "system:view_audit_trail")
Então não vejo o ícone de "Histórico de Alterações" nem na lista nem no menu do card
