# lang: pt-BR

Funcionalidade: Agenda (Calendário)
Como qualquer membro da equipe com acesso ao módulo CRM
Quero gerenciar visitas, reuniões, vistorias e demais eventos
Para coordenar a operação sem perder compromissos

Contexto: Acessar a agenda
Dado que estou autenticado e tenho acesso ao módulo CRM
E acesso "https://app.suitee.com.br/agenda"
Então vejo o título "Agenda"
E vejo o resumo "{N} evento(s) hoje ({M} pendente(s))"
E vejo o campo de busca com placeholder "Buscar evento..."
E vejo o botão "Filtros"
E vejo o botão "Novo Evento"
E vejo a navegação "Hoje" + setas "<" e ">"
E vejo o seletor de visualização com 4 modos

# ────────────────────────────────────────────────────────────────────────────
# MODOS DE VISUALIZAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@modos
Esquema do Cenário: 4 modos de visualização
Quando clico no botão "<modo>" (ícone "<icone>")
Então a vista alterna para aquele modo
Exemplos:
  | modo    | icone        | padrao |
  | Mês     | LayoutGrid   | não    |
  | Semana  | Columns3     | sim    |
  | Dia     | CalendarDays | não    |
  | Lista   | List         | não    |

# ────────────────────────────────────────────────────────────────────────────
# TIPOS DE EVENTO
# ────────────────────────────────────────────────────────────────────────────

@tipos
Esquema do Cenário: Cada tipo tem ícone e cor próprios
Dado que estou criando ou visualizando um evento
Então o tipo "<tipo>" usa ícone "<icone>" e cor "<cor>"
Exemplos:
  | tipo        | icone           | cor              |
  | Visita      | Home            | stage-contract   |
  | Reuniao     | Video           | primary          |
  | Ligacao     | Phone           | status-warning   |
  | Assinatura  | FileText        | status-ok        |
  | Vistoria    | ClipboardCheck  | status-info      |
  | Lembrete    | Bell            | status-critical  |
  | Outro       | CalendarIcon    | muted            |

# ────────────────────────────────────────────────────────────────────────────
# STATUS DO EVENTO
# ────────────────────────────────────────────────────────────────────────────

@status
Esquema do Cenário: Cada status tem cor e comportamento visual
Dado que um evento está em status "<status>"
Então o badge tem cor "<cor>"
E o renderização tem "<estilo_extra>"
Exemplos:
  | status      | cor              | estilo_extra              |
  | Pendente    | muted            |                           |
  | Confirmado  | status-ok        |                           |
  | Concluido   | status-info      |                           |
  | Cancelado   | status-critical  | opacity-50 + line-through |
  | Reagendado  | orange-700       |                           |
  | Agendado    | muted            |                           |

# ────────────────────────────────────────────────────────────────────────────
# PRIORIDADE
# ────────────────────────────────────────────────────────────────────────────

@prioridade
Esquema do Cenário: Indicador de prioridade aparece como ponto colorido
Dado que o evento tem prioridade "<prioridade>"
Então o indicador é um dot na cor "<cor>"
Exemplos:
  | prioridade | cor              |
  | Alta       | status-critical  |
  | Media      | status-warning   |
  | Baixa      | muted            |

# ────────────────────────────────────────────────────────────────────────────
# VISTA MÊS
# ────────────────────────────────────────────────────────────────────────────

@vista @mes
Cenário: Vista Mês exibe grid 7 colunas (Dom-Sab)
Dado que estou no modo "Mês"
Então vejo a grade com cabeçalho dos dias da semana
E o dia atual fica destacado com `bg-primary-600 white`
E o dia selecionado fica `bg-primary-100`
E cada célula mostra até 3 eventos
E vejo "+N mais" se houver mais de 3 eventos

@vista @mes @click-evento
Cenário: Clicar em evento abre detalhe
Quando clico em um evento na célula
Então o painel de detalhe abre

@vista @mes @click-vazio
Cenário: Clicar em célula vazia inicia criação
Quando clico em um dia sem eventos
Então `openCreate(date)` é chamado e o modal de novo evento abre com data pré-preenchida

# ────────────────────────────────────────────────────────────────────────────
# VISTA SEMANA (PADRÃO)
# ────────────────────────────────────────────────────────────────────────────

@vista @semana
Cenário: Vista Semana mostra cabeçalho sticky + grid de horários
Dado que estou no modo "Semana"
Então vejo 7 colunas (dias da semana) com sticky headers
E vejo o time grid das 07:00 às 20:00 (14 horas, array `HOURS`)
E eventos são posicionados absolutamente via `timeToMinutes()`
E se hoje está visível, vejo um indicador de horário atual (red dot + line)

@vista @semana @all-day
Cenário: Eventos all-day aparecem no topo
Dado que existem eventos com `isAllDay = true`
Então eles aparecem na barra superior (z-5)

# ────────────────────────────────────────────────────────────────────────────
# VISTA DIA
# ────────────────────────────────────────────────────────────────────────────

@vista @dia
Cenário: Vista Dia mostra um único dia com barra all-day
Dado que estou no modo "Dia"
Então vejo apenas o dia selecionado
E vejo a barra all-day no topo
E vejo o time grid das 07:00 às 20:00

# ────────────────────────────────────────────────────────────────────────────
# VISTA LISTA
# ────────────────────────────────────────────────────────────────────────────

@vista @lista
Cenário: Vista Lista exibe eventos filtrados ordenados
Dado que estou no modo "Lista"
Então vejo a lista de eventos ordenada por hora (`a.time.localeCompare(b.time)`)
E cada item mostra tipo, título, data/hora, local e status

# ────────────────────────────────────────────────────────────────────────────
# CRIAR / EDITAR EVENTO
# ────────────────────────────────────────────────────────────────────────────

@criar @form
Cenário: Modal "Novo Evento" pede campos
Quando clico em "Novo Evento"
Então o modal abre com campos:
  | campo            | tipo                  | obrigatorio |
  | title            | text                  | sim         |
  | client           | text                  | sim         |
  | date             | date                  | sim         |
  | time             | time                  | sim         |
  | endTime          | time                  | sim         |
  | type             | select (7 tipos)      | sim         |
  | location         | text                  | não         |
  | status           | select (6 status)     | não         |
  | priority         | select (3 prioridades)| não         |
  | description      | textarea              | não         |
  | notes            | textarea              | não         |
  | agentId          | seletor               | não         |
  | propertyId       | seletor               | não         |
  | contractId       | seletor               | não         |
  | leadId           | seletor               | não         |
  | isAllDay         | toggle                | não         |
  | reminder         | número (default 30)   | não         |

@criar @validacao
Cenário: Validação bloqueia submit com campos obrigatórios vazios
Dado que deixei campos obrigatórios vazios
Quando clico em "Salvar"
Então vejo o toast "Preencha os campos obrigatorios: {fields}."
E nenhuma chamada é feita

@editar @sucesso
Cenário: Editar evento mostra toast de sucesso
Dado que editei um evento existente
Quando salvo
Então vejo o toast "Evento atualizado com sucesso."

@status @mudar
Cenário: Mudança de status mostra confirmação
Dado que mudei o status de "Pendente" para "Confirmado"
Então vejo o toast `Status alterado para "Confirmado".`

@excluir @dialog
Cenário: Excluir evento pede confirmação
Quando clico em excluir um evento
Então o `Dialog "Excluir Evento"` abre
E vejo "Tem certeza que deseja excluir este evento? Esta acao nao pode ser desfeita."
E vejo o botão "Excluir" (variante danger)
Quando confirmo
Então vejo o toast "Evento removido."

# ────────────────────────────────────────────────────────────────────────────
# FILTROS E BUSCA
# ────────────────────────────────────────────────────────────────────────────

@filtros @tipos
Cenário: Filtro de tipos usa checkboxes
Dado que abri o painel de filtros
Então vejo 7 checkboxes (um por tipo)
E posso alternar `ALL_TYPES`

@filtros @status
Cenário: Filtro de status usa checkboxes
Então vejo 6 checkboxes (um por status)

@busca
Cenário: Busca casa título, cliente ou local
Quando digito no campo "Buscar evento..."
Então a lista filtra por `title`, `client` ou `location` (case-insensitive)

# ────────────────────────────────────────────────────────────────────────────
# VINCULAÇÕES
# ────────────────────────────────────────────────────────────────────────────

@vincular
Esquema do Cenário: Eventos podem ser vinculados a entidades do CRM
Dado que estou criando um evento
Quando preencho "<campo>"
Então o evento fica vinculado à entidade correspondente
Exemplos:
  | campo       | entidade            |
  | leadId      | lead do CRM         |
  | propertyId  | imóvel do portfólio |
  | contractId  | contrato            |
  | agentId     | corretor/agente     |

# ────────────────────────────────────────────────────────────────────────────
# DEEP-LINK
# ────────────────────────────────────────────────────────────────────────────

@deep-link @apt
Cenário: URL com `?apt=<id>` abre painel de detalhe automaticamente
Dado que acesso "/agenda?apt=evt-001"
Quando a página carrega
Então o painel de detalhe do evento "evt-001" abre automaticamente
E o query param é removido via `replace: true`

# ────────────────────────────────────────────────────────────────────────────
# INTEGRAÇÕES EXTERNAS
# ────────────────────────────────────────────────────────────────────────────

@integracao @google
Cenário: Conectar Google Calendar sincroniza eventos
Dado que conectei minha conta Google nas configurações
Então eventos são sincronizados bidirecionalmente

@integracao @outlook
Cenário: Conectar Outlook sincroniza eventos
Dado que conectei minha conta Outlook
Então eventos são sincronizados bidirecionalmente

# ────────────────────────────────────────────────────────────────────────────
# NOTIFICAÇÕES E LEMBRETES
# ────────────────────────────────────────────────────────────────────────────

@notificacao @reminder
Cenário: Lembrete configurado dispara notificação
Dado que o evento tem `reminder = 30` (minutos)
Quando faltam 30 minutos para o evento
Então uma notificação in-app é disparada

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê agenda em modo leitura
Dado que sou auditor
Então os botões "Novo Evento" e "Excluir" ficam ocultos

@permissoes @cliente @parceiro
Cenário: Cliente/Parceiro veem agenda via Portal
Dado que sou cliente ou parceiro
Quando acesso "/agenda"
Então sou redirecionado para área correspondente do portal

# ────────────────────────────────────────────────────────────────────────────
# ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @rede
Cenário: Falha de rede ao criar evento preserva dados
Dado que `calendarService.create()` falha
Então o modal mantém os dados preenchidos
E vejo toast de erro
