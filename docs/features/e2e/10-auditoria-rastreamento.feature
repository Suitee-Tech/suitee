# lang: pt-BR

Funcionalidade: Jornada E2E — Auditoria de ponta a ponta
Como auditor, gestor ou admin
Quero rastrear todas as ações relevantes na plataforma
Para investigar incidentes, compliance LGPD e análise de comportamento

Contexto: Personagens e setup
Dado que "Imobiliária Lar Bom" está ativa com várias jornadas em curso
E "Ana (admin)" e "Norberto (auditor read-only)" têm permissão "system:view_audit_trail"
E todas as ações de usuários e sistema geram entries no audit log

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO PRINCIPAL — INVESTIGAÇÃO DE INCIDENTE COMPLETA
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-auditoria @audit-trail @auditor @admin @gestor
Cenário: Auditor investiga "por que esse lead foi atribuído errado?"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 1: Reclamação chega via Bruno (gestor)
  # ──────────────────────────────────────────────────────────────────────
  Dado que Bruno recebe reclamação: "Carla recebeu um lead que deveria ir para Cláudio"
  Quando Bruno comunica Norberto para auditar
  Então Norberto acessa "/audit-trail"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 2: Filtrar por entidade "lead" e período
  # ──────────────────────────────────────────────────────────────────────
  Quando Norberto filtra:
    | filtro    | valor                |
    | Entidade  | lead (Lead)          |
    | Ação      | Todos                |
    | Período   | últimas 24h          |
  Então `KPI "Total"` atualiza para os filtros
  E vejo as entries de leads do período

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 3: Localizar o lead específico
  # ──────────────────────────────────────────────────────────────────────
  Quando busca por "Igor" no campo "Buscar por usuario, ID, campo ou valor..."
  Então a tabela filtra para entries do lead "Igor"
  E vejo cronologicamente:
    | timestamp     | ação                       | autor      |
    | 14:23         | lead_created (via site)    | sistema    |
    | 14:23         | lead_assigned              | sistema    |
    | 14:25         | lead_accepted              | Carla      |

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 4: Expandir entry "lead_assigned"
  # ──────────────────────────────────────────────────────────────────────
  Quando Norberto clica no chevron para expandir a entry "lead_assigned"
  Então vejo o detalhe com:
    | campo          | conteudo                          |
    | timestamp      | 14:23:45                          |
    | autor          | sistema (roleta)                  |
    | entidade       | lead                              |
    | entity_id      | (id do lead)                      |
    | diff           | broker_id: null → carla_uuid      |
    | metadados      | regra aplicada, pool, especialidade|

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 5: Cross-check com configuração da roleta
  # ──────────────────────────────────────────────────────────────────────
  Quando Norberto filtra por entidade="roulette_config" no mesmo período
  Então vejo entry "config_updated" feita por Bruno às 10:00
  Quando expande
  Então o diff mostra que Bruno adicionou Carla ao pool de "Compra/Venda"
  E NÃO ao pool de "Locação"
  E Norberto identifica que a regra de roteamento estava errada (Carla é Locação)

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 6: Documentar achado em chamado interno
  # ──────────────────────────────────────────────────────────────────────
  Quando Norberto compartilha com Bruno via "/mensagens" canal team
  E aponta a linha do audit trail
  Então Bruno corrige a configuração da roleta
  E essa correção também é registrada na audit trail

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 7: Exportar evidência para relatório
  # ──────────────────────────────────────────────────────────────────────
  Quando Norberto clica em "Exportar CSV" filtrando o lead específico
  Então o arquivo é gerado com BOM `﻿` + separador `;`
  E o filename é `audit-trail-global-{data}.csv`
  Quando Norberto clica em "Exportar PDF"
  Então um popup de impressão abre
  E o cabeçalho é "Historico de Alteracoes Completo"
  E o rodapé é "Documento gerado automaticamente pelo suitee - Audit Trail Global"
  E Norberto pode salvar como evidência

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO — COMPLIANCE LGPD (BAIXAR DADOS DE UM USUÁRIO)
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-auditoria @lgpd @admin @auditor
Cenário: Solicitação LGPD — baixar todas as ações de um titular de dados

  Dado que Gabriela solicita pelo Portal um relatório LGPD de seus dados
  E Ana (admin) recebe a solicitação via chamado

  # Etapa 1: Filtrar audit trail pelo entity_id de Gabriela
  Quando Ana acessa "/audit-trail" e filtra por autor = "gabriela@example.com"
  E adiciona filtro de período = "todos os registros"
  Então vejo todas as ações realizadas POR Gabriela

  # Etapa 2: Filtrar entries onde ela é alvo
  Quando Ana refaz a busca por entity_id correspondente a Gabriela
  Então vejo todas as entries onde Gabriela é objeto (lead, deal, contract, etc.)

  # Etapa 3: Dados sensíveis ficam mascarados
  Dado que algumas entries contêm CPF e dados bancários
  Então o campo aparece mascarado (ex.: "***.***.***-XX")
  E o relatório atende às regras LGPD de minimização de dados

  # Etapa 4: Exportar relatório LGPD
  Quando Ana exporta o CSV
  Então o arquivo respeita o mascaramento
  E pode ser enviado a Gabriela em até 15 dias úteis

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO — INVESTIGAR ALTERAÇÃO EM PERMISSÕES (RBAC)
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-auditoria @permissoes @admin
Cenário: Investigar quem alterou a matriz de permissões

  Dado que Bruno reclama "Por que perdi acesso ao Audit Trail?"

  # Etapa 1: Filtrar por entidade "permission" ou "setting"
  Quando Norberto filtra entidade = "setting" e ação = "edicao"
  Então vejo entries de alterações em settings

  # Etapa 2: Localizar mudança específica
  Quando filtra por campo "matrix.gestor.system:view_audit_trail"
  Então vejo entry "permission_updated" por Ana às 09:15
  Quando expande
  Então o diff mostra:
    | campo     | de    | para   |
    | gestor    | true  | false  |

  # Etapa 3: Restaurar e documentar
  Quando Ana percebe o erro e clica em "Restaurar Padrões"
  Então a matriz volta ao default em catalog.ts
  E uma nova entry "permission_restored" é registrada
  E Bruno recupera o acesso ao Audit Trail

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO — RASTREAR JORNADA COMPLETA DE UM CONTRATO
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-auditoria @contratos @rastreabilidade
Cenário: Auditor rastreia a vida completa de um contrato

  Dado que existe o contrato {id} de locação entre Fábio e Gabriela
  Quando Norberto filtra entidade = "contract" e entity_id = {id}
  Então vejo timeline completa:
    | acao                              | autor   |
    | contract_created (DRAFT)          | Diego   |
    | signers_added                     | Diego   |
    | contract_sent_for_signature       | Diego   |
    | signer_signed (Gabriela)          | Gabriela|
    | signer_signed (Fábio)             | Fábio   |
    | signer_signed (Carla testemunha)  | Carla   |
    | contract_status_changed (SIGNED)  | sistema |
    | contract_status_changed (ACTIVE)  | sistema |
    | contract_readjusted               | Eliane  |
    | contract_terminated               | Diego   |

  # Cross-reference com Clicksign
  E cada signature_signed tem `external_id` correspondendo ao Clicksign envelope
  E o PDF assinado tem hash registrado para integridade

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — EXPORTAÇÃO ASSÍNCRONA PARA PERÍODO LONGO
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-auditoria @variacao @export-async
Cenário: Variante — auditor exporta período de 1 ano via fila assíncrona
  Dado que Norberto seleciona período "Últimos 12 meses"
  E o volume excede o limite síncrono
  Quando clica em "Exportar PDF"
  Então a UI mostra "Processando em segundo plano..."
  E Norberto recebe notificação in-app quando o arquivo está pronto
  E pode baixar via link no centro de notificações

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — TENANT ISOLATION NO AUDIT TRAIL
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-auditoria @variacao @isolamento
Cenário: Variante — auditor em empresa A NÃO vê entries de empresa B
  Dado que Norberto é auditor em "Lar Bom" (tenant A)
  Quando acessa "/audit-trail"
  Então o backend filtra automaticamente por `tenant_id = A`
  E NÃO vejo entries de "Imóveis Premium" (B)
  E nem mesmo entries de usuários que também atuam em B

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — AUDITORIA DE LOGIN E SESSÕES
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-auditoria @variacao @seguranca
Cenário: Variante — investigar tentativas de login suspeitas
  Quando Norberto filtra entidade = "auth" e ação = "login_failed"
  Então vejo tentativas com IP, user-agent e timestamp
  Quando observa 5 falhas seguidas para "alguem@example.com" em 1 minuto
  Então pode acionar bloqueio temporário via "/configuracoes" > "Segurança"
  E a conta é protegida contra brute force
