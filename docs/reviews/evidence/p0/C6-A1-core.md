# P0 — `C6` + `A1` (toca-core): isolamento de tenant em webhooks/API keys e guardas de permissão nas leituras de `/company-settings`

**Serviço:** `toca-core` (único serviço alterado)
**Achados:** `C6` (ação cross-tenant em `DELETE /company-settings/webhooks/:id` e `DELETE /company-settings/api-keys/:id`) e `A1` (6 leituras de configuração sem permissão; signing secret serializado).
**Referência:** `docs/reviews/2026-09-19-permissoes-acesso-review.md` §C6 (`:210-227`) e §A1 (`:338-352`).
**Data:** 2026-09-19

---

## 1. Arquivos alterados

| Arquivo | Mudança |
|---|---|
| `toca-core/internal/domain/core/settings/repository.go` | `WebhookRepository.Delete(ctx, tenantID, id)` e `APIKeyRepository.Revoke(ctx, tenantID, id)`; contrato de `sql.ErrNoRows` documentado |
| `toca-core/internal/repositories/webhook_postgres.go` | `tenant_id` no `WHERE` do `Delete` + `RowsAffected==0 => sql.ErrNoRows`; projeção explícita `webhookMetadata` para persistir o secret write-only; `id` da linha (nil-safe) nos reads |
| `toca-core/internal/repositories/api_key_postgres.go` | `tenant_id` no `WHERE` do `Revoke` + `RowsAffected==0 => sql.ErrNoRows`; chave JSON corrigida para `isActive`; `id` da linha (nil-safe) na listagem |
| `toca-core/internal/services/settings_service.go` | `DeleteWebhook(ctx, tenantID, id)` e `RevokeAPIKey(ctx, tenantID, id)` repassam o tenant |
| `toca-core/internal/handlers/settings_handler.go` | handlers leem o tenant do contexto e devolvem **404** em `sql.ErrNoRows`; novo DTO `WebhookEndpointCreated` (secret aparece só na criação) |
| `toca-core/internal/handlers/router.go` | `RequirePermission` nas 6 leituras de `/company-settings` |
| `toca-core/internal/domain/core/settings/models.go` | `WebhookEndpoint.Secret` agora é `json:"-"` (write-only) |
| `toca-core/internal/handlers/settings_tenant_isolation_test.go` *(novo)* | regressão handler→service→repo (fakes): cross-tenant, 404 em no-op, secret na listagem/criação |
| `toca-core/internal/handlers/router_company_settings_permissions_test.go` *(novo)* | regressão no router real (`SetupRouter`): as 6 leituras exigem a permissão correta |
| `toca-core/internal/repositories/settings_p0_tenant_isolation_test.go` *(novo)* | regressão do **SQL** em Postgres descartável (harness `toca_review_qa_*`) |

Nenhum arquivo fora de `toca-core` foi modificado (o frontend `toka/` foi apenas inspecionado — §7).

---

## 2. `C6` — código vulnerável (pré-correção, `HEAD`)

```go
// toca-core/internal/repositories/webhook_postgres.go:78-81
func (r *webhookPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE core.webhooks SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL", id)
	return err
}
```

```go
// toca-core/internal/repositories/api_key_postgres.go:60-63
func (r *apiKeyPostgresRepository) Revoke(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE core.api_keys SET metadata = jsonb_set(metadata, '{is_active}', 'false'::jsonb) WHERE id = $1", id)
	return err
}
```

O tenant existia no contexto e não era repassado em nenhum nível:

```go
// toca-core/internal/services/settings_service.go:293-295  (idem :321-323)
func (s *SettingsService) DeleteWebhook(ctx context.Context, id string) error {
	return s.webhookRepo.Delete(ctx, id)
}
```

```go
// toca-core/internal/handlers/settings_handler.go:211-218  (idem :254-261)
func (h *SettingsHandler) DeleteWebhook(c *gin.Context) {
	id := c.Param("id")
	if err := h.settingsService.DeleteWebhook(c.Request.Context(), id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "webhook deleted"})   // sucesso falso: 0 linhas => 200
}
```

**Correção** (`WHERE ... AND tenant_id = $2`, 0 linhas => `sql.ErrNoRows` => 404):

```go
func (r *webhookPostgresRepository) Delete(ctx context.Context, tenantID, id string) error {
	res, err := r.db.ExecContext(ctx, "UPDATE core.webhooks SET deleted_at = NOW() WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL", id, tenantID)
	if err != nil { return err }
	affected, err := res.RowsAffected()
	if err != nil { return err }
	if affected == 0 { return sql.ErrNoRows }
	return nil
}
```

```go
func (r *apiKeyPostgresRepository) Revoke(ctx context.Context, tenantID, id string) error {
	res, err := r.db.ExecContext(ctx, "UPDATE core.api_keys SET metadata = jsonb_set(metadata, '{isActive}', 'false'::jsonb) WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL", id, tenantID)
	... // 0 linhas => sql.ErrNoRows
}
```

O handler agora lê `getTenantID(c)` e traduz `errors.Is(err, sql.ErrNoRows)` em **404** (`webhook not found` / `api key not found`). O `UpdateWebhook` já fazia certo (`AND tenant_id = $3`) e foi usado como referência.

---

## 3. `A1` — segredo write-only e guardas de leitura

**Pré-correção:** `models.go:92` — `Secret string \`json:"secret"\``; `GET /company-settings/webhooks` devolvia `whsec_…` para qualquer autenticado. As 6 leituras do grupo não tinham guarda (`router.go:145,149,152,155,159,164`):

```go
companySettings.GET("", settingsHandler.GetCompanySettings)                    // :145
companySettings.GET("/appearance", settingsHandler.GetAppearance)              // :149
companySettings.GET("/permissions", settingsHandler.GetPermissions)            // :152
companySettings.GET("/notifications", settingsHandler.GetNotifications)        // :155
companySettings.GET("/webhooks", settingsHandler.ListWebhooks)                 // :159
companySettings.GET("/api-keys", settingsHandler.ListAPIKeys)                  // :164
```

**Correção:**

1. `Secret string \`json:"-" bson:"secret"\`` (write-only).
2. Persistência preservada por projeção explícita no repositório (`webhookMetadata`), porque `Create`/`Update` gravavam `json.Marshal(webhook)` e o `json:"-"` também removeria o segredo do `core.webhooks.metadata` — quebrando a assinatura das entregas. O teste `secret_e_persistido_mas_nunca_serializado` cobre o round-trip.
3. `POST /company-settings/webhooks` devolve `WebhookEndpointCreated` (DTO plano: mesmos campos públicos + `secret`), então o segredo aparece **uma única vez** e a forma do JSON de criação não muda para o cliente.
4. Guardas adicionadas, exatamente as pedidas:

```go
companySettings.GET("",                pkgAuth.RequirePermission(permissionAdapter, "settings:manage_general"),       settingsHandler.GetCompanySettings)
companySettings.GET("/appearance",     pkgAuth.RequirePermission(permissionAdapter, "settings:manage_appearance"),    settingsHandler.GetAppearance)
companySettings.GET("/permissions",    pkgAuth.RequirePermission(permissionAdapter, "settings:manage_permissions"),   settingsHandler.GetPermissions)
companySettings.GET("/notifications",  pkgAuth.RequirePermission(permissionAdapter, "settings:manage_notifications"), settingsHandler.GetNotifications)
companySettings.GET("/webhooks",       pkgAuth.RequirePermission(permissionAdapter, "settings:manage_integrations"),  settingsHandler.ListWebhooks)
companySettings.GET("/api-keys",       pkgAuth.RequirePermission(permissionAdapter, "settings:manage_integrations"),  settingsHandler.ListAPIKeys)
```

---

## 4. Evidência — antes (vermelho)

### 4.1 Handler → service → repositório (`C6` e `A1`)

`go test ./internal/handlers/ -run 'TestDeleteWebhook|TestRevokeAPIKey|TestListWebhooks|TestCreateWebhook' -v`
(log completo: `C6-A1-core-before-red.txt`; os fakes replicam o SQL pré-correção — sem `tenant_id` e `0 linhas => nil`)

```
--- FAIL: TestDeleteWebhook_NaoApagaWebhookDeOutroTenant (0.00s)
    VAZAMENTO CROSS-TENANT: o tenant "tenant-atacante" apagou o webhook do tenant "tenant-vitima"
    (status=200 body={"message":"webhook deleted"})
--- FAIL: TestDeleteWebhook_NoOpRetorna404 (0.00s)
    0 linhas afetadas deveria responder 404, veio 200: {"message":"webhook deleted"}
--- FAIL: TestRevokeAPIKey_NaoRevogaChaveDeOutroTenant (0.00s)
    VAZAMENTO CROSS-TENANT: o tenant "tenant-atacante" revogou a API key do tenant "tenant-vitima"
    (status=200 body={"message":"api key revoked"})
--- FAIL: TestRevokeAPIKey_NoOpRetorna404 (0.00s)
    0 linhas afetadas deveria responder 404, veio 200: {"message":"api key revoked"}
--- FAIL: TestListWebhooks_NaoSerializaSecret (0.00s)
    VAZAMENTO DE SEGREDO: GET /company-settings/webhooks devolveu o signing secret:
    [{"id":"wh-1",...,"secret":"whsec_super_secreto",...}]
--- FAIL: TestCreateWebhook_DevolveSecretUmaVezEPersiste (0.00s)
    o secret reapareceu na listagem: [{"id":"wh-generated",...,"secret":"whsec_59737c9c...",...}]
```

### 4.2 Guardas de rota (`A1`) — `router.go` revertido para `HEAD`

`go test ./internal/handlers/ -run 'TestCompanySettingsReads' -v`
(log completo: `C6-A1-core-router-before-red.txt`)

```
--- FAIL: TestCompanySettingsReads_ExigemPermissao/company_settings_(geral)
    LEITURA SEM GUARDA: GET /api/v1/company-settings sem "settings:manage_general" devolveu 200: {"id":null,...,"currency":"BRL",...}
--- FAIL: .../matriz_de_permissões
    LEITURA SEM GUARDA: GET /api/v1/company-settings/permissions sem "settings:manage_permissions" devolveu 200:
    {"defaultRole":"corretor","permissions":[ ...matriz completa do tenant... ]}
--- FAIL: .../webhooks_(expõe_o_secret)
    LEITURA SEM GUARDA: GET /api/v1/company-settings/webhooks sem "settings:manage_integrations" devolveu 200:
    [{"id":"wh-teste",...,"secret":"whsec_nao_pode_vazar"...}]
--- FAIL: ... (appearance, notifications, api_keys) — idem
FAIL	github.com/oginoino/toca-core/internal/handlers	0.632s
```

### 4.3 Verificação por mutação do teste de SQL (QA Postgres)

Log completo: `C6-A1-core-sql-mutations.txt`.

| Mutação reintroduzida | Resultado |
|---|---|
| `Delete` de webhook sem `tenant_id` | `FAIL .../Delete_webhook_recusa_tenant_diferente: esperava sql.ErrNoRows (0 linhas), veio <nil>` |
| `Revoke` de API key sem `tenant_id` | `FAIL .../Revoke_api_key_recusa_tenant_diferente: esperava sql.ErrNoRows (0 linhas), veio <nil>` |
| `Revoke` escrevendo `{is_active}` (chave errada) | `FAIL .../Revoke_api_key_funciona_no_proprio_tenant: a chave do próprio tenant deveria estar inativa em metadata` |

---

## 5. Evidência — depois (verde)

### 5.1 Handlers (11 testes, 17 casos contando subtestes)

`go test ./internal/handlers/ -count=1 -run '...' -v` → log completo em `C6-A1-core-after-green.txt`

```
--- PASS: TestDeleteWebhook_NaoApagaWebhookDeOutroTenant
--- PASS: TestDeleteWebhook_DoProprioTenantFunciona
--- PASS: TestDeleteWebhook_NoOpRetorna404
--- PASS: TestRevokeAPIKey_NaoRevogaChaveDeOutroTenant
--- PASS: TestRevokeAPIKey_NoOpRetorna404
--- PASS: TestRevokeAPIKey_DoProprioTenantFunciona
--- PASS: TestListWebhooks_NaoSerializaSecret
--- PASS: TestCreateWebhook_DevolveSecretUmaVezEPersiste
--- PASS: TestCompanySettingsReads_ExigemPermissao (6 sub-casos)
--- PASS: TestCompanySettingsReads_NaoAceitamPermissaoErrada
--- PASS: TestListarWebhooks_ComPermissaoNaoVazaSecret
ok  	github.com/oginoino/toca-core/internal/handlers	0.453s
```

### 5.2 SQL contra Postgres descartável

`createdb toca_review_qa_core_p0` (host local da stack, `:54322`) e:

```
CORE_REVIEW_TEST_DATABASE_URL='postgres://postgres:postgres@localhost:54322/toca_review_qa_core_p0?sslmode=disable' \
  go test ./internal/repositories/ -count=1 -run TestSettingsP0TenantIsolation -v
```

```
--- PASS: TestSettingsP0TenantIsolation
    --- PASS: .../Delete_webhook_recusa_tenant_diferente      (deleted_at continua NULL)
    --- PASS: .../Revoke_api_key_recusa_tenant_diferente      (isActive continua true)
    --- PASS: .../Delete_webhook_funciona_no_proprio_tenant   (deleted_at preenchido)
    --- PASS: .../Delete_webhook_repetido_devolve_ErrNoRows   (404 no segundo delete)
    --- PASS: .../Revoke_api_key_funciona_no_proprio_tenant   (isActive=false JÁ na listagem da API)
    --- PASS: .../secret_e_persistido_mas_nunca_serializado   (secret no metadata; ausente no JSON da API)
ok  	github.com/oginoino/toca-core/internal/repositories	0.383s
```

Sem a env var o teste é `SKIP` (nunca toca banco não-QA); ele recusa qualquer base cujo nome não comece com `toca_review_qa_`.

### 5.3 Módulo completo

`cd toca-core && go build ./... && go test ./...` (log: `C6-A1-core-go-test-all.txt`)

```
BUILD EXIT=0
ok  	github.com/oginoino/toca-core/internal/addressverification	0.536s
ok  	github.com/oginoino/toca-core/internal/handlers	0.415s
ok  	github.com/oginoino/toca-core/internal/repositories	0.365s
ok  	github.com/oginoino/toca-core/internal/services	0.400s
```

`go vet ./...` → exit 0. `gofmt -l` limpo nos 10 arquivos tocados (não reformatei `internal/domain/core/property/types.go`, que já estava fora do gofmt antes desta mudança).

---

## 6. Achados incidentais corrigidos no mesmo SQL (e por quê)

1. **`Revoke` escrevia a chave JSON errada.** O modelo é `json:"isActive"` e nenhum consumidor lê `is_active` — a versão antiga (`jsonb_set(metadata, '{is_active}', ...)`) criava uma chave nova e deixava `isActive: true` para sempre. Ou seja: a "revogação" nunca chegava ao read model (a UI continuaria mostrando a chave como ativa). Corrigido para `{isActive}`; coberto pela asserção `IsActive == false` lida **de volta pela listagem** (`ListByTenantID`).
2. **`id` vinha `null` na listagem de API keys** (e de webhooks). O `metadata` é gravado antes do `RETURNING`, então `json.Unmarshal` deixa `ID` como `interface{}(nil)`, e o teste antigo `if k.ID == ""` nunca era verdadeiro para `nil`. Efeito prático: `GET /company-settings/api-keys` devolvia `"id": null` e a UI não conseguia revogar nenhuma chave. Corrigido com checagem nil-safe + `id` da linha como fonte de verdade.

Ambos estão na mesma linha/função que o `C6` obriga a tocar; sem eles a correção do `C6` seria "meio-threaded" (a ação de revogar/remover continuaria inoperante ou inalcançável pela UI).

---

## 7. Frontend e outros consumidores do campo `secret` (inspeção, sem alteração)

| Local | O que é | Impacto da mudança |
|---|---|---|
| `toka/src/shared/services/settings.service.ts:138` | `secret?: string` no tipo `WebhookEndpoint` (opcional) | Nenhum: o campo continua existindo no JSON **da criação** (`WebhookEndpointCreated`) |
| `toka/src/shared/pages/Settings/_constants.ts:126-127` | dados mock de demonstração com `whsec_…` (não vêm da API) | Nenhum |
| `toka/src/shared/pages/Settings/IntegrationsTab.tsx:60,200` | consome `listWebhooks()` / `createWebhook()` | Nenhum: o arquivo **não lê `.secret`** em lugar nenhum; `createWebhook` continua recebendo um objeto plano com `id`/`url`/`events`/`active`/`lastTriggered` (+ `secret`) |
| `toka/dist/assets/settings.service-*.js` | bundle buildado | Artefato; não editado |

Nenhum outro serviço lê `core.webhooks.metadata` nem o campo `secret` do webhook (grep por `core.webhooks`, `WebhookEndpoint`, `whsec` em todo o repo: só `toca-core` + migrations SQL). **O frontend não foi alterado**, conforme instruído.

---

## 8. Reprodutibilidade

```bash
cd /Users/macbookair/toca/toca-core

# 1) regressão de handler/serviço/repo
go test ./internal/handlers/ -count=1 -v

# 2) regressão de SQL (banco descartável; nome precisa começar com toca_review_qa_)
createdb -h localhost -p 54322 -U postgres toca_review_qa_core_p0
CORE_REVIEW_TEST_DATABASE_URL='postgres://postgres:postgres@localhost:54322/toca_review_qa_core_p0?sslmode=disable' \
  go test ./internal/repositories/ -count=1 -run TestSettingsP0TenantIsolation -v
dropdb -h localhost -p 54322 -U postgres toca_review_qa_core_p0

# 3) suíte do módulo
go build ./... && go test ./... -count=1
```

---

## 9. O que **não** foi feito (decisões explícitas)

1. **`WebhookRepository.GetByID(ctx, id)` continua sem `tenant_id`.** Não tem nenhum chamador no repo (código morto) e não faz parte do `C6`; alterar a assinatura dele seria escopo extra sem efeito prático. **Fica registrado como landmine**: se algum handler futuro passar a usá-lo, é leitura cross-tenant.
2. **`UpdateWebhook` continua devolvendo 200 quando 0 linhas são afetadas** (`AND tenant_id = $3` já impede escrita cross-tenant, mas o handler responde "webhook updated" mesmo assim). Não estava no pedido (`Delete`/`Revoke`), e corrigir exigiria mudar a assinatura de `Update` para distinguir "não existe" de erro. Não fiz — mesma classe de "sucesso falso" do `C6`, vale um item de follow-up.
3. **`APIKey.KeyHash` continua não indo para o storage.** `KeyHash` tem `json:"-"` e o `Create` serializa o struct direto, então o hash SHA-256 **nunca é persistido** — não existe, hoje, nenhum caminho que valide uma API key por hash (nenhum serviço lê `core.api_keys`). Não mudei o formato em repouso (fora do `C6`/`A1`); se a verificação por chave for implementada, o hash precisa entrar na persistência.
4. **Nada de frontend, migrations, gateway ou outros serviços.** As guardas novas podem exigir ajuste de UX/permissões no cliente (ver incerteza #2 abaixo).
5. **Não reformatei arquivos fora do diff** (`internal/domain/core/property/types.go` já estava fora do gofmt em `HEAD`).

---

## 10. Incertezas (verificado vs. assumido)

**Verificado por execução/leitura:**
- Cross-tenant delete/revoke e o 200 falso: reproduzidos em teste antes da correção (§4.1) e por mutação de SQL (§4.3).
- `Secret` serializado na listagem antes / ausente depois; criação continua devolvendo o segredo.
- Persistência do segredo no `jsonb` (round-trip real no Postgres) — sem isso a assinatura de webhooks quebraria com o `json:"-"`.
- Permissões exigidas por rota no router real, com papel `service` (não-root).
- `go build ./...`, `go test ./...`, `go vet ./...` verdes; `gofmt` limpo nos arquivos tocados.

**Assumido / não verificado:**
1. **Payloads em produção.** Não há dados de webhooks/API keys no banco de dev (ambas as tabelas vazias) — não validei contra linhas reais de um tenant. A projeção `webhookMetadata` lê `secret` de `metadata`; linhas antigas **têm** a chave `secret` (o `json` do modelo antigo era `secret`), então são compatíveis. Linhas cujo metadata não tenha `secret` passam a devolver `Secret: ""` (antes também, pois o unmarshal era o mesmo).
2. **Impacto funcional das guardas de leitura (importante).** `toka/src/shared/context/ThemeContext.tsx:207-208` chama `getAppearance()` e `getCompanySettings()` para **todo** usuário autenticado, e `TeamSection.tsx:33`/`AgentsContext.tsx:92` chamam `getPermissions()` para a UI de equipe. Com as guardas, papéis sem `settings:manage_*` (ex.: `corretor`, `financeiro`, `auditor`) passam a receber **403** nessas leituras — o `ThemeContext` já tem `.catch(() => null)` (degrada para o tema padrão, sem logo/aparência da empresa), mas a tela de equipe pode ficar sem a matriz. Isso é exatamente o que o `A1` pede ("RequirePermission nas leituras"); como não podia alterar o frontend, **sinalizo o efeito** para decisão de produto: se aparência/logo precisam ser públicos para o tenant, o correto é expor uma leitura pública/derivada (ex.: `GET /company-settings/public`) em vez de reabrir a rota.
3. **Matriz real persistida.** Os testes usam a matriz default do catálogo; não verifiquei a matriz gravada de um tenant real (limitação herdada do próprio relatório de revisão).
4. **`deleted_at IS NULL` no `Revoke`.** Acrescentei essa condição (o `Delete` de webhooks já a tinha) — efeito: revogar uma chave já soft-deleted devolve 404. Nenhum código em `toca-core` faz soft delete de API keys, então é inócuo hoje; é uma mudança de semântica além do estritamente pedido, sinalizada aqui.
