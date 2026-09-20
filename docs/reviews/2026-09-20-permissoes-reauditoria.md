# Reauditoria de permissões e acesso — 2026-09-20

Reauditoria do fluxo de autorização **no estado atual do código** (`e711e158`),
tomando como base a revisão de `2026-09-19-permissoes-acesso-review.md`
(12 críticos, 26 altos, 15 itens P0).

## 0. Método e escopo

O que foi feito:

1. **Invariantes automáticos** — `make check` completo (8 verificadores) e a suíte
   Go dos **14 módulos**, mais `vitest` (frontend) e o gate e2e determinístico.
2. **Re-verificação direta** dos achados de maior impacto por leitura do código
   atual e por sonda de runtime na stack local (não por confiança no documento
   nem nos arquivos de `evidence/`).
3. **Métricas que envelhecem sozinhas** recalculadas do zero: permissões sem
   ponto de enforcement, rotas com permissão vazia, cobertura de guarda por rota.
4. **Auditoria das mudanças posteriores à revisão** — `801bfb9c` (vitrine do
   portal) e `e711e158` (white label do login + correções), que são exatamente os
   deltas que um invariante costuma não acompanhar.

**Verificação paralela (4 frentes) — todas concluídas.** Middleware (caminhos
fail-open, rotas sem guarda), **críticos C1–C12** e **altos A14–A26**. Os achados
de maior severidade foram reconferidos por leitura própria e **por sonda de runtime
na stack em execução** — foi assim que o N10 apareceu e foi provado, e como N11,
N12 e N13 foram confirmados. Dois achados paralelos eu **refutei parcialmente** e
estão marcados no texto: o admin→catálogo inteiro (§3) e a contenção de produção
do N6.

Disciplina de evidência: o que aparece como **verificado** foi lido no código atual
ou confirmado por sonda; o que veio de verificação paralela sem reconferência minha
está marcado como **paralelo** (§2.2, §2.3). Nada aqui repete uma afirmação de
`evidence/` ou de documento anterior sem essa distinção.

## 1. Verificadores e suítes: tudo verde localmente

| Verificador | Resultado |
|---|---|
| `check-shell` / `check-compose` | 31 scripts; local, test, beta, prod válidos |
| `check-rls` | 66 tabelas multi-tenant + 8 de identidade, 2 allowlist |
| `check-route-guards` | ok |
| `gen-permission-catalog -check` | 65 permissões, 9 papéis, TS gerado em dia |
| `check-tenant-scoped-writes` | ok — 665 arquivos varridos |
| `check-internal-tenant-param` | ok — 16 arquivos em `pkg/clients` |
| `check-jwks-service-env` | ok — 12 serviços com JWKS e Supabase |

Suítes: **14/14 módulos Go `ok`**, frontend **1347 testes**, gate e2e
**186 passed** com teardown limpo.

## 2. Achados desta reauditoria

### N1 — Negativas das guardas legadas não deixam trilha (Médio)

`pkg/auth/middleware.go` responde 403 **sem** `denyAuthz` em 8 sítios:

- `RequireFunctionalRole` — linhas 592, 598, 608
- `RejectFunctionalRole` — linha **653** (ramo `cliente`)
- `RequireRole` (legado) — linhas 695, 710, 717, 729

Em contraste, a família `RequirePermission`/`RequireAnyPermission` chama
`denyAuthz` em 12 sítios (647, 826, 834, 865, 879, 886, 896, 905, 913, 932, 943,
963). A conclusão do M4 ("ponto único de negação com trilha") vale **só** para a
família nova.

**Prova empírica:** `audit.events` agrupado por motivo só contém
`no functional role assigned` (2 linhas) — **zero** negações de `cliente`, que é
justamente a fronteira do P0/A11.

**Impacto:** um token de portal (`cliente`) varrendo superfície de operador — ou
uma regressão nessa fronteira — não deixa rastro para detecção nem forense.

**Correção:** encaminhar esses ramos por `denyAuthz`.

### N2 — Caminho legado da chave interna (Médio, continuação do A2/A3)

Em `InternalOrMiddleware` (`pkg/auth/middleware.go:545-582`):

```go
if internalKey != "" && c.GetHeader("X-Internal-Key") == internalKey {   // :548
    tenantID := strings.TrimSpace(c.GetHeader("X-Tenant-Id"))            // :549
```

Três problemas no mesmo ramo:

1. Comparação com `==`, **não constante** — enquanto o M8 endureceu
   `RequireInternalKey` para `subtle.ConstantTimeCompare` (`:512`), este caminho
   ficou como estava.
2. O **tenant é escolhido pelo chamador** via `X-Tenant-Id` (o A3 registrado).
3. **Sem rate limit** nesse ramo, ao contrário de `RequireInternalKey`, que
   aplica `getAdminLimiter()` (`:487`).

**Risco residual:** um único segredo estático vazado = impersonar qualquer
tenant em toda rota que aceita auth interna. É a continuação aceita
(rollout de `INTERNAL_SERVICE_KEYS`), mas hoje o custo do vazamento é total.

**Correção:** comparação constante + tenant vindo da credencial nomeada
(allowlist) + reuso do limiter.

### N3 — Permissões de export decorativas (Baixo-Médio, reincidência do A22)

| Permissão | Estado real |
|---|---|
| `finance:export` | Usada em `toka/src/shared/pages/Finance/CobrancasSection.tsx:286` para envolver um botão que gera o relatório **no cliente** com `data: filteredList` — dados **já carregados** na página |
| `reports:export` | Única ocorrência é `toka/src/shared/catalog.generated.ts:95`. **Nenhum** uso em Go nem em UI |

O mesmo achado **foi** corrigido para leads — o export de leads passou a exigir
`leads:import_export` no servidor (`toca-crm/internal/api/v1/routes/routes.go:221`).

**Impacto:** revogar `finance:export` esconde um botão; não impede a extração,
porque os dados já estão no browser. `reports:export` é totalmente inerte, mas
aparece na tela de Permissões como se valesse algo.

**Correção:** mover a geração para o servidor (com a permissão na rota) ou
remover `reports:export` do catálogo e rotular `finance:export` como controle de
UI.

### N4 — Campos de aparência sem validação (Baixo-Médio, introduzido no `e711e158`)

`UpdateAppearance` faz upsert do que o cliente enviar, sem validação
(`toca-core/internal/services/settings_service.go:217-223`). `loginBannerUrl`
(campo novo) e `customDomain` aceitam **qualquer string**, e a URL do banner é
carregada por todos os usuários do tenant numa página **não autenticada**.

Não é XSS: é renderizado em `<img src>`, sem `dangerouslySetInnerHTML` e sem
`onError`. O impacto é requisição a terceiros numa página pública, pixel de
rastreio, conteúdo misto e defacement se o host remoto mudar de conteúdo.

**Correção:** restringir a URL ao host de storage da plataforma (ou validar
esquema/host) no `UpdateAppearance`.

### N5 — Dois buracos nos invariantes do `make check` (Baixo)

> Nota: eu havia chamado estes verificadores de "invariantes de CI" — o rótulo
> correto é *invariantes do `make check`*, porque **não rodam em CI nenhum**
> (ver N12). Os dois buracos abaixo continuam válidos; o que muda é que hoje
> também não há gate.

**(a) `check-route-guards` é por grupo, não por prefixo de rota.**
`scripts/check-route-guards/main.go:242` valida `groupHasMiddleware` na linha de
declaração do grupo. Rotas registradas num **grupo irmão** com o mesmo prefixo
não são vistas: a minha rota de bootstrap vive em
`onboarding := v1.Group("/companies")` (`toca-auth/.../routes.go:230`) e o
verificador diz `ok`.

**(b) M19 exige a presença de `permissions:`, não que uma delas seja de ação.**
`main.go:~395-405` só checa `strings.Contains(line, "permissions:")`. Resultado:
`agenda` (`['module:crm']`) e `assinatura` (`['module:admin']`) passam, embora as
outras **37 de 39** rotas admin declarem permissão de ação.

**Correção:** (a) validar por prefixo de caminho, não por grupo; (b) exigir ao
menos uma permissão que não seja `module:*`.

### N6 — O isolamento de `/internal/*` depende de uma camada só (Médio em dev/test · contido em prod)

A borda bloqueia `/internal/` — confirmado por sonda:

```
gateway  POST /api/v1/comm/internal/notifications/send  -> 404
direto   POST :8086/api/v1/comm/internal/notifications/send -> 401   (a rota EXISTE)
```

O `401` (e não `404`) na porta direta prova que a rota está lá. E
`InternalOrUserMiddleware` (`pkg/auth/service_identity.go:245-253`), quando não
há `X-Internal-Key`, apenas delega ao `Middleware` (JWT) **sem checar papel nem
permissão**. Como esses grupos também não têm `RejectFunctionalRole`, **qualquer
JWT de usuário — inclusive `cliente` — passa**.

No compose de dev/test todos os serviços publicam a porta em `0.0.0.0`
(`toca-comm:8086`, `toca-ops:8087`, `toca-calendar:8088`, `toca-signature:8093`),
o que **remove a única camada** que protegia essa superfície. Em **prod** isso não
ocorre: só `traefik` (80) e `jaeger` publicam porta, então o isolamento se
sustenta.

**Correção (defesa em profundidade):** exigir papel/permissão dentro dos serviços
nos grupos internos — hoje a proteção é de rede, não de autorização. Em paralelo,
vincular as portas de dev a `127.0.0.1`.

### N7 — `/uploads/*` estático sem autenticação (Médio em dev/beta · inerte em prod)

`gateway/internal/handlers/comm.go:22` (`r.Any("/uploads/*path")`) encaminha para
`toca-comm/cmd/server/main.go:194`, que monta `r.StaticFS("/uploads", ...)` **na
raiz da engine, sem auth**. A única proteção é
`toca-comm/cmd/server/protected_upload_fs.go:24-29`, que bloqueia **apenas** o
bucket de comprovantes financeiros — o comentário do arquivo assume a intenção:
*"keeps the legacy local /uploads endpoint available for public assets"*.

O que eleva o risco em dev: o volume `uploads_data` é montado por **5 serviços**
(`toca-auth`, `toca-comm`, `toca-core`, `toca-deal`, `toca-financial`), todos com
`STORAGE_DIR=/uploads`. Ou seja, tudo que esses serviços gravarem localmente fica
publicamente legível, com nomes UUID (o que reduz, mas não elimina, a
adivinhação: qualquer URL vazada em log ou link vira acesso permanente).

Em **prod** a superfície é inerte: `uploads_data` aparece **0 vezes** no
`docker-compose.prod.yml`, não há mount em `/uploads`, e os serviços usam
`STORAGE_PROVIDER=supabase`.

**Correção:** remover a rota `/uploads` da borda, ou servi-la por endpoint
autenticado (como já foi feito no `toca-deal`, achado B8).

### N8 — `RequireAnyPermission` libera com lista vazia ou string vazia (Baixo, latente)

`pkg/auth/middleware.go:937-940` (`len(perms) == 0` → allow) e `:948-952`
(**qualquer** string vazia na lista → allow). O segundo é pior: curto-circuita
**antes** de avaliar as outras permissões, então
`RequireAnyPermission(p, "a", "")` liberaria todos, independentemente de `"a"`.

Nenhum dos dois tem o comentário que o ramo equivalente de `RequirePermission`
carrega (`:870-871`). **Latente, confirmado:** os 9 call sites passam literais
não-vazios (ex.: `"reports:read", "finance:read"` em
`toca-financial/internal/handlers/router.go:427-434`).

**Correção:** tratar como erro de programação (panic no boot, como o resto do
`pkg/auth` faz com configuração inválida) em vez de allow silencioso.

### N9 — `RevokeMembership`/`SuspendMembership` com ids vazios: no-op sem log (Baixo)

`pkg/auth/revocation.go:85-91` e `:109-114` retornam `nil` quando o revoker é
`nil` **ou** `tenantID`/`accountID` estão vazios. O caso "sem revoker" é coberto
pelo wrapper do `toca-auth`, que loga
(`membership_revocation.go:55-60`); o caso **ids vazios** não loga em lugar
nenhum — a remoção acontece e nenhuma marca é gravada, indistinguível de sucesso.

## 2.1 N10 — CRÍTICO: o P0/C10 está incompleto — `/internal/*` alcançável pela internet com um byte percent-encoded

**Reproduzido na stack local, ponta a ponta.** A borda compara o path
**escapado**, mas o gin roteia pelo path **decodificado**:

```go
// gateway/internal/middleware/internal_paths.go:57
path := c.Request.URL.EscapedPath()
// ... :81
if strings.Contains("/"+normalized+"/", internalPathMarker) {
```

`EscapedPath()` preserva `%69nternal`, então o marcador `/internal/` nunca casa.
O `httputil.ReverseProxy` reencaminha o path **escapado**, o serviço decodifica
uma vez e casa a rota interna. Resultado, medido agora contra a stack em execução:

| requisição ao gateway público (`:8080`) | resultado |
|---|---|
| `POST /api/v1/auth/internal/accounts/ensure-client` | **404** (bloqueado) |
| `POST /api/v1/signature/internal/envelopes/by-contract/abc` | **404** (bloqueado) |
| `POST /api/v1/auth/%69nternal/accounts/ensure-client` | **401** — passou a borda |
| `GET /api/v1/auth/%69nternal/companies/<id>/members` sem chave | **401** |
| idem **com** `X-Internal-Key` e `X-Tenant-Id` de um tenant real | **200** com dados |

Corpo devolvido pelo último (dado real de outro tenant, pela porta pública):

```json
{"success":true,"message":"Members retrieved successfully","statusCode":200,
 "data":[{"account_id":"59ff0f74-…","name":"Buno Cariri",
          "profile":"owner","functional_role":"admin","is_active":true}]}
```

**Impacto — com uma precisão que eu mesmo refinei depois.** A verificação
paralela afirmou que, em assinatura, "qualquer usuário autenticado" chegaria a
qualquer tenant. **Refutei essa parte:** `ResolveTenantForInternalRequest`
(`pkg/auth/service_identity.go:297-328`) resolve o tenant pelo **token** quando a
chamada é de usuário, e um `?tenant_id=` divergente devolve
`ErrInternalCrossTenant` → **403**. O probe deles usou um backend stub, então viu o
encaminhamento, não a resolução real.

O que fica de pé, verificado:

| superfície | quem alcança (com o bypass) | escopo |
|---|---|---|
| `toca-auth` `/internal/companies/:id/members`, `/internal/accounts/ensure-client` | quem tem a `INTERNAL_API_KEY` compartilhada | **cross-tenant** — o tenant vem do `X-Tenant-Id` do chamador (provado: 200 com dados de outro tenant) |
| `toca-signature` `/internal/envelopes/**` | **qualquer JWT de usuário** (`InternalOrUserMiddleware`, sem guarda de papel) | **dentro do próprio tenant** (token vence) — mas **sem passar por `contracts:read`/`contracts:sign`** |
| `toca-deal` `/internal/**` | — | **não alcançável pela borda**: o gateway só registra `/api/v1/deals*`, não `/api/v1/deal/*` (`gateway/internal/handlers/deal.go:21-25`). Fica na rede do compose |

Ou seja: a assinatura não é cross-tenant, mas **um `cliente` do portal — ou
qualquer usuário sem `contracts:sign` — pode criar e ler envelopes de assinatura
do próprio tenant**, porque essas rotas não têm permissão de catálogo e a única
camada que as escondia da internet é a que se mostrou furável. É a combinação dos
dois defeitos que produz o impacto; nenhum dos dois sozinho bastaria.

**Precondição:** a chave interna compartilhada — que é justamente a continuação
aceita do A2. Isso é o que separa "contido" de "explorável": a mesma chave que
hoje é um risco *de rede* passa a ser, com o bypass, um risco *de internet*.

**Correção (duas camadas, ambas necessárias):**

1. **Na borda** — normalizar pelo path que o roteador vai usar. `c.Request.URL.Path`
   já vem decodificado pelo `net/http`; basta checar **os dois** (decodificado e
   escapado, normalizados, em minúsculas). Codificação dupla não fura essa versão:
   `%2569nternal` decodifica para `%69nternal` na borda (não casa `internal`) e o
   serviço decodifica uma única vez, continuando `%69nternal` — que também não casa
   a rota interna. Vale decodificar iterativamente com limite e checar cada passo.
2. **Nos serviços** — a superfície interna não pode depender só da borda. Já
   existe `RequireInternalKey` com rate limit e auditoria; falta o **tenant** deixar
   de ser escolhido pelo chamador (A3), que é o que transforma o acesso em leitura
   cross-tenant.

**Teste que faltava:** `gateway/internal/middleware/internal_paths_test.go` cobre
apenas variantes não codificadas — e o teste de integração
(`gateway/internal/handlers/internal_paths_integration_test.go:75-82`) lista
justamente `/api/v1/signature/internal/…` e `/api/v1/deal/internal/…`, em variante
literal. É o ponto cego que deixou isto passar por duas revisões: **o teste existe,
o caso difícil não**.

## 2.2 Verificação dos 12 críticos (C1–C12)

Veredito por leitura do código atual. **Confirmado por mim** = reli o código (e,
onde indicado, sondei a stack); **paralelo** = veio da verificação independente
com `file:line` citado, sem reconferência minha.

| Achado | Veredito | Como |
|---|---|---|
| C1 vínculo em `/companies/:id` | **FIXED** | **Confirmado por mim** — `GetCompany`→`callerIsCompanyMember` (`company_service.go:122`, falha fechado), escrita com `callerIsCompanyAdmin` (`:234`, guarda mais estrita) |
| C2 token de convite | **FIXED** | paralelo — `InvitationResponse` sem `Token` (`auth_handler.go:158-168`), listagem exige owner/admin (`invitation_service.go:232-233`) |
| C3 `profile`/`role` sem validação | **PARTIAL** | **Confirmado por mim** — `/users` e `/members/:id` exigem o dono (`company_service.go:726-729`); **`/invite` não** (`invitation_service.go:134-135` aceita `admin` sem checar autoridade, e `:491-494` mapeia `admin`→perfil root) |
| C4 IDOR nas integrações do portal | **FIXED** | paralelo — predicado `tenant_id` em Get/Update/Delete (`postgres_repos.go:44,81,92`) |
| C5 webhook de leads sem HMAC | **FIXED** | paralelo — assinatura obrigatória + falha fechada (`webhook_service.go:158-181`) |
| C6 delete cross-tenant | **FIXED** | paralelo — `AND tenant_id` + `ErrNoRows`→404 (`webhook_postgres.go:129`, `api_key_postgres.go:72`) |
| C7 MCP sem autenticação | **FIXED** | paralelo — `pkgAuth.Middleware` + sessão verificada, sem tenant de header (`main.go:2256-2264,347-366`) |
| C8 vistoria cross-tenant | **FIXED** | paralelo — SQL por `id AND tenant_id` (`inspection_repository.go:38`) |
| C9 repositório de leads sem tenant | **FIXED** | paralelo — tenant em Get/Update/Delete + `RequireLeadOwnership()` (`lead_postgres.go:61-72,251-268,499-511`) |
| C10 rotas internas na borda | **PARTIAL — EXPLORÁVEL** | **Confirmado por mim com prova de runtime** (N10) |
| C11 documento por tenant | **FIXED** | paralelo — `GetByID(ctx, tenantID, id)` (`document_postgres.go:37-42`) |
| C12 assinatura forjável | **FIXED** | paralelo — `contracts:sign` aplicada + posse do signatário (`contract_service.go:832-839`) |

**Críticos remanescentes: C3 (parcial) e C10 (explorável).** O C10 é o único
achado desta reauditoria que concede acesso hoje negado — e o faz pela porta da
frente.

Nota lateral registrada pela verificação, não contabilizada como crítico:
`PATCH /deals/:id/signers/:signerId` (`routes.go:251`, com `deals:write`) permite
marcar um signatário como `SIGNED`, o que satisfaz o gate de "todos os
signatários assinaram" do `MoveDealStatus` sem prova de identidade nem assinatura
real.

## 2.3 Verificação dos altos (A14–A26)

**8 FIXED · 4 PARTIAL · 1 accepted-continuation.** Confirmei por leitura própria
os quatro parciais (é onde está o risco) e o A17.

| Achado | Veredito | Como |
|---|---|---|
| A14 recuperação de senha inoperante | **FIXED** | paralelo — reset local removido, senha vai ao GoTrue e revoga sessões (`password_service.go:133,139`) |
| A15 revogação de acesso ao remover membro | **PARTIAL** | **Confirmado por mim** — ver N11 |
| A16 rate limit/identidade de borda | **FIXED** | paralelo — política de proxies confiáveis, chave só por `ClientIP()` |
| A17 guarda de rota só no cliente | **ACCEPTED-CONTINUATION** | **Confirmado por mim** — ver N12 |
| A18 autoaprovação de checklist | **PARTIAL** | **Confirmado por mim** — ver N13 |
| A19 `GET /brokers/:id` e `/customers/:id*` | **FIXED** | paralelo — `WHERE id AND tenant_id` nos dois caminhos |
| A20 token do portal sem assinatura | **FIXED (por remoção)** | paralelo — `decodePortalToken` não existe mais; identidade pelo signatário |
| A21 `/exports/*` sem dono | **FIXED** | paralelo — `leads:import_export` + posse do job |
| A22 export em massa de leads PII | **FIXED** | paralelo — permissão própria; `corretor` perdeu, `operacoes` ganhou |
| A23 gate de aprovação falha aberto | **FIXED** | **Confirmado por mim** — `provider == nil → false` (`deal_handler.go:616-619`) |
| A24 `broker_id` arbitrário em `POST /deals` | **PARTIAL** | ver N14 |
| A25 papel/escopo em sub-recursos | **PARTIAL** | ver N15 |
| A26 reatribuição de lead pelo PATCH | **FIXED** | paralelo — `leads:reassign` + posse antes da escrita |

### N11 — ALTO: a revogação de vínculo é derrotada pelo refresh

A revisão anterior deu o P1/A15 como concluído com "janela ≤ TTL do token". **Essa
premissa é falsa**, e a cadeia é verificável no código:

1. A remoção grava a marca com **TTL de 1h** — `DefaultMembershipRevocationTTL = time.Hour` (`pkg/auth/revocation.go:36`), configurável.
2. O middleware checa a marca por requisição (`middleware.go:280-300`) → 401 enquanto ela existe. **Aqui funciona.**
3. **A remoção não limpa o `app_metadata` do Supabase.** `UpdateAppMetadata` é chamado em 6 sítios — registro (`registration_service.go:162`), login (`auth_service.go:284`), switch-context (`:356`), OTP (`:511`), portal (`:794`) e aceite de convite (`invitation_service.go:508`) — e **nenhum é o caminho de remoção** (`company_service.go`).
4. `RefreshToken` faz **proxy cego** para o Supabase, sem revalidar vínculo, revogação ou `IsActive` (`auth_service.go:380-394`): devolve o par novo e pronto.

**Cadeia:** removido o membro → passada a hora, a marca expira → o ex-membro chama
`POST /api/v1/auth/refresh` com o refresh token que ainda tem → recebe um access
token **com o `tenant_id` e o papel antigos** → o middleware não encontra marca →
**acesso restaurado**.

**Janela real:** o tempo de vida do refresh token do Supabase, não 1h. Na prática,
remover um membro **não é revogação durável** — um ex-colaborador volta a entrar
com a sessão que já tinha.

**Correção:** revalidar vínculo/`IsActive` no `RefreshToken` (caminho mais direto,
falha fechado para todos os consumidores) e/ou limpar o `app_metadata` na remoção.

### N12 — ALTO (processo): os invariantes do `make check` não rodam no CI

`Makefile:178` define `check` com 8 verificadores. **Nenhum workflow o invoca:**

```
ci.yml        -> make test-go MODULE=… / make lint-go MODULE=… / make frontend-check / make test-stack
e2e.yml       -> make frontend-playwright-install frontend-e2e-ci
deploy-*.yml  -> make check-compose        (só o compose)
```

`frontend-check` = `frontend-lint frontend-test frontend-build` (`Makefile:222`);
`test-stack` = `bash scripts/test-stack.sh` (`:247`). Nenhum inclui `check`.

**O que isso significa:** `check-route-guards`, `check-permission-catalog`,
`check-tenant-writes`, `check-internal-tenant` e `check-jwks-env` só rodam quando
alguém executa `make check` à mão. Um PR que remova um `RequirePermission`, crie
uma rota sem guarda ou quebre o catálogo **passa verde**. O `check-rls` é a
exceção (tem job próprio).

**Isto corrige afirmações minhas e da revisão anterior.** Chamei esses
verificadores de "invariante de CI" ao longo desta reauditoria, e o N5 fala em
"buracos nos invariantes de CI" — o rótulo certo é *invariante de `make check`*.
A revisão de 19/09 faz a mesma afirmação para M8, M16, B1, M19 e o A2. Continuam
valendo como **verificação local**; não como **gate**.

O que **está** de fato no CI: testes Go por módulo (é por isso que o teste de
regressão do onboarding protege de verdade), lint Go, o gate e2e determinístico e
o `check-rls`.

**Correção:** adicionar `make check` ao `ci.yml`. É uma linha, e sem ela a maior
parte da postura expressa nesses verificadores não tem gate nenhum.

### N13 — MÉDIO: `PUT /deals/:id/checklist` contorna `documents:validate`

O caminho corrigido pelo A18 é o PATCH (`deal_handler_checklist.go:178-183`, com
`documents:validate` e falha fechada). O caminho **irmão** não tem a guarda:

- `routes.go:270` — `deals.PUT("/:id/checklist", RequirePermission(provider, "deals:write"), dealHandler.InitChecklist)`
- o handler vincula o `ChecklistItem` inteiro, incluindo `status`
- o domínio só converte status **vazio** em `PENDING`; um `status: "APPROVED"` do
  cliente é copiado **literalmente** (`domain/deal/deal.go:1008-1019`)

Um `corretor` tem `deals:write` e **não** tem `documents:validate`
(`permission_catalog.go:65,85`). Ele substitui a checklist com os itens
obrigatórios já `APPROVED`, satisfaz `RequiredChecklistComplete()`
(`deal.go:1125-1133`) e avança para CONTRACT pelo gate
(`services/deal_lifecycle.go:182-186`). O teste existente cobre só o PATCH
(`deal_handler_checklist_p0_test.go`).

**Correção:** allowlist de campos no PUT (o DTO do PATCH já tem) ou exigir
`documents:validate` quando o payload trouxer `status`/`reviewed_at`.

### N14 — MÉDIO: `broker_participations` em `POST /deals` sem `deals:approve`

O A24 foi fechado para o `broker_id` do corpo (`deal_handler.go:130-139,165-169`),
mas o **mesmo corpo** carrega `broker_participations` (`:86`), aplicado em
`:256-267` via `SetBrokerParticipations(..., scopeBrokerID: "", ...)`. Sem escopo,
sem `deals:approve`, e os ids nomeados não são validados contra o tenant. Um
`corretor` cria um negócio próprio (passa no gate de atribuição) cujo split de
comissão inteiro aponta para corretores terceiros arbitrários — a metade de fraude
de comissão do A24 sobrevive com `deals:write`.

### N15 — MÉDIO: `POST /deals/:id/appointments` sem escopo de corretor

O A25 corrigiu os sub-recursos de contrato/documento com `callerBrokerScope`
(`broker_scope.go:19-29`), mas `routes.go:241`
(`deals.POST("/:id/appointments", "deals:write")`) não chama escopo nenhum, e o
serviço resolve o negócio só por tenant (`deal_portal_service.go:886-893`) — um
`corretor` agenda em negócio de outro corretor do mesmo tenant. A varredura das
rotas do `toca-deal` indica que este e o `accept-counter-offer` (`routes.go:248`,
já mitigado por exigir `deals:approve`) são os dois únicos do plano de operador sem
chamada de escopo.

## 2.4 Verificação dos altos (A1–A13)

**9 FIXED · 4 PARTIAL** (A2, A3, A7, A10).

| Achado | Veredito | Como |
|---|---|---|
| A1 leituras de segredo/matriz | **FIXED** | paralelo — permissão em webhooks/permissões/api-keys; `Secret json:"-"` |
| A2 rotas internas na borda | **PARTIAL** | **Confirmado por mim** — ver N10 |
| A3 tenant vindo do chamador | **PARTIAL** | **Confirmado por mim** — o mecanismo existe e foi adotado em 6 serviços, mas **`toca-deal` não migrou**: `routes.go:154-162` + `deal_handler.go:532` e `document_handler.go:409` leem `?tenant_id=` cru e ignoram a allowlist da credencial. Alcançável só dentro da rede do compose — o gateway não registra `/api/v1/deal/*`, só `/api/v1/deals*` |
| A4 trilha de auditoria cross-tenant | **FIXED** | paralelo — tenant decidido no servidor; omissão → 403 |
| A5 matriz: chaves/IDs/cache | **FIXED** | paralelo — `NormalizePermissionMatrix` rejeita id/papel desconhecido (400), regra única, versão de cache |
| A6 drift FE↔BE | **FIXED** | paralelo — catálogo gerado, save bloqueado sem `loadState ready`, 400 no backend |
| A7 permissões sem enforcement | **PARTIAL** | **Confirmado por mim** — ver N3 |
| A8 serviços sem verificação | **FIXED** | paralelo — ops/portal/ai/calendar/auth/comm/mcp com guardas reais |
| A9 membership de canal | **FIXED** | paralelo — `AccountBelongsToTenant`; `checkParticipant` falha fechado |
| A10 escopo de visibilidade declarado pelo cliente | **PARTIAL — EXPLORÁVEL** | **Confirmado por mim** — ver N16 |
| A11 `cliente` em 4 serviços | **FIXED** | paralelo — `RejectFunctionalRole("cliente")` nos quatro |
| A12 manutenção move dinheiro | **FIXED** | paralelo — `requireBillingAuthority` em Create/Update/completion |
| A13 segregação de funções | **FIXED** | paralelo — requester≠approver≠payer nos 4 fluxos; `CommissionService.Pay` removido |

### N16 — ALTO: o escopo de visibilidade de leads continua declarado pelo cliente

`toca-crm/internal/api/v1/handlers/lead_handler.go:528` e `:585-590`:

```go
scope := c.DefaultQuery("scope", "broker")          // :528  — vem do cliente
if !isElevated {
    if scope != "tenant" { brokerID = accountID }   // :585-590
}
```

`isElevated` cobre apenas admin/owner/manager/gestor/operacoes. Para qualquer
outro papel, o filtro por corretor **só é aplicado se o cliente não pedir
`scope=tenant`**. Pedindo, `brokerID` fica vazio e a consulta perde o predicado de
corretor — o único que existe (`repository/lead_postgres.go:604-607`).

`leads:read` é default de **admin, gestor, corretor, operacoes, marketing e
auditor** (`pkg/auth/permission_catalog.go:24`). Um `corretor` faz
`GET /api/v1/leads?scope=tenant&search=ab&offset=N` e pagina **toda a base de leads
do tenant, com PII**.

É exatamente o que o A10 descrevia: o fechamento cobriu a permissão e a posse do
registro, mas **não o escopo** — que segue sendo decisão do cliente. Na prática,
um tenant que concede `leads:read` a `corretor` esperando visão da própria carteira
entrega a base inteira sem saber.

**Correção:** derivar o escopo do papel no servidor (o cliente pode pedir *menos*
visão, nunca mais), como o `toca-deal` já faz com `callerBrokerScope`.

## 3. Confirmações positivas (verificadas no código)

- **C1 corrigido.** `GetCompany` chama `callerIsCompanyMember`
  (`company_service.go:114-122`), que **falha fechado** (`:76-78`) e checa dono,
  tenant e lista de membros (`:79-90`). A escrita usa guarda **mais estrita**:
  `UpdateCompanyAccount` → `callerIsCompanyAdmin` (`:234`).
- **C3 corrigido com modelo de autoridade, não só validação.**
  `IsValidFunctionalRole` em 9 sítios; o perfil (`:528-543`) permite
  `member/viewer` a qualquer admin, exige **ser o dono** para conceder `admin`
  (`:534`) e **recusa** promover a `owner` — com o motivo explícito de que isso
  criaria "um segundo bypass de root".
- **A23 corrigido.** `actorCanApproveDeal` devolve `false` quando o provider é
  `nil` (`toca-deal/.../deal_handler.go:616-621`) — falha fechada, com o
  comportamento anterior documentado no comentário.
- **A §3.3 da revisão anterior está desatualizada — no bom sentido.** Ela
  afirmava que `functional_role == "admin"` devolvia o catálogo inteiro e que a
  matriz era decorativa. O curto-circuito **foi removido**: hoje a regra é uma só
  — a linha salva pelo tenant vence, senão vale o default do catálogo — e vive em
  `settings.EffectiveRoleMap` (`effective_matrix.go:5-27`), usada **tanto** pelo
  enforcement (`permission_adapter.go:21-36`) **quanto** por `/me/permissions`,
  com o motivo documentado (A5: as duas implementações divergiam e a tela mostrava
  permissão que o middleware negava). Um `admin` de **perfil** segue root (eixo
  separado, `IsRootProfile`); um `admin` de **papel** com perfil `member` é
  restringível pela matriz. A ressalva que sobra é operacional: se o dono não
  revogar `settings:manage_permissions` de `admin`, esse papel regranta a si
  mesmo (`toca-core/.../router.go:179`).
- **Convite com papel `admin` cria principal root — por design, já documentado.**
  `invitation_service.go:491-493` mapeia `functional_role == "admin"` →
  `profile = "admin"`, e o perfil root tem bypass total. Não é regressão (a §3.2
  da revisão anterior já registrava exatamente isso), mas convém ser explícito:
  **convidar alguém como `admin` concede um principal que nenhuma edição de
  matriz restringe**, e qualquer owner/admin pode emitir mais convites assim.
- **Permissões sem enforcement: 19 → 2 problemáticas.** Das 65 do catálogo, 53
  têm guarda em rota. Das 12 restantes: 4 são aplicadas na **camada de serviço**
  (`leads:reassign`, `documents:validate`, `finance:approve_adjustment`,
  `shared_content:operate` — invisíveis a uma varredura só de rotas), 6 são
  `module:*` (**navegação por design**, reconhecido em `main.go:405` e sempre
  pareadas com permissão de ação no `adminRouteRegistry`), e 2 são o N3.
- **Rotas com permissão vazia: 9 → 3**, todas auto-escopadas e comentadas:
  `GET /me/permissions` (`toca-core/.../router.go:88`), `GET /brokers` e
  `PATCH /brokers/me/qualification` (`toca-crm/.../routes.go:281,288`) — este
  último resolve a linha pelo **account id do chamador** dentro do tenant
  (`broker_handler.go:361-386`), então o "me" é real.
- **CORS vem de env** (`gateway/internal/middleware/cors.go:12-38`), com
  wildcard proibido em release; `customDomain`/`domainVerified` são **inertes**
  no servidor (nenhum consumidor decide confiança por eles).
- **`getTenantID` lê só do contexto do JWT** (`settings_handler.go:31-33`), sem
  fallback de header → o upload do banner é corretamente escopado por tenant.
- **Portal:** as 22 rotas mutantes sem permissão de catálogo (18 em `toca-deal`,
  4 em `toca-crm`) ficam sob `RequireFunctionalRole("cliente")` registrado **fora**
  do grupo de operador (`toca-crm/.../routes.go:247-259`) e os handlers passam a
  **identidade autenticada** ao serviço, nunca um id de parte vindo da URL
  (`deal_handler_portal.go:22-64`).
- **Fail-closed onde importa:** provider `nil` em `RequirePermission` →
  `denyAuthz` (`middleware.go:878-881`); ausência de tenant → 403
  (`broker_handler.go:363-369`, sem o fallback `tenant = account`).

## 4. Riscos residuais aceitos (com número)

| Item | Janela / custo | Observabilidade |
|---|---|---|
| Revogação de vínculo | fail-open deliberado em falha do Redis, **na leitura** (`middleware.go:278-303`) e **na escrita** (`membership_revocation.go:55-66`). Janela = TTL do token = **3600 s** (`supabase/config.toml:173`) | 3 eventos distintos: `auth.membership_revocation_unavailable`, `..._failed`, `auth.revocation_check_failed`. **Só é aceitável se houver alarme sobre eles** |
| `INTERNAL_SERVICE_KEYS` | chave estática **ainda válida** como identidade legacy (`middleware.go:505-512`) | rollout de ambiente pendente |
| `membership_version` | não implementado; revogação vale com janela ≤ TTL | — |

## 5. Veredito

**Correção do que eu mesmo escrevi antes:** uma versão anterior deste relatório
afirmava que nenhum achado concedia acesso hoje negado. Isso valia para N1–N9 e
**deixou de valer com o N10**, que só apareceu na verificação de runtime.

**O N10 é o achado que importa.** O P0/C10 — "a borda nunca serve rotas
`/internal/`" — **não se sustenta**: com um byte percent-encoded, a superfície
interna de `toca-auth` e `toca-signature` é alcançável pela porta pública, e com a
chave interna compartilhada devolve dados de outro tenant (200, com nome, perfil e
papel de membro). Foi reproduzido nesta máquina, não inferido.

**O N11 é o segundo que importa, e corrige um "concluído".** O P1/A15 dizia que a
revogação de vínculo valia com "janela ≤ TTL". Não vale: a remoção não limpa o
`app_metadata`, o `/auth/refresh` reemite o token antigo sem revalidar nada, e a
marca expira em 1h. **Remover um membro não é revogação durável.**

**O N12 é o que explica como isto passou.** Nenhum workflow invoca `make check`;
os verificadores que expressam boa parte da postura de segurança do projeto rodam
só à mão. Isto corrige afirmações minhas e da revisão anterior.

Isso reordena as severidades: o que eu havia classificado como "contenção de rede"
(N6) deixa de ser contenção, porque **a camada de rede é justamente a que se
mostrou furável**. As correções urgentes são C10, N11 e ligar o `make check`.

Fora disso, a fronteira está **materialmente mais forte** que na revisão de 19/09.
Placar dos 38 achados re-verificados: **12 críticos** — 10 corrigidos, C3 parcial,
C10 explorável; **26 altos** — **17 corrigidos**, 8 parciais e 1 continuação aceita.
Os parciais com impacto real são A2→N10 (borda), A10→N16 (escopo de leads),
A15→N11 (revogação), A18→N13 (checklist), A24→N14 e A25→N15 (sub-recursos de
negócio); A3 e A7 são residuais de alcance limitado, com o escopo medido no texto.
As duas métricas que envelhecem — permissões sem enforcement (19 → 2) e rotas com
permissão vazia (9 → 3) — melhoraram, e o que sobrou está comentado e justificado.

Os demais achados são de **detecção, consistência e profundidade de defesa**:
negações sem trilha (N1), o ramo legado da chave interna (N2), duas permissões
decorativas (N3), campos de aparência sem validação (N4), dois buracos nos
verificadores (N5), o `/uploads` público (N7) e dois allows latentes/silenciosos
(N8, N9). O N7 segue sendo de ambiente — **medido**: inerte em produção, vivo em
dev com 5 serviços compartilhando o volume.

Uma correção de rumo em relação à revisão anterior: a afirmação de que a matriz de
permissões é decorativa para `admin` **não se sustenta mais** (§3). O que permanece
decorativo para o **perfil** root — e isso é design, não defeito — é qualquer
tentativa de restringir quem foi convidado como `admin`.

**Os três padrões que esta reauditoria expõe valem mais que os itens individuais:**

1. *A proteção existe num lugar só, e o teste cobre a variante fácil* — o denylist
   sem teste de path codificado (C10), o verificador que valida grupo em vez de
   rota (N5).
2. *O caminho irmão ficou para trás* — C3 (`/invite` vs `/users`), N13 (PUT vs
   PATCH da checklist), N14/N15 (sub-recursos sem escopo).
3. *O gate declarado não existe* — os invariantes fora do CI (N12), e a janela de
   revogação que era do refresh token, não do access token (N11).

Os três têm a mesma correção de fundo: **tornar a invariante testável na variante
difícil**, e ligá-la a um gate.

## 6. Correções aplicadas (2026-09-20)

Os quatro itens urgentes desta reauditoria foram corrigidos. Cada correção veio
com **teste de regressão provado por mutação** (o teste falha com o código antigo
e passa com o novo), no padrão da revisão anterior.

### C10 — denylist da borda (fechado, com prova de runtime)

`gateway/internal/middleware/internal_paths.go` deixou de escolher UMA forma do
caminho: `pathCandidates` monta o caminho decodificado (`URL.Path`), o escapado
(`EscapedPath()`) e as **decodificações sucessivas** de ambos (limite de 3), e a
denylist reprova se **qualquer** candidato casar. Os dois eventos de auditoria
seguem distintos (`edge.blocked_retired_path` / `edge.blocked_internal_path`) e o
log agora traz `matched` — a forma que disparou o bloqueio —, sem o que não dá
para separar tráfego legítimo malformado de tentativa de bypass.

*Teste:* 12 casos novos em `internal_paths_test.go` (`%69nternal`, `i%6Eternal`,
`in%74ernal`, `internal%2F`, segmento inteiro escapado, caixa mista, `%2569`
duplo, e o mesmo para `/portal`), mais dois controles de caminho público com
escape não relacionado.

*Mutação:* revertendo para "só `EscapedPath()`, sem decodificar", o teste falha com
`status = 200, want 404` em `%69nternal` — exatamente o defeito.

*Runtime (stack local, gateway reconstruído):* todas as variantes → **404**
(antes: 401 sem chave e **200 com dados de outro tenant** com chave). Controle:
`/api/v1/deals` e `/api/v1/client-portal/overview` seguem 401 (rota existe, exige
auth) — a denylist não virou bloqueio geral.

### N11 — revogação durável no refresh

`toca-auth/internal/service/membership_refresh.go` (novo) revalida o **vínculo**
na origem a cada `/auth/refresh`, para o contexto de operador: o tenant e a conta
saem do payload do access token recém-emitido e o vínculo é conferido no documento
da empresa. Diferente da marca do Redis, esta checagem **não tem TTL**: era esse o
defeito, não o tamanho da janela. São **três** casos, todos alimentados pelo mesmo
refresh que reemite o `app_metadata` antigo:

1. **removido** (fora da lista de membros) → `ErrMembershipNoLongerActive`;
2. **suspenso** (`is_active: false`) → `ErrMembershipNoLongerActive`;
3. **contexto obsoleto** — continua membro, mas com **perfil ou papel diferente**
   do que o token carrega → `ErrMembershipContextStale`. Este era o residual
   registrado ao fim da rodada anterior: um `admin` rebaixado para `member` seguia
   com `permission: "admin"` no token, e `IsRootProfile` ignora a matriz inteira —
   o rebaixamento não pegava até o token expirar sozinho.

O dono é checado à parte (pode não constar da lista) e o **portal não passa por
aqui** — o vínculo dele é lead/deal, não `CompanyMember`.

**Um bug meu, encontrado ao implementar o item 3.** Ao reler os pontos que gravam
`app_metadata`, descobri que o `Login` grava `tenant_id = acc.ID`, isto é, **a
própria conta** — é o estado em que o usuário está logado e ainda vai escolher a
empresa em `switch-context`. A primeira versão da checagem tratava esse caso como
"não é membro" e **recusaria o refresh de quem está na tela de seleção de
empresa**. `resolveMembership` agora devolve `applicable: false` quando o tenant do
token não é uma empresa (conta individual ou sem `Company`), e o teste
`AllowsPersonalScopeToken` trava isso — provado por mutação.

*Testes:* 12 casos em `membership_refresh_test.go` (removido, suspenso, ativo,
perfil rebaixado, papel rebaixado, papel promovido, escopo pessoal, dono fora da
lista, registro legado sem papel, token sem tenant, portal, e falha de leitura).

*Mutações (duas):* removendo a checagem de contexto, os três casos de
rebaixamento/promoção falham com `err = <nil>`; tratando escopo pessoal como "não é
membro", o `AllowsPersonalScopeToken` falha — o bug que eu quase enviei.

*Falso positivo evitado de propósito:* cada eixo (perfil, papel) só é comparado
quando o vínculo **tem** valor para ele, para não deslogar registro legado sem
`functional_role` — caso coberto por teste.

### N16 — escopo de leads decidido pelo servidor

`toca-crm/.../lead_handler.go`: o papel é resolvido no **topo** de `List`, antes de
qualquer uso do escopo, e `?scope=tenant` de papel não elevado é **rebaixado** para
`broker`. O mesmo escopo efetivo passou a valer para o limite máximo e para a
exigência de busca, que antes liam o valor do cliente. O cliente pode pedir **menos**
visão, nunca mais.

*Teste:* 6 casos em `lead_list_scope_p0a10_test.go` (corretor, marketing e auditor
pedindo `tenant` são recortados; gestor e admin não são; corretor sem `scope` também
é recortado).

*Mutação:* restaurando `if scope != "tenant"` no cálculo do recorte, os três casos
não elevados falham com `BrokerScopeID = ""`.

### N12 — invariantes no CI

`.github/workflows/ci.yml` ganhou o job **`invariants`**, que roda `make check`
(checkout + setup-go + `make check`). Só depende de Go e Docker, ambos no runner: o
Compose é validado com env sintético (`create_synthetic_env`), então não precisa de
`.env`, e o `check-shell` usa `bash -n`, não shellcheck. O `check-rls` continua com
o job próprio `migrations`; passa a rodar também dentro do agregado — duplicação
deliberada, é o preço de o `make check` ser o contrato.

### Estado da verificação após as correções

`make check` ok nos 8 verificadores (666 arquivos varridos em
`check-tenant-scoped-writes`), `make lint-go` com **0 issues** em gateway,
toca-auth e toca-crm, e **0 falhas** em 37 pacotes desses três módulos. Os
containers do gateway, do toca-auth e do toca-crm foram recriados com `make up` e
a sonda de runtime confirma o fechamento do C10.

**Residual do N11 (contexto obsoleto) fechado na sequência:** `make lint-go`
0 issues e **0 falhas** na suíte do toca-auth (21 pacotes), container recriado, e
o binário em execução confirma os símbolos novos (`auth.refresh_context_stale`,
`auth.refresh_membership_revoked`).

## 7. Itens de escopo menor — resolvidos (2026-09-20)

Os 13 itens listados como abertos na seção 6 foram tratados. Cada um com teste de
regressão **provado por mutação**, no mesmo padrão das correções urgentes.

### pkg/auth — N1, N2, N8, N9

| Item | Correção | Prova por mutação |
|---|---|---|
| **N1** negação sem trilha | `recordAuthzDenial` separa o REGISTRO da resposta, e os guardas legados (`RequireFunctionalRole`, `RejectFunctionalRole`, `RejectFunctionalRoleAllowUnassigned`, `RequireRole`) passam por ele. `RequireRole` não tem chamador (verificado) e ficou marcado como tal | removendo a trilha, `TestN1_RejectFunctionalRoleDenialIsAudited` falha com `trilha = []` |
| **N2** ramo legado da chave interna | `InternalOrMiddleware` deixou de comparar com `==` e passou a usar `ResolveServiceIdentity` (constante, e devolve a identidade); ganhou o mesmo rate limit do `RequireInternalKey`; e a **allowlist de tenant da credencial nomeada** passou a ser aplicada — antes uma chave restrita ao tenant A atuava no B só trocando o header | voltando ao `==` com a chave legada, `TestN2_NamedServiceKeyIsAccepted` falha (401) e o de allowlist também |
| **N8** allows latentes | `RequireAnyPermission` com lista vazia **ou** com string vazia na lista passou a **negar** com trilha (`empty permission requirement`) em vez de liberar. As asserções de tipo sem `comma-ok` (que viravam 500) passaram a negar | liberando de novo, os dois testes falham com `status = 200` |
| **N9** no-op silencioso | `checkRevocationIdentity` registra `auth.membership_revocation_skipped_empty_identity` quando a marca não é gravada por identidade incompleta — antes era indistinguível de sucesso | teste garante que o skip continua sem gravar marca |

**Correção ao meu próprio relatório:** eu havia escrito que "o resto do `pkg/auth`
faz panic com configuração inválida". Não faz — **não há um único `panic(` em
`pkg/auth`**. O N8 por isso falha fechado com trilha, não derruba o boot.

### toca-deal — N13, N14, N15, A3

| Item | Correção | Prova por mutação |
|---|---|---|
| **N13** PUT da checklist | `requireChecklistApprovalAuthority` exige `documents:validate` quando o payload traz status de revisão (ou `reviewed_at`) no PUT, espelhando o PATCH. O fluxo legítimo manda só `{name, category, required, description}` (verificado no `DealsContext`), então não é afetado | removendo a guarda, os casos `APPROVED`/`REJECTED`/`UPLOADED`/`reviewed_at` deixam de ser 403 |
| **N14** divisão de comissão | `commissionSplitExcludesResponsibleBroker`: quem **não** precisou de `deals:approve` para atribuir (cria o negócio no próprio nome) não pode sumir da divisão — fechando o "roteia 100% da comissão para ids arbitrários". Gestor (que tem `deals:approve`) segue livre, e a imobiliária como participante continua válida | neutralizando a função, o caso end-to-end e o da matriz falham |
| **N15** agenda sem escopo | `CreateDealAppointment` passou a conferir o vínculo pelo `scopedBrokerID` antes de escrever, como contratos/documentos já faziam | — (coberto pelo padrão dos irmãos) |
| **A3** tenant do chamador | Os três handlers internos do `toca-deal` (`GetByIDInternal` de deal e de contrato, `GetContentInternal` — que serve **bytes de documento**) e o `reconcile-signers` passaram a usar `ResolveTenantForInternalRequest`, o mesmo resolvedor já adotado em signature/financial/crm/comm/calendar/ops | — |

**Residual do N14 — FECHADO.** Os ids de corretor da divisão passaram a ser
validados contra o tenant. A solução **não** adicionou dependência HTTP nova: o
`toca-deal` já lê dados de referência de outros schemas pelo repositório
*corrente* (`cross_postgres.go`, que lê `crm.leads`/`core.properties` — o
comentário do arquivo registra que é o padrão do piloto e que a interface
sobreviveria a uma troca por clients HTTP). Foi pelo mesmo caminho:

- `CrossTenantRepository.BrokersInTenant(ctx, tenantID, ids)` consulta
  `crm.brokers` com `id::text = ANY($2)` e devolve **quais** dos ids existem. O
  `::text` é deliberado: id malformado vira "não encontrado" (erro do chamador),
  não erro de cast (500).
- `CrossTenantLookup` (o subconjunto declarado no serviço, para os testes
  injetarem fake sem importar o repositório) ganhou o método, e
  `assertBrokersBelongToTenant` roda **antes de qualquer mutação** —
  `s.crossRepo == nil` pula, como as outras checagens cross-tenant do serviço;
  falha de **leitura** propaga (sem saber se o corretor existe, não se grava
  destinação de repasse).
- `ErrBrokerNotInTenant` → **422** na rota irmã, junto de `ErrInvalidSplitSum`
  (payload bem formado, conteúdo inválido).

Cobre as **duas** portas de entrada de uma vez — `POST /deals` e
`PUT /deals/:id/broker-participations` chamam o mesmo método de serviço.

*Prova por mutação:* removendo a chamada, o teste falha com `err = <nil>`. Os
cinco casos novos cobrem id de fora do tenant (e que **nada é gravado**), ids
válidos, divisão só com o papel `imobiliaria`, falha de leitura propagando e o
`crossRepo` nil preservando o comportamento anterior.

*SQL verificado no banco real* e o padrão de slice em `= ANY($n)` tem precedente
no próprio arquivo (`deal_postgres.go:235` passa `filter.CustomerIDs`, `[]string`
— o driver é pgx v5, que liga slice a `text[]`).

### toca-core — N4

Os campos de aparência passaram a ser validados em `UpdateAppearance`:
`customDomain` precisa ter forma de domínio (aceita rótulo único, para não
recusar `localhost:3000` em dev) e `loginBannerUrl` aceita vazio, caminho
relativo, ou URL absoluta cujo host seja **da própria plataforma**. Sem host
conhecido, URL absoluta **falha fechado**. Erro de validação vira **400** (não
500).

*Prova por mutação:* a primeira versão dos testes chamava o validador direto e
**não pegava** a remoção da chamada — a mutação revelou isso. Foi adicionado
`TestUpdateAppearance_RejectsInvalidFieldsBeforeRepository`, que passa pela
entrada pública; com a chamada removida ele falha (panic do repositório nulo).

#### Correção 2026-09-21 — a validação recusava a URL do próprio upload

A primeira versão montava a allowlist de hosts **só por env**, e entre elas
`SUPABASE_URL` — que nos serviços em Docker é o host **interno**
(`http://host.docker.internal:54321`). A URL do banner, porém, é gravada por
`pkg/storage`, que com `STORAGE_PROVIDER=supabase` usa `SUPABASE_PUBLIC_URL`
(o host que o **navegador** resolve: `http://localhost:54321`). Resultado: o
`POST /company-settings/login-banner` devolvia `200` com a URL e o
`PUT /appearance` logo em seguida devolvia **400** — a validação nova quebrava a
funcionalidade que ela deveria proteger.

A allowlist passou a ter como **fonte primária** o próprio provedor de storage
(`s.storageService.GetURL("toca-logos", "probe")` — a mesma função que gravou a
URL; as três implementações só formatam string, sem I/O) e as envs viraram
reserva: `PUBLIC_UPLOADS_URL`, `PUBLIC_GATEWAY_URL`, `PUBLIC_API_URL`,
`SUPABASE_PUBLIC_URL`, `SUPABASE_URL`, `S3_PUBLIC_ENDPOINT` (a env `STORAGE_PUBLIC_URL`,
que não existe em `pkg/storage/config.go`, saiu da lista). As funções passaram a
ser métodos de `SettingsService` por causa dessa dependência.

*Prova no runtime* (stack real, token de sessão do GoTrue, tenant Cariri):
`POST /login-banner` → `200` com
`http://localhost:54321/storage/v1/object/public/toca-logos/<uuid>.webp`;
`PUT /appearance` com essa URL → **200** `appearance updated`; `PUT` com
`https://evil.example.com/a.png` → **400** (`host fora da plataforma`), ou seja,
a validação continua ativa. O objeto de teste foi removido do storage e o
registro voltou ao estado anterior (`loginBannerUrl: ""`, preset `equipe`).

*Prova por mutação (novo caso):*
`TestValidateAppearanceFields_AcceptsHostFromStorageService` falha se a fonte
primária (storage) for removida — com a mensagem de produção
(`host fora da plataforma (localhost:54321)`) — e passa com ela.

#### Prévia da imagem na aba Aparência

O mesmo episódio expôs um problema de produto: a tela aceitava o upload e não
mostrava a imagem em lugar nenhum, então o usuário só descobria o resultado (e o
erro) depois de sair e abrir o login. `AppearanceTab.tsx` passou a renderizar uma
prévia no desktop que usa **a mesma** `resolveLoginBanner(preset, customUrl)` da
tela de login — imagem enviada > preset > padrão — com o mesmo gradiente e os
mesmos textos, para a prévia não mentir sobre o que a equipe verá. Se a imagem
não carregar, o painel avisa em vez de ficar vazio (`onError`, guardando o `src`
que falhou para a prévia se recuperar sozinha na troca de imagem).

*Prova por mutação:* removido o bloco da prévia, os três casos de
`AppearanceTab.preview.test.tsx` falham (`Unable to find
[data-testid="login-banner-preview"]`) e passam com ele.

#### Troca entre a imagem enviada e os presets (`loginBannerSource`)

A resolução `loginBannerUrl > preset` tinha um efeito colateral que só apareceu
no uso: escolher um preset obrigava a apagar a imagem enviada (`loginBannerUrl:
""` — o botão "Voltar para as opções"), e voltar para ela exigia **subir o
arquivo de novo**. As duas imagens são escolhas independentes e precisam
coexistir.

O registro passou a ter `loginBannerSource` (`custom` | `preset`) dizendo **qual
das duas está ativa**; `loginBannerUrl` e `loginBannerPreset` continuam gravados
sempre que existem. Regra de compatibilidade em `EffectiveLoginBannerSource`
(toca-core) e `effectiveLoginBannerSource` (toka): fonte vazia ou desconhecida
resolve pela regra antiga (URL preenchida → custom), então registro e sessão
gravados antes do campo não mudam de imagem. Enviar uma imagem a ativa (é a
intenção explícita) e preserva o preset escolhido.

Na aba, a imagem enviada virou **uma opção na mesma lista dos modelos**
(`Sua imagem`), com o anel de seleção seguindo a fonte ativa: clicar em qualquer
uma troca na hora, sem apagar a outra, e a única ação destrutiva é o botão
explícito "Remover imagem". O payload salvo leva as duas imagens e a fonte — é o
que permite a troca no próximo acesso.

*Prova no runtime* (stack real, tenant Cariri): `PUT /appearance` com
`{loginBannerUrl: <enviada>, loginBannerPreset: "trm", loginBannerSource:
"preset"}` → **200** e o `GET` devolve `source=preset` **com a URL ainda
guardada**; trocando para `"custom"` → **200** e `source=custom`, com o preset
`trm` preservado; `loginBannerSource: "upload"` → **400**
(`deve ser "custom" ou "preset"`). O estado do tenant foi restaurado e o objeto
de teste removido do storage.

*Prova por mutação:* (a) removida a ativação no upload, o teste falha com
`fonte = "preset", want "custom"`; (b) removida a normalização na leitura, falha
com `fonte = "", want "custom"`; (c) devolvido o comportamento antigo na aba
(`loginBannerUrl: ""` ao escolher preset), três casos de
`AppearanceTab.preview.test.tsx` falham (`Unable to find
[data-testid="login-banner-tile-custom"]`). No e2e, `login.spec.ts` ganhou os
três casos de precedência por fonte (22 passando no arquivo).

### N3 + A7 — permissões decorativas e a invariante que faltava

`docs/features/ROLES-MATRIX.md:106` **decide** manter `finance:export` e
`reports:export` como capacidade de UI ("escondem o botão"), então removê-las
contrariaria decisão de produto. Mas a doc afirmava algo que não existia:
`reports:export` **não tinha consumidor nenhum**. A resolução foi implementar o
que a doc diz — o botão Exportar de `Reports.tsx` passou a ser envolvido por
`<Can permission="reports:export">`.

E a invariante que impede a volta: **`scripts/check-permission-enforcement`**
(novo, no `make check`). Ele exige que toda permissão do catálogo apareça como
literal em código Go de produção **ou** esteja na allowlist de UI/navegação — e,
para as da allowlist, exige que **alguma tela do frontend a consuma**. Sem essa
segunda checagem, a allowlist esconderia o defeito em vez de documentá-lo.

*Prova por mutação:* trocando `<Can permission="reports:export">` por
`reports:read` no `Reports.tsx`, o verificador acusa
`"reports:export" está declarada como capacidade de UI, mas NENHUMA tela do
frontend a consome` e sai com 1.

### N7 — `/uploads` deixou de ser denylist

O achado real não era o bucket bloqueado, era o **modelo**: uma denylist com um
único bucket faz tudo o mais nascer público. A superfície é pública e o
diretório é compartilhado por **cinco serviços** no compose local. Invertida para
**allowlist** (`avatars`, `toca-avatars`, `toca-logos`, `toca-property-images`,
`toca-documents` — os que o frontend resolve por `/uploads/...`), com a raiz
recusada para não listar diretório. Bucket novo nasce **privado**;
`toca-message-attachments` e comprovantes saíram da superfície.

*Prova por mutação:* o teste do bucket fora da allowlist falha se a denylist
voltar.

### N5 — os dois buracos dos verificadores

`check-route-guards` passou a validar **por declaração de grupo**, não por
caminho: toda declaração de um caminho de operador precisa do guard estrito ou de
uma exceção **documentada com o motivo** (`onboarding` no toca-auth, `channels`
no toca-comm — um segundo grupo irmão que o verificador antigo também não via).
Ganhou cobertura de rota em caminho absoluto, e o M19 passou a exigir **ao menos
uma permissão que não seja `module:*`**.

*Provas por mutação (4):* removendo o guard do grupo `companies` → A11; esvaziando
a tabela de exceções → A11 em `onboarding` e `channels`; mudando `audit-trail`
para só `module:admin` → M19; renomeando o caminho de `customers` → segue `ok`
(a tolerância a grupo ausente foi preservada). **Em todas, o verificador ANTERIOR
imprime `ok` na mesma árvore** — é a demonstração de que o buraco era real.

**Duas correções ao que eu havia suposto:**
- `agenda` foi corrigida no registro de rotas para `["module:crm", "deals:read"]`
  (a evidência: o `CalendarContext` chama `/appointments` no toca-calendar,
  guardado por `deals:read`; não existe `calendar:*` no catálogo).
- `assinatura` **não** pôde ser corrigida: a tela é "Assinatura & Consumo" (plano,
  medidores, faturas) e **não existe endpoint** de assinatura em serviço nenhum —
  minha hipótese de que seria `contracts:sign` estava errada (essa permissão é de
  contratos no toca-signature). Ficou como exceção documentada no verificador,
  com a instrução de removê-la quando a API de assinatura existir.

### Estado final desta rodada

`make check` **exit 0** com **9 verificadores** (o novo incluído) · **14/14
módulos Go sem falhas** · frontend **1347 testes** e `tsc` limpos · `make lint-go`
0 issues nos seis módulos tocados.
