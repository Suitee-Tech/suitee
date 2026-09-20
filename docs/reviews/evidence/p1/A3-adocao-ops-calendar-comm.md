# P1 / A3 — adoção em `toca-ops`, `toca-calendar` e `toca-comm`

Data: 2026-09-19. Escopo: apenas os três serviços (`toca-ops/`, `toca-calendar/`,
`toca-comm/`). Mecanismo e adoção de referência (`pkg/auth/service_identity.go`,
`toca-signature`) já existentes — ver `A3-credencial-e-tenant.md`.

## O que foi feito

Nos três serviços o grupo interno deixou de aceitar só a chave compartilhada e
passou a aceitar **chave interna OU JWT de usuário**
(`auth.InternalOrUserMiddleware`), e cada handler que lia o tenant do request
passou a resolvê-lo por `auth.ResolveTenantForInternalRequest` (helper local
`internalTenant` / `internalTenantRequested`, espelhando o helper de
`toca-signature`, inclusive os comentários e o mapeamento de erros:
`ErrInternalCrossTenant`→403, `ErrInternalTenantRequired`→400/422,
demais→401).

Helpers novos (mesmo conteúdo nos três serviços, mais um wrapper nos dois
serviços que têm handlers compartilhados entre rota interna e rota de usuário):

| Arquivo | Papel |
|---|---|
| `toca-ops/internal/handlers/internal_tenant_p1.go` | `internalTenant(c)`, `internalTenantRequested(c, requested)`, `tenantForRequest(c, requested)` |
| `toca-calendar/internal/handlers/internal_tenant_p1.go` | idem |
| `toca-comm/internal/api/v1/handlers/internal_tenant_p1.go` | `internalTenant(c)`, `internalTenantRequested(c, requested)` |

`tenantForRequest` existe porque `POST /ops/internal/maintenance-tickets`,
`POST /ops/internal/tickets`, `POST /ops/internal/tickets/:id/comments`,
`POST /calendar/internal/appointments` compartilham o **mesmo handler** com as
rotas de usuário `POST /api/v1/maintenance`, `POST /api/v1/tickets`,
`POST /api/v1/tickets/:id/comments` e `POST /api/v1/appointments`: se o
`InternalOrUserMiddleware` marcou a credencial interna
(`auth.CtxInternalAuthKind`), vale o resolver; senão o tenant continua vindo do
token no request context, exatamente como antes.

## Rotas alteradas (arquivo:linha antes → depois)

`toca-ops`

| Rota | Handler | Antes | Depois |
|---|---|---|---|
| grupo `/api/v1/ops/internal` | middleware | `internal/handlers/router.go:45` `RequireInternalKey()` | `internal/handlers/router.go:52` `InternalOrUserMiddleware(...)` |
| `GET /ops/internal/inspections` | `ListByContractInternal` | `internal/handlers/inspection_handler.go:96` `tenantID := c.Query("tenant_id")` | `inspection_handler.go:96-99` `internalTenant(c)` |
| `POST /ops/internal/tickets` | `Create` (compartilhado) | `internal/handlers/ticket_handler.go:61-68` | `ticket_handler.go:61-64` `tenantForRequest(c, req.TenantID)` |
| `GET /ops/internal/tickets/:id` | `GetByIDInternal` | `ticket_handler.go:147-154` | `ticket_handler.go:143-146` `internalTenant(c)` |
| `POST /ops/internal/tickets/:id/comments` | `AddComment` (compartilhado) | `ticket_handler.go:218-225` | `ticket_handler.go:210-213` `tenantForRequest(c, c.Query("tenant_id"))` |
| `GET /ops/internal/tickets/by-requester/:accountID` | `ListByRequester` | `ticket_handler.go:246-253` | `ticket_handler.go:234-237` `internalTenant(c)` |
| `POST /ops/internal/maintenance-tickets` | `Create` (compartilhado) | `internal/handlers/maintenance_handler.go:100-107` | `maintenance_handler.go:100-103` `tenantForRequest(c, req.TenantID)` |
| `GET /ops/internal/properties/:id/maintenance-tickets` | `ListByProperty` | `maintenance_handler.go:324-327` | `maintenance_handler.go:320-324` `internalTenant(c)` |

`toca-calendar`

| Rota | Handler | Antes | Depois |
|---|---|---|---|
| grupo `/api/v1/calendar/internal` | middleware | `internal/handlers/router.go:39` `RequireInternalKey()` | `internal/handlers/router.go:46` `InternalOrUserMiddleware(...)` |
| `POST /calendar/internal/appointments` | `InternalCreate` → `create` (compartilhado) | `appointment_handler.go:86-93` | `appointment_handler.go:84-88` `tenantForRequest(c, req.TenantID)` |
| `GET /calendar/internal/appointments/:id` | `InternalGetByID` | `appointment_handler.go:143-147` `tenantID := c.Query("tenant_id")` | `appointment_handler.go:139-142` `internalTenant(c)` |
| `GET /calendar/internal/deals/:id/appointments` | `ListByDeal` | `appointment_handler.go:372-380` (`c.Query` + checagem manual redundante) | `appointment_handler.go:367-370` `internalTenant(c)` |
| `PUT /calendar/internal/appointments/:id` | `InternalUpdate` | `appointment_handler.go:443-447` (`req.TenantID` do corpo) | `appointment_handler.go:433-437` `internalTenantRequested(c, req.TenantID)` |
| `DELETE /calendar/internal/appointments/:id` | `InternalDelete` | `appointment_handler.go:519-530` (tenant **do registro** carregado por id) | `appointment_handler.go:511-521` `internalTenant(c)` + `existing.TenantID != tenantID → 403` |

`toca-comm`

| Rota | Handler | Antes | Depois |
|---|---|---|---|
| grupo `/api/v1/comm/internal` | middleware | `internal/api/v1/routes/routes.go:73` `RequireInternalKey()` | `routes.go:81-84` `InternalOrUserMiddleware(...)` |
| `POST /comm/internal/channels/ensure` | `EnsureChannelForDeal` | `handlers/message_handler.go:91` (`req.TenantID` do corpo) | `message_handler.go:91-94` `internalTenantRequested(c, req.TenantID)` |
| `POST /comm/internal/channels/direct` | `EnsureDirectChannel` | `message_handler.go:107` (`req.TenantID` do corpo) | `message_handler.go:112-115` |
| `POST /comm/internal/notifications/:accountId` | `PushNotification` | `handlers/inapp_notification_handler.go:40-51` (`data.tenant_id` do corpo) | `inapp_notification_handler.go:40-57` `internalTenantRequested(c, tenantID)` |

`InternalDelete` (calendar) não lia o tenant do request, mas o derivava **do
registro carregado por id** — com a chave compartilhada isso permitia apagar
compromisso de qualquer tenant. Entrou no mesmo tratamento (tenant obrigatório
pela credencial + conferência com o tenant do registro): é resolução de tenant,
não regra de negócio nova. Não há chamador na frota (`pkg/clients.CalendarClient.DeleteAppointment`
não é usado em lugar nenhum — `grep` no monorepo), então não há regressão de
contrato.

## Evidência — testes de regressão

Um arquivo novo por serviço, no nível HTTP, sobre o **router real**
(`SetupRouter`), com dublês por embedding do repositório que registram o tenant
recebido:

- `toca-ops/internal/handlers/internal_tenant_p1_test.go`
- `toca-calendar/internal/handlers/internal_tenant_p1_test.go`
- `toca-comm/internal/api/v1/handlers/internal_tenant_p1_test.go`

Cada arquivo cobre, por rota alterada: **(a)** credencial de serviço nomeada com
allowlist `tenant-a` pedindo `tenant-vitima` → 403 **e o repositório nunca é
consultado com o tenant estrangeiro** (asserção sobre o tenant registrado pelo
dublê, não só sobre o status); **(b)** JWT de usuário de outro tenant → 403 e
repositório intocado; **(c)** caminho legítimo (mesmo tenant, query ou corpo) →
200/201 e o repositório recebe exatamente o tenant esperado; **(d)** serviço sem
tenant explícito → 400 (validação) e repositório intocado; **(e)** requisição sem
identidade nenhuma → 401/403.

Os testes de calendário que montavam as rotas internas sem middleware
(`appointment_handler_test.go`) passaram a injetar a identidade de serviço
(`internalServiceIdentity()`), e a expectativa "sem `?tenant_id=`" mudou de 403
para 400 — é o mapeamento do resolver (`ErrInternalTenantRequired`), o mesmo do
`toca-signature`. Nenhuma asserção de negócio foi removida.

## Evidência — mutação

`docs/reviews/evidence/p1/A3-ops-calendar-comm-mutations.txt` (saída crua).
Mutação aplicada nos três serviços, no helper: a chamada ao resolver virou
`tenantID, err := requested, error(nil)` — ou seja, o tenant volta a ser o valor
cru do chamador, o comportamento anterior.

`toca-ops` (16 linhas FAIL: 7 testes, 9 subtestes):

```
--- FAIL: TestInternalInspections_ServiceCredentialCannotPickForeignTenant
    VAZAMENTO CROSS-TENANT: credencial restrita a tenant-a pediu tenant-vitima e recebeu 200
    (tenants consultados: [tenant-vitima])
    o repositório foi consultado com [tenant-vitima] — a requisição nem deveria chegar lá
--- FAIL: TestInternalInspections_UserTokenTenantWins
    VAZAMENTO CROSS-TENANT: token de tenant-do-token pediu tenant-vitima e recebeu 200 (tenants consultados: [tenant-vitima])
--- FAIL: TestInternalInspections_ServiceWithoutTenantIsRejected
    serviço sem tenant explícito deveria ser recusado como validação, veio 200
--- FAIL: TestInternalTickets_Create_BodyTenantIsEnforced/serviço_com_tenant_estrangeiro_no_corpo
    VAZAMENTO CROSS-TENANT: credencial restrita a tenant-a criou chamado em tenant-vitima (201, tenants consultados: [tenant-vitima])
--- FAIL: TestInternalTickets_QueryTenantIsEnforced/by-id_com_tenant_estrangeiro
    VAZAMENTO CROSS-TENANT: credencial restrita a tenant-a leu chamado de tenant-vitima (200, {... "tenant_id":"tenant-vitima" ...})
--- FAIL: TestInternalMaintenance_Create_BodyTenantIsEnforced/serviço_com_tenant_estrangeiro_no_corpo
    VAZAMENTO CROSS-TENANT: credencial restrita a tenant-a abriu manutenção em tenant-vitima (201, tenants consultados: [tenant-vitima])
FAIL	github.com/oginoino/toca/toca-ops/internal/handlers	0.941s
--- CORREÇÃO RESTAURADA (ops) ---
ok  	github.com/oginoino/toca/toca-ops/internal/handlers	0.737s
```

`toca-calendar` (13 linhas FAIL: 6 testes, 7 subtestes):

```
--- FAIL: TestInternalAppointments_GetByID_ServiceCredentialCannotPickForeignTenant
    VAZAMENTO CROSS-TENANT: credencial restrita a tenant-a leu compromisso de tenant-vitima e recebeu 200
    (tenants consultados: [tenant-vitima]): {"data":{"id":"appt-b","tenant_id":"tenant-vitima", ...}}
--- FAIL: TestInternalAppointments_UserTokenTenantWins
    VAZAMENTO CROSS-TENANT: token de tenant-do-token pediu tenant-vitima e recebeu 200 (tenants consultados: [tenant-vitima])
--- FAIL: TestInternalAppointments_ListByDeal_TenantIsEnforced/serviço_com_tenant_estrangeiro
    VAZAMENTO CROSS-TENANT: credencial restrita a tenant-a listou a agenda de tenant-vitima e recebeu 200 (tenants consultados: [tenant-vitima])
--- FAIL: TestInternalAppointments_Create_BodyTenantIsEnforced/usuário_pedindo_outro_tenant_no_corpo
    VAZAMENTO CROSS-TENANT: token de tenant-a criou compromisso em tenant-vitima (201, tenants consultados: [tenant-vitima])
--- FAIL: TestInternalAppointments_Delete_RequiresTenantOfTheRow/tenant_estrangeiro_no_query
    VAZAMENTO CROSS-TENANT: credencial restrita a tenant-a apagou compromisso de tenant-vitima (200, apagados: [appt-b])
FAIL	github.com/oginoino/toca/toca-calendar/internal/handlers	0.747s
--- CORREÇÃO RESTAURADA (calendar) ---
ok  	github.com/oginoino/toca/toca-calendar/internal/handlers	0.788s
```

`toca-comm` (8 linhas FAIL: 4 testes, 4 subtestes):

```
--- FAIL: TestInternalChannelsEnsure_ServiceCredentialCannotPickForeignTenant
    VAZAMENTO CROSS-TENANT: credencial restrita a tenant-a criou canal em tenant-vitima (200, tenants consultados: [tenant-vitima]):
    {"data":{"tenant_id":"tenant-vitima","name":"Negociação deal-1","type":"deal", ...}}
--- FAIL: TestInternalChannelsEnsure_UserTokenTenantWins
    VAZAMENTO CROSS-TENANT: token de tenant-do-token criou canal em tenant-vitima (200, tenants consultados: [tenant-vitima])
--- FAIL: TestInternalPushNotification_BodyTenantIsEnforced/serviço_com_tenant_estrangeiro_no_corpo
    VAZAMENTO CROSS-TENANT: credencial restrita a tenant-a notificou em tenant-vitima (200, notificações gravadas: [tenant-vitima])
--- FAIL: TestInternalPushNotification_BodyTenantIsEnforced/serviço_sem_tenant_explícito
    serviço sem tenant explícito deveria ser recusado como validação, veio 200
FAIL	github.com/oginoino/toca/toca-comm/internal/api/v1/handlers	0.983s
--- CORREÇÃO RESTAURADA (comm) ---
ok  	github.com/oginoino/toca/toca-comm/internal/api/v1/handlers	0.659s
```

Depois da restauração os três helpers foram conferidos por `md5` contra a cópia
feita antes da mutação: idênticos.

## Evidência — build e suíte completas

Saídas cruas: `A3-ops-build-test.txt`, `A3-calendar-build-test.txt`,
`A3-comm-build-test.txt` (logs de request do gin omitidos do transcript; o status
de saída é a fonte de verdade).

```
$ cd toca-ops && go build ./... && go test ./... -count=1
BUILD OK (exit 0)
ok  	github.com/oginoino/toca/toca-ops/internal/handlers	0.960s
ok  	github.com/oginoino/toca/toca-ops/internal/models/ticket	0.165s
ok  	github.com/oginoino/toca/toca-ops/internal/repositories/postgres	0.249s
ok  	github.com/oginoino/toca/toca-ops/internal/services	0.983s
TEST EXIT=0
```

```
$ cd toca-calendar && go build ./... && go test ./... -count=1
BUILD OK (exit 0)
ok  	github.com/oginoino/toca/toca-calendar/internal/handlers	0.819s
ok  	github.com/oginoino/toca/toca-calendar/internal/repositories	0.231s
ok  	github.com/oginoino/toca/toca-calendar/internal/services	0.247s
TEST EXIT=0
```

```
$ cd toca-comm && go build ./... && go test ./... -count=1
BUILD OK (exit 0)
ok  	github.com/oginoino/toca/toca-comm/cmd/server	0.493s
ok  	github.com/oginoino/toca/toca-comm/internal/api/v1/handlers	0.714s
ok  	github.com/oginoino/toca/toca-comm/internal/service	0.834s
TEST EXIT=0
```

Além disso: `cd scripts/check-route-guards && GOWORK=off go run . -root ../..` →
`check-route-guards: ok`.

## Rotas internas que NÃO foram alteradas (e por quê)

1. **`GET /api/v1/comm/internal/channels?participant=`** (`ListChannelsByParticipant`,
   `toca-comm/internal/api/v1/handlers/message_handler.go:124-138`; serviço
   `internal/service/message_service.go:247-255`; repo
   `internal/repository/postgres_repos.go:329-335`, `SELECT metadata FROM comm.channels
   WHERE deleted_at IS NULL AND (metadata->'participants') ? $1` — sem `tenant_id`).
   **Não lê tenant nenhum** — o contrato é "lista os canais deste participante" e
   o comentário do próprio cliente diz *"lists channels for a participant across
   all tenants"* (`pkg/clients/comm_client.go:106`), usado pelo portal do cliente
   via toca-deal (`deal_portal_service.go:132`). Fechar isso exige acrescentar
   `tenantID` à assinatura do método de serviço e do repositório (e ao cliente em
   `pkg/clients`/toca-deal) — é mudança de regra de negócio/contrato, fora do
   escopo "resolver o tenant do request" desta adoção. **Continua sendo leitura
   cross-tenant por `participant` para quem tem a chave** (achado A3/A9): item de
   acompanhamento.
2. **`POST /api/v1/notifications/send`** (`NotificationHandler.Send`, grupo
   `/notifications` guardado só por `RequireInternalKey()`,
   `toca-comm/internal/api/v1/routes/routes.go:66-70`). O corpo
   (`SendNotificationRequest`: tipo, destinatário, assunto, conteúdo) **não tem
   tenant** e o handler não deriva nenhum — não há tenant a resolver. Mantive
   `RequireInternalKey()` de propósito: trocar por `InternalOrUserMiddleware` sem
   um tenant no contrato não fecharia nada e ainda perderia o rate limit por IP e
   o log `admin.access` que só o `RequireInternalKey` tem. É um primitivo de
   envio arbitrário (e-mail/SMS) para outro item (A2/A3 no relatório da revisão).
3. **Rotas de usuário dos mesmos handlers** (`GET/PATCH /ops/tickets*`,
   `GET/PUT/DELETE /ops/maintenance*`, `GET /comm/channels*`, `GET /calendar/appointments*`):
   continuam com o `tenantID := c.Query("tenant_id")` de fallback **inalcançável**
   — `auth.InternalOrMiddleware` e `auth.Middleware` sempre gravam a chave
   `tenant_id` no request context (mesmo vazia), então `pkg/context.GetTenantID`
   nunca retorna erro nessas rotas e o fallback é código morto. Não são rotas
   internas e não foram tocadas para manter o diff focado; fica registrado como
   limpeza de acompanhamento (se algum dia o middleware deixar de gravar a chave,
   o fallback volta a ser um caminho de tenant escolhido pelo chamador).
4. **Rotas internas de `toca-financial` (`charge_postgres.go`) e `toca-crm`
   (`/crm/internal/leads/:id`)**, citadas no mesmo achado A3: fora do escopo
   autorizado (só os três serviços deste PR).

## Impacto em chamadores existentes (leia antes de subir)

**`GET /ops/internal/properties/:id/maintenance-tickets` passa a falhar fechado.**
O único chamador da frota é `pkg/clients.OpsClient.ListMaintenanceTicketsByProperty`
(`pkg/clients/ops_client.go:73-75`), que **não manda `tenant_id`** (nem query nem
corpo); é chamado por `toca-deal/internal/services/deal_portal_service.go:334`
(`GetMyDealMaintenanceTickets`, portal do cliente) — que tem `foundDeal.TenantID`
disponível. Hoje esse caminho devolve **lista vazia**, porque o repositório filtra
`tenant_id = $1` e recebe `""`; depois desta mudança devolve **400/403**
(`response.Forbidden` no handler do deal, `deal_handler_portal_operations.go:264`).
Ou seja: um caminho que já estava quebrado (sempre vazio) passa a ser explícito em
vez de silencioso. **A correção completa precisa de duas linhas fora do escopo
autorizado deste PR**:
```go
// pkg/clients/ops_client.go
func (c *OpsClient) ListMaintenanceTicketsByProperty(ctx context.Context, tenantID, propertyID string) ([]*MaintenanceTicket, error) {
    path := fmt.Sprintf("/api/v1/ops/internal/properties/%s/maintenance-tickets?tenant_id=%s", propertyID, url.QueryEscape(tenantID))
// toca-deal/internal/services/deal_portal_service.go:334
    tickets, err := s.opsClient.ListMaintenanceTicketsByProperty(ctx, foundDeal.TenantID, foundDeal.PropertyID)
```

Demais chamadores da frota já mandam tenant explícito e seguem funcionando
(conferido por leitura): `CreateMaintenanceTicket` (corpo), `CreateTicket`
(corpo), `ListTicketsByRequester`, `GetTicketByID`, `AddTicketComment`,
`ListInspectionsByContract` (query); `CalendarClient.CreateAppointment` /
`UpdateAppointment` (corpo) / `GetAppointment` / `ListAppointmentsByDeal`
(query); `CommClient.EnsureChannelForDeal` / `EnsureDirectChannel` (corpo).

`POST /comm/internal/notifications/:accountId`: o chamador da frota
(`toca-financial/internal/services/charge_service.go:1587-1595`,
`PushInAppNotification`) monta `Data` **sem `tenant_id`**. Chamada originada por
usuário resolve pelo token e continua funcionando; chamada de serviço sem tenant
passa a receber 400 e o financeiro registra `SkippedNote` (`in_app: ...`) em vez
de gravar notificação com tenant vazio — que hoje não aparece para ninguém, já
que a listagem é filtrada por `(tenant, user)`.

## Riscos residuais / observações

- A troca de `RequireInternalKey()` por `InternalOrUserMiddleware(...)` nos três
  grupos internos **remove o rate limit por IP (60/min) e o log `admin.access`**
  que só o `RequireInternalKey` tinha — mesma troca feita na adoção de referência
  do `toca-signature`. O que continua sendo registrado: `internal.access_denied`
  (chave inválida) e `auth.internal_legacy_key` (chave compartilhada em uso). Se o
  limiter for considerado necessário nessas rotas, o caminho é compor os dois
  middlewares (o `InternalOrUserMiddleware` não tem limiter próprio).
- Enquanto `INTERNAL_SERVICE_KEYS` não estiver preenchido na frota, a
  `INTERNAL_API_KEY` continua sendo a identidade `legacy` **sem allowlist**: ela
  honra o tenant explícito que pedir. O ganho imediato desta mudança é (a) o
  caminho de JWT de usuário, em que o token manda e pedir outro tenant é 403, e
  (b) a obrigatoriedade do tenant explícito (fim do `tenant_id` vazio/omitido
  virando "lista tudo"). A restrição por tenant passa a valer quando as chaves
  nomeadas existirem.

## Verificado × assumido

**Verificado por execução:** os três builds e as três suítes completas (verdes);
os 57 casos de regressão novos (23 testes, contando subtestes); a mutação (falha) e a restauração (verde) nos três
serviços; `check-route-guards`; que o repositório não é consultado nos casos
cross-tenant (asserção sobre o tenant registrado pelo dublê).

**Verificado por leitura (não por execução):** que
`auth.InternalOrMiddleware`/`auth.Middleware` sempre gravam `tenant_id` no request
context (por isso o fallback de query nas rotas de usuário é código morto); que
`maintenanceRepository.ListByProperty` filtra `tenant_id = $1` (por isso o
chamador sem tenant devolvia lista vazia); que os demais chamadores da frota
mandam tenant explícito.

**Assumido (não verificado):** o efeito visual no portal do cliente do
`GET /deals/:id/maintenance` (o handler do toca-deal mapeia o erro para 403 — não
subi a stack para ver a tela); que não existe chamador externo ao monorepo para
`DELETE /calendar/internal/appointments/:id` (o cliente Go nunca o chama, mas
scripts/outros consumidores fora do repo não são observáveis daqui); que
`INTERNAL_SERVICE_KEYS` será configurado na frota (sem ele a chave compartilhada
continua sendo a identidade `legacy`, sem allowlist — o ganho imediato é o
caminho de JWT e a obrigatoriedade do tenant explícito).
