# lang: pt-BR

Funcionalidade: Central de Notificações
Como qualquer usuário autenticado
Quero ver e gerenciar notificações de eventos relevantes da plataforma
Para não perder atualizações importantes do meu fluxo

Contexto: Acessar a central de notificações
Dado que estou autenticado
E acesso "https://app.suitee.com.br/notificacoes"
Então vejo o ícone BellRing em circle `bg-primary/10`
E vejo o título "Central de Notificações"
E vejo o subtítulo "Gerencie seus alertas e mensagens"

# ────────────────────────────────────────────────────────────────────────────
# CARREGAMENTO INICIAL
# ────────────────────────────────────────────────────────────────────────────

@carregamento
Cenário: Lista é buscada via API com paginação
Dado que acabei de acessar a página
Quando a página monta
Então `notificationService.getList(limit=100, offset=0)` é chamado
E a lista renderiza assim que retorna

@loading
Cenário: Spinner aparece durante o carregamento
Dado que `getList()` ainda não retornou
Então vejo `Loader2` girando

# ────────────────────────────────────────────────────────────────────────────
# FILTROS
# ────────────────────────────────────────────────────────────────────────────

@filtros @inline
Esquema do Cenário: Botões inline filtram por status
Quando clico no filtro "<filtro>"
Então a lista renderiza "<resultado>"
E o botão ativo tem `bg-card` + sombra + foreground
E o botão inativo fica `text-muted-foreground`
Exemplos:
  | filtro      | resultado                              |
  | Todas       | todas as notificações                  |
  | Não lidas   | apenas notificações com `is_read=false` |

@filtros @contagem
Cenário: Contador de não-lidas calculado em tempo real
Dado que existem 3 notificações não lidas
Então `unreadCount = 3`
E o botão "Marcar 3 como lidas" aparece (se houver pelo menos uma)

# ────────────────────────────────────────────────────────────────────────────
# AÇÃO EM MASSA
# ────────────────────────────────────────────────────────────────────────────

@acao @marcar-todas
Cenário: Botão "Marcar N como lidas" só aparece com não-lidas
Dado que existem 3 não-lidas
Então vejo o botão `CheckCheck + "Marcar 3 como lidas"`
Quando clico
Então `markAllAsRead()` é chamado
E todas as notificações ficam com `is_read = true`
E o contador zera

@acao @marcar-todas @vazio
Cenário: Botão não aparece sem não-lidas
Dado que `unreadCount = 0`
Então o botão "Marcar N como lidas" não é renderizado

# ────────────────────────────────────────────────────────────────────────────
# ITEM DE NOTIFICAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@item @layout
Cenário: Cada notificação aparece com 3 áreas
Dado que vejo uma notificação
Então observo:
  | area         | conteudo                                  |
  | Esquerda     | Ícone por tipo                            |
  | Centro       | Título + content + badges                 |
  | Direita      | Timestamp + dot azul (se não lida)        |

@item @icones
Esquema do Cenário: Ícone reflete tipo da notificação
Dado que uma notificação tem tipo "<tipo>"
Então o ícone é "<icone>" com cor "<cor>"
Exemplos:
  | tipo            | icone        | cor                                   |
  | chat_message    | CircleUser   | azul                                  |
  | lead_assigned   | CircleAlert  | varia por prioridade (ver tabela)     |
  | system / outro  | Info         | text-muted-foreground (cinza)         |

@item @prioridade
Esquema do Cenário: Cor do ícone reflete prioridade
Dado que `priority = "<prioridade>"`
Então a cor é "<cor>"
Exemplos:
  | prioridade  | cor                        |
  | urgent      | text-destructive (vermelho)|
  | important   | text-warning (amarelo)     |
  | normal      | text-muted-foreground      |

@item @titulo
Cenário: Estilo do título varia por status de leitura
Dado que a notificação está lida
Então o título tem `text-muted-foreground` (dimmer)
Dado que está não lida
Então o título tem `text-foreground` (bold)

@item @badges
Esquema do Cenário: Badges adicionais conforme tipo/prioridade
Dado que a notificação tem características "<caracteristica>"
Então vejo o badge "<badge>" com variante "<variante>"
Exemplos:
  | caracteristica           | badge     | variante     |
  | priority === 'urgent'    | Urgente   | destructive  |
  | type === 'chat_message'  | Chat      | azul         |
  | type === 'lead_assigned' | CRM       | amarela      |

@item @timestamp
Cenário: Timestamp em formato relativo (pt-BR)
Dado que a notificação foi criada há 2 minutos
Então vejo "há 2 minutos" (formatDistanceToNow com locale ptBR)

@item @dot
Cenário: Dot azul indica não-lida
Dado que `is_read = false`
Então vejo um círculo pequeno azul à direita
Dado que `is_read = true`
Então o dot não aparece

# ────────────────────────────────────────────────────────────────────────────
# CLIQUE NA NOTIFICAÇÃO
# ────────────────────────────────────────────────────────────────────────────

@clique @marcar-lida
Cenário: Clicar marca a notificação como lida automaticamente
Dado que `is_read = false`
Quando clico na notificação
Então `notificationService.markAsRead(id)` é chamado
E `is_read = true`

@clique @navegacao
Esquema do Cenário: Cada tipo de notificação navega para destino específico
Dado que clico em notificação tipo "<tipo>"
Então sou levado para "<destino>"
Exemplos:
  | tipo            | destino                                    |
  | chat_message    | /mensagens?channel={data.channel_id}       |
  | lead_assigned   | usa `notif.link` (generic)                 |
  | system          | usa `notif.link` (generic)                 |

# ────────────────────────────────────────────────────────────────────────────
# EMPTY STATE
# ────────────────────────────────────────────────────────────────────────────

@vazio
Cenário: Sem notificações exibe empty state
Dado que a lista está vazia
Então vejo o card com ícone BellRing
E vejo o título "Nenhuma notificação"
E vejo a mensagem "Você está em dia com todas as suas atualizações."

# ────────────────────────────────────────────────────────────────────────────
# REAL-TIME (FUTURO / WS)
# ────────────────────────────────────────────────────────────────────────────

@realtime @ws @futuro
Cenário: Estrutura preparada para eventos WebSocket
Dado que a página usa `useWsSubscription` (pronto)
Quando o evento `new_notification` chegar
Então a notificação será adicionada ao topo
E o badge global incrementará

@realtime @badge-global
Cenário: Badge do sino global é atualizado via `getUnreadCount()`
Dado que estou em outra rota
Quando uma nova notificação chega
Então `getUnreadCount()` é chamado periodicamente
E o badge global atualiza

# ────────────────────────────────────────────────────────────────────────────
# PREFERÊNCIAS (EM /CONFIGURACOES)
# ────────────────────────────────────────────────────────────────────────────

@preferencias @link
Cenário: Preferências granulares ficam em /configuracoes (não aqui)
Dado que quero configurar canais de notificação
Então acesso "/configuracoes" e a aba "Notificações"
E lá configuro: in-app, email, push, WhatsApp por tipo + não-perturbe + resumo diário/semanal

# ────────────────────────────────────────────────────────────────────────────
# ESTRUTURA DOS DADOS
# ────────────────────────────────────────────────────────────────────────────

@estrutura @dto
Cenário: InAppNotification tem schema definido
Então cada item segue:
  | campo         | tipo                                  |
  | id            | string                                |
  | tenant_id     | string                                |
  | user_id       | string                                |
  | type          | 'chat_message' \| 'lead_assigned' \| 'system' |
  | priority      | 'urgent' \| 'important' \| 'normal'   |
  | title         | string                                |
  | content       | string                                |
  | link          | string (opcional)                     |
  | data          | objeto (ex.: { channel_id })          |
  | is_read       | boolean                               |
  | read_at       | string (opcional)                     |
  | created_at    | string                                |

# ────────────────────────────────────────────────────────────────────────────
# API ENDPOINTS
# ────────────────────────────────────────────────────────────────────────────

@api
Cenário: Endpoints usados pela página
Então a página consome:
  | endpoint                                                 | uso                       |
  | GET /notifications/inapp?limit=100&offset=0              | listagem inicial          |
  | PUT /notifications/inapp/{id}/read                       | marcar individual como lida |
  | PUT /notifications/inapp/read-all                        | marcar todas como lidas   |

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @geral
Cenário: Todo usuário autenticado vê apenas as próprias notificações
Dado que estou autenticado com `user_id`
Então o backend filtra por `user_id`
E nunca vejo notificações de outros usuários

@permissoes @cliente @parceiro
Cenário: Cliente/Parceiro veem notificações via Portal
Dado que sou cliente ou parceiro
Quando acesso "/notificacoes" admin
Então sou redirecionado para "/portal/notificacoes"

# ────────────────────────────────────────────────────────────────────────────
# ERROS
# ────────────────────────────────────────────────────────────────────────────

@erro @silencioso
Cenário: Falhas em `markAsRead` e `markAllAsRead` falham silenciosamente
Dado que a chamada PUT falha
Então o erro é capturado (try-catch silencioso)
E a UI continua operacional sem toast de erro
