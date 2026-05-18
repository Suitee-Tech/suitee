# lang: pt-BR

Funcionalidade: Jornada E2E — Vistoria de Entrada → Saída → Distrato
Como imobiliária administradora de locações
Quero registrar vistorias de entrada/saída, manter o imóvel e encerrar contratos com segurança
Para validar o ciclo de manutenção e devolução do imóvel

Contexto: Personagens
Dado que existe um contrato de locação ATIVO entre Fábio (proprietário) e Gabriela (locatária)
E "Carla (corretora)" é responsável pela vistoria
E "Diego (operações)" coordena a manutenção
E "Eliane (financeiro)" cuida da devolução de caução

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO PRINCIPAL — VISTORIA ENTRADA → VIGÊNCIA → SAÍDA → DISTRATO
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-vistoria @locacao @manutencao @contratos @financeiro
@admin @gestor @corretor @operacoes @financeiro @cliente
Cenário: Ciclo completo de locação com vistoria e distrato

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 1: Vistoria de entrada (antes da chave)
  # ──────────────────────────────────────────────────────────────────────
  Dado que o contrato está em "ACTIVE" e Gabriela ainda não recebeu as chaves
  Quando Carla acessa "/manutencao" e clica em "Nova Solicitação"
  E preenche:
    | campo               | valor                 |
    | type                | Vistoria              |
    | priority            | Alta                  |
    | category            | Vistoria de Entrada   |
    | imovel              | Apto Vila Olímpia     |
    | contrato            | (vinculado)            |
    | requester           | Gabriela (Inquilino)  |
    | description         | Vistoria de entrada    |
  E submete
  Então o ticket aparece em "/manutencao" com status "Em Análise"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 2: Checklist por cômodo + fotos
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla executa a vistoria em campo
  E registra checklist por cômodo (sala, cozinha, 2 quartos, banheiros, área de serviço)
  E faz upload de fotos de cada item
  Então o ticket avança para "Em Andamento"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 3: Geração do laudo + assinatura Clicksign
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla finaliza a vistoria
  Então um PDF é gerado com fotos + checklist
  E o documento é anexado em "/contratos/{id}" aba "Documentos" categoria "vistoria"
  E `documentService.upload()` registra o anexo
  Quando o laudo é enviado para assinatura via Clicksign
  E Gabriela + Carla assinam
  Então o status do documento vira "assinado"
  E o ticket passa para "Concluído"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 4: Chaves entregues
  # ──────────────────────────────────────────────────────────────────────
  Dado que o laudo de entrada está assinado
  Então Carla pode entregar as chaves a Gabriela
  E a locação efetiva começa

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 5: Chamados de manutenção durante a vigência
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela abre chamado em "/portal/chamados" tipo "Manutenção" com descrição "Vazamento na cozinha" + foto
  Então `useCreateDealMaintenance` cria ticket em "/manutencao"
  E vejo o toast "Solicitação de manutenção enviada!"
  E Diego é notificado via WebSocket (`ticket_update`)

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 6: Diego agenda fornecedor
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego abre o ticket em "/manutencao" e clica no ícone Calendar
  E seleciona "Carlos Silva (Encanador)" + data + horário
  E ativa "Notificar Inquilino via WhatsApp"
  Então `updateTicket(id, { status: 'Em Andamento' })` é chamado
  E Gabriela recebe mensagem no WhatsApp confirmando

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 7: Cobrança da manutenção (responsabilidade do inquilino)
  # ──────────────────────────────────────────────────────────────────────
  Quando o reparo é concluído com custo R$ 280
  E Diego clica no ícone DollarSign no ticket
  E preenche:
    | campo                       | valor                 |
    | Valor do Serviço            | R$ 280,00              |
    | Responsabilidade Financeira | Cobrar do Inquilino   |
    | Descrição na Fatura         | Reparo hidráulico      |
  E clica em "Lançar no Financeiro"
  Então `addTransaction({type: 'despesa', ...})` é chamado
  E uma cobrança extra aparece para Gabriela em "/portal/finance"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 8: Aviso prévio de saída pelo locatário
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela decide encerrar antecipadamente após 6 meses
  E acessa "/portal/locacao/{id}" e solicita encerramento
  Então uma notificação é enviada a Diego
  E o status da locação muda para "Aguardando Encerramento"
  E a multa proporcional é calculada (3 meses de aluguel decrescentes)

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 9: Vistoria de saída
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla abre nova vistoria em "/manutencao" tipo "Vistoria de Saída"
  E registra checklist comparando com a vistoria de entrada
  Então a UI mostra diff lado a lado (entrada vs saída)
  E itens danificados ficam destacados

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 10: Cálculo de caução com deduções
  # ──────────────────────────────────────────────────────────────────────
  Dado que a caução cadastrada é R$ 3.500 (1 aluguel)
  E os itens danificados somam R$ 800 (pintura + porta)
  Quando Eliane acessa "/locacao/{id}" e processa o encerramento
  E preenche:
    | campo                 | valor      |
    | Devolução Caução      | R$ 2.700   |
    | Descontos (danos)     | R$ 800     |
    | Multa (rescisão)      | R$ 2.500   |
    | Estado Imóvel         | Bom        |
    | Chaves Devolvidas     | ✓          |
  E confirma o encerramento
  Então um repasse de devolução é criado a Gabriela
  E uma cobrança extra (multa) é gerada
  E o status da locação muda para "TERMINATED"
  E vejo o toast "Processo de rescisão iniciado!"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 11: Distrato gerado e assinado
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego acessa "/contratos/{id}" e clica em "Encerrar"
  E o `TerminateContractModal` abre
  E preenche reason="Rescisão antecipada", fee=R$ 2.500, depositReturn=R$ 2.700, deductions=R$ 800, requireExit=✓
  Quando submete
  Então `contractService.terminate(id, data)` é chamado
  E o status do contrato passa para "TERMINATED"
  E um distrato é gerado e enviado via Clicksign para assinatura

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 12: Repasse final ao proprietário
  # ──────────────────────────────────────────────────────────────────────
  Quando todas as parcelas pendentes são quitadas
  Então o último repasse mensal a Fábio é processado
  E Fábio recebe relatório consolidado da locação encerrada

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 13: Imóvel volta ao portfólio para nova locação
  # ──────────────────────────────────────────────────────────────────────
  Quando o imóvel é avaliado como "disponível"
  Então Bruno muda o status em "/imoveis/{id}" para "Em Portfólio"
  E o imóvel pode ser re-anunciado

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — VISTORIA APONTA DANOS GRAVES, AÇÃO JUDICIAL
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-vistoria @variacao @danos-graves @judicial
Cenário: Variante — danos graves levam à ação judicial
  Dado que a vistoria de saída aponta R$ 8.500 em danos
  E a caução de R$ 3.500 é insuficiente
  Quando Eliane registra os danos em "/inadimplencia" como cobrança extra
  E Gabriela não responde à régua de cobrança
  Então Diego abre "Processo Judicial" em "/inadimplencia" com tipo "Ação de Cobrança"
  E preenche número do processo, vara, advogado, valor da causa
  E vejo o toast "Ação judicial registrada!"
  E o status da collection passa para "LEGAL_ACTION"

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — VISTORIA PERIÓDICA SEMESTRAL
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-vistoria @variacao @periodica
Cenário: Variante — vistoria periódica não destrutiva durante a vigência
  Dado que o contrato tem cláusula de vistoria semestral
  Quando Diego cria vistoria tipo "Vistoria Periódica" em "/manutencao"
  E agenda com Gabriela
  Então a vistoria é realizada sem necessidade de Clicksign
  E o laudo fica como documento informativo no contrato
  E não gera distrato nem encerramento
