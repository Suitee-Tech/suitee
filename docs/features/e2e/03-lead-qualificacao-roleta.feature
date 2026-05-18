# lang: pt-BR

Funcionalidade: Jornada E2E — Lead → Qualificação → Roleta → Primeiro Contato
Como imobiliária com operação de leads de alto volume
Quero qualificar leads que chegam, distribuí-los via roleta e acompanhar o SLA
Para validar o pipeline de aquisição de ponta-a-ponta

Contexto: Personagens
Dado que "Imobiliária Lar Bom" está ativa
E "Bruno (gestor)" configurou a roleta
E "Carla (corretora especialista em Locação)" e "Cláudio (corretor especialista em Vendas)" estão no pool
E "Igor" é um lead recém-chegado pelo site

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO PRINCIPAL — LEAD QUALIFICADO E DISTRIBUÍDO POR ESPECIALIDADE
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-roleta @leads @roleta @agenda @esteira
@admin @gestor @corretor @operacoes
Cenário: Lead novo qualificado pela roleta + primeiro contato dentro do SLA

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 1: Configuração inicial da roleta (Bruno)
  # ──────────────────────────────────────────────────────────────────────
  Dado que Bruno acessa "/roleta" e tem permissão "leads:configure_roulette"
  Quando configura o `QualificationFormBuilder` com campos:
    | campo            | tipo        | active |
    | tipo_interesse   | select      | true   |
    | regiao_preferida | select      | true   |
    | orcamento        | number      | true   |
  E define `specialtyFieldIds = ["tipo_interesse"]` e `regionFieldId = "regiao_preferida"`
  E configura pools por especialidade:
    | corretor | especialidade |
    | Carla    | Locação       |
    | Cláudio  | Compra/Venda  |
  E aciona "Ativar Distribuição"
  Então a roleta fica em status "Ativa"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 2: Lead chega via formulário público
  # ──────────────────────────────────────────────────────────────────────
  Quando Igor preenche o formulário no site com tipo = "Locação", região = "Vila Olímpia", orçamento = R$ 4.000
  Então um lead é criado com `role = "tenant"` em status "NEW"
  E entra automaticamente na fila de qualificação

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 3: Sistema casa especialidade e região com pool
  # ──────────────────────────────────────────────────────────────────────
  Quando a regra de roteamento avalia "tipo_interesse=Locação"
  Então apenas o pool de Locação (Carla) é considerado
  E a distribuição round-robin atribui Igor a Carla

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 4: Carla recebe notificação push + in-app
  # ──────────────────────────────────────────────────────────────────────
  Dado que Carla está online e tem permissão "leads:receive_roulette"
  Então o WebSocket emite `lead_assigned` no feed de "/roleta"
  E Carla recebe notificação push "Novo lead atribuído"
  E `usePortalNotification` adiciona entry "Novo Lead" no badge global
  E o lead aparece como "PENDING_ACCEPTANCE" para Carla

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 5: SLA de aceite começa (5 minutos padrão)
  # ──────────────────────────────────────────────────────────────────────
  Dado que o SLA de aceite é 5 minutos
  Então o cronômetro começa contagem regressiva
  E o badge do lead fica amarelo até aceitar

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 6: Carla aceita o lead
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla aceita o lead em até 3 minutos
  Então o status passa para "CONTACTED"
  E o SLA de primeiro contato (1h) inicia
  E o `load` de Carla incrementa em "/roleta" KPIs

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 7: Primeiro contato e qualificação
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla abre "/leads/{id}" e registra ligação na aba "Atividades"
  E preenche o `QualificationForm` com:
    | campo            | valor       |
    | tipo_interesse   | Locação     |
    | regiao_preferida | Vila Olímpia |
    | orcamento        | R$ 4.000    |
    | mudanca_em       | < 60 dias   |
  Quando avança o estágio do lead para "QUALIFIED"
  Então a timeline mostra entry "Status atualizado Contatado → Qualificado"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 8: Cruzamento com portfólio
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla acessa a sidebar "Imóveis sugeridos" do lead
  Então o sistema sugere imóveis com match-score alto
  E Carla vincula 3 imóveis candidatos

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 9: Agendamento de visita
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla acessa "/agenda" e cria evento tipo "Visita"
  E vincula leadId = Igor + propertyId = (top match) + agentId = Carla
  Então o evento é criado e Igor recebe convite

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 10: Lead avança para "VISIT_SCHEDULED"
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla muda o estágio do lead para "Visita Agendada"
  Então o pipeline visual reflete a nova posição
  E a métrica "Tempo Médio (SLA)" em "/roleta" é atualizada

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — CORRETOR NÃO ACEITA NO SLA, LEAD REDIRECIONADO
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-roleta @variacao @sla @redirecionamento
Cenário: Variante — Carla não aceita em 5min e lead é redirecionado
  Dado que a roleta atribuiu Igor a Carla
  Quando o SLA de aceite expira sem ação
  Então o lead retorna automaticamente à roleta
  E o histórico registra entry "redirecionado" (status-critical)
  E o KPI "Redirecionados (Hoje)" em "/roleta" incrementa
  Quando o próximo corretor disponível (Cláudio fora do pool de Locação) é considerado
  E não há matches → o lead volta para fila aguardando manual
  Então Bruno é notificado via alert "1 lead não atribuído"

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — LEAD DESQUALIFICADO NO FORMULÁRIO
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-roleta @variacao @desqualificado
Cenário: Variante — lead desqualificado durante qualificação
  Dado que Carla aceitou o lead e está qualificando
  Quando o orçamento informado (R$ 1.000) está abaixo do mínimo aceito (R$ 2.500)
  Então Carla seleciona "Desqualificar" com motivo "Orçamento insuficiente"
  E o lead muda para status "LOST"
  E o evento aparece no histórico de "/roleta" aba "Histórico de Envios"
  E o `load` de Carla decrementa

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — CORRETOR PAUSADO POR SLA
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-roleta @variacao @pool-pause @admin @gestor
Cenário: Variante — corretor com SLA estourado é pausado automaticamente
  Dado que Carla está com 3 leads sem primeiro contato após 24h
  E a regra "SLA pause" está ativa
  Quando o sistema detecta SLA estourado
  Então `leadService.updateRouletteConfig()` pausa Carla no pool
  E o status em "/roleta" muda para "Pausado (SLA)"
  E novos leads passam direto para o próximo corretor disponível
