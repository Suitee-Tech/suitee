# lang: pt-BR

Funcionalidade: Jornada E2E — Comunicação cross-canal (cliente abre chamado → admin → resolução)
Como imobiliária com suporte ao cliente
Quero gerenciar comunicação entre o Portal Cliente e a operação admin em tempo real
Para garantir resposta rápida e rastreabilidade

Contexto: Personagens
Dado que Gabriela é locatária com locação ATIVA
E "Diego (operações)" é responsável por chamados
E "Carla (corretora)" é a responsável pelo deal de Gabriela
E o canal "Suporte - Apto Vila Olímpia" está vinculado ao contrato

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO PRINCIPAL — CHAMADO ABERTO PELO CLIENTE → RESOLVIDO COM MENSAGENS
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-cross-canal @portal @chamados @mensagens @notificacoes @realtime
@cliente @operacoes @corretor
Cenário: Cliente abre chamado pelo Portal e operação responde em tempo real

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 1: Cliente abre chamado pelo Portal Cliente
  # ──────────────────────────────────────────────────────────────────────
  Dado que Gabriela acessa "/portal/chamados" e está autenticada via OTP
  Quando clica em "Novo chamado" e seleciona aba "Suporte"
  E preenche:
    | campo        | valor                              |
    | type         | support                             |
    | category     | Dúvida sobre cobrança               |
    | priority     | Média                              |
    | subject      | Boleto não chegou                   |
    | description  | Não recebi o boleto deste mês       |
  E clica em "Abrir chamado"
  Então `useCreateDealTicket()` cria o ticket
  E vejo o toast "Chamado aberto com sucesso!"
  E o ticket aparece com status "Aberto"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 2: WebSocket notifica admin em tempo real
  # ──────────────────────────────────────────────────────────────────────
  Dado que o evento `ticket_update` é publicado
  Quando Diego está com "/chamados" aberto
  Então `useWsSubscription("ticket_update")` recebe o evento
  E a lista de chamados em "/chamados" é re-buscada
  E o novo ticket aparece no topo com status "Aberto"
  E o badge global de notificações em Diego incrementa

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 3: Notificação in-app e push para Diego
  # ──────────────────────────────────────────────────────────────────────
  Quando `notificationService.getList()` busca novas notificações
  Então uma notificação tipo `system` aparece em "/notificacoes" com:
    | campo    | valor                              |
    | title    | Novo chamado                         |
    | content  | Gabriela abriu "Boleto não chegou"   |
    | link     | /chamados?ticket={id}                |

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 4: Diego atribui chamado a si próprio
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego abre o chamado e clica em "Atribuir a mim" (ícone CircleUser)
  Então `ticketService.assign(id, user.id, displayName)` é chamado
  E o status passa para "Atribuído"
  E Gabriela vê a atualização em "/portal/chamados" via WebSocket

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 5: Diego inicia a investigação e usa canal vinculado
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego clica em "Iniciar" (status → "Em andamento")
  E acessa "/mensagens" no canal "Suporte - Apto Vila Olímpia" (vinculado ao contrato)
  Então o canal mostra histórico de conversas anteriores
  E vejo a label "Suporte" + ícone Shield (cor status-critical)
  Quando Diego envia uma mensagem para Gabriela: "Olá Gabriela, vou verificar o envio do boleto."
  Então a mensagem aparece no canal
  E o evento `new_message` é disparado via WebSocket
  E Gabriela vê a mensagem em "/portal/mensagens" em tempo real

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 6: Diego adiciona comentário público no ticket
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego adiciona comentário no detalhe do ticket:
    """
    Verifiquei nosso sistema. O boleto foi gerado e enviado para gabriela@example.com.
    Reenviarei agora para o mesmo email e também por WhatsApp.
    """
  Então o comentário aparece com badge "Operador" (azul)
  E o evento `ticket_comment` notifica Gabriela
  E Gabriela vê o comentário com badge "Operador" no Portal

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 7: Diego dispara reenvio do boleto
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego acessa "/financeiro" na linha da cobrança e clica em "Reenviar boleto"
  Então `POST /charges/:id/notify` é chamado
  E vejo confirmação de envio

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 8: Gabriela recebe e responde via Portal
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela acessa "/portal/mensagens"
  E responde "Recebi, obrigada! Vou pagar hoje."
  Então a mensagem aparece para Diego em tempo real
  E o composer da Gabriela mostra "Enviando..." e depois "Entregue"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 9: Diego marca chamado como aguardando confirmação
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego clica em "Solicitar info" (status → "Aguardando cliente")
  Então o status do ticket muda
  E Gabriela vê o badge "Aguardando cliente" no Portal

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 10: Cliente paga e confirma
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela paga via PIX em "/portal/finance"
  E adiciona comentário no chamado: "Pago, obrigada!"
  Então a cobrança fica em "PAID"
  E o comentário aparece com badge "Cliente"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 11: Diego resolve e fecha
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego clica em "Resolver" (ícone BadgeCheck) → status "Resolvido"
  E em seguida "Fechar" (ícone X) → status "Fechado"
  Então o ticket sai da lista de pendentes
  E Gabriela vê o ticket em "Resolvido" no portal

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 12: Audit trail consolida tudo
  # ──────────────────────────────────────────────────────────────────────
  Quando Ana (auditor) acessa "/audit-trail" filtrando por entity="ticket"
  Então vejo entries cronológicas:
    | acao                           |
    | ticket_created                  |
    | ticket_assigned                 |
    | ticket_status_changed (Aberto → Atribuído) |
    | ticket_comment_added            |
    | ticket_status_changed (...)     |
    | ticket_status_changed (Resolvido) |
    | ticket_status_changed (Fechado) |

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — CHAMADO DE MANUTENÇÃO COM FOTOS
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-cross-canal @variacao @manutencao @fotos
Cenário: Variante — Gabriela abre chamado de manutenção com fotos
  Dado que Gabriela tem problema no chuveiro (não esquenta)
  Quando acessa "/portal/chamados" aba "Manutenção"
  E preenche o formulário com tipo=Manutenção, prioridade=Alta, descrição + 3 fotos
  Então `useCreateDealMaintenance` cria o ticket
  E vejo o toast "Solicitação de manutenção enviada!"
  E o ticket aparece em "/manutencao" no admin com 3 fotos anexadas
  Quando Diego agenda fornecedor e marca cobrança "Cobrar do Inquilino"
  Então uma cobrança extra de R$ 280 é criada na próxima fatura

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — CLIENTE NÃO ATUALIZA NOTIFICAÇÕES (PUSH BLOQUEADO)
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-cross-canal @variacao @notificacao-bloqueada
Cenário: Variante — cliente sem push é notificado apenas in-app/email
  Dado que Gabriela bloqueou notificações push no browser
  Quando uma mensagem chega no canal
  Então a notificação push falha silenciosamente
  E Gabriela só vê a mensagem ao abrir o Portal
  E o email de fallback é disparado conforme `settings:manage_notifications` da empresa

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — FALHA DE ENVIO E RETRY
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-cross-canal @variacao @falha-envio
Cenário: Variante — mensagem falha e cliente reenvia
  Dado que Gabriela está em "/portal/mensagens" com sinal instável
  Quando envia uma mensagem e a rede cai
  Então a mensagem fica com status "Falhou"
  E vejo o toast "Não foi possível enviar. Toque em reenviar."
  E vejo o botão "Reenviar" com ícone AlertCircle
  Quando Gabriela clica em "Reenviar" após reconectar
  Então `retryMessage(id)` é chamado e a mensagem é entregue
