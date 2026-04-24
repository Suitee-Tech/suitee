# Roleta de Leads — Implementação Efetiva, Previsível e Auditável

## Contexto

A tela `Roleta de Leads` em [LeadRoulette.tsx](toka/src/app/pages/LeadRoulette.tsx) expõe 5 abas ricas (Monitor ao Vivo, Corretores & Fila, Regras e SLA, Qualificação, Histórico) com toda a UX de configuração já desenhada no design system. O backend (`toca-crm`) persiste a config, faz round-robin por etapa (`StageLastIndex` + `SetIndexCAS`), publica `lead.assigned`, grava histórico de distribuição, expõe simulador e atribui via evento `lead.created`.

**O que está quebrado hoje** (confirmado lendo o código):

1. `RespectSpecialty` é NO-OP ([lead_roulette_service.go:220-223](toca-crm/internal/service/lead_roulette_service.go:220) tem a lógica comentada).
2. `RespectRegion` não tem nenhum código em `eligible()`.
3. `RespectSchedule` está com o `return false` comentado ([linha 229](toca-crm/internal/service/lead_roulette_service.go:229)).
4. Match do `SLATier.AppliesTo` ignora as tags — pega o primeiro tier ([linhas 402-413](toca-crm/internal/service/lead_roulette_service.go:402)).
5. Escalação só dispara o `step[0]` ([lead_sla_service.go:99-106](toca-crm/internal/service/lead_sla_service.go:99)).
6. `Actions.AutoPauseBroker` é stub ([lead_sla_service.go:71-73](toca-crm/internal/service/lead_sla_service.go:71)).
7. `toca-comm` não consome `lead.assigned` nem `lead.escalated` — o `Channels[]` publicado nunca vira notificação.
8. `UpdateConfig` não registra diff — não há rastro de quem/quando mudou.
9. `SLARulesConfig.handleReset()` marca dirty e pode salvar valores default por engano.
10. Corretores no frontend não têm como editar `Specialties`, `Regions`, `Weight`, `IsPriority`, `MaxActiveLeads`, `Paused`, `BusinessHours` — fields que já existem no backend mas nunca chegam a ser setados.

**Objetivo**: deixar a feature funcional ponta-a-ponta (UI → API → regras → seleção → atribuição → notificação → auditoria), respeitando RBAC (`leads:configure_roulette` para write, `leads:view_roulette` para read, `system:view_audit_trail` para auditoria) e mantendo consistência com design system (shadcn + Tailwind tokens `bg-card`, `border-border`, `primary-*`) e stack existente (React Query, Sonner, Gin, EventBus, Postgres JSONB).

**Decisões** (validadas com o usuário):
- Entrega completa em uma PR.
- Canais externos (WhatsApp/SMS/E-mail) ficam **stubs** com interface `ExternalChannelDispatcher` — in-app + WebSocket funcionam de verdade.
- `BusinessHours` por corretor = grid simples **1 janela por dia da semana**.
- Auditoria reusa a permissão existente `system:view_audit_trail`.

---

## 1. Modelo de dados

### 1.1 `Lead` — sem schema change, só helper puro

[toca-crm/internal/domain/lead/lead_tags.go](toca-crm/internal/domain/lead/lead_tags.go) **(novo)**:
```go
// DeriveTags retorna a lista determinística de tags derivadas de Source,
// Role e PropertyInterest (Type + PreferredLocation + faixa de preço).
// Uppercase, deduplicada, ordem estável (Source → Role → Property → Price → Location).
func (l *Lead) DeriveTags() []string
```

Buckets de preço: `<300k=LOW_PRICE`, `300k–800k=MID_PRICE`, `800k–2M=HIGH_PRICE`, `>2M=PREMIUM_PRICE`. Tokens de `PreferredLocation` quebram por `,`/`-`/`/` e são uppercased (ex.: `"Alphaville - Barueri"` → `["ALPHAVILLE","BARUERI"]`).

### 1.2 `Broker` — dois campos opcionais (JSONB serializado)

[toca-crm/internal/domain/broker/broker.go](toca-crm/internal/domain/broker/broker.go):
```go
Paused        bool            `bson:"paused,omitempty"         json:"paused,omitempty"`
BusinessHours *BusinessHours  `bson:"business_hours,omitempty" json:"businessHours,omitempty"`
```

[toca-crm/internal/domain/broker/business_hours.go](toca-crm/internal/domain/broker/business_hours.go) **(novo)**:
```go
type BusinessHours struct {
    Timezone string                      `json:"timezone,omitempty"` // e.g. "America/Sao_Paulo"
    Windows  map[string]TimeWindow       `json:"windows,omitempty"`  // key: "0".."6" (Sunday..Saturday)
}
type TimeWindow struct {
    Start string `json:"start"` // "09:00"
    End   string `json:"end"`   // "18:00"
}
func (bh *BusinessHours) IsOpenAt(t time.Time) bool
```

Repo ([repository.go](toca-crm/internal/domain/broker/repository.go) + [broker_postgres.go](toca-crm/internal/repository/broker_postgres.go)):
```go
SetPaused(ctx, brokerID, tenantID string, paused bool) (bool, error)
```
Sem migração: campos entram na mesma coluna JSONB `metadata` que o repo já usa.

### 1.3 `RouletteConfig` — extensões, tudo em JSONB existente

[toca-crm/internal/domain/lead/roulette.go](toca-crm/internal/domain/lead/roulette.go):
```go
GlobalBusinessHours *broker.BusinessHours `bson:"global_business_hours,omitempty" json:"globalBusinessHours,omitempty"`
SimulationSeed      int64                 `bson:"simulation_seed,omitempty"       json:"simulationSeed,omitempty"`
UpdatedBy           string                `bson:"updated_by,omitempty"            json:"updatedBy,omitempty"`
```
Também normalizar todos os campos para terem `json:"..."` explícito (hoje vários têm só `bson`). Espelhar em `UpdateRouletteConfigDTO`.

### 1.4 Nova tabela de auditoria

[supabase/migrations/20260424120000_create_crm_roulette_audit.sql](supabase/migrations/20260424120000_create_crm_roulette_audit.sql) **(novo)**:
```sql
CREATE TABLE IF NOT EXISTS crm.roulette_audit (
  id          UUID PRIMARY KEY,
  tenant_id   UUID NOT NULL,
  actor_id    TEXT NOT NULL,
  actor_email TEXT,
  action      TEXT NOT NULL,  -- 'config.update' | 'lead.assigned' | 'lead.escalated' | 'broker.paused'
  target_id   TEXT,
  diff        JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_crm_roulette_audit_tenant_created_at ON crm.roulette_audit (tenant_id, created_at DESC);
-- RLS: tenant_isolation_select / tenant_isolation_modify copiando de crm.roulette_history
```

Domain: [toca-crm/internal/domain/lead/roulette_audit.go](toca-crm/internal/domain/lead/roulette_audit.go) **(novo)** com `RouletteAuditEntry` + `RouletteAuditRepository` interface.

Repo: [toca-crm/internal/repository/roulette_audit_postgres.go](toca-crm/internal/repository/roulette_audit_postgres.go) **(novo)**.

---

## 2. Regras de distribuição — `lead_roulette_service.go`

### 2.1 Reescrever `eligible()`
Substituir bloco [linhas 208-239](toca-crm/internal/service/lead_roulette_service.go:208) por:
- Recusa quando `!b.Active || b.Paused`.
- `AutoCapLimit`: mantém o check existente.
- `RespectSpecialty`: `hasIntersection(b.Specialties, l.DeriveTags())`.
- `RespectRegion`: `regionMatches(b.Regions, l.PropertyInterest.PreferredLocation)` (case-insensitive, token match).
- `RespectSchedule`: usa `b.BusinessHours` ou fallback `cfg.GlobalBusinessHours`; se nenhum, passa.

Helpers em [lead_roulette_helpers.go](toca-crm/internal/service/lead_roulette_helpers.go) **(novo)**: `hasIntersection`, `regionMatches`, `countIntersect`.

### 2.2 `matchSLATier(lead, tiers) *SLATier`
Substitui o loop naïf [linhas 402-413](toca-crm/internal/service/lead_roulette_service.go:402): score = interseção de `tier.AppliesTo` com `lead.DeriveTags()`; tier com `AppliesTo` vazio vira fallback quando nada casa.

### 2.3 Simulação determinística
Novo `pickBrokerWithRng(ctx, tenantID, cfg, l, exclude, rng *rand.Rand)`. O público `pickBroker` chama com `nil`. Handler/DTO de `POST /roulette/simulate` aceita `seed int64`; quando `>0`, `SimulateRoulette` cria `rand.New(rand.NewSource(seed))` e passa adiante. Sem seed usa `cfg.SimulationSeed`; sem isso, random.

### 2.4 Auditoria em `UpdateConfig()`
Assinatura passa a: `UpdateConfig(ctx, tenantID, req, actor)`. Handler injeta `actor` via `auth.GetClaims(c)`.
1. Copiar `before`.
2. Aplicar patches.
3. Calcular set de campos mudados + valores (before/after) em um `map[string]any`.
4. `auditRepo.Create(…, Action: "config.update", Diff: json, ActorID/Email)`.
5. Setar `cfg.UpdatedBy`.

### 2.5 Auditar cada atribuição
Após sucesso em `AssignByRoulette` ([linha 381](toca-crm/internal/service/lead_roulette_service.go:381)), gravar entry `Action: "lead.assigned"` com `{broker_id, stage, method, tags}`.

---

## 3. SLA e escalação — `lead_sla_service.go`

### 3.1 Passo-a-passo
Substituir `triggerEscalation` ([linhas 94-107](toca-crm/internal/service/lead_sla_service.go:94)):
```go
step := cfg.Escalation[l.EscalationLevel % len(cfg.Escalation)]
l.EscalationLevel++
_ = s.leadRepo.Update(ctx, l)
// publica LeadEscalatedEvent com Level + StepLabel + Action
// audita Action: "lead.escalated"
```
Estender `LeadEscalatedEvent` com `Level int` e `StepLabel string`.

### 3.2 `AutoPauseBroker`
No bloco [linhas 71-73](toca-crm/internal/service/lead_sla_service.go:71): chamar `brokerRepo.SetPaused(..., true)` quando `tier.Actions.AutoPauseBroker && l.AssignedBrokerID != ""`. Auditar `Action: "broker.paused"` com motivo `sla_violation`. Adicionar `brokerRepo broker.Repository` e `auditRepo lead.RouletteAuditRepository` em `LeadSLAService`.

---

## 4. Notificações — `toca-comm/internal/service/event_consumer.go`

### 4.1 Subscribe `lead.assigned`
Cria in-app via `inAppService.Create(... InAppTypeSystem, PriorityImportant, "Novo Lead Atribuído", ...)` e faz `msgService.Hub().BroadcastEvent(tenantID, [brokerID], "lead_assigned", p)`. Para cada canal em `p.Channels`, delega a `externalDispatcher.DispatchWhatsApp/SMS/Email` (stub log por enquanto).

### 4.2 Subscribe `lead.escalated`
Switch por `Action`:
- `notify_manager`: `resolveRecipients(tenantID, "gestor")` → in-app + WS para cada um.
- `redirect_team`: noop (CRM já re-enfileira via `LeadCreatedEvent`).
- `notify_whatsapp`: stub via `externalDispatcher.DispatchWhatsApp`.
- `auto_assign_supervisor`: publica `lead.supervisor_required` (handler de supervisor fica fora desta PR, mas o ponto de extensão existe).

Helper `resolveRecipients(ctx, tenantID, functionalRole) []string` usa o core client existente (`pkg/clients`), seguindo o mesmo padrão de [auth_event_handler.go](toca-comm/internal/service/auth_event_handler.go).

### 4.3 Dispatcher plugável
[toca-comm/internal/service/external_channel_dispatcher.go](toca-comm/internal/service/external_channel_dispatcher.go) **(novo)**:
```go
type ExternalChannelDispatcher interface {
    DispatchWhatsApp(ctx, tenantID, userID, subject, body) error
    DispatchSMS(ctx, tenantID, userID, body) error
    DispatchEmail(ctx, tenantID, userID, subject, bodyHTML) error
}
type NoopExternalDispatcher struct{} // log + return nil
```
Injetar no `EventConsumer` (em [routes.go](toca-comm/internal/api/v1/routes/routes.go) se existir, ou onde o consumer é instanciado).

---

## 5. API & permissões

### 5.1 Novo endpoint
`GET /leads/roulette/audit?limit=&offset=&action=` → paginação, ordem `created_at DESC`.

Handler: [toca-crm/internal/api/v1/handlers/roulette_audit_handler.go](toca-crm/internal/api/v1/handlers/roulette_audit_handler.go) **(novo)**.

### 5.2 Permissões
[pkg/auth/permission_catalog.go](pkg/auth/permission_catalog.go) — adicionar:
```go
{ID: "leads:view_roulette", Label: "Visualizar Roleta (somente leitura)", Module: "Leads",
 DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "operacoes": true, "auditor": true}},
```

[pkg/auth/middleware.go](pkg/auth/middleware.go) — novo helper:
```go
func RequireAnyPermission(pp PermissionProvider, perms ...string) gin.HandlerFunc
```

[toca-crm/internal/api/v1/routes/routes.go](toca-crm/internal/api/v1/routes/routes.go) — atualizar:
- GETs `/roulette`, `/roulette/unassigned`, `/roulette/history`: `RequireAnyPermission("leads:view_roulette","leads:configure_roulette")`.
- `PUT /roulette` e `POST /roulette/simulate`: continuam em `leads:configure_roulette`.
- `GET /roulette/audit`: `RequirePermission("system:view_audit_trail")`.

Injetar `auditRepo := repository.NewRouletteAuditPostgresRepository(pgDB)` em `NewLeadRouletteService(...)` e `NewLeadSLAService(...)`.

Espelhar permissão no frontend: [toka/src/lib/permissions/catalog.ts](toka/src/lib/permissions/catalog.ts).

---

## 6. Frontend — fonte única de verdade

### 6.1 Hooks React Query
[toka/src/app/hooks/useRouletteConfig.ts](toka/src/app/hooks/useRouletteConfig.ts) **(novo)**:
```ts
useRouletteConfig()           // GET com staleTime 60s
useUpdateRouletteConfig()     // mutation → invalida config + history + audit, toast.success
useRouletteAudit(params)      // GET auditoria paginada
useRouletteHistory(params)    // GET histórico (se não existir já)
```

[toka/src/app/services/lead.service.ts](toka/src/app/services/lead.service.ts):
- Adicionar `getRouletteAudit(params)` e tipo `RouletteAuditEntry`.
- Adicionar `updatedBy`, `globalBusinessHours`, `simulationSeed` em `RouletteConfig` e DTO.

### 6.2 `SLARulesConfig.tsx`
[toka/src/app/components/SLARulesConfig.tsx](toka/src/app/components/SLARulesConfig.tsx):
- Trocar `useState`+`useEffect(loadConfig)` por `const { data } = useRouletteConfig()` e formulário controlado hidratado do `data`.
- `handleSave` usa `useUpdateRouletteConfig().mutate(dto)`.
- Corrigir bug do reset: `handleReset` compara defaults com `data` e só marca `dirty` se diferente.
- Badge "Última alteração por `{config.updatedBy}` em `{formattedDate}`" abaixo do título.
- Nova seção colapsável **"Histórico de alterações da configuração"** renderizando `useRouletteAudit({ action: 'config.update', limit: 20 })` — cada linha expande mostrando as keys mudadas como chips e o diff JSON em `<pre>` (renderizado apenas quando `can('system:view_audit_trail')`).

### 6.3 Editor de capacidade do corretor
[toka/src/app/components/BrokerCapabilitiesDialog.tsx](toka/src/app/components/BrokerCapabilitiesDialog.tsx) **(novo)**, aberto via botão de ícone em cada card do `Corretores & Fila` em [LeadRoulette.tsx](toka/src/app/pages/LeadRoulette.tsx:624):

Campos:
- `Specialties` — input de tags (mesmo padrão do `appliesTo` em [SLARulesConfig.tsx:634](toka/src/app/components/SLARulesConfig.tsx:634)).
- `Regions` — input de tags.
- `Weight` — number default 1.0, min 0.
- `IsPriority` — switch (mesmo componente de `notifChannels`).
- `MaxActiveLeads` — number (0 = ilimitado, help text).
- `Paused` — switch com tooltip "Pausa recebimento até retomar manualmente".
- `BusinessHours` — colapsável; grid de 7 dias × (Início, Fim), um `<input type="time">` por célula. Enable/disable por dia via checkbox lateral. Timezone herdado do tenant (não editável por corretor nesta iteração).

Usa `brokerService.update(id, patch)` → `qc.invalidateQueries(['brokers'])` + `invalidateQueries(ROULETTE_QUERY_KEY)` + toast.

### 6.4 `LeadRoulette.tsx`
- Mostrar badge "Pausado por SLA" no card do corretor quando `broker.paused` e lista de `broker.specialties/regions` como chips pequenos.
- No aba `Regras e SLA`, após `SLARulesConfig`, adicionar bloco **Hor. comercial da empresa** editando `cfg.GlobalBusinessHours` com o mesmo grid simples do dialog (reaproveitar subcomponente `<WeeklyHoursGrid />` extraído do dialog).
- Adicionar input `Seed (opcional)` no card de simulação para seed determinística.
- Substituir `stage_broker_pools` salvo direto por mutation via `useUpdateRouletteConfig` (padroniza invalidation).
- Garantir que o refresh após salvar acontece via React Query (não via re-fetch manual).

### 6.5 Consistência design system e UX
- Componentes: `bg-card`, `border-border`, `text-foreground`, `text-muted-foreground`, `text-primary-600`, `bg-primary-50/30`, tokens de cor já existentes em [SLARulesConfig.tsx:125-131](toka/src/app/components/SLARulesConfig.tsx:125).
- Toasts: `toast.success/error/info` via Sonner como já usado.
- A11y: todos os switches e inputs ganham `aria-label`; o dialog segue padrão Radix (`Dialog` de [dialog.tsx](toka/src/app/components/ui/dialog.tsx)).
- Loading states: botões Salvar mostram `disabled + <Loader2 className="animate-spin" />` quando `mutation.isPending`.
- i18n: strings pt-BR hardcoded, mantendo o padrão atual do repo.

---

## 7. Verificação ponta-a-ponta

### 7.1 Testes unitários (Go)
- `toca-crm/internal/domain/lead/lead_tags_test.go`: cobertura Source/Role/Property/PriceBand; ordem estável; lead vazio.
- `toca-crm/internal/service/lead_roulette_service_test.go`:
  - `TestEligible_Specialty_IntersectsDerivedTags`
  - `TestEligible_Region_MatchesLocation`
  - `TestEligible_Schedule_BrokerThenGlobalFallback`
  - `TestEligible_PausedBroker_AlwaysRejected`
  - `TestMatchSLATier_MaxOverlap`, `TestMatchSLATier_FallbackEmpty`
  - `TestPickBroker_Weighted_SeedReproducible`
  - `TestSimulate_Seed_ProducesSameSequence`
  - `TestUpdateConfig_WritesAuditEntryWithDiff`
  - `TestAssignByRoulette_WritesAssignmentAudit`
- `toca-crm/internal/service/lead_sla_service_test.go`:
  - `TestTriggerEscalation_AdvancesLevel`
  - `TestAutoPauseBroker_CallsSetPaused`
- `toca-comm/internal/service/event_consumer_test.go`:
  - `TestLeadAssigned_CreatesInAppAndBroadcasts`
  - `TestLeadEscalated_NotifyManager_FanoutToGestores`

Rodar:
```
go test ./toca-crm/internal/domain/lead/... ./toca-crm/internal/service/... ./toca-comm/internal/service/... -count=1
```

### 7.2 Teste de frontend
- `toka/src/app/components/__tests__/SLARulesConfig.test.tsx`: reset não marca dirty quando equal a data carregada.
- `toka/src/app/hooks/__tests__/useRouletteConfig.test.tsx`: invalidation correta após mutate.

Rodar: `cd toka && pnpm test`.

### 7.3 Smoke E2E manual
1. `go mod tidy && ( cd toka && pnpm install ) && docker compose up -d --build postgres rabbitmq toca-auth toca-crm toca-comm gateway`.
2. `cd toka && pnpm dev`; logar como `admin@cutia.tech`.
3. **Corretores & Fila** → abrir `BrokerCapabilitiesDialog` de um corretor: `Specialties=["APARTMENT","HIGH_PRICE"]`, `Regions=["Alphaville"]`, Salvar (toast + chips no card).
4. **Regras e SLA** → habilitar `Respeitar especialidade` e `Respeitar região`, Salvar (toast + badge "Última alteração por X").
5. `POST /leads` com `Source=ZAP_IMOVEIS`, `PropertyInterest={Type: APARTMENT, PreferredLocation: "Alphaville", PriceRange.Min: 900000}`. Confirmar no **Monitor ao Vivo** que foi para o corretor do passo 3 e que ele recebeu a notificação in-app.
6. Esperar `tier.TimeLimitMin` min sem aceitar → observar redirecionamento e depois escalação; gestor recebe in-app "SLA Violado — Escalação".
7. **Regras e SLA → Histórico de alterações**: a mudança do passo 4 aparece com diff (`respectSpecialty`, `respectRegion`).
8. Rodar `POST /leads/roulette/simulate` duas vezes com `{count:50, stage:"NEW", seed:12345}` → sequência idêntica.

### 7.4 Lembrete de memória
Antes de `docker compose build`: `go mod tidy` e `pnpm install` para evitar falhas de dependência faltando (memória existente).

---

## 8. Arquivos críticos

Top 5 no núcleo irredutível:
- [toca-crm/internal/service/lead_roulette_service.go](toca-crm/internal/service/lead_roulette_service.go)
- [toca-crm/internal/service/lead_sla_service.go](toca-crm/internal/service/lead_sla_service.go)
- [toca-crm/internal/domain/lead/roulette.go](toca-crm/internal/domain/lead/roulette.go)
- [toca-comm/internal/service/event_consumer.go](toca-comm/internal/service/event_consumer.go)
- [toka/src/app/components/SLARulesConfig.tsx](toka/src/app/components/SLARulesConfig.tsx)

Lista completa:

**Backend — lógica**
- `toca-crm/internal/service/lead_roulette_service.go` — `eligible`, `matchSLATier`, `pickBrokerWithRng`, auditoria, `actor` em `UpdateConfig`.
- `toca-crm/internal/service/lead_sla_service.go` — escalação passo-a-passo, `SetPaused`, auditoria.
- `toca-crm/internal/service/lead_roulette_helpers.go` **(novo)** — `hasIntersection`, `regionMatches`, `countIntersect`, `mustJSON`.
- `toca-crm/internal/domain/lead/lead_tags.go` **(novo)** — `DeriveTags`.
- `toca-crm/internal/domain/lead/roulette.go` — `GlobalBusinessHours`, `SimulationSeed`, `UpdatedBy`, json tags, DTO.
- `toca-crm/internal/domain/lead/roulette_audit.go` **(novo)** — entidade + interface repo.
- `toca-crm/internal/domain/broker/broker.go` — `Paused`, `BusinessHours`.
- `toca-crm/internal/domain/broker/business_hours.go` **(novo)** — `BusinessHours`, `TimeWindow`, `IsOpenAt`.
- `toca-crm/internal/domain/broker/repository.go` — `SetPaused`.
- `toca-crm/internal/repository/broker_postgres.go` — implementar `SetPaused` + serializar novos campos.
- `toca-crm/internal/repository/roulette_audit_postgres.go` **(novo)**.

**Backend — API**
- `toca-crm/internal/api/v1/routes/routes.go` — injetar `auditRepo`, `RequireAnyPermission` nos GETs, rota audit.
- `toca-crm/internal/api/v1/handlers/roulette_audit_handler.go` **(novo)**.
- `toca-crm/internal/api/v1/handlers/lead_handler.go` — passar `actor` no `UpdateConfig`, aceitar `seed` em `SimulateRoulette`.

**Notificações**
- `toca-comm/internal/service/event_consumer.go` — novos subscribers `lead.assigned` e `lead.escalated`, helper `resolveRecipients`.
- `toca-comm/internal/service/external_channel_dispatcher.go` **(novo)** — interface + `NoopExternalDispatcher`.

**Permissões**
- `pkg/auth/permission_catalog.go` — `leads:view_roulette`.
- `pkg/auth/middleware.go` — `RequireAnyPermission`.
- `toka/src/lib/permissions/catalog.ts` — espelhar.

**Migração**
- `supabase/migrations/20260424120000_create_crm_roulette_audit.sql` **(novo)**.

**Frontend**
- `toka/src/app/hooks/useRouletteConfig.ts` **(novo)** — hooks React Query.
- `toka/src/app/services/lead.service.ts` — `getRouletteAudit`, tipos.
- `toka/src/app/components/SLARulesConfig.tsx` — migrar para RQ; fix reset; badge última alteração; seção histórico; editor `GlobalBusinessHours`.
- `toka/src/app/pages/LeadRoulette.tsx` — abrir `BrokerCapabilitiesDialog`; badge "Pausado"; seed no simulador; padronizar mutation em `stage_broker_pools`.
- `toka/src/app/components/BrokerCapabilitiesDialog.tsx` **(novo)** — editor de capacidade.
- `toka/src/app/components/WeeklyHoursGrid.tsx` **(novo)** — sub-componente de horário 7 × 1 janela.

**Testes**
- `toca-crm/internal/domain/lead/lead_tags_test.go` **(novo)**.
- `toca-crm/internal/service/lead_roulette_service_test.go` **(novo ou extendido)**.
- `toca-crm/internal/service/lead_sla_service_test.go` **(novo)**.
- `toca-comm/internal/service/event_consumer_test.go` **(novo)**.
- `toka/src/app/components/__tests__/SLARulesConfig.test.tsx` **(novo)**.
- `toka/src/app/hooks/__tests__/useRouletteConfig.test.tsx` **(novo)**.