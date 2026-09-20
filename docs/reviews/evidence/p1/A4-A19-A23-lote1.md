# P1 — lote 1: A4 (trilha de auditoria), A19 (corretores/customers), A23 (gate de aprovação)

Data: 2026-09-19. Serviços: `toca-auth` (A4), `toca-crm` (A19), `toca-deal` (A23).

Todos os itens seguem o mesmo protocolo: teste que **falha antes** (comprovado por
mutação, quando o cenário original não é mais reproduzível pelo código final),
suíte do módulo verde depois, e evidência arquivada.

---

## A4 — trilha de auditoria não é mais cross-tenant por omissão

**Antes** (`toca-auth/internal/api/v1/handlers/audit_handler.go`):
```go
// ... mas se mandar tenant_id vazio, devolve cross-tenant mesmo.
// Confiamos no permission gate, não no campo manualmente.
f := audit.ListFilters{ TenantID: strings.TrimSpace(c.Query("tenant_id")), ... }
```
O `pkg/audit.List` só adiciona o predicado de tenant quando o campo é não-vazio
(`pkg/audit/audit.go:306`). Como o gate `system:view_audit_trail` inclui papéis
**de tenant** (`auditor`, `operacoes`), qualquer auditor lia eventos de outros
tenants — `auth.banking_updated`, `lgpd.*`, `entity_id`.

**Depois**: a decisão de escopo saiu do query string para uma função pura e
testável (`auditFiltersFromRequest`):
- principal de tenant → o tenant do **token** é obrigatório; pedir outro é 403;
- omissão de `tenant_id` resolve para o **próprio** tenant (nunca para "todos");
- principal de serviço (`X-Internal-Key`, `type=service`) → pode escolher o
  tenant, mas precisa dizê-lo (sem tenant explícito é 403). É o caminho do
  auditor de plataforma/forense.

**Evidência** (`A4-A19-A23-mutations.txt`):
```
--- MUTAÇÃO A4: trilha volta a aceitar tenant do query (vazio = todos) ---
--- FAIL: TestAuditFilters_TenantPrincipalStaysInItsOwnTenant
--- FAIL: TestAuditFilters_TenantPrincipalCannotReadOtherTenant
    VAZAMENTO CROSS-TENANT: auditor de tenant-a pediu tenant-b e passou (err=<nil>)
--- FAIL: TestAuditFilters_OmittedTenantResolvesToCallerTenant
  (restaurado) ok
```
Testes: `toca-auth/internal/api/v1/handlers/audit_p1_tenant_scope_test.go`
(6 casos: próprio tenant, outro tenant negado, omissão = próprio tenant, contexto
sem tenant negado, serviço sem tenant explícito negado + serviço com tenant
aceito, filtros não relacionados preservados).

---

## A19 — PII de corretor e resolução de cliente com tenant

**Antes**: `broker_postgres.go` → `SELECT metadata FROM crm.brokers WHERE id = $1`
(sem tenant) e a rota `GET /brokers/:id` com guarda `RequirePermission(provider, "")`.
`FindByEmailGlobal` (leads) também era cross-tenant por construção, e
`CustomerHandler.resolveCustomer` chamava `leadRepo.GetByID` sem tenant, devolvendo
o lead de outro tenant como `primary_lead`.

**Depois**:
- `broker.Repository.GetByID(ctx, tenantID, id)` com `AND tenant_id = $2` e
  falha fechado com tenant vazio; handlers (`GetByID`, `Update`,
  `UpdateMyQualification`, `Delete`) passam o tenant do chamador.
- `FindByEmailGlobal` → **`FindByEmailAnyTenant`**, com comentário `SECURITY`
  explícito: cross-tenant deliberado, único uso é o overview do portal do cliente
  (autorização = posse do e-mail pelo token).
- A resolução do corretor atribuído (portal e fluxo de visitas) passou a usar o
  tenant **do próprio lead** (`l.TenantID`), sem escotilha cross-tenant.
- `CustomerHandler.resolveCustomer` já recebia `tenantID` e agora o repassa.

**Evidência (duas mutações)**:
```
--- MUTAÇÃO A19a: handler chama o repositório SEM tenant ---
--- FAIL: TestBrokerGetByID_PassaOTenantDoChamador
    handler chamou o repositório com tenant "", want tenant-atacante
--- MUTAÇÃO A19b: SQL volta a `WHERE id = $1` ---
--- FAIL: TestBrokerP1TenantIsolation/GetByID_recusa_tenant_diferente
    VAZAMENTO CROSS-TENANT: leu PII do corretor do tenant "tenant-vitima" (retorno=&{...})
--- FAIL: TestBrokerP1TenantIsolation/GetByID_falha_fechado_sem_tenant
  (restaurado)
```
Testes: `internal/api/v1/handlers/broker_p1_tenant_scope_test.go` (3 casos:
tenant do chamador repassado + 404 para corretor alheio, 403 sem tenant no
contexto, 200 no próprio tenant) e
`internal/repository/broker_p1_tenant_isolation_test.go` (harness de banco QA
descartável: recusa tenant diferente, aceita o dono, falha fechado sem tenant).

---

## A23 — gate de aprovação por valor deixa de falhar aberto

**Antes** (`toca-deal/internal/api/v1/handlers/deal_handler.go`):
```go
// Quando o provider não está wired (dev/test setups antigos), trata
// como "approval permitido" para não regredir o fluxo legacy.
actorCanApprove := true
if h.permissionProvider != nil { actorCanApprove = auth.HasPermission(...) }
```
E `DealService.UpdateStatus` hardcodava `actorCanApprove = true` para qualquer
chamador não-HTTP — o nome não denunciava que ele ignora o gate.

**Depois**:
- decisão extraída para `actorCanApproveDeal(c, provider)`, que **falha fechado**
  (provider nil ⇒ não aprova);
- `UpdateStatus` renomeado para **`UpdateStatusTrusted`**, com comentário
  explicitando que é para workers/subscribers e que o HTTP deve usar
  `UpdateStatusAuthorized`. O handler HTTP não referencia o caminho trusted (há
  teste estático que falha se alguém reintroduzir).

**Evidência**:
```
--- MUTAÇÃO A23: gate de aprovação volta a falhar aberto ---
--- FAIL: TestActorCanApproveDeal_FailsClosedWithoutProvider
    GATE FAIL-OPEN: provider nil liberou aprovação — era exatamente o achado A23
  (restaurado) ok
```
Testes: `internal/api/v1/handlers/deal_approval_gate_p1_test.go` (5 casos:
provider nil negado, sem permissão negado, com permissão liberado, sem tenant
negado, e o teste estático do handler HTTP).

---

## Suítes depois das mudanças

| Módulo | Resultado |
|---|---|
| `toca-crm` | 5 pacotes ok |
| `toca-auth` | 5 pacotes ok |
| `toca-deal` | 6 pacotes ok |
| `pkg` | todos ok |
| `make check-route-guards` | ok |
| `make check-permission-catalog` | ok (catálogo atualizado) |

## Notas
- O `UpdateStatus` → `UpdateStatusTrusted` foi um rename mecânico; as 18
  referências em testes foram atualizadas e a suíte do serviço seguiu verde.
- `auth.HasPermission` lê as chaves do **gin context** (`tenant_id`,
  `functional_role`, `permission`), não do request context — os testes de A23
  passaram a popular as duas formas para exercitar o caminho real. Vale lembrar
  disso em qualquer teste futuro de gate in-handler.
- Um caso de teste do A4 foi corrigido durante a implementação: eu havia marcado
  "omitir tenant_id" como vazamento, mas a omissão agora resolve para o próprio
  tenant (comportamento desejado). A asserção virou positiva
  (`TestAuditFilters_OmittedTenantResolvesToCallerTenant`) e o cenário de
  vazamento ficou no pedido explícito de outro tenant.
