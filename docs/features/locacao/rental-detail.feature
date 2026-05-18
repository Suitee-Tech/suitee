# lang: pt-BR

Funcionalidade: Detalhe da Locação (RentalDetails)
Como gestor, financeiro ou operações
Quero consultar a visão consolidada de uma locação ativa
Para acompanhar locatário, proprietário, cobranças e manutenção

Contexto: Acessar o detalhe de uma locação
Dado que estou autenticado com permissão "rentals:read"
E acesso "https://app.suitee.com.br/locacao/{id}"
Então a página `RentalDetails` é carregada (view consolidada e read-only)
E vejo o header sticky com botão "Voltar", título "Locação #{id}" e subtítulo
E vejo o badge de status da locação

# ────────────────────────────────────────────────────────────────────────────
# HEADER E STATUS
# ────────────────────────────────────────────────────────────────────────────

@header @status
Esquema do Cenário: Badge de status reflete o estado da locação
Dado que a locação está em status "<status>"
Então o badge mostra "<label>" com cor "<cor>"
Exemplos:
  | status     | label       | cor                       |
  | ACTIVE     | Ativa       | bg-status-ok-soft         |
  | ENDED      | Encerrada   | bg-muted                  |
  | RESCINDED  | Rescindida  | bg-status-critical-soft   |

@header @subtitulo
Cenário: Subtítulo combina imóvel e valor mensal
Dado que a locação tem `property_id = "PROP-001"` e `monthly_value_cents = 350000`
Então o subtítulo mostra o endereço do imóvel e "R$ 3.500/mês"

# ────────────────────────────────────────────────────────────────────────────
# CARREGAMENTO E ERROS
# ────────────────────────────────────────────────────────────────────────────

@carregamento @loading
Cenário: Spinner aparece durante o carregamento da locação
Dado que acabei de acessar "/locacao/{id}"
E `rentalQuery.isLoading` é true
Então vejo o spinner com texto "Carregando locação…"

@erro @404
Cenário: Locação inexistente exibe mensagem "Locação não encontrada"
Dado que acesso "/locacao/inexistente"
Quando `fetchRental` rejeita ou o rental é null
Então vejo "Locação não encontrada."
E vejo o botão "Voltar" que executa `navigate(-1)`

@erro @rede
Cenário: Falha de rede ao carregar exibe estado de erro com retry
Dado que `rentalQuery.isError` é true por erro de rede
Então vejo mensagem clara
E posso tentar novamente

# ────────────────────────────────────────────────────────────────────────────
# CARTÕES DE PARTICIPANTES (3 colunas)
# ────────────────────────────────────────────────────────────────────────────

@participantes @cartoes
Cenário: Visualizar cartões de Inquilino, Proprietário e Imóvel
Dado que a locação tem `tenant_lead_id`, `owner_lead_id` e `property_id`
Então vejo 3 cartões clicáveis:
  | cartao        | dados_exibidos                                      | navega_para               |
  | Inquilino     | nome + contato (resolvido via CRM context)           | "/leads/{tenant_lead_id}" |
  | Proprietário  | nome + contato                                       | "/leads/{owner_lead_id}"  |
  | Imóvel        | endereço + tipo                                      | "/imoveis/{property_id}"  |

@participantes @resolucao-crm
Cenário: Dados do inquilino/proprietário usam fallback do CRM
Dado que o lead `tenant_lead_id` está presente no CRMContext
Então o cartão Inquilino exibe nome e contato via fallback
E mesmo se o agregado server ainda não trouxer todos os campos, a UI fica consistente

# ────────────────────────────────────────────────────────────────────────────
# FATOS METADATA (4 colunas)
# ────────────────────────────────────────────────────────────────────────────

@fatos
Cenário: Visualizar 4 fatos principais da locação
Dado que estou na detail page
Então vejo grid com 4 colunas:
  | fato            | conteudo                                       |
  | Início          | start_date formatada (pt-BR)                   |
  | Fim previsto    | end_date formatada (pt-BR)                     |
  | Aluguel mensal  | `monthly_value_cents / 100` em BRL             |
  | Negócio         | deal_id.substring(0, 8) com link "/esteira/deals/{deal_id}" |

@fatos @sem-deal
Cenário: Locação sem deal vinculado oculta o card Negócio
Dado que `rental.deal_id` é null
Então o card "Negócio" não é exibido

# ────────────────────────────────────────────────────────────────────────────
# SEÇÃO DE COBRANÇAS
# ────────────────────────────────────────────────────────────────────────────

@cobrancas @listar
Cenário: Listar até 50 cobranças do período via chargeService.getAll
Dado que a locação tem `deal_id` ou `contract_id`
Quando a página renderiza
Então `chargeService.getAll({ deal_id, limit: 50 })` é chamado
E vejo cada cobrança com descrição, data de vencimento e badge de status

@cobrancas @status
Esquema do Cenário: Cor do badge reflete status da cobrança
Dado que a cobrança está em status "<status>"
Então o badge tem cor "<cor>"
Exemplos:
  | status            | cor                               |
  | PAID              | verde (bg-status-ok-soft)         |
  | PENDING           | amarelo (bg-yellow-50)            |
  | OVERDUE           | vermelho (bg-status-critical-soft)|
  | PARTIALLY_PAID    | amarelo (bg-yellow-50)            |
  | CANCELLED         | cinza (bg-muted)                  |

@cobrancas @vazio
Cenário: Locação sem cobranças exibe EmptyState
Dado que `chargesQuery` retorna array vazio
Então vejo o EmptyState com ícone Wallet
E vejo "Sem cobranças geradas ainda."

@cobrancas @nova @admin @financeiro @operacoes
Cenário: Modal "Nova Cobrança" abre a partir da página
Dado que tenho permissão "charges:write"
Quando clico em "Nova cobrança"
Então o `NovaCobrancaModal` abre
Quando submeto com dados válidos
Então `chargeService.create(payload)` é chamado
E a nova cobrança aparece na lista após reload

@cobrancas @marcar-paga @admin @financeiro @operacoes
Cenário: Marcar cobrança como paga registra método e data
Dado que tenho permissão "charges:write"
Quando clico em "Marcar como Paga" numa cobrança PENDING
Então o formulário pede `payment_method`, `paid_amount` e `paid_at`
Quando submeto
Então `chargeService.markPaid(id, payload)` é chamado
E o badge passa para "PAID"

@cobrancas @notificar
Cenário: Disparar lembrete de cobrança individual
Dado que uma cobrança está em OVERDUE
Quando clico em "Notificar"
Então `chargeService.notify(id)` é chamado
E vejo um toast de confirmação

# ────────────────────────────────────────────────────────────────────────────
# SEÇÃO DE MANUTENÇÃO (TICKETS)
# ────────────────────────────────────────────────────────────────────────────

@manutencao @listar
Cenário: Listar tickets vinculados à locação
Dado que existem tickets com `rental_id = {id}`
Quando a página renderiza
Então vejo cada ticket com categoria, descrição e badge de status

@manutencao @status
Esquema do Cenário: Status do ticket é exibido com label adequada
Dado que o ticket está com status "<status_raw>"
Então o badge mostra "<label>"
Exemplos:
  | status_raw    | label         |
  | OPEN          | Aberto        |
  | IN_PROGRESS   | Em Andamento  |
  | COMPLETED     | Concluído     |
  | CANCELLED     | Cancelado     |

@manutencao @vazio
Cenário: Locação sem tickets exibe EmptyState
Dado que não há tickets vinculados
Então vejo EmptyState "Sem chamados de manutenção"

# ────────────────────────────────────────────────────────────────────────────
# UTILITY ACCOUNTS (CONTAS DE CONSUMO)
# ────────────────────────────────────────────────────────────────────────────

@utilidades @vincular @admin @gestor @operacoes
Cenário: Vincular nova conta de consumo abre `UtilityAccountModal`
Dado que tenho permissão "rentals:write"
Quando clico em "Adicionar Conta"
Então o `UtilityAccountModal` abre com campos:
  | campo                | tipo    |
  | type                 | select  |
  | provider             | text    |
  | responsible_party    | select  |
  | estimated_amount     | number  |
  | auto_pay_enabled     | toggle  |
  | due_day              | number  |

@utilidades @tipos
Esquema do Cenário: Tipo da conta cobre as categorias suportadas
Dado que escolho `type = "<tipo>"`
Então o ícone e a label correspondem
Exemplos:
  | tipo        |
  | AGUA        |
  | ENERGIA     |
  | GAS         |
  | CONDOMINIO  |
  | IPTU        |
  | INTERNET    |
  | SEGURO      |
  | OUTROS      |

@utilidades @responsavel
Esquema do Cenário: Responsável pela conta determina cobrança automática
Dado que `responsible_party = "<parte>"`
Então as cobranças geradas pela conta são direcionadas para essa parte
Exemplos:
  | parte   |
  | TENANT  |
  | OWNER   |

# ────────────────────────────────────────────────────────────────────────────
# REPASSES AO PROPRIETÁRIO
# ────────────────────────────────────────────────────────────────────────────

@repasses @listar
Cenário: Repasses vinculados aparecem em seção dedicada
Dado que existem repasses com `contract_id = {contract_id}`
Quando `transferService.getAll({ contract_id })` retorna
Então vejo a lista com mês de referência, valor e status

@repasses @workflow
Esquema do Cenário: Repasse percorre workflow de aprovação/processamento
Dado que um repasse está em status "<antes>"
Quando aciono "<acao>" (requer "<permissao>")
Então o status passa para "<depois>"
Exemplos:
  | antes      | acao                     | permissao                  | depois     |
  | PENDING    | Aprovar                  | finance:approve_transfer   | APPROVED   |
  | APPROVED   | Processar                | finance:approve_transfer   | PROCESSED  |
  | PENDING    | Cancelar                 | finance:write              | CANCELLED  |

@repasses @comprovante
Cenário: Baixar comprovante de repasse processado
Dado que um repasse está em "PROCESSED"
Quando clico em "Baixar Comprovante"
Então `transferService.downloadReceipt(id)` é chamado
E o PDF é baixado

# ────────────────────────────────────────────────────────────────────────────
# REMINDER RULES (LEMBRETES DE COBRANÇA)
# ────────────────────────────────────────────────────────────────────────────

@reminders @configurar @admin @gestor @operacoes
Cenário: Configurar régua de lembretes para a locação
Dado que tenho permissão "rentals:write"
Quando acesso a seção de lembretes
Então posso criar regra via `reminderRuleService.create(payload)` com campos:
  | campo         | valores                                |
  | name          | texto                                  |
  | trigger_type  | BEFORE_DUE \| ON_DUE \| AFTER_DUE      |
  | offset_days   | número                                 |
  | channels      | combinação de email, whatsapp, in_app  |

@reminders @rodar-agora @admin
Cenário: Disparar lembretes manualmente
Dado que existem regras configuradas
Quando clico em "Executar lembretes"
Então `reminderRuleService.runNow()` é chamado
E os lembretes são despachados conforme regras

# ────────────────────────────────────────────────────────────────────────────
# FOOTER E LINK PARA CONTRATO
# ────────────────────────────────────────────────────────────────────────────

@footer @contrato
Cenário: Link para o contrato vinculado aparece no rodapé
Dado que `rental.contract_id` está preenchido
Então vejo o link "Ver contrato vinculado" navegando para "/contratos/{contract_id}"

@footer @sem-contrato
Cenário: Locação sem contrato omite o link de rodapé
Dado que `rental.contract_id` é null
Então o link "Ver contrato vinculado" não é exibido

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @auditor
Cenário: Auditor vê detalhe em modo leitura
Dado que sou auditor
Então não vejo botões para criar cobrança, vincular conta ou processar repasse
E vejo a lista de cobranças, tickets e dados consolidados normalmente

@permissoes @cliente
Cenário: Cliente é redirecionado para o portal
Dado que sou cliente autenticado
Quando acesso "/locacao/{id}"
Então sou redirecionado para "/portal/locacao/{id}"

@permissoes @marketing @parceiro
Cenário: Perfis sem "rentals:read" são bloqueados
Dado que sou marketing ou parceiro (sem "rentals:read")
Quando acesso "/locacao/{id}"
Então sou redirecionado para "/access-denied"

# ────────────────────────────────────────────────────────────────────────────
# AUDITORIA
# ────────────────────────────────────────────────────────────────────────────

@audit @historico @auditor @admin @gestor @operacoes @financeiro
Cenário: Histórico de alterações disponível via audit-trail
Dado que tenho permissão "system:view_audit_trail"
Quando abro o panel de histórico do rental
Então o `AuditTrailPanel` carrega entries por `entityType="rental"` e `entityId={id}`
