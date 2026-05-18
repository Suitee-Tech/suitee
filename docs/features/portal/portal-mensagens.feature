# lang: pt-BR

Funcionalidade: Mensagens e Notificações no Portal
Como cliente ou parceiro do Portal
Quero conversar com a imobiliária e acompanhar notificações
Para resolver dúvidas e acompanhar eventos do meu relacionamento

Contexto: Acessar comunicação no portal
Dado que estou autenticado no Portal
E acesso "/portal/mensagens" (conversas) ou "/portal/notificacoes" (alertas)

# ════════════════════════════════════════════════════════════════════════════
# PARTE 1 — /portal/mensagens (PortalMessages.tsx)
# ════════════════════════════════════════════════════════════════════════════

@mensagens @header
Cenário: Header com tabs de canais (chip pills)
Dado que acesso "/portal/mensagens"
Então vejo o header com tabs dinâmicas de canais
E cada tab tem fallback `Canal {c.id.substring(0,4)}` se sem nome

@mensagens @loading
Cenário: Indicador de carregamento
Dado que canais ainda não foram buscados
Então vejo "Carregando..."

@mensagens @vazio
Cenário: Sem canais exibe empty state
Dado que `getChannels()` retorna vazio
Então vejo "Nenhum canal encontrado"

@mensagens @selecionar-canal
Cenário: Selecionar canal carrega a conversa
Dado que vejo as tabs de canais
Quando clico em um chip
Então `setActiveChannel(channel)` é chamado
E o histórico de mensagens é carregado

# ────────────────────────────────────────────────────────────────────────────
# CHAT E COMPOSER
# ────────────────────────────────────────────────────────────────────────────

@chat @scroll
Cenário: Histórico tem auto-scroll para o final
Dado que abri um canal
Então as mensagens são exibidas em bubbles
E o scroll vai automaticamente para a última mensagem

@chat @bubble
Cenário: Cada mensagem mostra sender + content + timestamp
Então observo:
  | bloco       | conteudo                          |
  | sender_name | autor                             |
  | content     | texto da mensagem                 |
  | timestamp   | HH:MM ou "Enviando..." / "Falhou" |

@chat @is-me
Cenário: Detecção de "minha mensagem" vs "outra"
Dado que `m.sender_id === myAccountId` ou `m.sender_id === "me"`
Então a bubble é renderizada do lado direito (minha)

@composer @placeholder
Cenário: Composer tem placeholder
Então vejo o input com placeholder "Digite sua mensagem..."

@composer @enviar
Cenário: Enviar mensagem dispara POST otimista
Quando digito texto e submeto
Então `sendMessage(channelId, payload)` é chamado
E a mensagem aparece como "Enviando..." imediatamente

@composer @falha @retry
Cenário: Falha de envio mostra opção de reenviar
Dado que a mensagem falhou (status "Falhou")
Então vejo o toast "Não foi possível enviar. Toque em reenviar."
E vejo o botão "Reenviar" (com ícone AlertCircle)
Quando clico em "Reenviar"
Então `retryMessage(id)` é chamado

@composer @falha @retry-falha
Cenário: Reenvio também falha
Dado que `retryMessage()` falha
Então vejo o toast "Falha ao reenviar."

# ────────────────────────────────────────────────────────────────────────────
# REAL-TIME
# ────────────────────────────────────────────────────────────────────────────

@realtime @ws @new_message
Cenário: Mensagem nova chega via WebSocket
Dado que `usePortalWebSocket().onMessage` está escutando
Quando o evento `new_message` chega com `payload.channel_id === activeChannel.id`
Então a mensagem é adicionada ao histórico imediatamente

@realtime @ws @other-channel
Cenário: Mensagem de outro canal NÃO é exibida
Dado que estou no canal A
Quando o evento `new_message` chega para o canal B
Então o histórico de A não muda
E o badge de não-lidas do canal B pode incrementar (futuro)

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES E SEGURANÇA
# ────────────────────────────────────────────────────────────────────────────

@permissoes @escopo
Cenário: Cliente só vê canais vinculados ao seu account_id
Dado que sou cliente
Então `getChannels()` retorna apenas canais onde participo

# ════════════════════════════════════════════════════════════════════════════
# PARTE 2 — /portal/notificacoes (PortalNotifications.tsx)
# ════════════════════════════════════════════════════════════════════════════

@notif @header
Cenário: Header com botão "Marcar todas lidas" condicional
Dado que acesso "/portal/notificacoes"
E `unreadCount > 0`
Então vejo o botão "Marcar todas lidas"
Dado que `unreadCount = 0`
Então o botão não é renderizado

@notif @tabs
Esquema do Cenário: Tabs "Todas" e "Não lidas"
Quando clico na tab "<tab>"
Então a lista mostra "<filtro>"
Exemplos:
  | tab           | filtro              |
  | Todas         | todas notificações  |
  | Não lidas     | apenas !is_read     |

@notif @tab-badge
Cenário: Badge de contagem de não-lidas
Dado que existem 3 não-lidas
Então a tab "Não lidas" mostra `{unreadCount}` em badge red `bg-status-critical`

@notif @item
Cenário: Card de notificação destaca não-lidas
Dado que vejo uma notificação
Então observo:
  | campo       |
  | title       |
  | message     |
  | created_at (formatDistanceToNow) |
  | badge "Marcar como lida" (se !is_read) |
E não-lidas têm border `border-status-ok/20`

@notif @marcar-lida
Cenário: Marcar como lida (PATCH)
Quando clico em "Marcar como lida"
Então `PATCH /notifications/{id}` é chamado
E a notificação muda visualmente

@notif @marcar-todas
Cenário: Marcar todas como lidas (PATCH)
Quando clico em "Marcar todas lidas"
Então `PATCH /notifications/mark-all-read` é chamado
E todas viram `is_read = true`

@notif @navegacao
Cenário: Clicar em notificação navega ao contexto e marca como lida
Dado que a notificação tem `link`
Quando clico no card
Então sou redirecionado para o link contextual
E `markAsRead(id)` é chamado em paralelo

@notif @vazio
Cenário: Empty state
Dado que `getNotifications()` retornou vazio
Então vejo o título "Nenhuma notificação"
E vejo a mensagem "Você não tem notificações nesta categoria."

@notif @loading
Cenário: PortalLoading com 3 rows
Então vejo o `PortalLoading` (3 rows, header=false)

@notif @paginar
Cenário: Botão "Carregar mais" pagina em lotes de 20
Dado que existem mais notificações
Quando clico em "Carregar mais"
Então a próxima página é buscada
E o texto muda para "Carregando..." enquanto rodar

@notif @erro
Cenário: Falha mostra PortalError com retry
Dado que o fetch falha
Então vejo o `PortalError` com botão de retry
