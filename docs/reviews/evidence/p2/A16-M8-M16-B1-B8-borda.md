# P2/A16+M8+M16+B1+B8 — endurecimento de borda

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achados A16, M8,
M16, B1 e B8 (plano §10, item 32).
**Data:** 2026-09-19.
**Módulos tocados:** `pkg` (`config`, `middleware`, `storage`, `apidocs`), `gateway`,
`toca-auth`, `toca-signature` e os 8 serviços com Swagger; stacks Compose e
observabilidade.

## A16 — identidade de borda controlada pelo cliente

Três superfícies exploravam o mesmo furo: o gin nasce confiando em **todos** os
proxies (`trustedProxies = 0.0.0.0/0, ::/0`), então `c.ClientIP()` devolvia o
valor que o cliente escrevesse em `X-Forwarded-For`; e a chave do bucket de rate
limit do gateway ainda incluía `X-Tenant-Id`. Um atacante rotacionava dois
cabeçalhos e ganhava um bucket novo por requisição — o limite de 20/min de
`/auth/login` (força bruta de senha) e o de 60/min do `RequireInternalKey`
(brute force da chave interna) deixavam de existir.

**Correções**

| Onde | Antes | Depois |
| --- | --- | --- |
| `pkg/middleware/trusted_proxies.go` (novo) | cada serviço decidia (ou não) por conta própria; sem configuração o gin confiava em todos | política única: `TRUSTED_PROXIES` (CIDRs) ou **falha fechada** — nenhum proxy confiado, cabeçalhos de encaminhamento ignorados. Curinga (`0.0.0.0/0`, `::/0`) é **recusado em release**, entrada inválida é descartada com log |
| `gateway/cmd/gateway/router.go` | sem `SetTrustedProxies` | `pkgmw.ApplyTrustedProxies(r)` na engine pública |
| `toca-signature/internal/api/v1/routes/routes.go` | implementação local com "vazio = confia em todos" | mesma política compartilhada (a allowlist de IP do webhook do Clicksign lê `c.ClientIP()`) |
| `gateway/internal/middleware/rate_limit.go` | `key = ip + "\|" + X-Tenant-Id`; métrica com o valor do cliente | `key = ip + ":" + endpointGroup`; métrica com fingerprint do IP (`ip:<sha256[0:4]>`) |
| `gateway/internal/services/proxy/service.go` | `X-Forwarded-For`/`X-Real-IP`/`Forwarded` do cliente repassados intactos ao serviço interno (o `ReverseProxy` só **acrescenta** o par TCP) | cadeia reconstruída: resolve `c.ClientIP()` **antes** de apagar os cabeçalhos do cliente e injeta o cliente real; o `ReverseProxy` acrescenta o par do gateway, formando `<cliente real>, <gateway>` |

O último ponto importa porque os serviços usam `c.ClientIP()` (limiter do
`RequireInternalKey`, allowlist do webhook, logs): sem a sanitização, o primeiro
item da lista — o que o cliente mandou — era justamente o que o gin devolvia com
a configuração padrão.

Configuração nos stacks: `TRUSTED_PROXIES=${TRUSTED_PROXIES:-172.16.0.0/12,10.0.0.0/8,192.168.0.0/16}`
em `gateway` (local/prod/beta) e `toca-signature` (local/prod/beta); sem ela, o
Traefik seria o "cliente" de todo mundo e um único bucket global derrubaria o
login de todos os usuários.

## M8 — duas rotas internas com comparação caseira

`POST /internal/accounts/ensure-client` e `GET /internal/companies/:id/members`
comparavam `X-Internal-Key` com `!=` (não constante), sem rate limit, sem
auditoria e **sem aceitar as chaves nomeadas** (`INTERNAL_SERVICE_KEYS`) — o que
travava a migração do A2 exatamente nas duas rotas que criam conta de cliente e
listam membros da empresa. Ambas passam a usar
`pkgAuth.RequireInternalKey()`.

## M16 — Swagger público

`pkg/apidocs` (novo) é o único lugar que conhece o gate: fora de release monta a
documentação, em release **não registra a rota**. Aplicado em `toca-auth`,
`toca-comm`, `toca-crm`, `toca-core`, `toca-deal`, `toca-signature`,
`toca-portal` (que registrava fora do grupo autenticado) e `toca-financial`
(que já exigia JWT e agora também tem o gate de ambiente).

A causa de raiz era a duplicação do critério: `pkg/config` exportou
`IsReleaseEnv` e as **quatro cópias** que existiam passaram a chamá-lo —
`gateway/internal/middleware/cors.go`, `toca-ai/internal/handlers/router.go`,
`toca-mcp/main.go` e `toca-comm/.../webhook_signature_policy.go` (esta última se
descrevia como "espelha o critério do gateway/toca-mcp", exatamente o risco de
drift que deixaria Swagger ou webhook abertos em release).

## B1 — `/metrics` anônimo na borda

Antes: a engine pública do gateway registrava `/metrics` e em beta o router do
Traefik para `/metrics` chegava sem os middlewares de basic-auth/IP-allowlist do
stack de produção — `curl https://$API_HOST/metrics` devolvia 200.

Depois: `/metrics` vive num **listener interno** (`GATEWAY_METRICS_PORT`, padrão
9091) que a borda não alcança e que os stacks de release não publicam (`expose`,
nunca `ports`); a engine pública devolve 404, e a regra `!PathPrefix('/metrics')`
do router principal mantém o 404 na borda mesmo se alguém reintroduzir a rota.
`docs/observability/prometheus/prometheus.yml` passou a apontar o job `gateway`
para `gateway:9091`; os labels `gateway-metrics-*` (router + middlewares) foram
removidos de `docker-compose.prod.yml`/`beta.yml`, junto das variáveis
obrigatórias `GATEWAY_METRICS_BASIC_AUTH_USERS`/`GATEWAY_METRICS_ALLOWED_IPS`.

## B8 — diretório de uploads servido sem autenticação

`toca-deal` montava `r.Static("/uploads", "./uploads")`: contratos, documentos de
identidade e comprovantes ficavam legíveis sem credencial (e o volume real é
`/uploads`, não `./uploads` — o mount podia servir o diretório errado conforme o
WORKDIR da imagem). O mount foi **removido**; o arquivo local continua sendo
entregue pelos endpoints autenticados (documento, checklist do operador e do
portal), que antes tinham **quatro cópias** do mesmo `filepath.Join(STORAGE_DIR,
parts[1])` e agora usam `storage.LocalUploadPath/LocalUploadFile` — uma única
implementação, com confinamento ao `STORAGE_DIR` (referência com `..` é
recusada, o que fecha também um path traversal latente).

## Testes

| Teste | O que trava |
| --- | --- |
| `pkg/middleware` `TestResolveTrustedProxyPolicy` (8 casos) | vazio ⇒ falha fechada; curinga recusado em release e aceito em dev; inválidas descartadas |
| `pkg/middleware` `TestApplyTrustedProxies*` (3) | XFF do cliente ignorado sem proxy confiável; honrado quando o par é proxy declarado; curinga em release degrada para falha fechada |
| `gateway` `TestAuthRateLimitCannotBeRotatedByTenantHeader` | 21 tentativas de login com 21 tenants ⇒ 429 na 21ª |
| `gateway` `TestAuthRateLimitCannotBeRotatedByForwardedFor` | 21 tentativas com XFF variando ⇒ 429 na 21ª |
| `gateway` `TestRateLimitKeepsPerIdentityBuckets` | identidades distintas continuam com buckets independentes (sem balde global) |
| `gateway` `TestRateLimitRejectionMetricKeyIsNotClientControlled` | a métrica não expõe valor escolhido pelo cliente e registra `ip:<fingerprint>` |
| `gateway` `TestReverseProxySanitizesClientSuppliedForwardedHeaders` | valor forjado não chega ao serviço interno; `X-Real-IP`/`Forwarded` removidos |
| `gateway` `TestReverseProxyForwardsTrustedProxyClientIP` | cliente real visto pelo proxy confiável é o valor repassado |
| `gateway` `TestPublicEngineDoesNotServeMetrics` | engine pública ⇒ 404 em `/metrics`, 200 em `/health` |
| `gateway` `TestMetricsEngineServesMetrics` | listener interno serve o scrape e **não** serve API |
| `gateway` `TestPublicEngineIgnoresUntrustedForwardedFor` | engine real do gateway resolve IP pelo par TCP |
| `toca-auth` `TestInternalRoutesUseRequireInternalKeyGuard` | chave nomeada aceita nas duas rotas + rate limit de 60/min presente |
| `pkg/apidocs` `TestRegisterIsGatedByEnvironment` (5 ambientes) e `TestEnabledMirrorsReleaseEnvironments` | Swagger ausente em `production`/`prod`/`release` e presente em dev/test |
| `pkg/storage` `TestLocalUploadPath` (8 casos), `TestLocalUploadPathDefaultBase`, `TestLocalUploadFileRequiresExistingFile` | resolução do storage local, default `/uploads`, recursão de diretório recusada, traversal recusado |
| `toca-deal` `TestServeLocalUploadIfPresent`, `TestServeLocalUploadIfPresentRejectsTraversal` | arquivo local servido pelo endpoint autenticado; traversal não vaza |

## Prova por mutação (vermelho antes / verde depois)

Log cru: `docs/reviews/evidence/p2/A16-M8-M16-B1-B8-mutations.txt` (8 mutações de
código) e `docs/reviews/evidence/p2/A16-M8-M16-B1-B8-ci-mutations.txt` (5
mutações que reintroduzem cada condição antiga e confirmam que a invariante de CI
acusa).

| Mutação | Resultado |
| --- | --- |
| chave do rate limit volta a incluir `X-Tenant-Id` | FALHA — `tentativa 20 (tenant-20): status 200, want 429` |
| gateway deixa de aplicar `ApplyTrustedProxies` | FALHA — `ClientIP = "10.9.9.9", want o par TCP` |
| proxy deixa de sanitizar a cadeia | FALHA — `X-Forwarded-For repassou valor do cliente: "1.2.3.4, 5.6.7.8, 198.51.100.9"` |
| rota interna volta à comparação caseira | FALHA — `chave nomeada recusada (401)` |
| gate do Swagger sempre habilitado | FALHA — `Register devolveu true, want false` (produção) |
| `/metrics` volta para a engine pública | FALHA — `GET /metrics na engine pública = 200, want 404` |
| resolução do storage sem confinamento | FALHA — `LocalUploadPath("/uploads/../../etc/passwd") ok=true` |
| download autenticado deixa de servir arquivo local | FALHA — `status 302, want 200` |
| `r.Static` volta ao `toca-deal` | CI `[B8]` detectada na linha do mount |
| `GetHeader("X-Internal-Key")` volta ao `toca-auth` | CI `[M8]` detectada |
| Swagger registrado fora do `apidocs.Register` | CI `[M16]` detectada |
| `/metrics` registrado em `buildPublicEngine` | CI `[B1]` detectada |
| router público de `/metrics` volta ao stack beta | CI `[B1]` detectada |

## Sonda de runtime

`docs/reviews/evidence/p2/A16-B1-runtime-probe.txt` (binário do gateway em
`APP_ENV=production`/`APP_MODE=release`):

```
GET http://127.0.0.1:18080/metrics -> 404
GET http://127.0.0.1:18080/health  -> 200
GET http://127.0.0.1:19091/metrics -> 200 (listener interno)
GET /api/v1/deal/internal/deals/x na borda -> 404 (C10 preservado)
21 POSTs /api/v1/auth/login rotacionando X-Tenant-Id e X-Forwarded-For -> 429 na 21ª
com TRUSTED_PROXIES=127.0.0.1/32: XFF fixo -> 429 na 21ª; XFF variando -> 502 (buckets distintos)
```

## Invariantes novas de CI (`make check`)

`scripts/check-route-guards` passou a recusar: comparação caseira de
`X-Internal-Key` em arquivo de rotas (M8), `ginSwagger.WrapHandler` fora de
`apidocs.Register` (M16), `/metrics` na `buildPublicEngine` e router público de
`/metrics` nos stacks de release (B1), e `r.Static`/`StaticFile` em arquivo de
rotas (B8 — `StaticFS` continua permitido para o FS protegido do `toca-comm`).

## Suítes

Log completo: `docs/reviews/evidence/p2/final-p2-round3.txt`.

- `make check`: shell (22 scripts), Compose (local/test/beta/prod), RLS (66
  tabelas), `check-route-guards` ok, catálogo de permissões sem drift.
- Go: **86 pacotes `ok`, 0 falhas** nos 14 módulos (`pkg` 21, `gateway` 4,
  `toca-auth` 6, `toca-core` 5, `toca-crm` 6, `toca-deal` 6, `toca-comm` 4,
  `toca-financial` 17, `toca-ops` 4, `toca-calendar` 3, `toca-portal` 3,
  `toca-signature` 4, `toca-ai` 2, `toca-mcp` 1).
- `toca-mcp`: a suíte estava **quebrada antes desta rodada** (`missing go.sum
  entry` para `jackc/pgx/v5` e `jmoiron/sqlx`, importados via `pkg/audit` →
  `pkg/database`); `GOWORK=off go mod tidy` no módulo restaurou o build e o
  pacote passou a rodar (`ok toca-mcp`).
- Frontend: `tsc --build --noEmit` limpo; `vitest run --maxWorkers=2` com 177
  arquivos/1257 testes e 0 falhas — a máquina derrubou 1 worker por timeout do
  pool, o que tirou do relatório o arquivo
  `src/apps/portal/hooks/useDealMutations.test.tsx`, reexecutado isolado com 3/3
  testes passando (total efetivo 178 arquivos/1260 testes, 0 falhas). Nenhum
  arquivo do frontend foi alterado nesta rodada; a suíte roda como regressão.

## Observações e riscos residuais

- **Recuperação de métricas do gateway**: qualquer scrape externo que apontasse
  para `https://$API_HOST/metrics` para de funcionar por desenho; o caminho
  suportado é o listener interno (Prometheus na `toca-network`).
- `TRUSTED_PROXIES` sem a variável é falha fechada: em release o boot registra
  `edge.trusted_proxies_unset` (ERROR). Os stacks já trazem o default das redes
  de container; quem expõe o gateway atrás de outro proxy precisa declarar os
  CIDRs dele.
- **Registrado como continuação (P1)**: bucket de rate limit por *identidade de
  usuário* (claim `sub` verificada) exige JWKS na borda; hoje a identidade é o
  IP derivado de proxies confiáveis, que não é controlável pelo cliente — que é
  o requisito do achado.
- Os `/metrics` dos demais serviços continuam na porta do serviço, que em
  produção/beta é `expose` (só a `toca-network` alcança) — nenhum deles tem
  router no Traefik.
- `GATEWAY_METRICS_BASIC_AUTH_USERS`/`GATEWAY_METRICS_ALLOWED_IPS` deixaram de
  ser exigidas pelo stack de produção (as entradas no `.env` local ficaram
  inertes).
