# lang: pt-BR

Funcionalidade: Roleta de Leads
Como admin, gestor ou operações
Quero configurar e monitorar a distribuição automática de leads entre corretores
Para acelerar o primeiro contato e balancear a carga da equipe

Contexto: Acessar a Roleta
Dado que estou autenticado com permissão "leads:view_roulette"
E acesso "https://app.suitee.com.br/roleta"
Então vejo o título "Roleta de Leads"
E vejo o subtítulo "Distribuição automática, qualificação inteligente e balanceamento de carga entre corretores"
E vejo o badge de status: "Roleta Ativa" ou "Roleta Pausada"
E vejo o botão "Pausar Distribuição" ou "Ativar Distribuição"
E vejo as abas:
  | aba                       | permissao_requerida           |
  | Monitor Ao Vivo           | leads:view_roulette           |
  | Corretores & Fila         | leads:view_roulette           |
  | Configuração              | leads:configure_roulette      |
  | Qualificação (Forms)      | leads:configure_roulette      |
  | Histórico de Envios       | system:view_audit_trail       |
  | Ferramentas               | leads:configure_roulette      |

# ────────────────────────────────────────────────────────────────────────────
# TOGGLE LIGA/DESLIGA
# ────────────────────────────────────────────────────────────────────────────

@toggle @ligar @admin @gestor @operacoes
Cenário: Ligar roleta com leads pendentes pede decisão
Dado que tenho permissão "leads:configure_roulette"
E a roleta está OFF
Quando clico em "Ativar Distribuição"
Então `getRouletteUnassignedStatus()` é chamado
E se há leads sem atribuição, um alert dialog abre
E vejo "X leads não atribuídos"
E vejo a pergunta "Deseja atribuir automaticamente ou manter manual?"
E vejo os botões "Atribuir Automaticamente" e "Manter Manual"

@toggle @auto-assign
Cenário: Confirmar "Atribuir Automaticamente" distribui pendentes
Dado que o dialog está aberto
Quando clico em "Atribuir Automaticamente"
Então a roleta liga com `assignUnassignedLeads: true`
E todos os leads pendentes entram na fila e são atribuídos

@toggle @manual
Cenário: Confirmar "Manter Manual" liga sem atribuir
Quando clico em "Manter Manual"
Então a roleta liga com `assignUnassignedLeads: false`
E leads pendentes ficam aguardando atribuição manual

@toggle @sem-pendentes
Cenário: Ligar sem pendentes liga direto
Dado que não há leads pendentes
Quando clico em "Ativar Distribuição"
Então a roleta liga imediatamente sem dialog

@toggle @desligar
Cenário: Desligar roleta não pede confirmação
Dado que a roleta está ON
Quando clico em "Pausar Distribuição"
Então a roleta desliga imediatamente
E o badge muda para "Roleta Pausada"

# ────────────────────────────────────────────────────────────────────────────
# ABA "MONITOR AO VIVO"
# ────────────────────────────────────────────────────────────────────────────

@monitor @fila
Cenário: Coluna 1 mostra fila round-robin com primeiro destacado
Dado que estou na aba "Monitor Ao Vivo"
Então vejo a "Fila da Roleta" ordenada
E o primeiro corretor tem rank "1º" e badge "Próximo" com border primary-500
E cada card mostra: avatar, nome, especialidades (chip muted), carga `{load}/{maxLoad}` em progress bar

@monitor @feed @websocket
Cenário: Coluna 2 mostra feed ao vivo de leads atribuídos
Então vejo o "Feed Últimos Leads"
E vejo o badge "Ao vivo" quando WebSocket conectado
E vejo "Reconectando" quando offline
E cada card mostra: refID, timestamp, nome do lead, intent (propriedade), broker destino
E o feed atualiza via evento `lead_assigned` (limite 100)

@monitor @feed @vazio
Cenário: Sem leads recentes exibe empty state
Dado que ainda não chegaram leads no feed
Então vejo "Aguardando novos leads entrarem na roleta..."

@monitor @vista
Cenário: Toggle entre Cards e Lista
Dado que estou no Monitor
Quando alterno a vista de fila
Então a renderização muda entre cards e lista

# ────────────────────────────────────────────────────────────────────────────
# ABA "CORRETORES & FILA"
# ────────────────────────────────────────────────────────────────────────────

@brokers @kpis
Cenário: 4 KPIs no topo da aba
Dado que estou na aba "Corretores & Fila"
Então vejo os KPIs:
  | kpi                    | conteudo                                     |
  | Corretores Online      | `{onlineBrokersCount} / {activeBrokersCount} ativos` |
  | Leads Hoje             | `{leadsHojeReal}`                            |
  | Tempo Médio (SLA)      | ex.: "1m 15s" ou "0s"                        |
  | Redirecionados (Hoje)  | `{redirecionadosHojeCount} ({pct}%)`         |

@brokers @tabela @colunas
Cenário: Tabela lista corretores na fila
Então vejo as colunas:
  | coluna                |
  | Corretor              |
  | Especialidade / Região|
  | Carga de Atendimento  |
  | Último Lead           |
  | Ação                  |

@brokers @filtros @busca
Cenário: Buscar corretor por nome, região, especialidade ou ID
Dado que o campo de busca tem placeholder "Buscar por nome, região, especialidade ou ID..."
Quando digito um termo
Então a tabela filtra em tempo real

@brokers @filtros @status
Esquema do Cenário: Filtrar por status do corretor
Quando seleciono "<status>" no filtro
Então apenas corretores naquele estado aparecem
Exemplos:
  | status         |
  | Todos          |
  | Online         |
  | Em pausa       |
  | Pausado (SLA)  |

@brokers @filtros @papel
Esquema do Cenário: Filtrar por papel funcional
Quando seleciono "Papel: <papel>"
Então a tabela filtra
Exemplos:
  | papel       |
  | Todos       |
  | Corretor    |
  | Financeiro  |
  | Admin       |
  | Operações   |
  | Gestor      |

@brokers @ordenacao
Esquema do Cenário: Ordenar corretores
Quando seleciono "Ordenar: <criterio>"
Então a tabela ordena por aquele critério
Exemplos:
  | criterio    |
  | Fila        |
  | Nome        |
  | Carga       |
  | Último lead |

@brokers @limpar
Cenário: Botão "Limpar" remove filtros
Quando clico em "Limpar"
Então busca, status, papel e ordenação voltam ao padrão
E o contador "Mostrando X de Y" mostra o total

@brokers @acao @pausar @admin @gestor @operacoes
Cenário: Pausar corretor online
Dado que um corretor está online
Quando clico em "Pausar" na linha
Então `leadService.updateRouletteConfig()` é chamado
E o status do corretor passa para "Em pausa"

@brokers @acao @ativar @admin @gestor @operacoes
Cenário: Ativar corretor em pausa
Dado que um corretor está pausado
Quando clico em "Ativar"
Então o status volta para "Online"

@brokers @adicionar @admin @gestor @operacoes
Cenário: Adicionar corretor à roleta
Dado que tenho permissão "leads:configure_roulette"
Quando clico em "Adicionar Corretor à Roleta"
Então abre seletor com corretores disponíveis na empresa

# ────────────────────────────────────────────────────────────────────────────
# ABA "CONFIGURAÇÃO"
# ────────────────────────────────────────────────────────────────────────────

@config @pools
Cenário: Sub-aba "Pools" lista estágios e corretores
Dado que estou na aba "Configuração" > "Pools"
Então vejo accordion por estágio
E cada estágio mostra os corretores do pool
E posso ver `stageBrokerPoolsMap = { 'NEW': [...], 'CONTACTED': [...], ... }`

@config @pools @adicionar-estagio @admin @gestor @operacoes
Cenário: Adicionar novo estágio ao pool
Quando preencho o nome do estágio (ex.: "NEW") e clico no botão "+"
Então o estágio é criado vazio
E posso adicionar corretores a ele

@config @pools @remover-estagio @admin @gestor @operacoes
Cenário: Remover estágio
Quando clico no "X" de um estágio
Então o estágio é removido após confirmação

@config @pools @adicionar-corretor @admin @gestor @operacoes
Cenário: Adicionar corretor a um pool
Quando abro o popover de busca em um estágio
Então vejo o input "Buscar corretor..."
Quando seleciono um corretor
Então ele é adicionado à lista do pool

@config @pools @salvar @sucesso
Cenário: Salvar pools persiste configuração
Quando clico em "Salvar Pools"
Então `updateRouletteConfig()` é chamado com `stageBrokerPoolsMap`
E vejo confirmação de sucesso

@config @pools @salvar @erro
Cenário: Falha ao salvar pools mostra mensagem
Dado que `updateRouletteConfig` falha
Então vejo "Não foi possível salvar os pools..."

@config @warnings
Cenário: Banner de warnings exibe problemas de configuração
Dado que `configWarnings` retorna avisos
Então vejo o banner com "Atenção na configuração da roleta"

# ────────────────────────────────────────────────────────────────────────────
# ABA "QUALIFICAÇÃO (FORMS)"
# ────────────────────────────────────────────────────────────────────────────

@qualificacao @builder @admin @gestor
Cenário: QualificationFormBuilder gerencia campos customizados
Dado que estou na aba "Qualificação (Forms)"
Então vejo a lista de `DEFAULT_QUAL_FIELDS` com `{id, label, type, active, options[]}`
E posso adicionar, editar ou desativar campos

@qualificacao @tipos
Esquema do Cenário: Tipos de campo suportados
Dado que estou criando um campo
Quando seleciono tipo "<tipo>"
Então os controles específicos aparecem
Exemplos:
  | tipo        |
  | select      |
  | multiselect |
  | text        |
  | number      |

@qualificacao @routing
Cenário: Configurar roteamento por campos qualificados
Então posso indicar `specialtyFieldIds[]` e `regionFieldId` para casar leads aos pools

# ────────────────────────────────────────────────────────────────────────────
# ABA "HISTÓRICO DE ENVIOS"
# ────────────────────────────────────────────────────────────────────────────

@historico @paginar
Cenário: Histórico paginado de atribuições
Dado que estou na aba "Histórico de Envios"
Então `getRouletteHistory()` retorna entries paginadas (limit 20)
E posso aplicar filtros: action, target_id, from, to

@historico @status
Esquema do Cenário: Status do envio reflete resultado
Dado que vejo um item no histórico com status "<status>"
Então a cor do badge é "<cor>"
Exemplos:
  | status        | cor                       |
  | aceito        | status-ok                 |
  | aguardando    | status-warning            |
  | redirecionado | status-critical           |

@historico @expandir
Cenário: Expandir entry mostra diff completo
Quando clico para expandir um item
Então `auditToggleExpand` é chamado e vejo: timestamp, action, actor_email, target_id, diff

@historico @csv @auditor
Cenário: Baixar histórico em CSV
Quando clico em "Download CSV"
Então o arquivo contém timestamp, action, actor_email, target_id, diff

# ────────────────────────────────────────────────────────────────────────────
# ESTÁGIOS LEAD_STAGES
# ────────────────────────────────────────────────────────────────────────────

@estagios @enum
Cenário: 9 estágios oficiais usados pela roleta
Então `LEAD_STAGES` contém:
  | value              | label              |
  | NEW                | Novo               |
  | PENDING_ACCEPTANCE | Pendente Aceite    |
  | CONTACTED          | Contatado          |
  | QUALIFIED          | Qualificado        |
  | VISIT_SCHEDULED    | Visita Agendada    |
  | PROPOSAL           | Proposta           |
  | NEGOTIATION        | Negociação         |
  | CONVERTED          | Convertido         |
  | LOST               | Perdido            |

# ────────────────────────────────────────────────────────────────────────────
# RECEBIMENTO PELO CORRETOR
# ────────────────────────────────────────────────────────────────────────────

@corretor @receber @notificacao
Cenário: Corretor é notificado quando recebe lead novo
Dado que sou corretor com permissão "leads:receive_roulette"
E pertenço ao pool do estágio "NEW"
Quando um novo lead é atribuído a mim
Então recebo notificação push/in-app
E o lead aparece em PENDING_ACCEPTANCE para mim

@corretor @aceitar
Cenário: Aceitar lead inicia SLA de primeiro contato
Quando clico em "Aceitar" na notificação
Então o lead passa de PENDING_ACCEPTANCE para CONTACTED
E o cronômetro de SLA começa

@corretor @rejeitar
Cenário: Rejeitar lead devolve para a fila
Quando clico em "Rejeitar"
Então o lead volta para a roleta e é redistribuído
E uma entry "redirecionado" aparece no histórico

@corretor @expirar
Cenário: Lead não aceito em X minutos volta para a fila
Dado que recebi um lead e não acionei "Aceitar"
Quando o SLA de aceite expira
Então o lead é redirecionado automaticamente
E o histórico registra `aguardando → redirecionado`

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @fallback
Cenário: Sem permissão para aba ativa, fallback para primeira permitida
Dado que sou corretor (sem "leads:configure_roulette")
Quando acesso a roleta com `activeTab="Configuração"`
Então a UI seleciona automaticamente a primeira aba que tenho permissão
E não vejo abas restritas

@permissoes @auditor
Cenário: Auditor vê monitor, brokers e histórico mas não configura
Dado que sou auditor
Então as abas "Configuração", "Qualificação" e "Ferramentas" ficam ocultas
E vejo "Monitor Ao Vivo", "Corretores & Fila" e "Histórico de Envios"

@permissoes @cliente @parceiro @financeiro @marketing
Cenário: Perfis sem qualquer permissão são redirecionados
Dado que sou cliente, parceiro, financeiro ou marketing (sem permissões de roleta)
Quando acesso "/roleta"
Então sou redirecionado para "/access-denied"

# ────────────────────────────────────────────────────────────────────────────
# WEBSOCKET E ATUALIZAÇÕES
# ────────────────────────────────────────────────────────────────────────────

@realtime @ws @lead-assigned
Cenário: Evento lead_assigned atualiza feed em tempo real
Dado que estou no Monitor com WebSocket conectado
Quando o backend dispara `lead_assigned`
Então o feed adiciona o novo item no topo
E os KPIs de "Leads Hoje" e "Redirecionados" recalculam

@realtime @ws @reconnect
Cenário: Reconexão atualiza dados sem perda
Dado que o WebSocket caiu
Quando reconecta
Então `getRouletteHistory()` e `getRouletteConfig()` são re-buscados para sincronizar
