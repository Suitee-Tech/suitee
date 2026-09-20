# P0 — toca-mcp: C7 (superfície MCP sem autenticação; tenant de header, papel de JWT não verificado)

Data: 2026-09-19. Serviço: `toca-mcp` (único diretório tocado). Suíte do módulo: **verde** antes e depois (`go build ./... && go test ./...`).

Achado: `docs/reviews/2026-09-19-permissoes-acesso-review.md` §C7.

## 1. O que estava errado

**Antes** — três defeitos no mesmo caminho:

```go
// main.go:2048-2056 — nenhum middleware no router; tenant do header do cliente
server.WithSSEContextFunc(func(ctx context.Context, r *http.Request) context.Context {
	ctx = context.WithValue(ctx, tenantIDKey, r.Header.Get("X-Tenant-Id")) // header do cliente
	auth := r.Header.Get("Authorization")
	role, perm := decodeJWTClaims(auth)      // payload decodificado, sem verificar assinatura
	...
```

```go
// main.go:294 — decodeJWTClaims: só base64 do payload. Sem JWKS, sem iss, sem exp.
b, err := base64.RawURLEncoding.DecodeString(jwtParts[1])
```

```go
// main.go:272 — única barreira dos 22 tools de escrita, alimentada pelo papel não verificado
func requireMinRole(ctx context.Context, minRole string) error {
	role, _ := ctx.Value(userRoleKey).(string)
```

Consequências confirmadas por execução (não por leitura): qualquer processo que alcançasse a porta 8090
dirigia qualquer tool com `X-Tenant-Id` arbitrário e papel forjado no payload; e, como o Supabase emite
`role:"authenticated"` (rank 1) e o toca-auth nunca grava `app_metadata.user_role`, **nenhum** usuário
legítimo — nem admin — alcançava o rank `broker` (os 22 tools de escrita estavam mortos para todos).

## 2. "Antes" — como foi verificado (honestamente)

Os testes de regressão definitivos vivem em `toca-mcp/auth_test.go` e foram escritos **depois** da correção,
porque a rota antiga só existia inline dentro de `main()` (não havia função de router para instanciar num teste).

Para produzir a evidência de "antes" por execução, e não por leitura, foi usado um arquivo temporário
`toca-mcp/zz_scratch_oldpath_test.go` (**removido depois**, cópia integral em
`C7-mcp-before-scratch-test.go.txt`). Ele replicava literalmente a fiação antiga — o mesmo
`WithSSEContextFunc` (tenant do header + `decodeJWTClaims`) numa rota `/mcp/sse` **sem middleware** — e
afirmava o resultado *esperado depois da correção* (401). No código antigo ele falha, e a falha é a prova:

```text
$ cd /Users/macbookair/toca/toca-mcp && go test -run TestScratchCaminhoAntigo -v ./...
=== RUN   TestScratchCaminhoAntigoAceitaTokenForjado
=== RUN   TestScratchCaminhoAntigoAceitaTokenForjado/sem_token_nenhum
    zz_scratch_oldpath_test.go:84: caminho ANTIGO ACEITOU a requisição (esperado 401): status=200 body={"permission":"","role":"","tenant":"victim","write_allowed":false}
=== RUN   TestScratchCaminhoAntigoAceitaTokenForjado/token_com_assinatura_inválida_e_papel_forjado
    zz_scratch_oldpath_test.go:84: caminho ANTIGO ACEITOU a requisição (esperado 401): status=200 body={"permission":"","role":"admin","tenant":"victim","write_allowed":true}
--- FAIL: TestScratchCaminhoAntigoAceitaTokenForjado (0.00s)
```

Leitura da evidência (saída integral em `C7-mcp-before-red.txt`):

- sem token nenhum: `200` e `tenant:"victim"` — o tenant veio do header do cliente;
- com token de assinatura inválida carregando `app_metadata.user_role:"admin"`: `200`,
  `role:"admin"`, `write_allowed:true` — token forjado abria os tools de escrita.

Este scratch test foi apagado (`rm`) antes de escrever `auth_test.go`; ele não faz parte do commit.
A suíte de regressão permanente cobre os mesmos casos contra o código novo.

## 3. O que a correção faz

Arquivos alterados: `toca-mcp/main.go`, `toca-mcp/auth_test.go` (novo), `toca-mcp/go.mod`, `toca-mcp/go.sum`,
`toca-mcp/env.example`. Nada fora de `toca-mcp/`.

1. **JWT verificado no JWKS compartilhado** — `main()` chama `pkgAuth.InitJWKS(jwksURLFromEnv())` e as rotas
   `/mcp/sse` e `/mcp/messages` passaram a viver num grupo gin com
   `pkgAuth.Middleware(pkgAuth.Config{SupabaseJWKSURL: ...})` + `requireVerifiedTenant()`
   (`newRouter`, `main.go:2176`). Nada de verificação caseira: a assinatura (RS256/ES256), o `exp` e o
   `kid` são validados pelo mesmo middleware dos outros 12 serviços. A URL do JWKS reusa a precedência de
   `pkg/config`: `SUPABASE_JWKS_URL` e, na ausência, `SUPABASE_URL + /auth/v1/.well-known/jwks.json`
   (`jwksURLFromEnv`, `main.go:414`) — é exatamente o que o `docker-compose.prod.yml` já injeta no serviço.
   Sem JWKS configurado o middleware nega tudo (`auth jwks not initialized`): falha fechada, com erro no log,
   sem derrubar `/health`, `/live` e `/ready`.
2. **Tenant das claims verificadas** — `verifiedSessionContext` (`main.go:345`) lê `appCtx.GetTenantID(r.Context())`,
   que é o valor que o middleware gravou (`app_metadata.tenant_id`, com o fallback da claim legada `tenant_id`
   que o próprio `pkg/auth` aplica). Nenhuma decisão de identidade usa `X-Tenant-Id`: a única leitura
   remanescente do header é a linha de log pré-existente "Incoming MCP request" (`main.go:2227`), que roda
   antes da auth e registra o valor **não verificado** apenas para diagnóstico — deixada intacta para não
   refatorar código fora do achado.
   `requireVerifiedTenant` (`main.go:394`) devolve **401** quando o token é válido mas não carrega tenant.
3. **Papel das claims verificadas + rank alcançável** — `decodeJWTClaims` foi **removido** (nenhum resquício:
   `grep decodeJWTClaims toca-mcp/*.go` → vazio). O rank agora vem de `rankFromVerifiedClaims`
   (`main.go:312`): perfil root (`pkgAuth.IsRootProfile`: `permission` owner/admin) → 4;
   `functional_role` → `admin`=4, `gestor`=3, `corretor`/`operacoes`=2 (rank "broker" = escrita),
   `financeiro`/`marketing`/`auditor`/`parceiro`/`cliente`=1 (somente leitura); fallback para a claim
   `role` (`authenticated`=1, `service_role`=4). `requireMinRole` compara `sessionRank(ctx)`, gravado
   **apenas** por `verifiedSessionContext` a partir das claims verificadas. Efeito: os 4 papéis com escrita
   em CRM/operações segundo `docs/features/ROLES-MATRIX.md` voltam a alcançar os 22 tools de escrita, e os
   demais continuam barrados (fail-closed, sem inventar granularidade que o MCP não tem).
4. **Hook de listagem** — `OnAfterListTools` usava o header `Authorization` + `decodeJWTClaims`. Passou a
   filtrar por `sessionRank(ctx)` do contexto da mensagem (`filtrarToolsPorRank`, `main.go:2316`).
5. **Probes públicos preservados** — `/metrics`, `/health`, `/live` e `/ready` continuam sem auth: o
   middleware foi aplicado ao grupo `/mcp`, não ao router inteiro. Preflight CORS também continua respondendo
   antes da auth (teste dedicado).
6. **Contrato com o gateway preservado** — `makeGatewayRequest` continua recebendo `Authorization` completo
   (`Bearer <jwt>`), agora o mesmo header que foi verificado (o token cru do contexto só é usado no fallback
   legado `?token=`). O `X-Tenant-Id` repassado ao gateway passa a ser o tenant verificado.

`go.mod`: `github.com/oginoino/toca/pkg` já era dependência direta (com `replace ../pkg`); o `go mod tidy`
acrescentou `github.com/golang-jwt/jwt/v5` (usado no teste) e os indiretos `MicahParks/keyfunc/v2` e
`sony/gobreaker` (arrastados por `pkg/auth`/`pkg/clients`). 6 linhas em `go.sum`.

## 4. Depois — testes de regressão (todos verdes)

`toca-mcp/auth_test.go`. Os testes exercitam a fiação real (`newRouter` + `newMCPSSEServer` +
`pkgAuth.Middleware`) contra um **JWKS servido localmente** com chave RSA de teste; um teste end-to-end
conecta pelo cliente SSE do mcp-go (o mesmo transporte que o toca-ai usa) e chama tools de probe com o
mesmo gate `requireMinRole` dos tools reais.

| Teste | O que prova |
|---|---|
| `TestMCPSSERejeitaTokenNaoVerificado` (7 casos) | 401 para: sem token; token que não é JWT; **payload forjado com `user_role:admin` e assinatura lixo**; **assinatura adulterada de token legítimo**; token assinado por chave desconhecida; token expirado; token verificado **sem tenant** |
| `TestMCPMessagesRejeitaTokenNaoVerificado` (3 casos) | 401 em `/mcp/messages` (e não o 400 do SDK) — o POST também é autenticado |
| `TestMCPSSEAceitaTokenVerificado` | token válido abre o stream (`200`, `text/event-stream`) |
| `TestTenantEPapelVemDasClaimsVerificadas` | end-to-end: token do `tenant-a` + `X-Tenant-Id: victim` → a tool vê `tenant=tenant-a`, `papel=corretor`, `rank=2`, e o `Authorization` repassado é o mesmo `Bearer <token>` verificado; corretor enxerga os dois probes na listagem |
| `TestPapelSemEscritaNaoAlcancaToolsDeEscrita` | `cliente` (rank 1) usa tool de leitura, recebe erro na de escrita e **não vê** o tool de escrita em `tools/list` |
| `TestAppMetadataUserRoleNaoConcedeRank` | token legítimo carregando `app_metadata.user_role:"admin"` (o campo que o decoder antigo lia) **não** ganha rank de escrita |
| `TestRankDosPapeisFuncionais` (12 casos) | admin/gestor/operacoes/corretor ≥ rank de escrita; cliente/auditor/financeiro/marketing = leitura; owner/admin = root; `authenticated` = 1; `anon` = 0 |
| `TestRequireMinRoleUsaRankVerificado` | `requireMinRole(ctx,"broker")` libera os 4 papéis de escrita, nega os demais, e nega contexto sem rank verificado |
| `TestProbesDeInfraContinuamPublicos` | `/health`, `/live`, `/ready`, `/metrics` = 200 sem token |
| `TestPreflightContinuaLiberado` | `OPTIONS /mcp/sse` = 204 (CORS não é barrado pela auth) |
| `TestVerifiedSessionContextIgnoraHeaderDeTenant` | sem claims verificadas, tenant vazio e rank 0 (nenhum header alimenta a sessão) |

Saída integral: `C7-mcp-after-green.txt`. Resumo:

```text
--- PASS: TestProbesDeInfraContinuamPublicos (0.01s)
--- PASS: TestPreflightContinuaLiberado (0.00s)
--- PASS: TestMCPSSERejeitaTokenNaoVerificado (0.16s)   [7/7 subtests]
--- PASS: TestMCPMessagesRejeitaTokenNaoVerificado (0.08s)  [3/3 subtests]
--- PASS: TestMCPSSEAceitaTokenVerificado (0.07s)
--- PASS: TestTenantEPapelVemDasClaimsVerificadas (0.09s)
--- PASS: TestPapelSemEscritaNaoAlcancaToolsDeEscrita (0.09s)
--- PASS: TestAppMetadataUserRoleNaoConcedeRank (0.12s)
--- PASS: TestRankDosPapeisFuncionais (0.00s)  [12/12 subtests]
--- PASS: TestRequireMinRoleUsaRankVerificado (0.00s)
--- PASS: TestVerifiedSessionContextIgnoraHeaderDeTenant (0.00s)
PASS
ok  	toca-mcp	0.844s
```

## 5. Suíte completa do módulo (comando pedido)

```text
$ cd /Users/macbookair/toca/toca-mcp && go build ./... && go test ./...
--- go build ./... ---
BUILD EXIT=0 (sem saída)
--- go test ./... ---
ok  	toca-mcp	0.877s
TEST EXIT=0
--- go vet ./... ---
VET EXIT=0 (sem saída)
--- gofmt -l (vazio = formatado) ---
```

Saída integral em `C7-mcp-go-test-all.txt`. Os dois testes pré-existentes (`sanitize_test.go`,
`sanitize_credenciais_test.go`) seguem passando/skipando como antes; nenhum arquivo fora de `toca-mcp/` foi
tocado e nenhum arquivo não alterado foi reformatado (`gofmt -l .` vazio).

O `toca-mcp/Dockerfile` compila com `GOWORK=off GOFLAGS=-mod=readonly`, então o build standalone (sem o
`go.work`) foi verificado separadamente — é o que roda na imagem:

```text
$ cd /Users/macbookair/toca/toca-mcp && GOWORK=off GOFLAGS=-mod=readonly go build -o /tmp/toca-mcp-server main.go
BUILD EXIT=0 (sem saída)
$ GOWORK=off GOFLAGS=-mod=readonly go vet ./...
VET EXIT=0 (sem saída)
```

(as dependências novas do `pkg/auth` estão em `go.mod`/`go.sum` — `go mod tidy` foi executado no módulo).

## 6. Verificado vs. assumido

**Verificado por execução:**
- token forjado/ausente/adulterado/expirado/chave desconhecida → 401 em `/mcp/sse` e `/mcp/messages`;
- token válido → 200 no stream SSE, sessão criada, `tools/call` executado, tenant e papel vindos das claims
  (`X-Tenant-Id: victim` ignorado) e `tools/list` filtrado pelo rank verificado;
- token verificado sem tenant → 401; probes e preflight públicos;
- `go build`, `go vet`, `go test` do módulo verdes; `gofmt -l` vazio; build standalone no modo do Dockerfile
  (`GOWORK=off GOFLAGS=-mod=readonly`) verde.

**Assumido / não verificado nesta tarefa:**
- O comportamento do **toca-ai** (único cliente real) foi lido, não executado: ele envia
  `Authorization: Bearer <token>` em **ambos** os requests (o transporte SSE do mcp-go replica os headers no
  POST — `transport/sse.go:467`) e obtém o token do próprio contexto autenticado (`chat_handler.go:64,168`),
  então a conexão continua autenticando. Se algum fluxo do toca-ai chamar `Connect` com token vazio, agora
  ele falha fechado (antes conectava e só quebrava no gateway) — é mudança de comportamento esperada.
- **Tenant do header vs. tenant do token**: qualquer chamador que hoje mande um `X-Tenant-Id` **diferente** do
  tenant do próprio token passa a operar no tenant do token. É a correção pretendida (o cluster de achados
  cross-tenant depende disso), mas é uma mudança de contrato observável para clientes.
- **Ambiente local**: o `docker-compose.yml` de dev não injeta `SUPABASE_URL`/`SUPABASE_JWKS_URL` no
  `toca-mcp` (o de produção injeta `SUPABASE_URL`). Sem uma das duas, a superfície MCP responde 401 para
  todo mundo. Não alterei os composes (fora do escopo desta tarefa) — o `toca-mcp/env.example` documenta a
  variável. **Ação de deploy necessária**: adicionar `SUPABASE_JWKS_URL` (ou `SUPABASE_URL`) ao serviço
  `toca-mcp` no `docker-compose.yml` de dev.
- **Rank de escrita por papel**: `financeiro`, `marketing`, `auditor`, `parceiro` e `cliente` ficam em
  somente-leitura porque o MCP usa um único limiar ("broker") para 22 tools heterogêneas. A matriz de perfis
  dá escrita parcial a financeiro/marketing em outros módulos; representar isso exigiria granularidade por
  tool, que esta correção não inventa (negar é a falha segura).
- A claim `app_metadata.user_role` era lida só pelo decoder removido; ela deixa de conceder rank. Segundo o
  próprio laudo, o toca-auth nunca a grava — se algum token antigo em circulação depender dela, ele cai para
  o rank da claim `role`/`functional_role`.
- `requireMinRole` continua sendo um gate **grosso** por sessão: não substitui `RequirePermission` por
  recurso no gateway. O C7 fica fechado (não há mais forja de identidade nem tenant de header); autorização
  fina continua sendo decisão do gateway, como antes.
- **Risco residual (não é regressão, é desenho do transporte SSE do SDK)**: a sessão do MCP não é amarrada ao
  tenant/token que a abriu. Quem souber o `sessionId` de outra sessão e tiver um token válido consegue fazer
  POST em `/mcp/messages?sessionId=<alheio>` e a resposta sai no stream SSE do dono da sessão. A identidade
  usada no tool call é a do token de quem faz o POST (tenant/papel verificados), então não há escrita
  cross-tenant pelo tenant do token — mas há injeção de resposta no stream de terceiro. Antes da correção isso
  era alcançável **sem token nenhum**; agora exige token válido e o id de sessão (que aparece em log de nível
  info). Amarrar sessão↔tenant exigiria mexer no handler de SSE do SDK — fora do escopo desta correção mínima,
  registrado aqui para decisão do dono do serviço.

## Arquivos de evidência

- `C7-mcp-before-red.txt` — teste-scratch falhando no código antigo (token forjado aceito).
- `C7-mcp-before-scratch-test.go.txt` — cópia integral do scratch test removido.
- `C7-mcp-after-green.txt` — suíte de autenticação verde depois da correção.
- `C7-mcp-go-test-all.txt` — `go build ./... && go test ./...` + `go vet` + `gofmt -l` do módulo.
