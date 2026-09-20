# C4 + C5 — toca-portal: IDOR nas integrações e webhook de leads sem autenticação

**Data:** 2026-09-19
**Escopo:** `/Users/macbookair/toca/toca-portal` (nenhum outro serviço foi tocado)
**Achados:** C4 (IDOR nas integrações), C5 (webhook HMAC opcional), itens de A8 (0 `RequirePermission`) e o vazamento de erro de driver descrito em C5.

Arquivos de evidência brutos, nesta mesma pasta:

| arquivo | conteúdo |
|---|---|
| `C4-C5-portal-before-red.txt` | **antes** da correção: `go test ./internal/handlers -run P0 -v` (8 falhas, 3 verdes de controle) + o mesmo teste de router com o `router.go` do HEAD (7 falhas) |
| `C4-C5-portal-after-green.txt` | `go build ./... && go test ./...` **depois** da correção, com e sem banco QA |
| `C4-C5-portal-sql-antes-depois.txt` | query antiga vs nova executadas no Postgres descartável (`psql`) |

---

## 1. Código vulnerável (antes)

### C4 — tenant nunca conferido

`toca-portal/internal/repositories/postgres_repos.go` (HEAD `4739f77d`):

```go
34: func (r *integrationPostgresRepository) GetByID(ctx context.Context, id string) (*integration.PortalIntegration, error) {
36:     err := r.db.QueryRowContext(ctx, "SELECT metadata FROM portal.integrations WHERE id = $1 AND deleted_at IS NULL", id).Scan(&metadata)
37:     if err != nil {
38:         return nil, fmt.Errorf("integration not found: %w", err)   // erro cru do driver
...
43: func (r *integrationPostgresRepository) Update(ctx context.Context, integ *integration.PortalIntegration) error {
49:     _, err = r.db.ExecContext(ctx, "UPDATE portal.integrations SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", metadata, integ.ID, integ.TenantID)
        //                                                                                                                              ^^^^^^^^^^^^^^^ tenant DO PRÓPRIO REGISTRO
53: func (r *integrationPostgresRepository) Delete(ctx context.Context, id string) error {
54:     _, err := r.db.ExecContext(ctx, "UPDATE portal.integrations SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL", id)
```

`toca-portal/internal/handlers/integration_handler.go` (HEAD):

```go
128: func (h *IntegrationHandler) GetByID(c *gin.Context) {
129:     id := c.Param("id")                                  // id vem da URL
130:     integ, err := h.service.GetByID(c.Request.Context(), id)   // tenant do chamador nunca é consultado
...
209: func (h *IntegrationHandler) Delete(c *gin.Context) {
210:     id := c.Param("id")
211:     if err := h.service.Delete(c.Request.Context(), id); err != nil {
```

`toca-portal/internal/handlers/sync_handler.go` (HEAD):

```go
29: func (h *SyncHandler) TriggerSync(c *gin.Context) {
30:     id := c.Param("id")
32:     syncRecord, err := h.syncService.TriggerSync(c.Request.Context(), id)
```

`portal.sync_history` também era filtrado só por `metadata->>'integration_id'`, sem `tenant_id` (`postgres_repos.go:168-210`).

### C5 — HMAC opcional, sem status, sem limite, erro de driver na resposta

`toca-portal/internal/services/webhook_service.go` (HEAD):

```go
64: func (s *WebhookService) ProcessWebhook(ctx context.Context, integrationID string, rawBody []byte, signature string) (*lead.PortalLead, error) {
66:     integ, err := s.integRepo.GetByID(ctx, integrationID)
...
71:     // 2. Validate HMAC signature
72:     if signature != "" && !ValidateHMAC(rawBody, signature, integ.WebhookSecret) {
73:         return nil, fmt.Errorf("invalid webhook signature")
74:     }
        // assinatura AUSENTE (signature == "") dispensa a verificação inteira,
        // não há checagem de integ.Status e não há rate limit.
```

`toca-portal/internal/handlers/webhook_handler.go` (HEAD):

```go
49:     portalLead, err := h.webhookService.ProcessWebhook(c.Request.Context(), integrationID, body, signature)
50:     if err != nil {
51:         log.Printf("[WebhookHandler] Error processing webhook: %v", err)
52:         response.InternalServerError(c, err.Error())   // erro cru do driver para chamador ANÔNIMO
```

`toca-portal/internal/handlers/router.go` (HEAD) — 0 `RequirePermission`:

```go
59: v1 := r.Group("/api/v1")
60: v1.Use(auth.InternalOrMiddleware(...), auth.RejectFunctionalRole("cliente"))
62: // Integration management
63: integrations := v1.Group("/integrations")
65:     integrations.POST("", integHandler.Create)
66:     integrations.GET("", integHandler.List)
67:     integrations.GET("/:id", integHandler.GetByID)
68:     integrations.PUT("/:id", integHandler.Update)
69:     integrations.DELETE("/:id", integHandler.Delete)
70:     integrations.POST("/:id/sync", syncHandler.TriggerSync)
71:     integrations.GET("/:id/syncs", syncHandler.ListSyncs)
```

---

## 2. Teste vermelho (antes da correção)

Comando:

```
cd /Users/macbookair/toca/toca-portal && go test ./internal/handlers/ -run 'P0' -v
```

Saída (íntegra em `C4-C5-portal-before-red.txt`):

```
--- FAIL: TestIntegrationP0_GetByIDCrossTenantIsNotFound (0.00s)
    LEITURA CROSS-TENANT: tenant "tenant-atacante" leu a integração "1111…" do tenant "tenant-vitima"
    → HTTP 200 (corpo=…"contact_name":"Titular Vitima","contact_email":"vitima@example.com"…)
--- FAIL: TestIntegrationP0_UpdateCrossTenantIsNotFoundAndDoesNotWrite (0.00s)
    ESCRITA CROSS-TENANT: tenant "tenant-atacante" atualizou a integração do tenant "tenant-vitima"
    → HTTP 200 (corpo=…"contact_name":"invadido","contact_email":"invasor@example.com"…)
--- FAIL: TestIntegrationP0_DeleteCrossTenantIsNotFoundAndPreservesRow (0.00s)
    EXCLUSÃO CROSS-TENANT: tenant "tenant-atacante" apagou a integração do tenant "tenant-vitima" → HTTP 200
--- FAIL: TestWebhookP0_MissingSignatureIsRejected (0.00s)
    SEM ASSINATURA: esperava 401, veio 201 (corpo=…"portal_lead_id":"bf01e061-…","status":"failed")
--- FAIL: TestWebhookP0_InvalidSignatureIsRejected (0.00s)
    ASSINATURA INVÁLIDA: esperava 401, veio 500 (corpo={"message":"invalid webhook signature"…})
--- FAIL: TestWebhookP0_EmptySecretFailsClosed (0.00s)
    SEGREDO VAZIO (sig=""): esperava erro, veio 201
--- FAIL: TestWebhookP0_InactiveIntegrationIsRejected (0.00s)
    INTEGRAÇÃO INATIVA: esperava erro, veio 201
--- FAIL: TestWebhookP0_RateLimitedPerIntegration (0.00s)
    limite por integração não aplicado: terceira requisição veio 201 (esperado 429); códigos=[201 201 201]
```

Naquele instante o módulo **não tinha nenhum arquivo de teste** (baseline: `go test ./...` → "no test files" em todos os pacotes); estes são os primeiros testes do módulo.

> Nota de método: o teste que falha em vermelho para C5 (`internal/handlers/webhook_p0_test.go`) usa exatamente a API que já existia (`NewWebhookService`, `NewWebhookHandler`, `ProcessWebhook`), então o **mesmo arquivo** ficou vermelho antes e verde depois, sem edição. Para C4 a API do repositório mudou de propósito (o tenant passou a ser parâmetro); a versão vermelha do fake emulava a semântica pré-correção (`Update` filtrando pelo tenant do próprio registro, `Delete` incondicional) — o arquivo de fake é o único que mudou entre as duas execuções, e o comportamento provado é o do repositório real, coberto pelo teste de Postgres da §4.

### A8 — router sem `RequirePermission` (segunda parte do arquivo vermelho)

`internal/handlers/router_p0_test.go` monta o **router real** (`SetupRouter`) com repos falsos e um
chamador autenticado mas sem a permission (serviço interno: `permission=service`,
`functional_role=service`, provider inalcançável → nega). Com o `router.go` do HEAD o teste falha
em todas as 7 rotas:

```
router_p0_test.go:95: SEM settings:manage_integrations: POST /api/v1/integrations → veio 500
router_p0_test.go:95: SEM settings:manage_integrations: GET  /api/v1/integrations → veio 200
router_p0_test.go:95: SEM settings:manage_integrations: GET  /api/v1/integrations/:id → veio 200
router_p0_test.go:95: SEM settings:manage_integrations: PUT  /api/v1/integrations/:id → veio 200
router_p0_test.go:95: SEM settings:manage_integrations: DELETE /api/v1/integrations/:id → veio 200
router_p0_test.go:95: SEM settings:manage_integrations: POST /api/v1/integrations/:id/sync → veio 404  (a linha já tinha sido apagada pelo DELETE anterior)
router_p0_test.go:95: SEM settings:manage_integrations: GET  /api/v1/integrations/:id/syncs → veio 404
--- PASS: TestRouterP0_IntegrationRoutesRequireAuth   (401 sem credencial — já era o esperado)
--- PASS: TestRouterP0_PublicRoutesStayPublic          (feed e webhook seguem públicos)
```

Depois da correção: as 7 rotas devolvem **403** do `RequirePermission` e as duas travas de
regressão (feed público → 404 `Feed not found`; webhook público sem assinatura → 401 do HMAC)
continuam verdes.

---

## 3. Prova em SQL (query antiga vs nova)

`C4-C5-portal-sql-antes-depois.txt` — executado no banco descartável `toca_review_qa_portal_p0`, linha
`id=integ-da-vitima, tenant_id=tenant-vitima`, atacante em `tenant-atacante`:

```
--- GET ANTIGO (só por id) ---
SELECT metadata FROM portal.integrations WHERE id = 'integ-da-vitima' AND deleted_at IS NULL
 integ-da-vitima | tenant-vitima | Titular Vitima | vitima@example.com
=> o chamador de tenant-atacante recebia a linha da vítima (PII + webhook_secret)

--- GET NOVO (id + tenant do CHAMADOR) ---
SELECT metadata FROM portal.integrations WHERE id = 'integ-da-vitima' AND tenant_id = 'tenant-atacante' AND deleted_at IS NULL
 (0 rows)  => 404 (integration.ErrNotFound)

--- UPDATE ANTIGO (tenant do PRÓPRIO registro) ---
UPDATE ... WHERE id='integ-da-vitima' AND tenant_id='tenant-vitima' AND deleted_at IS NULL
 UPDATE 1 → contact_name da vítima virou "invadido-pelo-atacante"

--- UPDATE NOVO (tenant do CHAMADOR) ---
UPDATE ... WHERE id='integ-da-vitima' AND tenant_id='tenant-atacante' AND deleted_at IS NULL
 UPDATE 0 → vítima permanece "Titular Vitima"

--- DELETE ANTIGO (só por id) → UPDATE 1, linha apagada
--- DELETE NOVO  (id + tenant)  → UPDATE 0, deleted_at continua NULL
--- DELETE do dono (tenant-vitima) → UPDATE 1 (não quebrou o fluxo legítimo)
```

---

## 4. Teste verde (depois da correção)

### 4.1 Suíte completa do módulo (comando pedido)

```
cd /Users/macbookair/toca/toca-portal && go build ./... && go test ./... -count=1
```

```
ok  github.com/oginoino/toca/toca-portal/internal/handlers      0.510s
ok  github.com/oginoino/toca/toca-portal/internal/repositories  0.257s
ok  github.com/oginoino/toca/toca-portal/internal/services      0.366s
(9 pacotes sem arquivo de teste)
```

### 4.2 Os testes de banco rodando de verdade (não pulados)

`internal/repositories` recusa banco que não comece com `toca_review_qa_` e sem a env
`PORTAL_REVIEW_TEST_DATABASE_URL` ele **pula com motivo explícito** (`t.Skip`), então a prova
é a execução com o banco descartável:

```
createdb toca_review_qa_portal_p0
PORTAL_REVIEW_TEST_DATABASE_URL='postgres://postgres:postgres@localhost:54322/toca_review_qa_portal_p0?sslmode=disable' \
  go test ./... -count=1 -v
```

Resultado: **28 testes + 19 subtestes = 47 linhas `--- PASS`, 0 `FAIL`, 0 `SKIP`** (`C4-C5-portal-after-green.txt`), incluindo:

```
--- PASS: TestIntegrationP0TenantIsolation (0.12s)      (10 subtestes: GetByID/Update/Delete cross-tenant,
                                                         fail-closed sem tenant, escotilha do webhook,
                                                         GetByTenantAndPortal nil,nil, feed por token)
--- PASS: TestSyncP0TenantIsolation (0.06s)
--- PASS: TestIntegrationP0_GetByIDCrossTenantIsNotFound
--- PASS: TestIntegrationP0_UpdateCrossTenantIsNotFoundAndDoesNotWrite
--- PASS: TestIntegrationP0_DeleteCrossTenantIsNotFoundAndPreservesRow
--- PASS: TestIntegrationP0_NoForbiddenOnCrossTenant          (404, nunca 403)
--- PASS: TestIntegrationP0_DriverErrorIsNotLeaked            (500 genérico, sem "sql:"/"pgx")
--- PASS: TestSyncP0_CrossTenantIsNotFound                     (trigger + list)
--- PASS: TestSyncP0_SyncRepoNeverSeesForeignTenant
--- PASS: TestWebhookP0_MissingSignatureIsRejected            (401 + 0 leads persistidos)
--- PASS: TestWebhookP0_InvalidSignatureIsRejected            (401)
--- PASS: TestWebhookP0_EmptySecretFailsClosed                (500, nada persistido)
--- PASS: TestWebhookP0_InactiveIntegrationIsRejected         (403, nada persistido)
--- PASS: TestWebhookP0_RateLimitedPerIntegration             (201,201,429)
--- PASS: TestWebhookP0_ValidSignatureStillAccepted           (201 — não quebrou o fluxo legítimo)
--- PASS: TestRouterP0_IntegrationRoutesRequirePermission     (7 rotas: create/list/get/update/delete/sync/syncs → 403)
--- PASS: TestRouterP0_IntegrationRoutesRequireAuth           (sem credencial → 401)
--- PASS: TestRouterP0_PublicRoutesStayPublic                  (feed 404 "Feed not found"; webhook 401 do HMAC)
--- PASS: TestProcessWebhookP0_*                              (contrato dos sentinelas no serviço)
```

---

## 5. O que mudou

### 5.1 C4 — tenant do chamador em todo o caminho

| arquivo | mudança |
|---|---|
| `internal/domain/integration/repository.go` | `ErrNotFound` (mesmo erro para inexistente/soft-deleted/outro tenant); `GetByID(ctx, tenantID, id)`; `GetByIDAnyTenant(ctx, id)` (escotilha explícita do webhook público); `Update(ctx, tenantID, integ)`; `Delete(ctx, tenantID, id)` |
| `internal/repositories/postgres_repos.go` | `GetByID`: `WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL`, tenant vazio = fail-closed. `Update`: tenant do chamador no `WHERE` **e** `integ.TenantID == tenantID`, `0 linhas = ErrNotFound`. `Delete`: `WHERE id = $1 AND tenant_id = $2`, `0 linhas = ErrNotFound`. `sync_history`: `tenant_id` no `WHERE` de `List/GetLatest`. `GetByTenantAndPortal`: ausência → `(nil, nil)` (o `Create` de tenant novo não quebra mais nem vaza `sql: no rows in result set`) |
| `internal/services/integration_service.go`, `sync_service.go` | propagam `tenantID`; `ListSyncs` resolve a integração no tenant antes de listar o histórico |
| `internal/handlers/integration_handler.go`, `sync_handler.go` | resolvem o tenant com `context.GetTenantID(c.Request.Context())` (fallback histórico para `GetAccountID`, centralizado em `callerTenantID`) e passam ao serviço |
| `internal/app/scheduler.go` | passa `integ.TenantID` (o tenant vem do registro carregado por `ListActive`, não de HTTP) |

Divergência de tenant → **404** em todos os casos (nunca 403, para não revelar existência) e
nenhuma mensagem de driver chega ao cliente.

### 5.2 C5 — webhook fechado por padrão

Ordem no `ProcessWebhook` (tudo antes de qualquer escrita):

1. `X-Hub-Signature` ausente/vazio → `ErrSignatureRequired` → **401**, sem tocar no banco;
2. integração carregada por `GetByIDAnyTenant` (caminho público; tenant sai do registro);
3. `webhook_secret` vazio → `ErrWebhookSecretMissing` → **500**, log
   `SECURITY: integration … has no webhook_secret; rejecting lead (fail-closed)` (não aceita nada, nem HMAC de chave vazia);
4. `ValidateHMAC` sempre executado → `ErrSignatureInvalid` → **401**;
5. `integ.Status != active` → `ErrIntegrationInactive` → **403** (o domínio **tem** `Status`;
   `ListActive` já usava `metadata->>'status' = 'active'`);
6. rate limit por integração → `ErrWebhookRateLimited` → **429** + `Retry-After: 60`;
7. payload inválido → `ErrInvalidPayload` → **400**;
8. ingestão (nada mudou no caminho feliz: lead + CRM + evento).

**Rate limit (item 4): feito.** Token bucket em processo por `integ.ID`
(`webhookRateLimiter` em `webhook_service.go`, mesmo desenho do `adminRateLimiter` de
`pkg/auth`), default **60/min por integração**, configurável por
`PORTAL_WEBHOOK_RATE_LIMIT_PER_MIN`. Fica **depois** da validação da assinatura de propósito:
rajada anônima (401) não consome o bucket da vítima — um atacante que saiba o UUID não
consegue bloquear a ingestão legítima — e rajada autenticada não chega ao Postgres/toca-crm.
Trade-off: não há janela anti-replay por timestamp (ver §7).

### 5.3 A8 — `RequirePermission` no router

`internal/handlers/router.go`: `permissionProvider := auth.NewCorePermissionProvider(clients.NewCoreClient())`
e `auth.RequirePermission(permissionProvider, "settings:manage_integrations")` (permission que
existe em `pkg/auth/permission_catalog.go:106`, default role `admin`; perfil root passa pelo
bypass auditado) em **POST/GET/GET:id/PUT/DELETE `/integrations`, POST `/:id/sync` e
GET `/:id/syncs`** — mesmo padrão de `toca-signature/internal/api/v1/routes/routes.go:89-123`.

`GET /api/v1/portals/feed/:token` e `POST /api/v1/portals/webhook/:integrationID` continuam no
grupo público, **sem JWT e sem permission** (router.go:45-54, inalterado) — com trava de
regressão em `TestRouterP0_PublicRoutesStayPublic`.

> `graphify update .` foi executado ao final (AST-only): `graphify-out/` atualizado
> (22281 nós, 53251 arestas).

### 5.4 Erro de driver (item 5)

`integrationError()` / `syncError()` / o `switch` do webhook handler: `integration.ErrNotFound`
→ 404; qualquer outro erro → **mensagem genérica** (`failed to process integration request`,
`failed to process webhook`, …) com o detalhe apenas em `log.Printf` no servidor.

---

## 6. Arquivos alterados

Produção (11 arquivos, `git diff --stat` = 438 inserções / 104 remoções):

```
toca-portal/internal/app/scheduler.go
toca-portal/internal/domain/integration/repository.go
toca-portal/internal/domain/sync/repository.go
toca-portal/internal/handlers/integration_handler.go
toca-portal/internal/handlers/router.go
toca-portal/internal/handlers/sync_handler.go
toca-portal/internal/handlers/webhook_handler.go
toca-portal/internal/repositories/postgres_repos.go
toca-portal/internal/services/integration_service.go
toca-portal/internal/services/sync_service.go
toca-portal/internal/services/webhook_service.go
```

Testes novos (7 arquivos — os primeiros do módulo):

```
toca-portal/internal/handlers/p0_fakes_test.go                              (fakes + repo de sync falso)
toca-portal/internal/handlers/webhook_p0_test.go                            (C5 no HTTP)
toca-portal/internal/handlers/integration_tenant_p0_test.go                 (C4 no HTTP)
toca-portal/internal/handlers/sync_p0_test.go                               (C4 no sync + erro de driver)
toca-portal/internal/handlers/router_p0_test.go                             (A8: RequirePermission + rotas públicas)
toca-portal/internal/repositories/integration_p0_tenant_isolation_test.go   (C4 no SQL, banco QA)
toca-portal/internal/services/webhook_service_p0_test.go                    (C5 no serviço)
```

Nada fora de `toca-portal/` foi modificado (só esta pasta de evidências).

---

## 7. Incertezas / verificado vs assumido

**Verificado (executado):**
- HMAC obrigatório, segredo vazio fail-closed, status ativo, rate limit 429, 401/403/404/500
  genérico — testes de handler e de serviço (§4).
- Isolamento de tenant em SQL real (Postgres 17 descartável) para `integrations` e
  `sync_history` (§4.2) — o teste passa **com** a nova query e o mesmo cenário falha na query
  antiga (§3).
- `go build ./...` e `go test ./...` do módulo.

**Assumido (não executado neste ambiente):**
- Comportamento ponta-a-ponta com JWT real: `RequirePermission` exige `tenant_id`, `permission`
  e `functional_role` no contexto gin, populados por `auth.InternalOrMiddleware` — o mesmo
  middleware que o `toca-signature` já usa do jeito idêntico. Se o toca-core estiver
  inacessível, `GetRolesMap` falha e a decisão é **fechar** (403) — comportamento herdado do
  `pkg/auth`, não introduzido aqui.
- Chamadas **internas** (`X-Internal-Key`) às rotas de integração passam a ser negadas por
  `RequirePermission` (o middleware marca esses chamadores como `permission=service`,
  `functional_role=service`, que não está no catálogo). Não encontrei chamador interno: o
  gateway faz proxy das rotas com o JWT do usuário (`gateway/internal/handlers/portal.go`,
  `toka/src/shared/services/portal-integration.service.ts` usa o cliente autenticado padrão).
  Se existir um consumidor interno, a troca correta é `RequirePermissionOrInternalKey`.
- `GET /integrations/:id/leads` e `/portal-stats/*` ficaram **sem** o gate de permission, por
  decisão de escopo (o pedido citava CRUD + sync): já são tenant-scoped no SQL
  (`leadRepo.List`/`ListByIntegration` filtram `tenant_id`), e a permission
  `settings:manage_integrations` (default só `admin`) bloquearia telas de papéis não-admin que
  hoje só leem o próprio tenant. Fica registrado como pendência consciente de A8.

**Não feito (reportado, não meio-feito):**
- Janela anti-replay por timestamp (`X-Hub-Timestamp`) no webhook: não estava no escopo e
  exigiria um header novo no contrato com ZAP/OLX/VivaReal (risco de quebrar a integração real
  sem combinar com os portais). O rate limit cobre a rajada.
- Integração inexistente no webhook devolve **404** (conforme o item 5 do pedido). Isso é um
  oráculo de existência para chamador anônimo: quem chuta um UUID descobre se ele existe. Se a
  preferência for não revelar nem isso, basta trocar o mapeamento de `ErrNotFound` no
  `webhook_handler.go` para 401, sem mudar mais nada.
