# P0 — `C8` + `A8`/ops (toca-ops): vistoria cross-tenant (leitura **e** escrita) e guarda de permissão nas rotas de `/inspections`

**Serviço alterado:** `toca-ops` (nenhum outro serviço foi tocado).
**Achados:** `C8` (`docs/reviews/2026-09-19-permissoes-acesso-review.md` §4, linhas 246-267) e `A8`/ops (mesmo documento, §5, linhas 429-439 — linha da tabela: `toca-ops | 41 rotas | 6 com RequirePermission (só tickets) | vistorias (9)`).
**Data:** 2026-09-19

---

## 1. O que o código antigo fazia (HEAD)

```go
// toca-ops/internal/repositories/postgres/inspection_repository.go:33-42 (HEAD)
func (r *inspectionRepository) GetByID(ctx context.Context, id string) (*inspection.Inspection, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM ops.inspections WHERE id = $1 AND deleted_at IS NULL", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("inspection not found: %w", err)
	}
	...
}

// toca-ops/internal/repositories/postgres/inspection_repository.go:44-49 (HEAD)
// O UPDATE "protegido por tenant" usa o tenant DO PRÓPRIO REGISTRO:
_, err := r.db.ExecContext(ctx, "UPDATE ops.inspections SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), i.ID, i.TenantID)
```

```go
// toca-ops/internal/handlers/inspection_handler.go:119-127 (HEAD) — sem tenant, sem permissão
func (h *InspectionHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	insp, err := h.service.GetByID(c.Request.Context(), id)
	...
}

// toca-ops/internal/handlers/inspection_handler.go:144-146 (HEAD) — a escrita cross-tenant
func (h *InspectionHandler) GenerateLaudo(c *gin.Context) {
	id := c.Param("id")
	insp, err := h.service.GenerateAndAttachLaudo(c.Request.Context(), id)
	...
}
```

```go
// toca-ops/internal/handlers/router.go:91-102 (HEAD) — NENHUM RequirePermission
inspectionsGroup := secured.Group("/inspections")
{
	inspectionsGroup.POST("", inspectionHandler.Create)
	inspectionsGroup.GET("", inspectionHandler.List)
	inspectionsGroup.GET("/:id", inspectionHandler.GetByID)
	inspectionsGroup.PUT("/:id", inspectionHandler.Update)
	inspectionsGroup.DELETE("/:id", inspectionHandler.Delete)
	inspectionsGroup.POST("/:id/deductions", inspectionHandler.RecordDeductions)
	inspectionsGroup.POST("/:id/findings/:finding_id/photos", inspectionHandler.UploadFindingPhotos)
	inspectionsGroup.POST("/:id/generate-laudo", inspectionHandler.GenerateLaudo)
	inspectionsGroup.GET("/template", inspectionHandler.GetTemplate)
}
```

Cadeia do C8: `GET /inspections/:id` → `service.GetByID(ctx, id)` → `SELECT ... WHERE id = $1` (sem tenant) → **200 com a vistoria de outro tenant**.
`POST /inspections/:id/generate-laudo` → `GenerateLaudoPDF` relê por id (sem tenant) → `GenerateAndAttachLaudo` regrava `ReportURL` com `s.repo.Update(ctx, insp)`, cujo `WHERE tenant_id = $3` recebe `insp.TenantID` = **tenant do registro carregado** → **a escrita cross-tenant se completa**.

Mesmo padrão em `maintenance_repository.go:33-42` e `key_repository.go:33-42` (A8/ops): `SELECT metadata FROM ops.maintenance/ops.keys WHERE id = $1 AND deleted_at IS NULL`. Em `ops.maintenance` o efeito inclui anexos privados, que `GetByIDForOperator` converte em URL pré-assinada antes de responder.

Diff SQL bruto: `C8-ops-sql-antes-depois.txt`.

---

## 2. Correção aplicada

### 2.1 Repositório: `GetByID` escopado por tenant, fail closed

```go
// toca-ops/internal/repositories/postgres/inspection_repository.go
const inspectionGetByIDQuery = `SELECT metadata FROM ops.inspections WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL`

func (r *inspectionRepository) GetByID(ctx context.Context, tenantID, id string) (*inspection.Inspection, error) {
	tenantID = strings.TrimSpace(tenantID)
	if tenantID == "" {
		return nil, fmt.Errorf("inspection not found: tenant context required")
	}
	id = strings.TrimSpace(id)
	if id == "" {
		return nil, fmt.Errorf("inspection not found: id required")
	}
	err := r.db.QueryRowContext(ctx, inspectionGetByIDQuery, id, tenantID).Scan(&metadata)
	...
}
```

Idêntico em `maintenance_repository.go` (`maintenanceGetByIDQuery`) e `key_repository.go` (`keyGetByIDQuery`). O tenant vazio retorna **antes** de tocar o banco — não existe caminho que caia em busca sem escopo.

### 2.2 Serviço: o tenant vem do chamador, nunca do registro

`InspectionService.loadTenantInspection(ctx, tenantID, id)` é o **único** caminho de leitura por id (usado por `GetByID`, `Update`, `RecordDeductions`, `UploadFindingPhotos`, `GenerateLaudoPDF`, `GenerateAndAttachLaudo`). Falha de banco, id inexistente e tenant estrangeiro colapsam no mesmo `services.ErrInspectionNotFound` (detalhe vai para o log, não para a resposta HTTP) — sem oráculo de existência entre tenants.

`inspection.Repository.GetByID`, `maintenance.Repository.GetByID` e `key.Repository.GetByID` passaram a receber `tenantID`; as interfaces estão documentadas com o contrato de filtro + fail closed.

### 2.3 Handlers: tenant do contexto (mesmo padrão de `RecordDeductions`/`Delete`)

`GetByID` e `GenerateLaudo` agora fazem `context.GetTenantID(c.Request.Context())` → `403 "tenant context required"` se ausente, e repassam o tenant ao serviço. Os handlers que já tinham a checagem manual (`Update`, `RecordDeductions`, `Delete`) passaram a usar o `GetByID` escopado; a comparação `existing.TenantID != tenantID` virou redundante e foi removida (o repositório é a autoridade). O mesmo tratamento foi aplicado em `MaintenanceHandler` (`GetByID`, `Update`, `Delete`, `ChangeStatus`) e `KeyHandler` (`GetByID`, `Delete`, `CheckOut`, `CheckIn`), cujos serviços (`MaintenanceService.GetByID/GetByIDForOperator/Update/ChangeStatus`, `KeyService.GetByID/CheckOut/CheckIn`) repassam o tenant.

**Consequência de status code:** antes, `Update`/`Delete`/`RecordDeductions` de vistoria alheia devolviam **403** (checagem local no handler); agora devolvem **404** (mesma resposta de "não existe"), de forma consistente com `GetByID`/`GenerateLaudo`. Nenhum fluxo legítimo muda: o dono continua recebendo 200.

### 2.4 Rotas: `rentals:inspect`

```go
// toca-ops/internal/handlers/router.go (grupo `secured`, 9 rotas de /inspections)
inspectionsGroup.GET("/:id", auth.RequirePermission(permissionProvider, "rentals:inspect"), inspectionHandler.GetByID)
// ... POST/PUT/DELETE/deductions/photos/generate-laudo/template — todas com o mesmo guard
```

Permissão do catálogo backend (`pkg/auth/permission_catalog.go:74`: `rentals:inspect` "Vistorias", defaults `admin`/`operacoes`/`corretor`) — a mesma que o frontend usa para exibir "Manutenção" (`toka/src/shared/admin/nav.ts:76`) e para liberar `InspectionsContext`/`MaintenanceContext`/`KeysContext` (`can("rentals:inspect")`). O grupo `/ops/internal` (`RequireInternalKey`) **não** foi tocado; os guards de maintenance/keys/suppliers **não** foram tocados (item posterior).

### 2.5 Caminho interno que lê por id (verificado, não precisou de `GetByIDAnyTenant`)

`InspectionService.CreateScheduled` (consumidor de `deal.contract.signed`, `internal/services/contract_lifecycle_subscribers.go:43`) é o único caminho sem tenant de request. Ele **tem** o tenant no payload do evento (`insp.TenantID`), então a checagem de idempotência passou a ser `s.repo.GetByID(ctx, insp.TenantID, id)` — não foi criado nenhum método "any tenant". Nenhum outro call site precisava de leitura cross-tenant: `toca-deal` usa `GET /api/v1/ops/internal/inspections` (`pkg/clients/ops_client.go:247`), servido pelo grupo interno (inalterado), e `toca-mcp` propaga o JWT do usuário final (`toca-mcp/main.go:56-68`), portanto cai na mesma regra de permissão da UI.

---

## 3. Evidência — o teste FALHA antes e PASSA depois

### 3.1 Como o "antes" foi executado

A árvore pré-correção foi extraída sem tocar no working tree (que tem trabalho concorrente de outros agentes):

```bash
git archive HEAD | tar -x -C /tmp/toca-before
# os mesmos arquivos de teste foram copiados para /tmp/toca-before/toca-ops/internal/handlers/
# e para /tmp/toca-before/toca-ops/internal/repositories/postgres/, com UMA adaptação:
# o fake implementa a interface ANTIGA (GetByID(ctx, id)) e reproduz a query antiga
# ("WHERE id = $1", sem tenant) — a adaptação inteira está em
# docs/reviews/evidence/p0/C8-ops-before-test-adaptation.diff
cd /tmp/toca-before/toca-ops && go test ./internal/handlers/ -v
```

As asserções são idênticas nos dois lados; o que muda é só o fake (semântica do SQL antigo).

### 3.2 ANTES — saída (recortes; arquivo completo: `C8-ops-before-red.txt`)

```
=== RUN   TestInspectionHandler_GetByID_CrossTenant_IsNotFound
    Error: Not equal: expected: 404  actual: 200
    Messages: vistoria de outro tenant precisa falhar fechado (404)
    Error: "{\"success\":true,...,\"data\":{\"id\":\"insp-tenant-B\",\"tenant_id\":\"tenant-B\",
            \"property_id\":\"prop-tenant-B\",...,\"report_url\":\"https://docs.example/tenant-B/laudo.pdf\"}}"
            should not contain "prop-tenant-B"
    Messages: a resposta não pode vazar dados do tenant B
--- FAIL: TestInspectionHandler_GetByID_CrossTenant_IsNotFound (0.00s)

=== RUN   TestInspectionHandler_GenerateLaudo_CrossTenant_DoesNotWrite
    Error: Not equal: expected: 404  actual: 200
    Error: Should be zero, but was 1        <- repo.Update FOI chamado
    Messages: nenhuma escrita pode acontecer em vistoria de outro tenant
    Error: Not equal: expected: "https://docs.example/tenant-B/laudo.pdf"
                      actual  : "https://storage.example/toca-inspections/laudo.pdf?signed=1"
    Messages: o laudo do tenant B não pode ser sobrescrito
--- FAIL: TestInspectionHandler_GenerateLaudo_CrossTenant_DoesNotWrite (0.00s)

=== RUN   TestInspectionRoutes_RequireRentalsInspectPermission
[GIN] POST "/api/v1/inspections/insp-tenant-B/generate-laudo" | 200
    Error: Not equal: expected: 403  actual: 200
    Messages: rota de vistoria sem a permissão do catálogo deve ser 403
--- FAIL: TestInspectionRoutes_RequireRentalsInspectPermission (0.09s)

--- PASS: TestInspectionHandler_GetByID_OwnTenant_StillWorks
--- PASS: TestInspectionHandler_GenerateLaudo_OwnTenant_Writes
FAIL	github.com/oginoino/toca/toca-ops/internal/handlers	0.975s
```

(O `200` no `POST .../generate-laudo` de `insp-tenant-B` com token do tenant A é a escrita cross-tenant do C8 acontecendo de fato.)

**SQL real (Postgres descartável `toca_review_qa_ops_p0`)** — o mesmo teste de repositório contra a árvore antiga:

```
=== RUN   TestOpsP0TenantIsolation
    tenant_scope_postgres_test.go:117: C8 inspection: registro de outro tenant foi devolvido
    tenant_scope_postgres_test.go:121: A8 maintenance: registro de outro tenant foi devolvido
    tenant_scope_postgres_test.go:125: A8 key: registro de outro tenant foi devolvido
--- FAIL: TestOpsP0TenantIsolation (0.10s)
```

E a query antiga direto no `psql` (chamador do tenant A, `WHERE` só por id) devolve a linha do tenant B com o `report_url` da vítima — `C8-ops-postgres-sql.txt` §2.

### 3.3 DEPOIS — saída (arquivo completo: `C8-ops-after-green.txt`)

```
$ cd /Users/macbookair/toca/toca-ops && go build ./...     # exit 0, sem saída

=== RUN   TestInspectionHandler_GetByID_CrossTenant_IsNotFound
--- PASS: TestInspectionHandler_GetByID_CrossTenant_IsNotFound (0.00s)
=== RUN   TestInspectionHandler_GetByID_OwnTenant_StillWorks
--- PASS: TestInspectionHandler_GetByID_OwnTenant_StillWorks (0.00s)
=== RUN   TestInspectionHandler_GetByID_EmptyTenant_Forbidden
--- PASS: TestInspectionHandler_GetByID_EmptyTenant_Forbidden (0.00s)
=== RUN   TestInspectionHandler_GenerateLaudo_CrossTenant_DoesNotWrite
--- PASS: TestInspectionHandler_GenerateLaudo_CrossTenant_DoesNotWrite (0.00s)
=== RUN   TestInspectionHandler_GenerateLaudo_OwnTenant_Writes
--- PASS: TestInspectionHandler_GenerateLaudo_OwnTenant_Writes (0.00s)
=== RUN   TestInspectionHandler_Update_CrossTenant_IsNotFound
--- PASS: TestInspectionHandler_Update_CrossTenant_IsNotFound (0.00s)
=== RUN   TestInspectionHandler_Delete_CrossTenant_IsNotFound
--- PASS: TestInspectionHandler_Delete_CrossTenant_IsNotFound (0.00s)
=== RUN   TestInspectionHandler_RecordDeductions_CrossTenant_IsNotFound
--- PASS: TestInspectionHandler_RecordDeductions_CrossTenant_IsNotFound (0.00s)
=== RUN   TestInspectionRoutes_RequireRentalsInspectPermission
--- PASS: TestInspectionRoutes_RequireRentalsInspectPermission (0.14s)
=== RUN   TestGenerateLaudoRoute_RequiresRentalsInspectPermission
--- PASS: TestGenerateLaudoRoute_RequiresRentalsInspectPermission (0.09s)
ok  	github.com/oginoino/toca/toca-ops/internal/handlers	0.589s
=== RUN   TestGetByIDQueriesAreTenantScoped  (ops.inspections | ops.maintenance | ops.keys)
--- PASS: TestGetByIDQueriesAreTenantScoped (0.00s)
=== RUN   TestGetByIDFailsClosedWithoutTenant
--- PASS: TestGetByIDFailsClosedWithoutTenant (0.00s)
ok  	github.com/oginoino/toca/toca-ops/internal/repositories/postgres	0.091s
```

Testes de serviço novos (todos PASS em `internal/services`):
`TestInspectionService_GetByID_RejectsForeignTenantAsNotFound`, `TestInspectionService_GetByID_FailsClosedWithoutTenant`, `TestInspectionService_Update_RejectsForeignTenant`, `TestRecordDeductions_RejectsForeignTenant`, `TestMaintenanceService_GetByIDForOperator_RejectsForeignTenant`, `TestMaintenanceService_ChangeStatus_RejectsForeignTenant`, `TestKeyService_GetByID_RejectsForeignTenant`, `TestKeyService_GetByID_FailsClosedWithoutTenant`, `TestKeyService_CheckOut_RejectsForeignTenant`.

### 3.4 Prova no SQL real (Postgres descartável)

```
$ createdb toca_review_qa_ops_p0            # QA DB, nome obrigatório toca_review_qa_*
$ cd toca-ops && OPS_REVIEW_TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:54322/toca_review_qa_ops_p0?sslmode=disable' \
    go test ./internal/repositories/postgres/ -count=1 -v
=== RUN   TestOpsP0TenantIsolation
--- PASS: TestOpsP0TenantIsolation (0.04s)
--- PASS: TestGetByIDQueriesAreTenantScoped (0.00s)
--- PASS: TestGetByIDFailsClosedWithoutTenant (0.00s)
ok  	github.com/oginoino/toca/toca-ops/internal/repositories/postgres	0.194s
```

O teste insere uma vistoria/chamado/chave do tenant B e verifica que `GetByID(ctx, tenantA, id)` retorna erro "not found" (e não um erro genérico de SQL — a asserção exige a mensagem), que tenant vazio/em branco falha fechado com "tenant context required", e que o dono continua lendo. Sem `OPS_REVIEW_TEST_DATABASE_URL` o teste é `t.Skip` (a suíte padrão segue hermética). Saída completa: `C8-ops-postgres-sql.txt`.

---

## 4. Suíte completa do módulo (obrigatória)

```
$ cd /Users/macbookair/toca/toca-ops && go build ./... && go test ./... -count=1
?   	github.com/oginoino/toca/toca-ops/cmd/server	[no test files]
ok  	github.com/oginoino/toca/toca-ops/internal/handlers	0.649s
?   	github.com/oginoino/toca/toca-ops/internal/models/inspection	[no test files]
?   	github.com/oginoino/toca/toca-ops/internal/models/key	[no test files]
?   	github.com/oginoino/toca/toca-ops/internal/models/maintenance	[no test files]
?   	github.com/oginoino/toca/toca-ops/internal/models/supplier	[no test files]
ok  	github.com/oginoino/toca/toca-ops/internal/models/ticket	0.251s
ok  	github.com/oginoino/toca/toca-ops/internal/repositories/postgres	0.229s
ok  	github.com/oginoino/toca/toca-ops/internal/services	0.895s
```

Arquivo: `C8-ops-go-test-all.txt`. Todos os testes pré-existentes continuam passando; os dois ajustes em testes antigos foram: `GetByID` dos fakes in-memory agora recebe/filtra por tenant (espelhando o SQL) e as chamadas de teste passaram o tenant.

---

## 5. Arquivos alterados

| Arquivo | Mudança |
|---|---|
| `toca-ops/internal/repositories/postgres/inspection_repository.go` | `GetByID(ctx, tenantID, id)` com `tenant_id = $2` + fail closed; query em const documentada |
| `toca-ops/internal/repositories/postgres/maintenance_repository.go` | idem (`A8`/ops) |
| `toca-ops/internal/repositories/postgres/key_repository.go` | idem (`A8`/ops) |
| `toca-ops/internal/models/inspection/repository.go` | contrato de `GetByID` documentado (tenant obrigatório) |
| `toca-ops/internal/models/maintenance/repository.go` | idem |
| `toca-ops/internal/models/key/repository.go` | idem |
| `toca-ops/internal/services/inspection_service.go` | `ErrInspectionNotFound`; `loadTenantInspection`; `GetByID`/`Update`/`RecordDeductions`/`UploadFindingPhotos`/`CreateScheduled` com tenant do chamador (ou do payload do evento, no caminho interno) |
| `toca-ops/internal/services/laudo_pdf.go` | `GenerateLaudoPDF`/`GenerateAndAttachLaudo` recebem o tenant; portão de tenant antes de renderer/storage |
| `toca-ops/internal/services/maintenance_service.go` | `GetByID`/`GetByIDForOperator`/`ChangeStatus` com tenant; `Update` relê escopado |
| `toca-ops/internal/services/key_service.go` | `GetByID`/`CheckOut`/`CheckIn` com tenant |
| `toca-ops/internal/handlers/inspection_handler.go` | `GetByID` e `GenerateLaudo` leem o tenant do contexto; demais rotas repassam o tenant; `errors.Is(ErrInspectionNotFound)` → 404 |
| `toca-ops/internal/handlers/maintenance_handler.go` | `GetByID` lê o tenant; `Update`/`Delete`/`ChangeStatus` repassam |
| `toca-ops/internal/handlers/key_handler.go` | `GetByID` lê o tenant; `Delete`/`CheckOut`/`CheckIn` repassam |
| `toca-ops/internal/handlers/router.go` | `auth.RequirePermission(permissionProvider, "rentals:inspect")` nas 9 rotas de `/inspections` |
| `toca-ops/internal/handlers/inspection_tenant_isolation_test.go` *(novo)* | regressão handler→service→repositório (8 casos) + fake que espelha o SQL escopado |
| `toca-ops/internal/handlers/router_inspection_permission_test.go` *(novo)* | regressão no router real (`SetupRouter`) com JWKS/JWT RS256 e permission provider reais: sem `rentals:inspect` → 403; com a permissão → 404 cross-tenant / 200 no próprio tenant |
| `toca-ops/internal/repositories/postgres/tenant_scope_test.go` *(novo)* | queries das 3 tabelas precisam conter `tenant_id = $2`; fail closed sem tenant (sem banco) |
| `toca-ops/internal/repositories/postgres/tenant_scope_postgres_test.go` *(novo)* | prova em Postgres descartável (`toca_review_qa_ops_p0`, skip sem env) |
| `toca-ops/internal/services/inspection_service_test.go`, `inspection_deductions_test.go`, `inspection_upload_test.go`, `contract_lifecycle_subscribers_test.go`, `maintenance_service_test.go`, `key_service_test.go` *(novo)* | fakes com semântica de tenant + 9 testes de isolamento |

Nenhum arquivo fora de `toca-ops` foi modificado (o frontend foi apenas lido para confirmar a permissão).

---

## 6. Riscos residuais / não verificado

1. **`gestor` e a matriz persistida (não verificado).** O default do backend para `rentals:inspect` é `admin`/`operacoes`/`corretor`; o default do frontend inclui `gestor` (uma das 46 divergências do §1 do review). Quem decide em runtime é a matriz salva em `core.role_permissions` do tenant — não inspecionei o conteúdo real de nenhum tenant. Se a matriz de um tenant não conceder `rentals:inspect` a `gestor`, um gestor que hoje usa a API de vistorias passará a receber 403 (a tela correspondente já era invisível para ele no frontend). Ação recomendada antes do deploy: conferir a matriz dos tenants ativos ou incluir `gestor` no default do catálogo backend, como item separado.
2. **`Delete` continua sem tenant no `WHERE`** (`ops.inspections`, `ops.maintenance`, `ops.keys`): o handler só chama `Delete` depois de um `GetByID` escopado, então não há caminho de escrita cross-tenant conhecido, mas o SQL em si não tem o backstop. Fora do escopo pedido (item 1 falava só de `GetByID`) — vale um follow-up.
3. **`/ops/internal` (A8/ops, superfície interna)** permanece como está, por instrução explícita: `RequireInternalKey` + `tenant_id` vindo da query string. Não é mitigação de tenant, é o desenho atual daquele grupo.
4. **Outros guards (maintenance/keys/suppliers)**: não adicionados (item posterior). As rotas de manutenção/chaves seguem sem `RequirePermission` — apenas o isolamento de tenant foi corrigido.
5. **403 → 404** em `Update`/`Delete`/`RecordDeductions` de vistoria alheia (ver §2.3) é mudança de contrato observável para clientes que diferenciem os dois códigos; nenhum consumidor no monorepo diferencia (o frontend trata qualquer erro como falha).
6. **Erros de banco agora aparecem como 404** em `GET/POST /inspections/:id` (o detalhe vai para o log via `log.Printf`). Trade-off deliberado: sem isso, a mensagem de erro distinguiria "não existe" de "existe em outro tenant". Um erro de infraestrutura deixa de ser 500 nessas rotas; a investigação passa a depender do log.

## 7. Comandos exatos usados

```bash
# pós-correção
cd /Users/macbookair/toca/toca-ops && go build ./... && go test ./... -count=1

# prova SQL (Postgres descartável já existente no stack local, porta 54322)
cd /Users/macbookair/toca/toca-ops && \
  OPS_REVIEW_TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:54322/toca_review_qa_ops_p0?sslmode=disable' \
  go test ./internal/repositories/postgres/ -count=1 -v

# antes (árvore pristina, sem tocar no working tree)
git archive HEAD | tar -x -C /tmp/toca-before
# (+ arquivos de teste adaptados à interface antiga, ver §3.1)
cd /tmp/toca-before/toca-ops && go test ./internal/handlers/ -v
cd /tmp/toca-before/toca-ops && \
  OPS_REVIEW_TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:54322/toca_review_qa_ops_p0?sslmode=disable' \
  go test ./internal/repositories/postgres/ -run TestOpsP0TenantIsolation -count=1 -v
```

## 8. Anexos

| Arquivo | Conteúdo |
|---|---|
| `C8-ops-before-red.txt` | saída completa dos testes na árvore pré-correção (handlers) |
| `C8-ops-before-test-adaptation.diff` | diff exato entre o teste atual e a variante "antes" (só o fake) |
| `C8-ops-after-green.txt` | saída completa dos testes novos (handlers + repositório) na árvore corrigida |
| `C8-ops-sql-antes-depois.txt` | as três queries `GetByID`, antes e depois |
| `C8-ops-postgres-sql.txt` | provas no Postgres: psql antes/depois + teste de repositório antes/depois |
| `C8-ops-go-test-all.txt` | `go build ./... && go test ./... -count=1` do módulo `toca-ops` |
