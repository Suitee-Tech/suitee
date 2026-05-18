# lang: pt-BR

Funcionalidade: Jornada E2E — Captação → Locação operacional
Como imobiliária com operação completa de locação
Quero captar um imóvel, anunciá-lo, converter um lead, fechar contrato e operá-lo
Para validar o ciclo completo desde a captação até a primeira cobrança/repasse

Contexto: Imobiliária e personagens
Dado que a empresa "Imobiliária Lar Bom" está ativa na plataforma
E "Ana (admin)", "Bruno (gestor)", "Carla (corretora)", "Diego (operações)" e "Eliane (financeiro)" são membros
E "Fábio" é um proprietário em potencial (lead de captação)
E "Gabriela" é uma locatária em potencial

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO PRINCIPAL — CAPTAÇÃO ATÉ PRIMEIRA COBRANÇA PAGA
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-locacao @captacao @leads @imoveis @esteira @contratos @locacao @financeiro @portal
@admin @gestor @corretor @operacoes @financeiro @cliente
Cenário: Captação completa terminando em locação ativa e primeira cobrança paga

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 1: Captação do imóvel (lead proprietário)
  # ──────────────────────────────────────────────────────────────────────
  Dado que Carla acessa "/leads" e clica em "Novo Lead"
  Quando seleciona "Captação de imóvel" e preenche dados de "Fábio Souza"
  Então um lead com `role = "owner"` é criado
  E vejo o toast "Lead "Fábio Souza" criado com sucesso!"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 2: Wizard de Captação (cria imóvel + vincula proprietário)
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla acessa "/captacoes" e clica em "Iniciar Captação"
  E preenche o `CaptacaoWizard` (Origem=Novo, Proprietário=Fábio, Imóvel=Apto Vila Olímpia 78m², Endereço, Captadores=Carla com 100% comissão)
  E submete o wizard
  Então `POST /captacao` cria o imóvel em status "Em Captação"
  E `convertToClient(ownerLeadId)` converte Fábio em cliente
  E vejo o toast "Captação criada"
  E o imóvel aparece em "/captacoes" coluna "Em Captação"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 3: Promover ao portfólio e anunciar
  # ──────────────────────────────────────────────────────────────────────
  Quando Bruno arrasta o card em "/captacoes" de "Em Captação" para "Em Portfólio"
  E completa cadastro de mídia, financeiro (preço R$ 3.500/mês locação + 6% comissão) e documentação em "/imoveis/{id}"
  E muda status para "Anunciado"
  Então o imóvel aparece em "/imoveis" tab "Anunciado"
  E publica-se nos portais externos configurados em "/configuracoes" > "Integrações"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 4: Chega lead de locação (Gabriela) via site
  # ──────────────────────────────────────────────────────────────────────
  Quando o formulário público no site captura "Gabriela Lima" com interesse de Locação
  Então um lead com `role = "tenant"` é criado automaticamente
  E o lead entra na roleta com estágio "NEW"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 5: Roleta distribui o lead para Carla
  # ──────────────────────────────────────────────────────────────────────
  Dado que a roleta está ativa e Carla está no pool de "NEW"
  Quando o backend atribui Gabriela a Carla via round-robin
  Então Carla recebe notificação push "Novo lead recebido"
  E o evento `lead_assigned` aparece no feed de "/roleta"
  E o estágio do lead passa para "PENDING_ACCEPTANCE"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 6: Carla aceita o lead e faz primeiro contato
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla aceita o lead na notificação
  Então o SLA de primeiro contato inicia
  E o estágio passa para "CONTACTED"
  Quando Carla registra ligação em "/leads/{id}" aba "Atividades"
  Então a timeline mostra entry "Ligação registrada"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 7: Agendar visita ao imóvel
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla acessa "/agenda" e cria evento tipo "Visita"
  E vincula leadId = Gabriela e propertyId = Apto Vila Olímpia
  E define data/hora válida
  Então o evento aparece no calendar de Carla
  E Gabriela recebe email/WhatsApp com convite

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 8: Visita realizada → criar deal na esteira
  # ──────────────────────────────────────────────────────────────────────
  Quando após a visita, Carla converte o lead em deal
  Então um deal aparece em "/esteira" na coluna "Em Negociação"
  E o deal carrega cliente=Gabriela, imóvel=Apto Vila Olímpia, valor inicial=R$ 3.500/mês

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 9: Proposta enviada e aceita pelo cliente
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla arrasta o card de "Em Negociação" para "Proposta"
  E preenche a proposta digital no painel `EsteiraDealDetails` aba "Propostas"
  E envia a proposta
  Então Gabriela recebe a proposta no Portal em "/portal/deals/{id}"
  Quando Gabriela aceita a proposta no Portal
  Então o status muda para "ACCEPTED"
  E o card avança para "Análise (Doc)"
  E `proposal_update` é enviado via WebSocket aos colaboradores

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 10: Documentação + due diligence
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego solicita documentos em `EsteiraDealDetails` aba "Documentos"
  Então Gabriela vê checklist em "/portal/deals/{id}" estágio ANALYSIS
  Quando Gabriela faz upload de RG, comprovante de renda e comprovante de residência
  Então cada item passa para status "uploaded"
  E `checklist_solicited` e `signature_update` são disparados via WebSocket
  Quando Diego revisa e aprova todos os itens
  Então o estágio passa para "approved" e o deal pode avançar

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 11: Aprovação de análise (exige deals:approve)
  # ──────────────────────────────────────────────────────────────────────
  Quando Bruno (com permissão "deals:approve") arrasta o card de "Análise" para "Contrato"
  Então o backend valida (proposta aceita ✓, partes ok ✓, cônjuge não aplicável)
  E o deal passa para "Contrato"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 12: Geração e assinatura do contrato (Clicksign)
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego acessa "/contratos/{id}" gerado a partir de modelo de locação
  E configura signatários (Fábio como proprietário, Gabriela como inquilina, Carla como testemunha)
  E define métodos de auth (Gabriela=icp_brasil com CPF+birthday, Fábio=email, Carla=email)
  E clica em "Enviar para Assinatura"
  Então o envelope Clicksign é criado
  E o status do contrato passa para "PENDING_SIGNATURE"
  E o polling de 15s monitora o envelope
  Quando todos assinam
  Então o status muda para "SIGNED" e em seguida "ACTIVE"
  E o PDF assinado é persistido em Supabase Storage
  E o deal na esteira avança para "Concluído"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 13: Locação ativa — gerar parcelas
  # ──────────────────────────────────────────────────────────────────────
  Dado que o contrato está em "ACTIVE"
  Quando Eliane acessa "/locacao/{id}" e gera parcelas automáticas (12 meses, R$ 3.500/mês, vencimento dia 5)
  Então 12 cobranças aparecem na aba Financeiro do rental
  E o tenant Gabriela vê as parcelas em "/portal/locacao/{id}" e em "/portal/finance"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 14: Primeira cobrança paga
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela acessa "/portal/finance" e clica em "Pagar via PIX" na primeira parcela
  E efetua o pagamento
  Então a cobrança é marcada como "PAID"
  E o `chargeService.markPaid()` é chamado pelo webhook do banco

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 15: Repasse ao proprietário (Fábio)
  # ──────────────────────────────────────────────────────────────────────
  Quando Eliane cria repasse para Fábio em "/financeiro" aba "Repasses"
  E define Taxa Admin (10%) + IRRF + outros descontos
  E submete
  Então `transferService.create()` é chamado e o repasse fica em "Pendente"
  Quando Bruno aprova o repasse (com "finance:approve_transfer")
  Então o status passa para "Aprovado"
  Quando Eliane processa o repasse
  Então o status passa para "Processado"
  E Fábio recebe email com comprovante

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 16: Audit trail rastreia toda a jornada
  # ──────────────────────────────────────────────────────────────────────
  Quando Ana (auditor) acessa "/audit-trail"
  Então vejo entries de toda a jornada com timestamps, autores e diffs:
    | acao                      | entityType  |
    | lead_created (Fábio)      | lead        |
    | property_created          | property    |
    | lead_created (Gabriela)   | lead        |
    | lead_assigned (roleta)    | lead        |
    | deal_created              | deal        |
    | deal_status_changed       | deal        |
    | proposal_sent / accepted  | proposal    |
    | document_uploaded         | document    |
    | contract_sent / signed    | contract    |
    | charge_paid               | charge      |
    | transfer_created / approved / processed | transfer |

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — PROPOSTA RECUSADA, DEAL VAI PARA PERDIDO
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-locacao @variacao @perdido
Cenário: Variante — proposta recusada e deal arquivado como perdido
  Dado que a jornada atingiu a etapa 9 (proposta enviada)
  Quando Gabriela recusa a proposta no Portal com motivo "Valor acima do orçamento"
  Então o status da proposta vira "REJECTED"
  E uma contraproposta opcional fica registrada
  Quando Carla negocia mas não chega a acordo
  E arrasta o card para "Perdido" registrando motivo "Preço"
  Então o deal fica em "Perdido"
  E o lead Gabriela volta a estar disponível para outras oportunidades

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — FALHA NA ASSINATURA CLICKSIGN
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-locacao @variacao @clicksign @erro
Cenário: Variante — assinatura expira sem todos os signatários
  Dado que a jornada atingiu a etapa 12 (envelope enviado)
  Quando Fábio NÃO assina em até 7 dias (prazo do envelope)
  Então o status do envelope passa para "EXPIRED"
  E o polling de 15s encerra
  E o contrato volta para status DRAFT para reenvio
  Quando Diego reenvia o convite a Fábio
  Então um novo envelope é criado e a etapa 12 reinicia
