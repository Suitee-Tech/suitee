# Validação — Jornada 03 (Lead → Qualificação → Roleta → Primeiro Contato)

Data da revalidação: 2026-07-17
Versão: 2.0 (estado autoritativo + auditoria histórica)

Documento de auditoria comparando o BDD esperado em
[03-lead-qualificacao-roleta.feature](./03-lead-qualificacao-roleta.feature) com a
implementação real do **frontend** (`LeadRoulette.tsx`, `QualificationFormBuilder.tsx`,
`SLARulesConfig.tsx`) e **backend Go** (`toca-crm/lead_roulette_service.go`, `lead_sla_service.go`).

> **Nota**: gaps já cobertos em auditorias anteriores não são repetidos.

## Revalidação de 17/07/2026 — estado autoritativo

**Estado atual:** ✅ o fluxo principal de atribuição, aceite/rejeição, primeiro contato,
desqualificação e matching está implementado. A jornada deixou de ter bloqueios de
alta severidade, mas os dois relógios de SLA ainda não possuem configuração
independente e parte da medição/escalonamento permanece incompleta.

**Gaps residuais:** **0 🔴**, **5 🟡** (M1, M2, M3, M4, M6) e
**1 🟢** (B2).

| Capacidade revalidada | Evidência atual | Resultado |
|---|---|---|
| Aceitar/rejeitar atribuição | Rotas accept-assignment e reject-assignment validam broker, estado e motivo; testes cobrem sucesso e rejeições | A1/A2 fechados |
| SLA de primeiro contato | Rota first-contact, worker, campos, evento e notificações estão ligados | A3 fechado |
| UX do corretor | AcceptLeadModal recebe lead_assigned, mostra countdown e oferece aceitar/rejeitar | A4/A5 fechados |
| Desqualificação e matching | Modal/rota disqualify e matched-properties exibem motivo, especialidades e score | A6/A7 e M5 fechados |
| Pausa e pipeline | Estado slaPaused, filtros/badges e pipeline de estágios estão presentes | M7/B1 fechados |
| Configuração e métricas SLA | Aceite usa SLATier.TimeLimitMin, primeiro contato usa configuração global; KPI diário permanece hardcoded | M1/M2 residuais |
| Validação e operação | Qualification ainda aceita mapa sem validar QualFields; worker segue com intervalo fixo de um minuto | M4/M6 residuais |

**Evidência executável:** consulta escopada do grafo em
graphify-out/graph.json e testes aprovados em toca-crm/internal/service,
toca-crm/internal/domain/lead e toca-crm/internal/api/v1/handlers.

> As seções seguintes preservam a auditoria inicial de 18/05/2026 para
> rastreabilidade. Seus percentuais e recomendações não representam o estado atual;
> use a seção acima e o resumo consolidado como fonte canônica.

## Resumo executivo histórico (18/05/2026)

| Camada | Status | Notas |
|---|---|---|
| **Roleta core (backend)** | ✅ ~85% | Algoritmos sequencial/load_balance/weighted/priority + filtros + round-robin CAS |
| **QualificationFormBuilder (frontend)** | ✅ ~95% | Excelente: 945 linhas, 9 tipos de campo, campos condicionais |
| **Pools por especialidade** | ✅ ~80% | Backend OK; frontend permite configurar mas não visualiza matching |
| **SLA configuration** | ⚠️ ~60% | SLATier existe mas mistura aceite + primeiro contato em `TimeLimitMin` |
| **Aceitar/Rejeitar lead (endpoints + UI)** | ❌ 0% | **Nenhum endpoint dedicado nem UI** — corretor não consegue aceitar |
| **SLA Primeiro Contato (1h)** | ❌ 0% | Worker só monitora PENDING_ACCEPTANCE, não CONTACTED |
| **Pausa automática de corretor** | ✅ ~80% | `AutoPauseBroker` configurável em `SLATierActions` |
| **Histórico de atribuições** | ✅ ~90% | `RouletteHistory` + endpoint paginado |
| **Desqualificar lead (UI dedicada)** | ❌ 0% | Status LOST existe; sem botão estruturado |
| **WebSocket lead_assigned** | ⚠️ Gap herdado J01 A5 | Event publicado, mas broadcast incompleto |

**Veredito**: Backend de roleta é **um dos mais bem implementados** do produto (4 algoritmos, CAS pattern, filtros com fallback, multi-tenant safe). Mas **a jornada E2E não passa** por falta de 2 endpoints críticos no backend (accept/reject assignment) e 2 UIs críticas no frontend (modal aceitar + countdown SLA). Corretor recebe lead mas não consegue formalmente aceitá-lo.

---

## Gaps por severidade

### 🔴 ALTA — Bloqueia fluxo E2E

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| A1 | **Endpoint `POST /leads/:id/accept-assignment`** ausente | Backend (toca-crm) | 6 | Criar handler que valida: lead em `PENDING_ACCEPTANCE`, SLA não expirou, broker é o atribuído. Muda status para `CONTACTED`. Inicia SLA de primeiro contato. Hoje usa `PATCH /leads/:id` genérico sem validações |
| A2 | **Endpoint `POST /leads/:id/reject-assignment`** ausente | Backend (toca-crm) | 6 (variação) | Devolve lead para roleta, registra em RouletteHistory com `Action="redirected"`, incrementa `RouletteRetries` |
| A3 | **SLA Primeiro Contato (1h) não gerenciado** | Backend (toca-crm/lead_sla_service.go) | 6 | `RunSLAWorker()` ([lead_sla_service.go:79](toca-crm/internal/service/lead_sla_service.go)) só monitora `PENDING_ACCEPTANCE`. Após aceite, sem cronômetro de 1h para primeiro contato. Adicionar monitoring para leads `CONTACTED` |
| A4 | **AcceptLeadModal / botão Aceitar/Rejeitar** não existe no frontend | Frontend | 6 | Corretor recebe `lead_assigned` notification mas não tem UI dedicada para Aceitar. Hoje cai em LeadDetails com PATCH genérico |
| A5 | **SLA Countdown (5min) sem UI visual** | Frontend (LeadRoulette + notificação) | 5 | Mostrar timer regressivo para lead em PENDING_ACCEPTANCE. Cores: verde > amarelo (1min) > vermelho |
| A6 | **Botão "Desqualificar" não existe em LeadDetails** | Frontend (LeadDetails.tsx) | Variação B | Status LOST existe (LEAD_STAGES:84). Adicionar botão dedicado com `lost_reason` |
| A7 | **Visualização do matching de especialidade** ausente no frontend | Frontend (QualificationFormBuilder) | 3 | UI deveria mostrar "tipo_interesse=Locação → Pool Carla" em tempo real. Hoje matching é backend-only, sem debug visual |

### 🟡 MÉDIA

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| M1 | **SLA aceite vs primeiro contato sem campo separado** | Backend (SLATier model) | 5, 6 | Adicionar `acceptance_time_limit_min` + `first_contact_time_limit_min` separados em `SLATier`. Hoje ambos compartilham `TimeLimitMin` |
| M2 | **KPI "Tempo Médio (SLA)" é mock hardcoded** | Frontend (LeadRoulette.tsx:761) | 6 | Substituir `"1m 15s"` hardcoded por cálculo real a partir do histórico (`avg(accepted_at - assigned_at)`) |
| M3 | **Alerta admin para "Leads não atribuídos"** ausente | Frontend | Variação A | Quando SLA expira sem aceite, Bruno deveria receber alert em /roleta. Hoje vai para histórico mas sem notificação |
| M4 | **Qualification submission sem validação contra `QualFields`** | Backend (lead_handler.go) | 7 | `PATCH /leads/:id { qualification }` aceita qualquer campo. Validar contra `cfg.QualFields` (required, type, options) |
| M5 | **Disqualify sem fluxo estruturado** | Backend + Frontend | Variação B | Hoje usa `PATCH /leads/:id { status: 'LOST' }` genérico. Criar endpoint dedicado com `lost_reason` obrigatório + auditoria |
| M6 | **SLA Worker interval hardcoded** (1 min) | Backend ([lead_sla_service.go:33](toca-crm/internal/service/lead_sla_service.go)) | (transversal) | Mover para env var `SLA_WORKER_INTERVAL` configurável |
| M7 | **SLA-pause automático lógica unclear** no frontend | Frontend | Variação C | `slaPaused: boolean` existe em BrokerRow ([LeadRoulette.tsx:57](toka/src/app/pages/LeadRoulette.tsx)). Backend tem `AutoPauseBroker`; falta conectar visualmente |

### 🟢 BAIXA

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| B1 | Pipeline visual em LeadDetails para 9 estágios | Frontend | (transversal) | Verificar profundamente — pode estar funcional, não auditado em detalhe |
| B2 | Histórico não rastreia índice round-robin antes/depois | Backend (RouletteHistory) | 13 | Adicionar `previous_index` e `new_index` para debug de distribuição |

---

## Auditoria detalhada por etapa

### Etapa 1 — Configuração inicial da roleta ✅

- **Frontend**: [LeadRoulette.tsx](toka/src/app/pages/LeadRoulette.tsx) com tabs `aovivo, config, ferramentas, historico, qualificacao`. Permissão `leads:configure_roulette` gateada (linha 182).
- **Backend**: `PUT /leads/roulette` em [lead_handler.go:991-1016](toca-crm/internal/api/v1/handlers/lead_handler.go). Service `UpdateConfig()` em [lead_roulette_service.go:151-328](toca-crm/internal/service/lead_roulette_service.go) com normalization, audit trail, broadcast event.
- **Schema**: `crm.roulette_configs` JSONB metadata ([migration 20260421120000](supabase/migrations/20260421120000_finalize_jsonb_rls.sql)).

### Etapa 1 — QualificationFormBuilder ✅

- **Frontend**: [QualificationFormBuilder.tsx](toka/src/app/components/QualificationFormBuilder.tsx) — **945 linhas, muito bem feito**:
  - 9 tipos de campo (text/textarea/select/multiselect/currency/number/date/phone/email/boolean)
  - Flags `active`, `required`
  - Campos condicionais (`conditionalOn`, `conditionalValue`)
  - Preview mode
  - Derivação automática de especialidades por label/helpText
- **Backend**: Modelo `QualField` em [roulette.go:60-71](toca-crm/internal/domain/lead/roulette.go) com persistência JSONB.

### Etapa 1 — Pools por especialidade ✅⚠️

- **Backend**: `StageBrokerPools map[string][]brokerID` com normalização uppercase (`NEW`, `PENDING_ACCEPTANCE`, etc.). Função `poolForStage()` com fallback para `ActiveBrokers`. Multi-tenant safe.
- **Frontend**: Tab "Pools" em [LeadRoulette.tsx:1450-1620](toka/src/app/pages/LeadRoulette.tsx) com multiselect por stage.
- **Gap (A7)**: Visualização de matching ("este lead → pool X porque especialidade=Y") ausente.

### Etapa 2 — Lead chega via formulário público ⚠️ (Gap herdado J01)

### Etapa 3 — Round-robin distribution ✅

- **Backend**: [`pickBroker()` linha 409-624](toca-crm/internal/service/lead_roulette_service.go) com 4 algoritmos:
  - `sequential` (round-robin com CAS): `SetIndexCAS(tenantID, stage, expected, idx)` — até 10 tentativas
  - `load_balance`: distribui pelo menor `load`
  - `weighted`: pesos configuráveis
  - `priority`: por prioridade do broker
- **Filtros aplicados** (com fallback): specialty (`hasIntersection`), region (`regionMatches`), schedule (`broker.IsAvailableAt`), cap limit (`broker.CapMax`).
- **Métrica**: `metrics.IncRouletteAssignment(tenant, method, status)`.

### Etapa 4 — Status PENDING_ACCEPTANCE ✅

- **Backend**: `AssignByRoulette()` linha 786-792 muda status para PENDING_ACCEPTANCE e seta `ExpiresAt = now + SLA.TimeLimitMin`.
- **Frontend**: Mapeado em [LeadRoulette.tsx:75-85](toka/src/app/pages/LeadRoulette.tsx) — `PENDING_ACCEPTANCE = "Em Atendimento"`.

### Etapa 4-5 — Corretor recebe notificação + SLA aceite ⚠️

- **WebSocket**: `useWsSubscription("lead_assigned", handleLeadAssigned)` ([LeadRoulette.tsx:665](toka/src/app/pages/LeadRoulette.tsx)).
- **Backend evento**: `LeadAssignedEvent` publicado (gap J01 A5 — broadcast WS incompleto).
- **Gap (A5)**: Frontend não mostra countdown SLA visual para o corretor.

### Etapa 6 — Aceitar lead ❌

- **Gap (A1, A4) CRÍTICO**: Sem endpoint dedicado nem UI. Fluxo E2E **não passa**.

### Etapa 6 — SLA Primeiro Contato (1h) ❌

- **Backend**: [lead_sla_service.go:79](toca-crm/internal/service/lead_sla_service.go) `RunSLAWorker()` filtra apenas `PENDING_ACCEPTANCE`. Sem monitoring para `CONTACTED`.
- **Gap (A3, M1) CRÍTICO**: Após aceite, não há cronômetro de 1h. Spec esperava escalação se SLA estoura.

### Etapa 7 — Cruzamento com portfólio ⚠️ (Gap herdado J02 A1)

### Etapa 8 — Agendamento de visita ✅ (Funciona via /agenda — já auditado)

### Etapa 9 — Lead avança para VISIT_SCHEDULED ✅

- Funciona via `PATCH /leads/:id { status: 'VISIT_SCHEDULED' }`.

### Etapa 10 — Histórico ✅

- **Backend**: `GET /leads/roulette/history` paginado com filtros (action, target_id, from, to).
- **Frontend**: Tab "Histórico" em [LeadRoulette.tsx:1737-1799](toka/src/app/pages/LeadRoulette.tsx) com tabela 5-cols + status visual.

### Variação A — SLA expira ✅⚠️

- **Backend**: `RunSLAWorker()` redireciona automaticamente.
- **Frontend**: Histórico mostra `status='redirecionado'`.
- **Gap (M3)**: Sem alerta para admin.

### Variação B — Lead desqualificado ⚠️

- **Gap (A6, M5)**: Sem botão "Desqualificar" dedicado nem fluxo estruturado.

### Variação C — Corretor pausado por SLA ✅

- **Backend**: [lead_sla_service.go:98-128](toca-crm/internal/service/lead_sla_service.go) implementa `AutoPauseBroker` com cooldown configurável.
- **Frontend**: `BrokerRow.slaPaused` boolean + UI mostra "Pausado (SLA)".
- **Gap (M7)**: Lógica de trigger automático no frontend unclear.

---

## Pontos positivos

### Backend toca-crm

- ✅ Algoritmos completos (sequential com CAS, load_balance, weighted, priority)
- ✅ 4 filtros encadeados com fallback (specialty + region + schedule + cap)
- ✅ Multi-tenant safe via RLS
- ✅ `RouletteAuditEntry` para auditoria de mudanças de config
- ✅ `RouletteHistory` paginado
- ✅ `AssignUnassignedLeads` batch (200 por lote, max 1000)
- ✅ `GetRouletteUnassignedStatus` para dashboard
- ✅ `AutoPauseBroker` com cooldown configurável
- ✅ Métricas Prometheus (`IncRouletteAssignment`)
- ✅ Normalization uppercase de stage keys (evita "NEW" vs "new")

### Frontend

- ✅ `QualificationFormBuilder` excelente (9 tipos + condicionais + preview)
- ✅ Tabs estruturadas (Monitor Ao Vivo, Corretores & Fila, Config, Qualificação, Histórico, Ferramentas)
- ✅ Histórico com fetch real e filtros
- ✅ WebSocket `lead_assigned` integrado
- ✅ `SLARulesConfig` com escalação multi-tier
- ✅ Cálculo automático de "Redirecionados Hoje" a partir do histórico
- ✅ Permissão `leads:configure_roulette` gateada

---

## Comparação cross-jornada

| Aspecto | J01 | J02 | J04 | J05 | J06 | J07 | **J03** |
|---|---|---|---|---|---|---|---|
| Frontend ~ % | 70% | 70% | 40% | 80% | 75% | 96% | **75%** |
| Backend ~ % | 67% | 60% | 75% | 60% | 80% | 80% | **80%** |
| Bugs frontend | 0 | 0 | 0 | 2 | 0 | 0 | **0** |
| Maturidade da camada | média | média | backend > front | média | bom | excelente | **backend > front** |

J03 segue padrão da J04: **backend maduro, frontend incompleto para fluxo crítico** (aceitar/rejeitar lead).

---

## Plano de correção sugerido

### Sprint 1 — Aceitar/Rejeitar lead E2E (2 semanas)

1. **A1 + A2**: Endpoints `POST /leads/:id/accept-assignment` + `reject-assignment` com validações de SLA, broker_id, status. Auditoria em RouletteHistory.
2. **A4**: `AcceptLeadModal` no frontend com botões Aceitar/Rejeitar. Aparece para lead em PENDING_ACCEPTANCE atribuído ao broker logado.
3. **A5**: Countdown SLA visual no modal + notificação.

### Sprint 2 — SLA Primeiro Contato (1 semana)

4. **A3**: Estender `RunSLAWorker` para monitorar `CONTACTED` com SLA de 1h.
5. **M1**: Adicionar `acceptance_time_limit_min` + `first_contact_time_limit_min` em `SLATier`.
6. **M6**: Mover `SLAWorkerInterval` para env var.

### Sprint 3 — Desqualificar + KPIs (1 semana)

7. **A6**: Botão "Desqualificar" em LeadDetails com `lost_reason` obrigatório.
8. **M5**: Endpoint dedicado `POST /leads/:id/disqualify` com validação + auditoria.
9. **M2**: Calcular "Tempo Médio (SLA)" a partir do histórico real.
10. **M3**: Alerta admin quando SLA expira sem aceite.

### Sprint 4 — UX e debug (1 semana)

11. **A7**: Visualizar matching de especialidade na tab Config ("Lead X → Pool Y").
12. **M4**: Validar qualification submission contra `QualFields`.
13. **M7**: Conectar `AutoPauseBroker` visualmente.
14. **B1**: Auditoria de pipeline visual em LeadDetails.
15. **B2**: Adicionar `previous_index`/`new_index` em RouletteHistory.

---

## Próximos passos sugeridos

1. **Priorizar Sprint 1** — sem endpoints + UI de aceitar, jornada E2E **não passa**.
2. **Continuar auditoria** das 3 jornadas restantes:
   - Jornada 08 (Portal proprietário) — repasses + IRPF.
   - Jornada 09 (Multi-tenant) — isolamento por `tenant_id`.
   - Jornada 10 (Auditoria + LGPD) — cobertura audit trail.

---

## Anexos

- BDD: [03-lead-qualificacao-roleta.feature](./03-lead-qualificacao-roleta.feature)
- Auditorias anteriores: [VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md), [VALIDATION-02](./VALIDATION-02-compra-venda.md), [VALIDATION-04](./VALIDATION-04-vistoria-encerramento.md), [VALIDATION-05](./VALIDATION-05-inadimplencia.md), [VALIDATION-06](./VALIDATION-06-cross-canal.md), [VALIDATION-07](./VALIDATION-07-portal-cliente.md)
- Roleta service: [toca-crm/internal/service/lead_roulette_service.go](../../toca-crm/internal/service/lead_roulette_service.go)
- SLA service: [toca-crm/internal/service/lead_sla_service.go](../../toca-crm/internal/service/lead_sla_service.go)
- Roleta domain: [toca-crm/internal/domain/lead/roulette.go](../../toca-crm/internal/domain/lead/roulette.go)
- Frontend LeadRoulette: [toka/src/app/pages/LeadRoulette.tsx](../../toka/src/app/pages/LeadRoulette.tsx)
- QualificationFormBuilder: [toka/src/app/components/QualificationFormBuilder.tsx](../../toka/src/app/components/QualificationFormBuilder.tsx)
- SLARulesConfig: [toka/src/app/components/SLARulesConfig.tsx](../../toka/src/app/components/SLARulesConfig.tsx)
