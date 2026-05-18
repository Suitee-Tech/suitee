# lang: pt-BR

Funcionalidade: Esteira em Tempo Real (WebSocket)
Como um usuário colaborando com colegas na esteira
Quero ver atualizações de outros usuários instantaneamente
Para evitar trabalho duplicado e tomar decisões com dados atuais

Contexto: Acessar a Esteira com sessão ativa
Dado que estou autenticado com permissão "deals:read"
E acesso a "https://app.suitee.com.br/esteira"
E o hook `useEsteiraRealtimeSync` está ativo
E o canal WebSocket é gerenciado por `wsManager`

# ────────────────────────────────────────────────────────────────────────────
# CONEXÃO E INDICADOR
# ────────────────────────────────────────────────────────────────────────────

@conexao @ao-vivo
Cenário: Badge "ao vivo" aparece quando o canal está conectado
Dado que `wsManager.getIsConnected()` retorna true
Então o `useWsConnectionState()` emite `wsConnected = true`
E o badge no header da Esteira mostra "ao vivo" com fundo verde
E o indicador pulsa

@conexao @offline
Cenário: Badge "offline" aparece quando o canal cai
Dado que `wsManager.getIsConnected()` retorna false
Então o badge muda para "offline" com fundo neutro
E o tooltip diz "Sem conexão em tempo real — eventos chegarão após o reconnect"

@conexao @subscribe
Cenário: `subscribeStatus` notifica componentes sobre mudanças de conexão
Dado que `wsManager.subscribeStatus(handler)` está registrado
Quando o WebSocket dispara `onopen` ou `onclose`
Então `handler` é chamado com o novo boolean

# ────────────────────────────────────────────────────────────────────────────
# EVENTOS WEBSOCKET RECEBIDOS
# ────────────────────────────────────────────────────────────────────────────

@evento @invalidacao
Esquema do Cenário: Evento invalida cache do deal e/ou lista
Dado que o WebSocket está conectado
Quando o evento "<evento>" chega com `event.payload.deal_id` definido
Então `invalidateDealScope(dealId)` é chamado
E `dealsListQueryKey()` é invalidado
E "<efeito_extra>"
Exemplos:
  | evento                | efeito_extra                                                                              |
  | deal_created          | novo deal aparece na lista; nenhum toast emitido                                          |
  | deal_status_changed   | card move-se de coluna; toast "Negócio movido para <novo_status>" se actor ≠ currentUserId|
  | deal_contract_signed  | aba "Assinatura" no detalhe atualiza para "X/X"                                            |
  | proposal_update       | aba "Propostas" no detalhe é re-renderizada                                               |
  | checklist_solicited   | badge "alerta" na aba "Documentos" atualiza                                               |
  | signature_update      | aba "Assinatura" é re-renderizada com novo status do envelope                             |

@evento @sem-deal-id
Cenário: Evento sem `deal_id` invalida apenas a lista
Dado que recebo um evento sem `payload.deal_id`
Quando o handler executa
Então apenas `dealsListQueryKey()` é invalidado
E nenhum `dealQueryKey(dealId)` específico é atualizado

# ────────────────────────────────────────────────────────────────────────────
# DETECÇÃO DE AUTOR (PRÓPRIO USUÁRIO VS OUTROS)
# ────────────────────────────────────────────────────────────────────────────

@autor @proprio
Cenário: Eventos disparados pelo próprio usuário não geram toast
Dado que eu (currentUser) movo um deal
Quando o evento `deal_status_changed` retorna com `payload.actor_user_id === currentUserId`
Então o cache é invalidado normalmente
E NENHUM toast é exibido

@autor @outro
Cenário: Eventos de outro usuário geram toast informativo
Dado que outro usuário move um deal para "Contrato"
Quando o evento `deal_status_changed` chega com `actor_user_id ≠ currentUserId`
Então vejo o toast info "Negócio movido para Contrato"
E o cache é invalidado

@autor @sem-actor
Cenário: Evento sem `actor_user_id` é tratado como ação remota
Dado que um evento chega sem `actor_user_id` (ex.: gerado por sistema)
Então o toast é emitido como se fosse de outro usuário
E o cache é invalidado

# ────────────────────────────────────────────────────────────────────────────
# RECONEXÃO E BACKOFF
# ────────────────────────────────────────────────────────────────────────────

@reconectar @backoff
Esquema do Cenário: Tentativas de reconexão usam backoff exponencial com jitter
Dado que a conexão WebSocket caiu
Quando a tentativa de reconexão "<n>" é iniciada
Então o delay base é `min(30000, 1000 * 2^min(10, n))`
E o delay final tem jitter `delay_base * (0.8 + Math.random() * 0.4)`
Exemplos:
  | n  | delay_base_ms | janela_jitter         |
  | 0  | 1000          | 800ms a 1200ms        |
  | 1  | 2000          | 1600ms a 2400ms       |
  | 2  | 4000          | 3200ms a 4800ms       |
  | 5  | 30000         | 24000ms a 36000ms     |
  | 10 | 30000 (cap)   | 24000ms a 36000ms     |

@reconectar @sucesso
Cenário: Reconexão bem-sucedida zera contador de tentativas
Dado que o WebSocket reconectou com sucesso
Quando `onopen` dispara
Então o contador interno `attempt` é zerado
E o badge muda de "offline" para "ao vivo"

@reconectar @cache-stale
Cenário: Após reconectar, dados desatualizados são re-sincronizados
Dado que reconecto após uma queda
Quando o WebSocket fica online
Então os caches relevantes (deals, deal_id específico) são revalidados via React Query
E a UI reflete o estado servidor mais recente

# ────────────────────────────────────────────────────────────────────────────
# DEDUPLICAÇÃO DE EVENTOS
# ────────────────────────────────────────────────────────────────────────────

@dedup @janela
Cenário: Eventos duplicados dentro de 60s são ignorados
Dado que recebo o evento `deal_status_changed` com id "evt-123" no instante T
Quando o mesmo evento (com mesmo `event.type:id`) chega em T+30s
Então o segundo é ignorado pelo dedup map
E nenhuma invalidação extra acontece

@dedup @janela @fora
Cenário: Eventos duplicados após 60s são processados normalmente
Dado que recebo "evt-123" no instante T
Quando o mesmo id chega em T+70s
Então o map já limpou a entrada antiga
E o evento é processado como novo

# ────────────────────────────────────────────────────────────────────────────
# PERDA DE EVENTOS DURANTE OFFLINE
# ────────────────────────────────────────────────────────────────────────────

@offline @perda-de-eventos
Cenário: Eventos disparados durante queda não são retransmitidos
Dado que o WebSocket esteve offline por 2 minutos
E outros usuários moveram 3 deals nesse período
Quando reconecto
Então o servidor NÃO retransmite os eventos perdidos
Mas as invalidações pós-reconexão fazem refetch dos dados atuais
E a UI exibe o estado correto (mesmo sem ter visto os toasts intermediários)

# ────────────────────────────────────────────────────────────────────────────
# PERFIS E COMPORTAMENTO
# ────────────────────────────────────────────────────────────────────────────

@perfis @auditor
Cenário: Auditor recebe eventos e vê atualização, mas não pode mover deals
Dado que sou auditor (apenas "deals:read")
Quando um `deal_status_changed` chega
Então vejo o card mover-se de coluna em tempo real
E continuo sem capacidade de iniciar drag

@perfis @corretor @notificacao
Cenário: Corretor é notificado quando deal próprio muda de estágio
Dado que sou corretor e um deal "DEAL-001" foi atribuído a mim
Quando outro usuário move "DEAL-001" para "Contrato"
Então vejo o toast "Negócio movido para Contrato"

# ────────────────────────────────────────────────────────────────────────────
# ROBUSTEZ
# ────────────────────────────────────────────────────────────────────────────

@robustez @parser-error
Cenário: Mensagem WS com payload inválido não derruba a esteira
Dado que o WebSocket recebe payload que não é JSON válido
Quando o handler tenta parsear
Então o erro é capturado e logado
E a aplicação continua funcionando

@robustez @sem-listener
Cenário: Eventos chegam antes de o hook montar — sem efeito colateral
Dado que o WebSocket está conectado
E `useEsteiraRealtimeSync` ainda não montou (página não aberta)
Quando eventos chegam
Então nenhum efeito é aplicado (cache nem toasts)
