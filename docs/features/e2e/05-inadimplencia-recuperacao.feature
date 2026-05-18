# lang: pt-BR

Funcionalidade: Jornada E2E — Inadimplência → Régua → Negociação → Judicial
Como gestor financeiro
Quero recuperar valores em atraso com escalonamento progressivo
Para minimizar perdas e tomar ação judicial quando necessário

Contexto: Personagens
Dado que Gabriela tem contrato de locação ACTIVE
E a parcela de Maio/2026 (R$ 3.500) está VENCIDA há 3 dias
E "Eliane (financeiro)" e "Diego (operações)" são responsáveis pela cobrança

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO PRINCIPAL — INADIMPLÊNCIA RESOLVIDA COM NEGOCIAÇÃO
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-inadimplencia @financeiro @inadimplencia @locacao @comunicacao
@admin @gestor @financeiro @operacoes @cliente
Cenário: Régua de cobrança + negociação resolvendo a dívida

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 1: Régua de cobrança automática dispara
  # ──────────────────────────────────────────────────────────────────────
  Dado que a parcela está atrasada há 1 dia
  E a `reminderRule` configurada é "BEFORE_DUE" (D-3), "ON_DUE" (D), "AFTER_DUE" (D+1, D+5, D+15, D+30)
  Quando o cronjob da régua roda
  Então Gabriela recebe email + WhatsApp em D-3 e D-0 (já enviados anteriormente)
  E em D+1, recebe novo email + WhatsApp com aviso de juros + multa

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 2: Cliente vê alerta no Portal
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela acessa "/portal/finance"
  Então o card escuro destacando "Próximo vencimento" mostra "Vencida há 3 dias"
  E o filtro "Em aberto" mostra a parcela com status "OVERDUE"
  E os juros + multa são calculados automaticamente

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 3: Cobrança aparece em /inadimplencia
  # ──────────────────────────────────────────────────────────────────────
  Dado que a parcela passou de OVERDUE para "Em Cobrança"
  Quando Eliane acessa "/inadimplencia"
  Então vejo Gabriela na tabela com:
    | coluna           | valor                                          |
    | Contrato         | (id do contrato)                                |
    | Inquilino        | Gabriela Lima                                   |
    | Imóvel           | Apto Vila Olímpia                               |
    | Valor em Atraso  | R$ 3.500,00 + juros/multa                       |
    | Dias Atraso      | 3                                                |
    | Status           | Em Cobrança (bg-primary-100/800)                |
  E o KPI "Total em Atraso" inclui esse valor

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 4: Operador faz contato telefônico
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego clica em "Registrar Cobrança" na linha de Gabriela
  E preenche o modal "Procedimento de Cobrança":
    | campo                | valor                              |
    | Tipo                 | Ligação Telefônica                  |
    | Data do Contato      | hoje                                |
    | Pessoa Contatada     | Gabriela Lima                       |
    | Resposta/Retorno     | Promete pagar até dia 20            |
    | Próxima Ação         | Verificar pagamento                  |
    | Data Próxima Ação    | dia 20                              |
  E clica em "Registrar"
  Então `addCollectionAction()` é chamado
  E vejo o toast "Ação registrada com sucesso!"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 5: Cliente não paga até dia 20, escalonamento
  # ──────────────────────────────────────────────────────────────────────
  Dado que a promessa não é cumprida
  E a régua dispara nova notificação em D+15 (WhatsApp + email)
  Quando Diego registra nova "Cobrança" tipo "WhatsApp"
  Então o template é copiado: "Olá Gabriela, identificamos uma pendência no valor de R$ 3.500,00..."
  E Diego cola e envia via canal "Suporte" em "/mensagens"
  E o evento aparece na timeline da collection

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 6: Negociação de dívida
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela responde propondo parcelar
  E Eliane clica em "Negociar" em "/inadimplencia" linha de Gabriela
  E preenche o modal "Negociação de Dívida":
    | campo                | valor              |
    | Valor Original       | R$ 3.500,00 (read-only) |
    | Valor Negociado      | R$ 3.300,00         |
    | Desconto             | R$ 200 (calculado)  |
    | Número de Parcelas   | 3                   |
    | Primeiro Vencimento  | 30 dias             |
    | Plano de Pagamento   | 3x R$ 1.100         |
    | Observações          | Acordo de boa-fé    |
  E clica em "Registrar Negociação"
  Então `updateCollection(id, { status: 'NEGOTIATED', negotiated_amount: 3300, notes })` é chamado
  E vejo o toast "Negociação registrada com sucesso!"
  E o status da collection muda para "Negociado" (bg-muted)
  E a régua de cobrança automática é pausada

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 7: Cliente paga as 3 parcelas do acordo
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela paga a primeira parcela de R$ 1.100 via PIX
  Então `chargeService.markPaid()` registra o pagamento
  E a regular_charge é parcialmente quitada
  Quando paga as duas seguintes
  Então a collection muda para "RESOLVED" (status-ok-soft)
  E o KPI "Total em Atraso" decrementa

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 8: Repasse ao proprietário continua
  # ──────────────────────────────────────────────────────────────────────
  Quando o ciclo mensal seguinte chega
  Então Eliane gera repasse normal a Fábio com base na parcela paga
  E o histórico da locação registra a recuperação

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — CLIENTE NÃO RESPONDE, AÇÃO JUDICIAL
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-inadimplencia @variacao @judicial
Cenário: Variante — escalonamento até processo judicial

  Dado que Gabriela está há 60 dias inadimplente
  E não respondeu à régua nem a tentativas de contato
  E o acordo de negociação falhou (ou nunca foi feito)

  # Etapa A: Acionamento de garantia (seguro fiança)
  Quando Eliane clica em "Acionar Garantia" em "/inadimplencia"
  E preenche o modal:
    | campo                | valor                       |
    | Tipo                 | Seguro Fiança                |
    | Valor a Acionar      | R$ 7.000,00 (2 meses)        |
    | Data do Acionamento  | hoje                        |
    | Motivo               | Inadimplência > 60 dias      |
  E clica em "Acionar Garantia"
  Então a seguradora é acionada via integração
  E vejo o toast "Garantia acionada com sucesso!"
  E a collection muda para "GUARANTEE_ACTIVATED"

  # Etapa B: Processo judicial (ação de despejo)
  Quando a seguradora paga apenas parte do valor
  E Diego clica em "Iniciar Judicial" em "/inadimplencia"
  E preenche o modal:
    | campo                 | valor                  |
    | Tipo Processo         | Ação de Despejo        |
    | Número do Processo    | 0001234-56.2026.8.26.0001 |
    | Data Ajuizamento      | hoje                   |
    | Vara/Comarca          | 5ª Vara Cível - SP     |
    | Advogado              | Dr. José Silva         |
    | Valor da Causa        | R$ 10.500              |
  E clica em "Registrar Ação Judicial"
  Então a collection muda para "LEGAL_ACTION"
  E vejo o toast "Ação judicial registrada!"

  # Etapa C: Rescisão de contrato durante o processo
  Quando Diego acessa o modal "Rescisão de Contrato"
  E preenche tipo="Quebra de Contrato", motivo="Inadimplência > 90 dias + ação judicial"
  E confirma "Gerar cobrança saldo devedor" (R$ 10.500)
  Quando submete
  Então o status da locação passa para "TERMINATED"
  E vejo o toast "Processo de rescisão iniciado!"
  E o imóvel volta ao portfólio em status "Em Análise"

  # Etapa D: Audit trail registra toda a jornada
  Quando Ana (auditor) acessa "/audit-trail"
  Então vejo todas as ações encadeadas:
    | acao                         | autor   |
    | collection_action_added      | Diego   |
    | negotiation_attempt          | Eliane  |
    | guarantee_activated          | Eliane  |
    | judicial_started             | Diego   |
    | contract_terminated          | Diego   |

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — CLIENTE PAGA DURANTE A RÉGUA D+5
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-inadimplencia @variacao @pago-no-prazo
Cenário: Variante — cliente paga após primeira notificação (D+1)
  Dado que a régua disparou notificação em D+1
  Quando Gabriela acessa "/portal/finance" e paga via PIX no mesmo dia
  Então `chargeService.markPaid()` registra o pagamento
  E a cobrança muda para "PAID"
  E nenhuma entry na audit trail registra inadimplência prolongada
  E a régua é interrompida automaticamente
