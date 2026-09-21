# P0 — toca-deal: C11 (documentos por tenant), C12 (assinatura), A18 (checklist)

Data: 2026-09-19. Serviço: `toca-deal`. Suíte do módulo: **verde** antes e depois.

## C11 — `GET /documents/:id` lia documentos de outro tenant

**Antes** (`internal/repositories/document_postgres.go:33-42`):
```go
func (r *documentPostgresRepository) GetByID(ctx context.Context, id string) (*document.Document, error) {
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM deal.documents WHERE id = $1 AND deleted_at IS NULL", id)...
```
Todos os irmãos (`Download`, `GetDownloadURL`, `GetExtraction`, `GetContentInternal`) checavam tenant; esta rota não.

**Depois**: `GetByID(ctx, tenantID, id)` com `WHERE id = $1 AND tenant_id = $2`, falha fechado com tenant vazio; `Update` ganhou `AND tenant_id = $3`; `DocumentService.GetByID` exige o tenant e há um helper `tenantFromContext` (fail-closed) para os caminhos que resolvem pelo contexto. Handlers passam o tenant do JWT; o worker de extração passa o tenant do payload (que já setava no ctx).

**Evidência (testes de regressão)** — `internal/services/document_p0_tenant_isolation_test.go`:
```
--- PASS: TestDocumentService_GetByID_DeniesForeignTenant
--- PASS: TestDocumentService_GetByID_FailsClosedWithoutTenant
--- PASS: TestDocumentService_GetByID_AllowsOwnTenant
--- PASS: TestDocumentService_GetFileContent_RequiresTenant
--- PASS: TestDocumentService_GetByIDWithContextTenant
```
Os testes usam fakes que **espelham o contrato do repositório** (tenant vazio e tenant divergente não encontram o documento) — antes os fakes aceitavam qualquer tenant e mascarariam a falha.

Duas asserções de testes antigos mudaram de propósito (comportamento melhor, sem vazamento de existência):
- `GetDownloadURL` cross-tenant: `access denied` → `document not found`;
- `GetFileContent` agora exige tenant no contexto.

## C12 — assinatura forjável

**Antes** (`routes.go:284` + `contract_service.go:773-787`):
```go
contracts.POST("/:id/sign", auth.RequirePermission(permissionProvider, "contracts:write"), contractHandler.Sign)
...
for i, sig := range c.Signatories {
	if sig.ID == signatoryID {                       // sem confronto com o chamador
		c.Signatories[i].Signature = signature       // string livre do corpo
```
`contracts:sign` não era usada em lugar nenhum (grep: 0 call sites).

**Depois**: rota exige `contracts:sign`; o handler passa `SignerIdentity{AccountID, Email}` do JWT; o serviço só assina se o signatário-alvo for o próprio chamador (id **ou** e-mail, case-insensitive) — inclusive no caminho idempotente de retry.

**Evidência (verificação por mutação)** — `internal/services/contract_p0_signature_identity_test.go`:
```
COM a checagem desligada (comportamento anterior):
--- FAIL: TestSignContract_RejectsForeignSignatory
    ASSINATURA FORJADA ACEITA: chamador que não é o signatário assinou o contrato
COM a checagem ligada:
ok  github.com/oginoino/toca/toca-deal/internal/services
```
Demais casos: `RejectsEmptyIdentity`, `AcceptsSignatoryByAccountID` (fluxo do e2e), `AcceptsSignatoryByEmail`, `RetryStillRequiresIdentity`.

## A18 — autoaprovação de checklist

**Antes**: `Status` só com `binding:"required"` (sem allowlist) e rota apenas com `deals:write` — o corretor aprovava os próprios documentos e destravava `ANALYSIS`/`CONTRACT` (checklist gate). `documents:validate` nunca era checada (grep: 0 call sites).

**Depois**: `binding:"required,oneof=PENDING UPLOADED APPROVED REJECTED"` e, para `APPROVED`/`REJECTED`, exige `documents:validate` via `auth.HasPermission` — **falha fechado** (sem provider, ninguém aprova; o oposto do gate de valor, que é fail-open e está registrado como achado A23).

**Evidência** — `internal/api/v1/handlers/deal_handler_checklist_p0_test.go`:
```
--- PASS: TestUpdateChecklistItemStatus_RejectsApprovalWithoutValidatePermission (APPROVED, REJECTED → 403)
--- PASS: TestUpdateChecklistItemStatus_RejectsUnknownStatus ("", APROVADO, approved, DELETE, inject → 400/422)
--- PASS: TestUpdateChecklistItemStatus_UploadDoesNotRequireValidate (UPLOADED/PENDING não passam pelo novo gate)
--- PASS: TestChecklistStatusAllowlistMatchesDomain
```

## Suíte completa do módulo (depois)
```
ok  github.com/oginoino/toca/toca-deal/internal/api/v1/handlers
ok  github.com/oginoino/toca/toca-deal/internal/domain/contract
ok  github.com/oginoino/toca/toca-deal/internal/domain/deal
ok  github.com/oginoino/toca/toca-deal/internal/domain/document
ok  github.com/oginoino/toca/toca-deal/internal/repositories
ok  github.com/oginoino/toca/toca-deal/internal/services
```
Linha de base (antes de qualquer mudança) registrada em `baseline-*.txt` na mesma pasta.
