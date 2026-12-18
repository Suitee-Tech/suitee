# Guia do Projeto Suitee (`toca`) — compêndio e trilha de leitura

> **Para quem é este guia:** quem acabou de entrar no projeto (ou voltou depois de um tempo) e precisa entender *como o código se organiza*, *por que ele é assim* e *em que ordem ler cada parte*. Não é um manual de usuário nem uma especificação de produto: é o mapa do território.
>
> **Como ele foi escrito:** todo fato aqui foi lido no código, nos manifests ou executado nesta máquina. Onde existe documentação mais profunda, o guia aponta o caminho em vez de repetir. Onde o código contraria a documentação antiga, o código vence — e isso está sinalizado.

**Estado:** verificado em **08/10/2026** contra o commit em `main`.
**Escala do repositório:** ~2.590 commits desde 14/03/2026 · 1.287 arquivos `.go` · 527 arquivos `*_test.go` · 1.369 arquivos `.ts`/`.tsx` no frontend · 271 arquivos de teste no frontend · 101 migrations SQL.

---

## Sumário

- [0. Como usar este guia](#0-como-usar-este-guia)
- [1. O produto em uma página](#1-o-produto-em-uma-página)
- [2. Mapa do repositório](#2-mapa-do-repositório)
- [3. Os cinco conceitos que explicam todo o resto](#3-os-cinco-conceitos-que-explicam-todo-o-resto)
- [4. A jornada de uma requisição (passo a passo)](#4-a-jornada-de-uma-requisição-passo-a-passo)
- [5. Anatomia de um serviço](#5-anatomia-de-um-serviço)
- [6. `pkg/` — a biblioteca padrão do projeto](#6-pkg--a-biblioteca-padrão-do-projeto)
- [7. Identidade, permissões e multi-tenancy](#7-identidade-permissões-e-multi-tenancy)
- [8. Eventos: como os domínios conversam](#8-eventos-como-os-domínios-conversam)
- [9. Banco de dados e migrations](#9-banco-de-dados-e-migrations)
- [10. Frontend (`toka`)](#10-frontend-toka)
- [11. Catálogo dos serviços](#11-catálogo-dos-serviços)
- [12. Integrações externas](#12-integrações-externas)
- [13. Ambientes, deploy e observabilidade](#13-ambientes-deploy-e-observabilidade)
- [14. Qualidade: testes, lints e verificações estruturais](#14-qualidade-testes-lints-e-verificações-estruturais)
- [15. Trilha de leitura (roadmap em 7 etapas)](#15-trilha-de-leitura-roadmap-em-7-etapas)
- [16. Receitas práticas](#16-receitas-práticas)
- [17. Armadilhas conhecidas](#17-armadilhas-conhecidas)
- [18. Referências cruzadas](#18-referências-cruzadas)
- [19. Glossário rápido](#19-glossário-rápido)

---

## 0. Como usar este guia

Três formas de consumo, escolha a sua:

| Se você quer… | Leia | Tempo |
|---|---|---|
| **Entender o todo antes de abrir o editor** | §1 → §3 → §4 → §15 | ~40 min |
| **Começar a mexer no código hoje** | §2 → §4 → §5 → §16 | ~1 h |
| **Depurar um problema específico** | §17 (armadilhas) → §16 (receitas) → doc do serviço em `docs/architecture/services/` | ~15 min |

Convenções deste guia:

- Caminhos são relativos à raiz do repositório. `arquivo.go:123` é linha exata lida no código.
- **Documentação canônica por tema** fica em `docs/` — quando este guia e um doc divergirem, abra issue: o código é a verdade.
- Os documentos em `docs/architecture/plans/` são **propostas**, não estado atual.

---

## 1. O produto em uma página

**Suitee** é um SaaS B2B de gestão imobiliária. Uma imobiliária (o **tenant**) usa a plataforma para levar um interessado do primeiro contato até o contrato assinado, a cobrança e o repasse — com portal para o cliente final.

Cadeia de valor coberta pelo código, em ordem:

```
captação/anúncio → lead → atendimento e roleta → visita (agenda) → proposta
      → negócio (deal) → contrato → assinatura eletrônica → financeiro
      (cobrança, comissão, repasse, inadimplência, fiscal) → portal do cliente
```

Três dimensões que atravessam tudo:

- **Multi-tenant:** tudo pertence a um `tenant_id`. Uma imobiliária nunca vê dado de outra (RLS no banco + filtro no código).
- **Perfis:** `admin`, `gestor`, `corretor`, `operacoes`, `financeiro`, `marketing`, `auditor`, `parceiro`, `cliente` — combinados com permissões `recurso:acao` (ex.: `leads:write`).
- **Planos:** Starter, Pro e Enterprise (`toca-financial/internal/services/plan_catalog.go`), com período de teste de 15 dias e limites por dimensão (leads, imóveis, usuários). A cobrança é recorrente via **AbacatePay** — ver §12.

Dois "apps" no mesmo frontend: o **painel da imobiliária** (raiz `/`) e o **portal do cliente** (`/portal/*`), servidos pela mesma SPA.

---

## 2. Mapa do repositório

```
toca/
├── gateway/              → API Gateway (única porta de entrada do backend)
├── pkg/                  → biblioteca interna compartilhada por todos os serviços
├── toca-auth/            → identidade: login, JWT, usuários, tenants, permissões
├── toca-core/            → domínio base: imóveis, empresas/parceiros, configuração do tenant
├── toca-crm/             → leads, roleta de distribuição, clientes, corretores
├── toca-deal/            → esteira: propostas, contratos, documentos (orquestrador/Saga)
├── toca-financial/       → cobranças, comissões, repasses, fiscal, assinatura do SaaS
├── toca-comm/            → notificações e mensagens (e-mail via Resend, in-app, WebSocket)
├── toca-ops/             → operações: vistorias, manutenção, tickets
├── toca-calendar/        → agenda e compromissos
├── toca-portal/          → backend da visão do cliente final
├── toca-signature/       → assinatura eletrônica (Clicksign) e PDF (Gotenberg)
├── toca-ai/              → chat, prompts, tool calls, extração de documentos
├── toca-mcp/             → servidor MCP: ferramentas/contexto para agentes de IA
├── toca-ocr/             → FastAPI + Docling (Python), serviço interno do toca-ai
├── toka/                 → frontend React/Vite/TypeScript (SPA: painel + portal)
├── supabase/migrations/  → 101 migrations SQL versionadas (schema + RLS)
├── scripts/              → verificação estrutural, deploy, diagnóstico
├── deploy/               → arquivos de apoio a infra (ex.: config do ClamAV)
├── docs/                 → documentação (este guia é a porta de entrada)
├── docker-compose*.yml   → 5 recortes de stack (local, test, beta, prod, build)
├── Makefile              → a interface de linha de comando do projeto
└── go.work               → workspace Go: 15 módulos (14 serviços + pkg)
```

**Os 15 módulos Go** (`Makefile:44` → `GO_MODULES`): `pkg`, `gateway`, `toca-auth`, `toca-core`, `toca-crm`, `toca-deal`, `toca-comm`, `toca-financial`, `toca-signature`, `toca-ops`, `toca-calendar`, `toca-portal`, `toca-mcp`, `toca-ai`, `gateway`. Note que **cada serviço é um módulo Go independente** (`go.mod` próprio) — não é um único módulo com pastas. Isso é o que permite buildar/deployar serviço por serviço, e é por isso que qualquer código comum tem de morar em `pkg/`.

Como ler a árvore de um serviço qualquer:

```
toca-crm/
├── cmd/                  → um ou mais binários (entrypoints). Ex.: cmd/server/main.go
├── internal/
│   ├── api/v1/routes/    → onde as rotas são registradas (Gin)
│   ├── api/v1/handlers/  → camada HTTP: bind, validação, resposta
│   ├── domain/           → tipos e regras do domínio (lead, broker)
│   ├── service/          → casos de uso (a lógica de negócio de verdade)
│   └── repository/       → SQL/Postgres (o único lugar que fala com o banco)
├── migrations/           → SQL específico do serviço (histórico)
└── docs/                 → documentação do serviço
```

O gateway foge do padrão (não tem banco nem domínio): é `cmd/gateway/` + `internal/{handlers,middleware,services/proxy,config}`.

---

## 3. Os cinco conceitos que explicam todo o resto

Se você entender estes cinco, o resto do repositório vira detalhe.

### 3.1 Um banco só, muitos inquilinos (RLS + `tenant_id`)

Não existe "banco por cliente". Existe **um** Postgres (Supabase) onde praticamente toda tabela tem `tenant_id` e uma política de RLS que compara essa coluna com a claim do JWT. A política padrão (modelo em `supabase/migrations/GUIDELINES.md`):

```sql
CREATE POLICY tenant_isolation ON schema.tabela
    FOR ALL TO authenticated USING (
        tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid
    ) WITH CHECK ( ... mesma expressão ... );
```

O serviço aplica `request.jwt.claims` **por conexão** do pool de aplicação (`pkg/database/postgres.go:288`, hook `applyJWTClaimsHook` chamado a cada `Acquire`, `set_config('request.jwt.claims', ...)` em `:323`). Consequência prática: se o contexto da requisição não tem tenant, o banco simplesmente não devolve linha — o "esquecimento" vira vazio, não vazamento (isso já causou um bug real: a linha parecia não existir).

Há um **segundo pool** para operações que precisam atravessar tenants (drainer do outbox, replay de DLQ, convite por token): `DATABASE_URI_SERVICE`, com role que faz `BYPASSRLS`. Ver §7.4.

### 3.2 A borda é burra de propósito (gateway = proxy + políticas)

O gateway **não valida JWT das rotas de negócio**. Ele:

- roteia por prefixo de path para o serviço dono (`gateway/internal/handlers/crm.go:13` → `/api/v1/leads` vai para o CRM);
- aplica políticas transversais: CORS, security headers, rate limit por IP, cache Redis, rejeição de `/internal/*` e o gate de plano (`gateway/cmd/gateway/router.go:99-110`);
- expõe `/metrics` numa porta **interna separada** (`:9091`), fora da borda pública (`router.go:33`).

Quem autentica é **cada serviço**, com o mesmo middleware (`pkg/auth/middleware.go:105`). Essa escolha explica metade das pegadinhas do projeto: se você adicionar uma rota nova no serviço e esquecer de registrá-la no gateway, o frontend recebe 404 — o `make check-route-guards` e o inventário gerado ajudam a não esquecer.

**Correção em relação a documentação antiga:** o gateway **não injeta** `X-Tenant-Id`. Ele só repassa o header (que o frontend manda). O tenant autoritativo de uma requisição de usuário é a **claim do JWT** (`pkg/auth/middleware.go:248`); o header só vale no ramo de chave interna.

### 3.3 Domínios conversam por eventos

Integração entre serviços **não** é HTTP na maioria dos casos: é evento no RabbitMQ (exchange `toca.events`, routing key = nome do evento). O contrato mora em `pkg/events/contracts/` e é importável por qualquer serviço (é o único acoplamento permitido).

Exemplo real: quando o contrato é assinado, `toca-deal` publica `contract.signed`; `toca-financial` consome e gera cobranças; `toca-comm` consome e notifica o cliente. Nenhum dos dois conhece o outro.

O barramento tem outbox transacional, retry, DLQ e deduplicação — detalhado em §8.

### 3.4 O modelo de dados é JSONB (não um schema relacional clássico)

A maior parte das tabelas tem poucas colunas (`id`, `tenant_id`, `metadata jsonb`, timestamps, `deleted_at`). O agregado inteiro vive em `metadata`. Exemplo real lido nesta sessão:

```sql
select metadata->>'status', metadata->'checkout'->'plan'->>'tier'
from financial.platform_subscriptions where tenant_id = ...;
```

Ganho: evoluir o domínio sem migration. Custo: cada consulta precisa conhecer o caminho JSON, e indexar exige índice de expressão (`((metadata ->> 'subscription_id'))`). Ao procurar "onde está o campo X", procure no **código Go do domínio** — a struct é a fonte da verdade; o SQL só guarda.

### 3.5 Uma release é uma SHA (e o deploy é um pipeline com estado)

Cada deploy builda imagens marcadas com a SHA do commit e as implanta juntas. O pipeline mantém estado em `.deploy/<env>/state/` (`current-sha`, `previous-sha`, `pending-sha`) e sabe **voltar** para a última release saudável. Duas consequências que você vai sentir:

- Não existe "deploy do meu working directory": o que vai para o servidor é um snapshot do Git (`git archive`) da SHA.
- **O build Go não é reproduzível**: o mesmo commit gera imagens com IDs diferentes, e o pipeline recusa reconstruir a mesma SHA (`rebuild da mesma release produziu imagens divergentes`). Para re-deployar o *mesmo* código, é preciso um commit novo (nem que seja de documentação) — foi assim que este projeto operou hoje.

Detalhes operacionais em §13.

---

## 4. A jornada de uma requisição (passo a passo)

Pegue uma ação concreta: **criar um lead** no painel. Acompanhe o caminho real.

**1) Navegador → ingress (Traefik, em produção)**
O frontend e a API ficam em hosts distintos (`app.suitee.com.br`, `api.suitee.com.br`). Em produção, o próprio nginx do frontend também faz proxy de `/api/*` para `gateway:8080` (`toka/nginx.conf:57-85`), então a SPA pode usar URL relativa.

**2) Frontend monta a chamada**
`toka/src/shared/services/httpClient.ts:31` cria o axios com `withCredentials`. O interceptor (`:55-77`) injeta `Authorization: Bearer <access token>`, `X-Tenant-Id` (de `localStorage.current_company_id`) e `X-Request-ID` (`toka/src/shared/services/api.ts:238-249`). O **access token vive só em memória**; o **refresh token é cookie HttpOnly** — ver §10.3.

**3) Gateway recebe**
`gateway/cmd/gateway/router.go:99-110` aplica a cadeia: RequestID → tracing → métricas → timeout (60 s, exceto streaming de IA/WebSocket) → CORS → security headers → rejeita `/internal/*` → cache Redis → rate limit → gate de plano (`RequireActiveSubscription`). Depois o handler do domínio faz o proxy: `gateway/internal/handlers/crm.go:13` mapeia `POST /api/v1/leads` para `CRM_SERVICE_URL`. O proxy é um `httputil.NewSingleHostReverseProxy` (`gateway/internal/services/proxy/service.go:23-51`).

**4) Serviço autentica**
O `toca-crm` sobe o middleware comum (`pkg/auth/middleware.go:105`): valida o JWT contra o JWKS do Supabase (`InitJWKS`, refresh de 1 h), aceita só RS256/ES256, rejeita token de refresh, extrai `app_metadata` (`tenant_id`, `functional_role`, permissões) e publica tudo no contexto Gin + `context.Context` (`:300-334`). Sem tenant → 403.

**5) Rota e permissão**
A rota é declarada em `toca-crm/internal/api/v1/routes/routes.go:179`:
```go
leads.POST("", auth.RequirePermissionOrInternalKey(permissionProvider, "leads:write"), leadHandler.Create)
```
`RequirePermission` consulta o provedor de permissões (o `toca-core` é a fonte; ver §7.2) e devolve 403 quando nega. Se o provedor cair, a resposta é **503 fail-closed** (`pkg/auth/middleware.go:1002`) — nunca um 403 silencioso.

**6) Handler → service → repositório**
O handler (`toca-crm/internal/api/v1/handlers/lead_handler.go:118`) faz bind/validação, pega o tenant do contexto e delega. A regra de negócio fica no `service`; o SQL, no `repository`.

**7) Banco com RLS**
O repositório usa o pool de aplicação. Ao pegar a conexão, o hook aplica `request.jwt.claims` com o tenant do contexto; a política RLS filtra e o `WITH CHECK` valida a inserção. Toda query de escrita carrega o `tenant_id` **também no `WHERE`/valores** — o `make check-tenant-writes` verifica isso estaticamente.

**8) Efeitos colaterais**
Se a ação precisa avisar outro domínio, o service publica um evento. Para entrega garantida, usa `EnqueueOutboxInTx` dentro da mesma transação (`pkg/events/outbox.go:91`) — o registro vai para `events.outbox_events` e um drainer publica no RabbitMQ. Sem consumidor registrado, o publish com `mandatory=true` **falha na hora** e o outbox acumula tentativas até `FAILED` (§8.5).

**9) Resposta**
Envelope padrão de `pkg/response` (`response.go:18`): `{ success, message, statusCode, data }`. Erros internos viram 500 genérico com o detalhe só no log (`internal_error.go:24`), para não vazar SQL.

---

## 5. Anatomia de um serviço

Quatro camadas, sempre nesta ordem de dependência:

| Camada | Pasta (`toca-crm` como exemplo) | Responsabilidade | Não pode |
|---|---|---|---|
| HTTP | `internal/api/v1/handlers` + `.../routes` | bind, validação de entrada, status e envelope de resposta | conter regra de negócio |
| Caso de uso | `internal/service` | orquestra domínio, transação, eventos | escrever SQL direto |
| Domínio | `internal/domain` | tipos, invariantes, enums, erros sentinela | depender de HTTP ou SQL |
| Persistência | `internal/repository` | SQL, mapeamento JSONB ↔ struct | decidir regra de negócio |

Regras que valem para todo serviço novo:

1. **Rotas só em `routes.go`** (alguns serviços usam `handlers/router.go`) — é o arquivo que o inventário gerado lê.
2. **Toda rota de negócio tem guarda de permissão** (`RequirePermission`/`RequireAnyPermission`/`RequireFunctionalRole`). Há checker para isso (§14).
3. **Erros de domínio são sentinelas** (`ErrConflict`, `ErrNotFound`, `ErrUnavailable`) e o handler os traduz para status HTTP. Foi exatamente o que faltou num bug real desta sessão: o handler comparava *texto* de erro em vez de `errors.Is`, e um caso de "fora do escopo" virava 500 (`toca-deal/internal/api/v1/handlers/contract_handler.go`).
4. **Escrita sempre com `tenant_id`**, nunca derivado do corpo da requisição.
5. **Configuração só por variável de ambiente**, lida via `pkg/config` no `main.go` — nunca `os.Getenv` espalhado.

Esqueleto de um `main.go` de serviço (todos seguem o mesmo desenho):

```
1. pkg/config     → carrega env e valida o obrigatório (falha cedo)
2. pkg/logger     → logs estruturados (slog) com request_id/tenant
3. pkg/tracing    → OTel (spans por requisição)
4. pkg/database   → dois pools (aplicação + serviço)
5. pkg/events     → event bus (RabbitMQ + outbox)
6. rotas + middlewares (pkg/middleware + pkg/auth)
7. pkg/health     → /health, /ready, /health/deep
8. pkg/metrics    → /metrics (porta interna)
9. graceful shutdown
```

---

## 6. `pkg/` — a biblioteca padrão do projeto

27 subpacotes. Os que importam no dia a dia:

### 6.1 Presentes em praticamente todos os serviços (13/13)

| Pacote | Arquivo principal | O que faz |
|---|---|---|
| `pkg/config` | `config.go:89` | env → structs tipadas; exige `SUPABASE_JWKS_URL` e `INTERNAL_API_KEY`; `IsReleaseEnv` (`:220`) é o critério único de "release" |
| `pkg/logger` | `logger.go`, `context_handler.go` | `slog` com handler que injeta `request_id`, tenant e usuário |
| `pkg/metrics` | `metrics.go`, `business.go` | middleware Prometheus + métricas de negócio + `SetRLSBackstopActive` |
| `pkg/tracing` | `otel.go` | provider OTel e `tracing.Middleware(serviço)` |
| `pkg/health` | `gin.go:36` | `/health`, `/ready` (com checkers de Redis/DB) e `/health/deep` |

### 6.2 Quase todos (10-12)

| Pacote | O que faz |
|---|---|
| `pkg/auth` | validação JWT/JWKS, guardas de permissão, chaves internas, catálogo de permissões (`middleware.go:105`, `permission_catalog.go`, `service_identity.go`) |
| `pkg/context` | tenant/account/usuário/permissão no `context.Context` (`context.go:199-214`) |
| `pkg/middleware` | stack Gin padrão: RequestID, logger, CORS, security headers, timeout, recovery, trusted proxies |
| `pkg/database` | os dois pools, RLS por conexão, transações, backstop (`postgres.go:44`) |
| `pkg/response` | envelope JSON e helpers 200/201/400/401/403/404/409/422/500/504 |
| `pkg/validation` | validadores (documento, telefone, nome, tags) e bind do Gin |
| `pkg/audit` | trilha append-only em `audit.events`, retenção de 5 anos (`audit.go`) |
| `pkg/events` | barramento RabbitMQ + outbox + DLQ (`rabbitmq.go`, `outbox.go`, `contracts/`) |
| `pkg/clients` | clientes HTTP serviço-a-serviço com breaker e chave interna (`client.go:45`) |

### 6.3 Especializados (use quando o assunto aparecer)

`pkg/apidocs` (Swagger só fora de release) · `pkg/storage` (local/S3/Supabase + processamento de imagem) · `pkg/money` (formatação BRL) · `pkg/timeutil` (fuso do tenant, `DateOnly`) · `pkg/domain` (`TenantID` tipado) · `pkg/gdpr` (anonimização/LGPD) · `pkg/pii` (mascarar e-mail/telefone/CPF no log) · `pkg/partnershipaccess` (grants de parceria) · `pkg/propertymatch` (score preferência × imóvel) · `pkg/captacao` (sincroniza lead ↔ imóvel) · `pkg/exports` (CSV/PDF com worker) · `pkg/pagination` (cursor opaco e `Page[T]`) · `pkg/pdf` (Gotenberg) · `pkg/virusscan` (ClamAV fail-closed) · `pkg/icalendar` (`.ics`) · `pkg/cmd` (binários utilitários: `gen-permission-catalog`, `dev-verify-outbox`).

> **Regra de ouro:** se dois serviços precisam da mesma lógica, ela vai para `pkg/` — nunca um serviço importando o `internal/` do outro (os `internal/` são privados por definição do Go, e o `make lint`/boundaries reforça).

---

## 7. Identidade, permissões e multi-tenancy

### 7.1 Quem é o usuário: o JWT

O Supabase Auth emite o JWT. O middleware de cada serviço (`pkg/auth/middleware.go:105`) valida contra o JWKS e extrai de `app_metadata`:

- `tenant_id` — a imobiliária;
- `functional_role` — o perfil (`admin`, `corretor`, `cliente`…);
- permissões efetivas (o catálogo diz quais cada papel tem por padrão);
- `sub` — o usuário.

O token de refresh é rejeitado nesse caminho (`token_type=refresh` → 401). O middleware também confere revogação de vínculo no Redis (fail-open, `:272-300`) — ou seja, se o Redis cair, ninguém é bloqueado por engano.

### 7.2 Permissões: um catálogo, duas linguagens

O catálogo canônico é **Go**: `pkg/auth/permission_catalog.go`. Cada entrada tem ID (`recurso:acao`), label, módulo e os papéis que a têm por padrão. O frontend consome uma versão TypeScript **gerada** por `pkg/cmd/gen-permission-catalog`; o `make check-permission-catalog` falha se as duas divergirem.

Guardas disponíveis: `RequirePermission` (`middleware.go:906`), `RequireAnyPermission` (`:1022`), `RequireFunctionalRole` (`:648`), `RejectFunctionalRole` (`:685`, usado para impedir que o papel `service` chame rota de usuário) e `RequireRole` (`:775`). O perfil `root` faz bypass **auditado** (evento `auth.permission_bypass`, `:927`).

O provedor de permissões pergunta ao `toca-core`. Se ele não responder, a resposta é **503** (`:1002`) — nunca "deixa passar".

### 7.3 Chaves internas: como um serviço prova que é interno

Três nomes que confundem, então:

| Variável | Papel |
|---|---|
| `INTERNAL_API_KEY` | segredo compartilhado legado; sem vínculo de tenant |
| `INTERNAL_SERVICE_KEYS` | registro **nomeado** `nome:chave[:tenantA\|tenantB]` — permite revogar/limitar por serviço |
| `INTERNAL_CALLER_KEY_<SERVIÇO>` | o que **este** serviço apresenta ao chamar outro (vai no header `X-Internal-Key`) |

O header é comparado em tempo constante (`crypto/subtle`) com rate limit e log de fingerprint SHA-256 (`middleware.go:499-566`). No boot, cada serviço compara a chave que apresenta com o registro e loga `auth.internal_caller_key_unregistered` se não casar (`service_identity.go:234-307`). A borda rejeita qualquer `/internal/` com 404 (`gateway/internal/middleware/internal_paths.go:19`) — rota interna não sai para a internet nem por engano.

### 7.4 Os dois pools e o backstop de RLS

`pkg/database/postgres.go:44` monta:

- **Pool de aplicação** (`DATABASE_URI`): sujeito a RLS; recebe `request.jwt.claims` por conexão. É o pool padrão de tudo que é do usuário.
- **Pool de serviço** (`DATABASE_URI_SERVICE`): role com `BYPASSRLS`, **sem** claims; usado só para operações legitimamente cross-tenant. Em release, as duas URIs precisam existir e **diferir** (`pkg/config/config.go:203`), e o boot falha se o role de serviço não bypassar RLS.

`RunInServiceContext` (`postgres.go:526`) abre transação no pool de serviço; uma transação de tenant nunca é reaproveitada como de serviço. O **backstop** (`rls_backstop.go:51`) mede no boot se o role de aplicação realmente respeita RLS e publica a métrica `database_rls_backstop_active`; com `REQUIRE_RLS_BACKSTOP=true` o boot falha se não respeitar.

---

## 8. Eventos: como os domínios conversam

### 8.1 Modelo

- Exchange **topic durável** `toca.events`; routing key = `Name()` do evento (`pkg/events/rabbitmq.go:23,306`).
- Também existem `toca.events.dlx` (dead-letter) e `toca.events.retry.return` (`:26-27`).
- Headers carregam `tenant_id` (`:317`).
- Contratos compartilhados em `pkg/events/contracts/*.go` (`lead`, `deal`, `financial`, `signature`, `calendar`, `rental`, `ticket`, `captacao`…). Cada contrato implementa `EventID()`, `Name()`, `Payload()`.
- Mapa publicador → consumidor mantido em `docs/architecture/integracao-eventos.md` e no inventário gerado (`docs/architecture/generated/routes-events.md`, seção "Eventos").

### 8.2 Publicar

```go
// simples: direto no broker, com publisher confirms e mandatory=true
err := bus.Publish(ctx, LeadCreatedEvent{...})

// garantido: grava no outbox e o drainer publica depois (at-least-once)
err := bus.PublishReliable(ctx, event)

// atômico com a escrita de negócio (preferido dentro de transação):
err := pgDB.RunInTx(ctx, func(txCtx context.Context, tx pgx.Tx) error {
    if err := repo.Save(txCtx, tx, lead); err != nil { return err }
    _, err := bus.EnqueueOutboxInTx(txCtx, tx, event)
    return err
})
```

O `mandatory=true` é o detalhe que dói: mensagem sem rota **falha na hora** em vez de sumir (`rabbitmq.go:404-435`).

### 8.3 Consumir

`SubscribeWithQueue(queue, evento, handler)` cria fila **durável** com `Qos(1)` e ack manual (`rabbitmq.go:515,620`). Idempotência por `(consumer, message_id)` em `events.processed_events`, checada antes e gravada depois do handler (`:661-724`) — consumidor é obrigado a ser idempotente.

### 8.4 Falha, retry e DLQ

Handler com erro → fila `<queue>.retry` com TTL exponencial (base 2 s, teto 60 s, 5 tentativas) → DLX → `<queue>.dlq` → tabela `events.dlq_events` (com `death_count`). Replay operacional: `POST /admin/events/dlq/replay/:message_id` sob chave interna (`dlq_consumer.go:205-260`).

### 8.5 Outbox e o que aprendemos em produção

`events.outbox_events` é drenada a cada 2 s; até 10 tentativas com backoff exponencial; depois `status='FAILED'` com `last_error` (`outbox.go:16-39,287-359`). Uma linha `FAILED` **não** é retentada sozinha — precisa de intervenção.

Caso real desta sessão: `property.capturing_broker_added` era publicado mas **não tinha consumidor**. Resultado: o broker respondia `NO_ROUTE`, o publish empurrava para o outbox e cada mensagem terminava `FAILED` após 10 tentativas. Lição para o guia: antes de publicar um evento novo, **registre o consumidor** (ou aceite conscientemente que ele será descartado) e confira o inventário de eventos.

---

## 9. Banco de dados e migrations

### 9.1 Como está organizado

Um Postgres com schemas por domínio: `toca_auth`, `core`, `crm`, `deal`, `financial`, `ops`, `calendar`, `portal`, `signature`, `events`, `audit`, entre outros. Tabelas no padrão `id` + `tenant_id` + `metadata jsonb` + timestamps + `deleted_at` (§3.4).

As migrations (101 hoje) ficam em `supabase/migrations/` com nome `YYYYMMDDHHMMSS_descricao.sql`. As regras estão em `supabase/migrations/GUIDELINES.md` e valem para todo arquivo novo:

- **um assunto por migration**; nunca editar migration já publicada (a exceção: os antigos `scripts/postgres/*.sql`, congelados);
- a coluna de inquilino chama-se **sempre** `tenant_id` (`UUID`, novo padrão);
- **toda tabela multi-tenant declara RLS na mesma migration** que a cria, com `DROP POLICY IF EXISTS` antes (idempotência);
- a claim lê-se em `app_metadata` (`auth.jwt() -> 'app_metadata' ->> 'tenant_id'`), nunca no topo do JWT;
- exceções de RLS entram em `supabase/migrations/.no-rls-allowlist.txt` **com justificativa** — é o único botão que permite vazamento, então é revisado por outra pessoa.

O checker `scripts/check-migrations-rls` (rodado por `make check-rls`) reprova migration que cria tabela multi-tenant sem RLS e respeita a allowlist.

### 9.2 Como aplicar

O deploy **não** aplica migrations. O fluxo é separado, com gate próprio:

1. `supabase db push --dry-run` valida o que está pendente (é o que o pipeline chama);
2. aplicar de verdade, com `MIGRATION_DATABASE_URI` (role de DDL, nunca injetada nos serviços);
3. o gate (`scripts/deployment/migration-gate.sh`) exige aprovação explícita (`MIGRATION_APPROVAL_SHA`) e confere o ledger ao final — "manifesto e ledger reconciliados".

Detalhes: `docs/supabase/migration.md` e `docs/deployment/production-deploy.md`.

---

## 10. Frontend (`toka`)

### 10.1 Stack

React 19 + Vite + TypeScript, TanStack Query 5, axios, react-router 8, Radix UI + Tailwind 4, react-hook-form + zod, Recharts, Leaflet, Vitest + Testing Library, Playwright. `pnpm` e Node 24 (`toka/package.json`).

Scripts que você vai usar: `pnpm dev` (HMR em `:5173`), `pnpm test` (Vitest), `pnpm lint` (types + boundaries + quality + design), `pnpm build:ci` (build + budget de bundle + guarda de segredos), `pnpm test:e2e`.

### 10.2 Estrutura e o conceito de "apps"

```
toka/src/
├── app/            → bootstrap e compatibilidade: App.tsx (providers globais) e routes.tsx (roteador raiz)
├── apps/           → as aplicações: admin/ (painel) e portal/ (cliente final)
├── features/       → fatias verticais de feature (hoje: esteira/)
├── shared/         → reuso: ui/ (design system), components/, context/, services/, hooks/, pages/, tokens/, permissions/, ws/…
├── help/           → conteúdo markdown da Central de Ajuda
├── lib/            → infra de app (reactQuery, runtime-env, logger)
└── styles/         → CSS global (tailwind, theme, dark-mode)
```

**Não há dois frontends**: é uma SPA com um único `createBrowserRouter` (`src/app/routes.tsx:35`). A app é escolhida por **prefixo de rota**, não por host: o portal é montado primeiro (`/portal/*`, `:36`) e o admin ocupa `/` (`:38`). Por isso o portal do cliente é `app.suitee.com.br/portal`, não um subdomínio.

`src/app/**` é árvore de compatibilidade (com `eslint` ignorando e re-exports para `apps/`/`shared/`): código novo **não** deve importar de lá.

### 10.3 Sessão e cliente HTTP

- `toka/src/shared/services/httpClient.ts:31` — axios com `withCredentials: true` e timeout 45 s.
- **Access token só em memória**; **refresh token em cookie HttpOnly**; um hint booleano em `localStorage` (`auth_has_session`) só diz "vale tentar refresh?".
- Em 401, o refresh é **single-flight** (`shared/services/sessionRefresh.ts:37`) e nunca em `/auth/*` nem nas rotas do portal; falhou → limpa token e volta para `/login`.
- `X-Tenant-Id` sai de `localStorage.current_company_id` e é o que permite a troca de empresa (`switchContext`).
- O portal tem cliente e refresh **isolados** (`apps/portal/services/portal-api.ts`), porque a sessão do cliente final não é a do corretor.

### 10.4 Rotas e guardas

- Admin: `apps/admin/adminRouteRegistry.tsx:81` lista ~60 rotas com `permissions` e `planFeature`; `getAdminLayoutRouteObject()` (`:169`) envolve tudo no `Layout`.
- Guardas de componente: `ProtectedRoute` (sessão), `RequirePermission` (permissão), `RequirePlanFeature` (plano).
- Permissões no cliente vêm do catálogo gerado (`shared/permissions/catalog.generated.ts`) e do `PermissionsContext`.

### 10.5 Estado: servidor × cliente

- **Servidor** → TanStack Query (`lib/reactQuery.tsx:101`; `staleTime` 30 s, retry só para 401/408/429/5xx). Invalidação dirigida por eventos de domínio (`QueryDataSync`, `:59`).
- **Cliente/global** → React Context em `shared/context/` (sessão, permissões, tema, plano, preferências e contextos de domínio).
- **Tempo real** → WebSocket (`shared/ws/wsManager.ts`) + `useDataChangeRefresh`.

### 10.6 Design system e o lint que o protege

Componentes base em `shared/ui/` (74 arquivos), tokens em `shared/tokens/` materializados em `styles/theme.css`. O contrato (`shared/tokens/README.md`) manda usar superfícies (`bg-card`, `border-border`), estados (`status-*`) e a escala de tipografia (`text-micro|caption|label|title|section`).

`pnpm lint:design` (`scripts/check-design-system.mjs`) reprova **cores cruas de paleta** (`bg-green-600`), **font-size arbitrário** (`text-[13px]`) e `window.confirm`. A comparação é por baseline (`scripts/design-system-baseline.json`): só falha se **aumentar** — por isso você vai ver números "legados" no relatório e não pode somar novos.

### 10.7 Como vai para produção

Imagem multi-stage (`toka/Dockerfile`): build com `pnpm run build:ci` (o build **não passa** se estourar o budget de bundle ou se um segredo vazar para o bundle) e nginx servindo `dist/`. O `docker-entrypoint.sh` escreve `/env.js` em runtime com `window.__TOCA_ENV__`, que tem precedência sobre `import.meta.env` — ou seja, **a mesma imagem** serve beta e produção trocando variáveis do container.

---

## 11. Catálogo dos serviços

### 11.1 Visão de conjunto

Números extraídos do inventário gerado (`docs/architecture/generated/routes-events.md`) e do SQL dos repositórios. "Publica/consome" conta as declarações de evento; os contratos em `pkg/events/contracts` aparecem como publicadores porque é lá que o `Name()` de cada evento é definido.

| Serviço | Porta | Entrypoint | Rotas | Publica | Consome | Schemas que toca |
|---|---|---|---|---|---|---|
| `gateway` | 8080 (+9091 métricas) | `gateway/cmd/gateway` | 141 | – | – | – |
| `toca-auth` | 8081 | `cmd/server` | 55 | 4 | – | `toca_auth`, `core` |
| `toca-core` | 8082 | `cmd/toca-core` | 44 | – | 1 | `core`, `crm`, `toca_auth`, `events` |
| `toca-crm` | 8084 | `cmd/server` | 49 | 10 | 4 | `crm`, `core`, `deal`, `toca_auth` |
| `toca-deal` | 8085 | `cmd/server` | 106 | 7 | 15 | `deal`, `crm`, `core` |
| `toca-financial` | 8083 | `cmd/toca-financial` | 132 | 2 | 8 | `financial`, `core`, `crm`, `deal`, `toca_auth`, `events` |
| `toca-comm` | 8086 | `cmd/server` | 36 | 1 | **42** | `comm`, `crm`, `toca_auth` |
| `toca-ops` | 8087 | `cmd/server` | 32 | – | 1 | `ops`, `events` |
| `toca-calendar` | 8088 | `cmd/server` | 12 | – | 1 | `calendar` |
| `toca-portal` | 8089 | `cmd/toca-portal` | 12 | 3 | – | `portal` |
| `toca-signature` | 8093 | `cmd/server` | 17 | – | 1 | `signature` |
| `toca-ai` | 8092 | `cmd/toca-ai` | 11 | – | – | `ai` |
| `toca-mcp` | 8090 | `main.go` (raiz) | 4 | – | – | – (sem banco) |
| `toca-ocr` | 5001 (interno) | `toca-ocr/app/main.py` | – | – | – | – (Python/FastAPI) |
| `toca-sites` | 8094 | `cmd/toca-sites` | – | – | – | `sites` |

> **Como ler a coluna "rotas":** o gateway registra **todo** o mapa público por prefixo (por isso 141). Nos serviços, o número conta rotas literais registradas no `routes.go`/`router.go` — grupos Gin (`/leads` + `/leads/:id`) aparecem como entradas separadas.
>
> **Como ler "publica/consome":** o número é de **declarações** no inventário (o mesmo nome de evento pode ser declarado em mais de um ponto, e o contrato em `pkg/` conta como publicação), não de nomes distintos. Para a lista nominal por serviço, veja §11.2, §11.3 e `docs/architecture/integracao-eventos.md`.

### 11.2 O que cada serviço faz (e por onde começar a ler)

**`gateway`** — porta de entrada única. Proxy reverso + políticas de borda (CORS, rate limit, cache Redis, security headers, rejeição de `/internal/*`, gate de plano). Não tem banco nem domínio. Comece por `cmd/gateway/router.go:99-110` (cadeia de middlewares) e `internal/handlers/<dominio>.go` (o mapa de prefixos).

**`toca-auth`** — identidade: login/OTP, sessão e refresh, usuários, convites, tenants (whitelabel), configurações e o que alimenta o RBAC. Publica eventos de ciclo de vida da conta (`auth.user.registered`, `auth.invitation.created`, `auth.otp.requested`, `auth.password_reset.requested`). Comece por `internal/api/v1/routes/routes.go` e `internal/service/auth_service.go`. Detalhe operacional: o limitador de OTP por contato usa Redis e cai para memória se o Redis não estiver disponível (foi um bug real — ver §17.9).

**`toca-core`** — domínio base: catálogo de imóveis, empresas/parceiros, endereços (com verificação), configuração do tenant e a **fonte das permissões** consultada pelos outros serviços (`CorePermissionProvider`). Comece por `internal/handlers/router.go` e `internal/services`.

**`toca-crm`** — relacionamento: leads, roleta de distribuição, clientes, corretores, exportações e SLA. É quem dispara boa parte dos eventos de entrada (`lead.created`, `lead.assigned`, `lead.converted`…). Comece por `internal/api/v1/routes/routes.go:176-190` (grupo `/leads`) e `internal/service/lead_service.go`.

**`toca-deal`** — a **esteira**: propostas, contratos, documentos e o orquestrador (Saga) dos fluxos que terminam em assinatura e cobrança. É o maior serviço em rotas (106) e um dos que mais consome eventos (15). Tem documentação própria (ex.: `toca-deal/docs/approval-policy.md`) e binários auxiliares (`cmd/migrate`, `cmd/repair-portal-accounts`). Comece por `internal/api/v1/routes/routes.go` e `internal/services/deal_events.go`.

**`toca-financial`** — dinheiro: cobranças, recebíveis, comissões, repasses, inadimplência, informes/fiscal (DIMOB) **e** a assinatura do próprio SaaS (planos, trial, AbacatePay). Consome eventos de contrato/negócio para gerar cobrança (8 assinaturas). Tem três comandos de diagnóstico que valem conhecer (`cmd/diag-subscription-*`, `cmd/validate-dimob`). Comece por `internal/handlers/router.go`, depois `internal/services/platform_subscription_service.go` (assinatura) e `internal/services/plan_catalog.go`.

**`toca-comm`** — comunicação de saída: e-mail (Resend), notificações in-app e WebSocket. É o **maior consumidor** de eventos (42 assinaturas) — praticamente todo evento de domínio tem um efeito de comunicação. Comece por `cmd/server/main.go` (onde as assinaturas são registradas) e `internal/service/event_consumer.go`.

**`toca-ops`** — operação do imóvel: manutenção, tickets e vistorias (laudos de entrada/saída). Comece por `internal/handlers/router.go`.

**`toca-calendar`** — agenda: visitas, compromissos, integração com calendários externos e geração de `.ics` (via `pkg/icalendar`). Comece por `internal/handlers/router.go`.

**`toca-portal`** — o backend da visão do **cliente final** (inquilino/proprietário): o que o cliente pode ver e fazer sem ser da equipe. Publica eventos próprios (`client.*`) e é montado no frontend sob `/portal/*`. Comece por `internal/handlers/router.go`.

**`toca-signature`** — assinatura eletrônica (Clicksign: envelopes, webhooks, credenciais por tenant) e geração de PDF (Gotenberg). O webhook tem verificação de assinatura própria (`internal/clicksign/webhook.go`). Comece por `internal/api/v1/routes/routes.go`.

**`toca-ai`** — IA: chat, prompts, tool calls e extração de documentos; conversa com o MCP e com o OCR. Guarda contexto em `ai`. Comece por `internal/handlers/router.go` e `internal/services`.

**`toca-mcp`** — servidor [MCP](https://modelcontextprotocol.io) (`mark3labs/mcp-go`) que expõe **~58 ferramentas** a agentes de IA via JSON-RPC sobre SSE (`GET /mcp/sse`, `POST /mcp/messages`). É atípico: sem `cmd/`, tudo em `main.go` (~2,1k linhas) + `internal/helpcorpus` (corpus da Central de Ajuda). **Não tem banco**: cada ferramenta chama o **gateway** com o JWT do usuário, ou seja, respeita as mesmas permissões do painel. Comece por `main.go:438` e `newRouter` (`main.go:2255`).

**`toca-ocr`** — serviço Python (FastAPI + Docling) que converte PDF/imagem em texto/markdown com relatório de confiança. Atípico: sem `cmd/`, sem banco, sem eventos, porta 5001 **não publicada** (só rede interna). Expõe `POST /ocr/parse` + `/health`, `/ready`, `/metrics`. Autentica com `X-Internal-Key` (chave compartilhada `INTERNAL_API_KEY`), diferente dos serviços Go, que usam chave nomeada por chamador. Comece por `toca-ocr/app/main.py:75` e `toca-ocr/README.md`.

**`toca-sites`** — vitrine pública multi-tenant das imobiliárias (porta `:8094`). Projeta imóveis de `core.properties` como `sites.listings`, registra pageviews (`sites.listing_views`), captura leads do site público (`sites.leads`) e os envia ao CRM via evento RabbitMQ de `toca-core`. Consome eventos de propriedade para manter o espelho de listings sincronizado. Cada vitrine é acessada pelo slug `{marca}.imoveis.suitee.com.br`. Comece por `toca-sites/internal/domain/site` e `toca-sites/internal/repository/postgres`.

### 11.3 Um fluxo que atravessa três serviços (leia este exemplo)

O ciclo de **assinatura eletrônica** é o exemplo mais completo de coreografia por eventos do projeto — vale estudar linha a linha:

```
toca-deal  ──publica signature.requested (outbox)──►  toca-signature
   ▲                                                        │
   │                                             cria envelope no Clicksign
   │                                                        │
   │  ◄──publica signature.signer_signed / envelope_finished─┘
   │
   ├─► toca-deal retoma o contrato (marca assinado, dispara o financeiro)
   └─► toca-comm  notifica as partes
```

Cada serviço tem seu próprio ritmo: o `toca-signature` publica o ciclo (`signature.signer_signed`, `signature.envelope_finished`, `signature.refused`, `signature.expired`), o `toca-deal` consome seis eventos de assinatura (`cmd/server/main.go:198-341`) e o `toca-comm` transforma tudo em mensagem. Nenhum deles importa código do outro — só o contrato em `pkg/events/contracts/`.

> Foi exatamente neste fluxo que a chave interna por serviço (`INTERNAL_CALLER_KEY_TOCA_SIGNATURE`) causou um incidente em 05/10/2026: o chamador apresentava uma chave que o receptor não reconhecia. O roteiro de correção virou o `make check-internal-keys` (§14.2) e a doc `docs/operations/credencial-interna-por-servico.md`.

### 11.4 Detalhes que diferenciam os serviços

- **Modo de publicação de eventos:** `toca-core`, `toca-financial`, `toca-crm`, `toca-deal`, `toca-ops` e `toca-signature` usam **outbox transacional** (`EnqueueOutboxInTx`, atômico com a escrita). `toca-auth`, `toca-comm`, `toca-calendar` e `toca-portal` usam `PublishReliable` (outbox, mas fora da transação de negócio).
- **Fallback em desenvolvimento:** `toca-crm`, `toca-deal`, `toca-portal` e `toca-signature` caem para um `InMemoryEventBus` quando o RabbitMQ não está configurado — em dev o evento "some" silenciosamente, sem erro. Em release, o broker é obrigatório.
- **Cliente HTTP interno:** quase todos usam `pkg/clients` e apresentam `INTERNAL_CALLER_KEY_<SERVIÇO>`. O `toca-core` é a exceção (não faz chamada de saída entre serviços).
- **Serviços com webhook público:** `toca-financial` (`POST /webhooks/abacatepay`), `toca-signature` (`POST /webhooks/clicksign`, com HMAC + allowlist de IP) e `toca-portal` (`GET /portals/feed/:token` e `POST /portals/webhook/:integrationID`). São rotas deliberadamente públicas — todas têm validação própria.

### 11.5 Serviços "de apoio" dentro dos módulos


Alguns `cmd/` não são serviços de produção, e sim ferramentas que rodam sob demanda (e que ajudam muito na depuração):

| Binário | Para que serve |
|---|---|
| `toca-financial/cmd/diag-subscription-products` | confere preço/ciclo/trial/`devMode` de cada oferta no provedor de pagamento |
| `toca-financial/cmd/diag-subscription-checkout` | executa o mesmo `Select` do checkout para um tenant e imprime o erro exato |
| `toca-financial/cmd/validate-dimob` | valida a geração de informes/DIMOB |
| `toca-financial/cmd/repair-sale-commission`, `cmd/repair-zero-transfers` | correções pontuais de dados financeiros |
| `toca-deal/cmd/migrate`, `cmd/repair-portal-accounts` | migração/conserto de dados de negócios e portal |
| `toca-crm/cmd/dev-verify-sla` | verificação de SLA em desenvolvimento |
| `pkg/cmd/dev-verify-outbox` | inspeciona o outbox de eventos |
| `pkg/cmd/gen-permission-catalog` | gera o catálogo TS de permissões a partir do Go |



## 12. Integrações externas

Tudo que sai do monorepo passa por um provider com contrato e teste próprios. A matriz canônica (com timeout e circuit breaker por integração) é `docs/architecture/external-integration-contracts.md` — **leia antes de mexer em integração**.

### 12.1 Supabase (a espinha dorsal)

| Uso | Onde |
|---|---|
| **Auth**: emissão de JWT, login, refresh, OTP, convites, admin de usuários | `toca-auth/internal/infrastructure/supabase` |
| **JWKS**: validação do token em todos os serviços | `pkg/auth/middleware.go:81` (`InitJWKS`, refresh de 1 h) |
| **Postgres**: banco único multi-tenant com RLS | `pkg/database` + `supabase/migrations/` |
| **Storage**: arquivos (bucket por tipo), com URL assinada | `pkg/storage/supabase.go` |
| **CLI**: migrations versionadas | `scripts/deployment/migration-gate.sh` |

### 12.2 Clicksign — assinatura eletrônica

Cliente em `toca-signature/internal/clicksign/client.go` (JSON:API). Credenciais **por tenant**, cifradas em `signature.clicksign_credentials` (com histórico de rotação). Webhook público `POST /webhooks/clicksign` com HMAC e allowlist de IP; há rota de reconciliação manual (`/envelopes/:id/reconcile`) para quando um webhook se perde. Timeout 10 s, circuit breaker com 5 falhas.

### 12.3 AbacatePay — assinatura do próprio SaaS

Cobrança **recorrente dos planos da plataforma** (não é cobrança de aluguel/venda).

- Provider: `toca-financial/internal/providers/abacate_subscription.go` (API v2).
- `EnsureProduct` cria/valida o produto do plano no provedor e exige que preço, ciclo, `devMode` e trial batam com o catálogo — divergência vira conflito (§17.2).
- `CreateCheckout` monta o checkout de assinatura; `Select` decide o plano e o período grátis (`toca-financial/internal/services/platform_subscription_service.go`).
- Webhook `POST /webhooks/abacatepay` valida `?webhookSecret=` + assinatura HMAC e ativa a assinatura; o `devMode` do evento tem de bater com o do ambiente.
- Sandbox × produção: `ABACATEPAY_DEV_MODE` e o prefixo da chave (`abc_prod_` / `abc_dev_`) precisam concordar.
- Ferramentas: `cmd/diag-subscription-products` e `cmd/diag-subscription-checkout` (§16.6).

### 12.4 Demais provedores

| Integração | Onde | Observação |
|---|---|---|
| **Resend** (e-mail transacional) | `toca-comm/internal/service/email_service.go` (`https://api.resend.com`) | uma tentativa por POST, para não entregar em duplicidade |
| **Meta WhatsApp Business** | `pkg/clients/whatsapp_business_client.go` | texto/template, rate limit e circuito |
| **Zenvia** (SMS) | `pkg/clients/sms_zenvia_client.go` | idem |
| **DeepSeek** (LLM) | `toca-ai/internal/services/deepseek_client.go` | chat + tools + JSON mode + SSE; timeout padrão 120 s |
| **Docling / OCR** | `toca-ocr/app/main.py` (`POST /ocr/parse`) | interno, sem porta pública |
| **Gotenberg** (HTML→PDF) | `pkg/pdf` + `toca-signature/internal/pdf` | usado na geração de contratos |
| **Portais imobiliários** | `toca-portal/internal/services` (feed XML + webhook) | ZAP/OLX/VivaReal: a plataforma publica o feed e recebe lead por webhook |
| **ViaCEP** | `toca-core/internal/addressverification/viacep.go` | verificação de endereço na captação |
| **ClamAV** | `pkg/virusscan` + serviço `clamav` no Compose | varredura **fail-closed** de upload |
| **Storage local/S3** | `pkg/storage` (MinIO/localstack em dev, Supabase em produção) + `imgproxy` para resize | `STORAGE_PROVIDER=supabase|s3|local` |

### 12.5 O que **não** existe (e é importante saber)

De `docs/architecture/external-integration-contracts.md` (item P1-05, ainda aberto):

- **NFS-e**: só persistência local, sem provedor externo integrado — a emissão real da nota está pendente.
- **Pagamentos de aluguel/venda**: baixa, PIX/TED e comprovantes são **manuais**; não há gateway de cobrança ativo para o financeiro imobiliário. A chave da AbacatePay **não** habilita cobrança de clientes finais.

Ou seja: a assinatura do SaaS está automatizada; a cobrança dos contratos dos clientes ainda é operacional (humana) por desenho atual.

---

## 13. Ambientes, deploy e observabilidade

### 13.1 Os quatro ambientes

| Ambiente | Compose usado | Onde roda | Banco/storage |
|---|---|---|---|
| **local** | `docker-compose.yml` (+ `docker-compose.test.yml` no E2E) | sua máquina | Supabase local (`make supabase-local-start`, porta `54322`) ou remoto |
| **test** | `docker-compose.yml` + `docker-compose.test.yml` | sua máquina/CI | efêmero |
| **beta** | `docker-compose.prod.yml` + `docker-compose.beta.yml` (+ `hostinger-build.yml`) | VPS `<HOSTINGER_BETA_HOST>` (`/root/toca-beta`) | Supabase de beta |
| **prod** | `docker-compose.prod.yml` (+ `hostinger-build.yml`) | VPS `<HOSTINGER_PROD_HOST>` (`/root/toca`) | Supabase de produção |

`scripts/stack.sh` só aceita `local|test|beta|prod` (`:67-70`), e `beta|prod` nunca operam containers localmente (`:190-195`).

**O que existe na stack local** (`docker-compose.yml`, 24 serviços): os 14 serviços de aplicação + gateway + frontend, e a infraestrutura: `redis` (cache/sessão/OTP), `rabbitmq` (eventos + UI `:15672`), `jaeger` (tracing), `minio`, `imgproxy` (resize), `prometheus`, `loki`, `promtail`, `grafana`, `clamav` (antivírus de upload), `gotenberg` (HTML→PDF).

> **Pegadinha:** o serviço chamado `minio` no Compose local usa a imagem **`localstack/localstack:3.0`** (stub de S3), não o MinIO real (`docker-compose.yml:82-90`). Funciona para desenvolvimento; não confunda com storage de verdade.

Produção **não** tem Postgres, storage nem imgproxy no Compose: banco e arquivos são externos (Supabase) — por isso `DATABASE_URI`/`SUPABASE_*` são obrigatórios lá.

### 13.2 O dia a dia pelo Makefile

O Makefile é uma camada fina sobre `scripts/stack.sh` (`Makefile:31-40`). Os alvos que você mais vai usar:

| Alvo | O que faz |
|---|---|
| `make doctor ENV=local` | valida ferramentas (Docker, Go, Node, Supabase CLI) e configuração |
| `make up ENV=local` | build + `supabase-local-start` + `up --wait` (use `SUPABASE_LOCAL=0` se já tem banco) |
| `make down` / `make status` / `make logs SERVICE=gateway` | ciclo de vida local |
| `make reset CONFIRM=reset` | remove stack **e volumes** (destrutivo) |
| `make test` | testes Go (14 módulos) + Vitest + testes do pipeline |
| `make check` | verificações estruturais (§14.2) |
| `make ci` | check + cobertura + lint + frontend + pipeline |
| `make build-beta` / `make build-prod` | constrói as imagens do ambiente |
| `make deploy-beta` / `make deploy-prod` | roda o pipeline completo por SHA |

`IMAGE_TAG` default é `git rev-parse HEAD` (`Makefile:23`) e é validado como SHA de 40/64 hex (`scripts/stack.sh:168-180`).

### 13.3 O pipeline de deploy, fase a fase

**Parte 1 — `scripts/deployment/deploy-hostinger.sh` (roda na sua máquina):**

1. Exige ambiente (`beta|prod`) e host/dir via `HOSTINGER_<ENV>_HOST|USER|DIR` (beta default `/root/toca-beta`, prod `/root/toca`).
2. Exige `IMAGE_TAG == HEAD` e **worktree limpo**.
3. `MIGRATION_APPROVAL_SHA` tem de ser vazio ou exatamente o HEAD.
4. Gera snapshot do **objeto Git** (`git archive`), nunca do working directory, com atestado write-once.
5. Adquire `pipeline.lock` remoto, envia por `rsync` e publica atomicamente em `.deploy/sources/<sha>` (replay é comparado byte a byte).
6. Roda, na VPS, `make hostinger-deploy ENVIRONMENT=<env> IMAGE_TAG=<tag>`.

**Parte 2 — `scripts/deployment/deploy-environment.sh` (roda na VPS):**

| Fase | O que acontece |
|---|---|
| **lock de deploy** | `mkdir .deploy/<env>/deploy.lock`; deploy concorrente falha de imediato |
| **preflight de ambiente** | copia `.env.<env>` para arquivo temporário `0600` (dotenv literal, nunca `source`), valida URLs públicas HTTPS e `COMPOSE_PROJECT_NAME` |
| **compose** | monta `prod [+ beta] + hostinger-build` e valida `config --quiet` |
| **migrations (preflight)** | `migration-gate.sh preflight` — **antes de qualquer build** |
| **build** | constrói as imagens próprias **sequencialmente**, congela a infra com `pull`, grava `state/releases/<sha>/local-images.tsv` |
| **preflight de release** | valida a release atual (para rollback) e a nova antes de aplicar |
| **advisory lock** | `hold-lock` em background, com PID/run/release validados a cada segundo |
| **apply de migrations** | `migration-gate.sh apply` |
| **apply/rolling** | `release.sh deploy <tag>` — sobe `<svc>-next`, espera ficar pronto, troca o canônico, remove o gêmeo |
| **smoke** | `smoke-production.sh` contra as URLs públicas (gateway, core via gateway, frontend) |
| **verify de migrations** | `migration-gate.sh verify` → grava `verified.sha256` |
| **promote** | `release.sh promote` grava `promoting-sha` e espera a liberação do lock |
| **liberação do lock** | ack controlado comparado com o pedido |
| **confirm-promote** | promove `current-sha`, atualiza `previous-sha`, limpa `pending`, poda imagens |
| **rollback automático** | `trap rollback ERR`, mas só se `state/pending-sha == tag` |

**Estado em `.deploy/<env>/state/`** (é o que você inspeciona quando algo dá errado):

- `current-sha` — última release promovida e saudável;
- `pending-sha` / `pending-previous-sha` — release aplicada aguardando smoke/verify/promote e a anterior que ela substitui;
- `previous-sha` — alvo preferencial de rollback;
- `promoting-sha` — trava contra deploy concorrente;
- `releases/<sha>/` — snapshots write-once (Compose daquela release, ponteiro do env, manifesto de imagens) e `migrations/<sha>/` com a evidência do gate.

Tudo é escrito com `mktemp` + `chmod 600`. `release.sh status` imprime o conjunto.

### 13.4 Imagens: `DEPLOY_IMAGE_MODE` e por que a SHA importa

- `local` (o que a Hostinger usa): as imagens são **construídas na VPS**, com tag `${tag}-${env}`, validadas contra o manifesto `local-images.tsv` e conferidas por image ID contra os containers em execução.
- `registry`: baixa `ghcr.io/<repo>/<svc>:<tag>` e exige tag imutável igual à SHA.
- Durante o build, as tags são "candidatas" (`<tag>-<env>-candidate-…`) e só depois congeladas na tag final — evita que um build quebrado contamine a tag da release.

Como o build **não é reproduzível** (§3.5), re-deployar a mesma SHA exige commit novo.

### 13.5 Gate de migrations (por que ele existe)

`scripts/deployment/migration-gate.sh` tem quatro comandos: `preflight`, `apply`, `verify`, `hold-lock`.

- `preflight`: monta manifesto (versão + SHA-256 de cada arquivo), lê o ledger remoto (`supabase_migrations.schema_migrations`), confere o ledger de checksums (`ops.deployment_migration_checksums`), roda `supabase db push --dry-run` e grava evidência write-once.
- `apply`: exige preflight intacto, revalida o dry-run e aplica **forward-only**; ledger já completo não executa SQL.
- `verify`: exige igualdade exata de versões e checksums e dry-run vazio.
- `hold-lock`: mantém `pg_advisory_xact_lock` vivo até a promoção, para que migrations e deploy não se cruzem.

A aprovação (`MIGRATION_APPROVAL_SHA`) é capturada antes de ler o env-file e removida do ambiente; com pendências, `apply`/`verify` exigem exatamente a tag. `promote` exige o `verified.sha256` batendo byte a byte com o `apply.sha256` irmão — é essa cadeia que impede promover uma release cujo schema não foi verificado.

Regras de escrita das migrations: §9.

### 13.6 Observabilidade

| Componente | Local | Produção |
|---|---|---|
| **Jaeger** (tracing) | UI `16686`, OTLP `4317` publicados | idem (publicados no host) |
| **Prometheus** | `9090` publicado | só rede interna |
| **Loki** (logs) | `3100` publicado | só rede interna |
| **Promtail** | coleta logs do Docker | idem |
| **Grafana** | `3001→3000` | sem porta; atrás do Traefik com basicauth + allowlist de IP |

Configuração **versionada** em `docs/observability/`: `prometheus/prometheus.yml`, `prometheus/alerts.yml`, `loki/loki.yml`, `promtail/promtail.yml`, `grafana/provisioning/` e o dashboard `grafana/dashboards/toca-services.json`.

Alertas já escritos dão o tom do que a operação considera crítico: `SuiteeRLSBackstopDisabled`, `SuiteeServiceUnavailable`, error budget, latência P99, outbox/DLQ e circuit breaker.

No código: `pkg/tracing/otel.go` (`InitProvider`, middleware `otelgin`, default `jaeger:4317`), `pkg/metrics` (`/metrics` por serviço, porta interna) e `pkg/logger` (contexto com `request_id`/tenant). Cada `main.go` chama `tracing.InitProvider("<serviço>")` e registra `/metrics`.

### 13.7 Tráfego e TLS

- **Local:** sem Traefik; acesso por portas publicadas (gateway `8080`, métricas `9091`, frontend `3000`).
- **Beta/prod:** Traefik v2.10 como ingress, provider Docker com `exposedbydefault=false`, entrypoints `web:80`/`websecure:443`, redirect global para HTTPS e ACME TLS-ALPN com storage persistente (`letsencrypt_data`).
- O roteamento é por **labels**: frontend em `Host(app.suitee.com.br)`, gateway em `Host(api.suitee.com.br) && !PathPrefix('/metrics')`.
- Em produção o gateway **não publica porta** — apenas `expose: 9091` para o scrape interno. A borda devolve 404 em `/metrics`.

### 13.8 Segredos e travas

- Arquivos de exemplo na raiz: `.env.example`, `.env.beta.example`, `.env.prod.example`, `.env.test.example`. Os reais (`.env`, `.env.beta`, `.env.prod`) **não** são versionados.
- Obrigatórios no Compose de produção (padrão `${VAR:?…}`): `IMAGE_TAG`, `SUPABASE_URL`, `SUPABASE_DB_URL`, `DATABASE_URI`, `DATABASE_URI_SERVICE`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `INTERNAL_API_KEY`, `CORS_ALLOWED_ORIGINS`, `PUBLIC_API_URL`, `GRAFANA_BASIC_AUTH_USERS`, `GRAFANA_ALLOWED_IPS`, `DEEPSEEK_API_KEY`, `CLICKSIGN_ACCESS_TOKEN`, `CLICKSIGN_WEBHOOK_SECRET`.
- O `.env.<env>` é copiado para um temporário `0600` e validado; o arquivo original não pode ser legível por grupo/outros.
- **Três travas** protegem a operação: `pipeline.lock` (upload), `deploy.lock` (execução no ambiente) e o advisory lock no Postgres (migrations ↔ promoção).

### 13.9 Divergências conhecidas entre doc e código

Encontradas ao escrever este guia, mantidas aqui para não confundir:

1. `docs/supabase/migration.md:130` cita Supabase CLI **2.107.0**; a imagem usada pelo gate é **`suitee/supabase-cli:2.110.0`** (`scripts/deployment/migration-gate.sh:41`), enquanto `scripts/stack.sh:440` ainda valida a versão local **2.107.0**.
2. Não existe serviço `postgres` separado em `docker-compose.yml`: o ambiente local utiliza exclusivamente o Postgres do Supabase (`54322`), enquanto `docker-compose.test.yml` mantém um Postgres efêmero isolado na porta `15432` para `make test-stack`.
3. `GRAFANA_ADMIN_PASSWORD` é interpolada **sem** `${VAR:?}` (`docker-compose.prod.yml:199`) — fica vazia se não definida, ao contrário das demais chaves sensíveis.



## 14. Qualidade: testes, lints e verificações estruturais

### 14.1 Os comandos

| Comando | O que roda |
|---|---|
| `make doctor ENV=local` | valida ferramentas e configuração antes de subir a stack |
| `make up ENV=local` / `make down` / `make logs SERVICE=x` | sobe/derruba/acompanha a stack local |
| `make test` | testes Go (14 módulos) + Vitest + testes do pipeline de deploy |
| `make test-go MODULE=toca-crm` | um módulo Go só |
| `make frontend-check` | `lint` + `test` + `build:ci` do frontend |
| `make check` | verificações **estruturais** (a lista abaixo) |
| `make ci` | `check` + cobertura + lint Go + frontend + pipeline |
| `make deploy-beta` / `make deploy-prod` | pipeline por SHA (§13) |

### 14.2 O que `make check` fiscaliza (`Makefile:201`)

Estas verificações são o "regulamento do prédio" — cada uma existe por causa de um bug real:

- `check-shell` / `check-compose` — sintaxe dos scripts e validade do Compose;
- `check-rls` (`scripts/check-migrations-rls`) — tabela multi-tenant sem RLS quebra o build;
- `check-route-guards` — a borda não publica `/internal/*`; operador não chama rota de cliente; portal exige `cliente`;
- `check-permission-catalog` — catálogo Go e TypeScript não podem divergir;
- `check-permission-enforcement` — permissão declarada sem nenhum ponto de aplicação;
- `check-tenant-writes` — escrita sem `AND tenant_id = $n`;
- `check-internal-tenant` — chamadas internas não podem escolher tenant livremente;
- `check-jwks-env`, `check-internal-caller-key`, `check-internal-keys` — configuração de identidade interna;
- `check-cors-headers` — a lista de headers permitidos bate com o que o frontend manda (um header faltando já quebrou "marcar cobrança como paga");
- `check-frontend-env`, `check-core-url`, `check-virus-scan`, `check-help-center`.

### 14.3 Testes

- **Go:** `*_test.go` ao lado do código; integração marcada com `//go:build integration`. 527 arquivos hoje.
- **Frontend:** Vitest com arquivos colocados junto do código (271 arquivos em `src/`).
- **E2E:** Playwright em `toka/e2e` (29 specs) e `toka/e2e-cariri` (20 specs), com classificação obrigatória em `e2e/suites.json` (23 `ciCritical`, 5 `fullStack`, 1 `mockedUiDeferred`).

### 14.4 Onde está o inventário do que existe

`docs/architecture/generated/routes-events.md` é **gerado** (`node scripts/docs/check-docs.mjs --write`): 655 rotas HTTP e 150 publishers/subscribers, com link para o arquivo:linha de cada um. Consulte antes de afirmar "não existe rota/evento para isso".

---

## 15. Trilha de leitura (roadmap em 7 etapas)

Cada etapa tem objetivo, o que ler, um exercício e o critério de "entendi". Faça na ordem — a etapa 3 é a mais valiosa.

### Etapa 1 — Rodar e olhar (meio dia)

- **Objetivo:** ver a plataforma funcionando na sua máquina.
- **Faça:** `cp .env.example .env`, `make doctor ENV=local`, `make up ENV=local` (com `SUPABASE_LOCAL=0` se já tiver banco), `make frontend-install && cd toka && pnpm dev`.
- **Leia:** `README.md` (bloco "Como Iniciar"); `docs/development/build-test-deploy.md`.
- **Pronto quando:** você abre `http://localhost:5173`, cria um lead e o vê na lista; `curl localhost:8080/health` responde 200.

### Etapa 2 — A borda e a identidade (1 dia)

- **Objetivo:** entender como uma requisição entra e quem ela é.
- **Leia:** `gateway/cmd/gateway/router.go:99-110`; `gateway/internal/services/proxy/service.go:23`; `pkg/auth/middleware.go:105-340`; `pkg/auth/permission_catalog.go`; `docs/architecture/permissions.md`.
- **Exercício:** com o painel aberto, use o DevTools para ver os headers de um `POST /api/v1/leads` e localize no código cada header (`Authorization`, `X-Tenant-Id`, `X-Request-ID`).
- **Pronto quando:** você sabe responder "o gateway valida o JWT?" (não) e "onde o tenant vira filtro no banco?".

### Etapa 3 — Uma fatia vertical completa (2 dias) ⭐

- **Objetivo:** seguir **um** fluxo de negócio de ponta a ponta, no banco inclusive.
- **Escolha um:** lead → negócio (CRM → Deal) é o mais didático.
- **Leia, na ordem:** rota (`toca-crm/internal/api/v1/routes/routes.go:179`) → handler → service → repository → a tabela (`crm.leads`) → o evento publicado → **quem consome** esse evento (busque o nome em `toka/docs/architecture/generated/routes-events.md`).
- **Exercício:** adicione um campo no `metadata` do lead, grave e leia de volta; depois escreva um teste Go que crie um lead e verifique o evento publicado.
- **Pronto quando:** você desenha esse fluxo no papel sem consultar o código.

### Etapa 4 — Dinheiro e assinatura (1 dia)

- **Objetivo:** entender o domínio mais sensível (financeiro) e o produto SaaS.
- **Leia:** `toca-financial/internal/services/plan_catalog.go` (planos e preços), `toca-financial/internal/providers/abacate_subscription.go` (`EnsureProduct`, `CreateCheckout`, webhook), `toca-financial/internal/services/platform_subscription_service.go` (`Select`, `Access`, `HandleEvent`) e §12.5 deste guia.
- **Exercício:** rode `go run ./cmd/diag-subscription-products` e `./cmd/diag-subscription-checkout` (existem para isso) e explique o que cada um validou.
- **Pronto quando:** você sabe a diferença entre `EnsureProduct` e `CreateCheckout`, e onde o trial de 15 dias é concedido.

### Etapa 5 — Eventos e consistência (1 dia)

- **Objetivo:** entender a integração assíncrona e como não perder dado.
- **Leia:** `pkg/events/events.go`, `rabbitmq.go` (exchange, confirms, retry, DLQ), `outbox.go` (`PublishReliable`, `EnqueueOutboxInTx`, `MaxOutboxAttempts`), `dedup.go`; `docs/architecture/integracao-eventos.md`.
- **Exercício:** pegue um evento de `pkg/events/contracts/` e encontre todos os consumidores; verifique quais operações os handlers fazem (são idempotentes?).
- **Pronto quando:** você explica o que acontece com um evento quando (a) o RabbitMQ cai, (b) o handler falha 6 vezes, (c) não existe consumidor.

### Etapa 6 — Frontend (1-2 dias)

- **Objetivo:** saber onde mexer numa tela e por que o lint reclama.
- **Leia:** `toka/src/app/routes.tsx:35`, `apps/admin/adminRouteRegistry.tsx:81`, `shared/services/httpClient.ts:31` + `shared/services/api.ts:250` (refresh), `shared/context/AuthContext.tsx`, `shared/tokens/README.md`.
- **Exercício:** adicione uma rota nova no admin com guarda de permissão e um teste Vitest; rode `pnpm lint` e conserte o que aparecer.
- **Pronto quando:** você adiciona tela + rota + guarda + teste sem copiar de outro lugar.

### Etapa 7 — Operar (1 dia)

- **Objetivo:** publicar e voltar atrás com segurança.
- **Leia:** `docs/deployment/hostinger.md`, `docs/operations/runbooks/deploy-rollback.md`, `scripts/deployment/deploy-environment.sh` (fases), `scripts/deployment/release.sh` (estado e rollback), `docs/operations/access-production.md`.
- **Exercício:** faça `make deploy-beta IMAGE_TAG=$(git rev-parse HEAD)` num commit de documentação e acompanhe as fases; depois leia o estado em `.deploy/beta/state/`.
- **Pronto quando:** você sabe o que é `current-sha`, `pending-sha` e como reverter.

> **Ordem alternativa para quem só vai mexer no frontend:** etapas 1 → 2 (só o suficiente de gateway/sessão) → 6 → 3 (uma fatia vertical do domínio que você vai tocar).

---

## 16. Receitas práticas

### 16.1 Adicionar uma rota HTTP nova

1. **Contrato:** defina request/response no `handler` (structs + tags).
2. **Rota:** registre em `internal/api/v1/routes/routes.go` do serviço, sempre com guarda de permissão (`auth.RequirePermission(provider, "recurso:acao")`).
3. **Handler:** bind + validação (`pkg/validation`), pegue o tenant do contexto, delegue ao service e responda com `pkg/response`.
4. **Negócio:** implemente no `service`; persistência no `repository`, com `tenant_id` no `WHERE`.
5. **Gateway:** adicione o prefixo no handler correspondente (`gateway/internal/handlers/<dominio>.go`) — sem isso o frontend não alcança.
6. **Verifique:** `make check` (guarda de rota, enforcement de permissão, escritas com tenant) e atualize o inventário com `node scripts/docs/check-docs.mjs --write`.

### 16.2 Adicionar um evento entre domínios

1. **Contrato:** crie/estenda a struct em `pkg/events/contracts/<assunto>_events.go` implementando `EventID()`, `Name()`, `Payload()`.
2. **Publicar:** dentro da transação de negócio, com `EnqueueOutboxInTx` (atômico). Se não houver transação, `PublishReliable`.
3. **Consumir:** no `main.go` do serviço consumidor, `bus.SubscribeWithQueue("nome-da-fila", "evento.x", handler)`; o handler tem de ser **idempotente** (a entrega é at-least-once).
4. **Documentar:** atualize `docs/architecture/integracao-eventos.md` e o inventário gerado.
5. **Cuidado:** evento publicado sem consumidor vira `NO_ROUTE` + outbox em `FAILED` (§8.5).

### 16.3 Adicionar tabela ou coluna

1. Crie a migration `supabase/migrations/<timestamp>_<verbo>_<assunto>.sql` seguindo `GUIDELINES.md`.
2. Se a tabela tem `tenant_id`, **a mesma migration** liga RLS e cria a policy `tenant_isolation` (com `DROP POLICY IF EXISTS` antes).
3. Índice por tenant quando fizer sentido (`idx_<schema>_<tabela>_tenant`).
4. Se for exceção de RLS, justifique em `.no-rls-allowlist.txt`.
5. Valide: `make check-rls` local e `supabase db push --dry-run`; aplicação real passa pelo gate (§9.2).

### 16.4 Adicionar uma tela no painel

1. Componente em `shared/pages/` (ou `features/<nome>/` se for fatia vertical nova).
2. Rota em `apps/admin/adminRouteRegistry.tsx` com `permissions` (e `planFeature`, se for recurso de plano).
3. Dados via TanStack Query (`shared/<dominio>/queries.ts` + `hooks.ts`).
4. Teste Vitest ao lado do componente; rode `pnpm lint` e `pnpm test`.
5. Use **só** componentes de `shared/ui` e tokens de `shared/tokens` — `pnpm lint:design` reprova cor crua e tamanho arbitrário.

### 16.5 Depurar um erro HTTP (o que cada status significa aqui)

| Status | Significado típico no projeto | Onde olhar |
|---|---|---|
| **400** | validação de entrada (`pkg/response.ValidationError`) | handler + tags de validação |
| **401** | token inválido/expirado ou de refresh | `pkg/auth/middleware.go`; no FE, fluxo de refresh |
| **402** | **paywall de plano** — não é erro de código, é falta de assinatura | `gateway/internal/middleware/plan_access.go:191` (traz `code: plan_required` e `upgrade_url`) |
| **403** | permissão negada, tenant ausente ou papel errado | provedor de permissões (`toca-core`) + catálogo |
| **404** | rota não registrada **no gateway** (mesmo existindo no serviço) | `gateway/internal/handlers/<dominio>.go` |
| **409** | conflito de estado de negócio (ex.: checkout pendente de outro plano) | `service` + erros sentinela |
| **500** | erro não mapeado; o detalhe está no log (`event=http.internal_error`) | log estruturado por `request_id` |
| **503** | dependência fora (banco, provedor, permission provider) — **fail-closed** | logs do serviço + `/health/deep` |
| **504** | timeout de banco (SQLSTATE 57014) | `pkg/database/errors.go` |

### 16.6 Depurar assinatura/checkout (aprendido nesta sessão)

1. `cd toca-financial && set -a && . ../.env.prod && set +a`
2. `go run ./cmd/diag-subscription-products` — confere preço/ciclo/trial/`devMode` de cada oferta contra o provedor.
3. `go run ./cmd/diag-subscription-checkout pro MONTHLY <tenant-id>` — executa o **mesmo** `Select` do checkout para um tenant (sintético ou real) e imprime o erro exato.
4. Se o erro for `ErrConflict` sem motivo, olhe `EnsureProduct`/`createCheckout`: quase sempre é divergência entre o produto no provedor e o plano do catálogo (chave de sandbox em produção, por exemplo — §17.2).

---

## 17. Armadilhas conhecidas

Cada linha desta lista custou tempo de alguém. Palavra por palavra.

### 17.1 O `.env` que importa é o do **host**, não o seu local

Editar `.env.prod` na sua máquina **não** muda a produção: o pipeline envia o código, mas o env vem do arquivo no servidor (`/root/toca/.env.prod`). Sintoma clássico: "corrigi a variável e continua igual".

**Diagnóstico:** `ssh <host> 'grep ^CHAVE= /root/toca/.env.prod'` **e** `docker exec <container> printenv CHAVE` — compare os três (local, arquivo remoto, processo).

### 17.2 Chave de sandbox em produção (o 409 genérico de assinatura)

Produção estava com `PAYMENT_GATEWAY_API_KEY=abc_dev_…` (sandbox) enquanto os produtos existiam na conta de produção. O `EnsureProduct` procurava o produto na conta errada, criava um com `devMode=true` e devolvia conflito porque `ABACATEPAY_DEV_MODE=false` — a tela mostrava "A operação não está disponível no estado atual…" para um problema de conta.

**Sinal de alerta:** prefixos. `abc_prod_` = produção; `abc_dev_` = sandbox. Confira quando o billing se comportar de forma inexplicável.

### 17.3 Gate de health mais curto que o `start_period` do serviço

O deploy exigia `healthy` de **todos** os serviços em 300 s, mas o `clamav` declara `start_period: 600s` (baixa o banco de assinaturas no boot). Resultado: deploy morria no gate, rollback morria no mesmo gate e o estado ficava com `pending-sha`, recusando deploys seguintes.

**Correção aplicada:** o gate passou a respeitar `max(DEPLOY_HEALTH_TIMEOUT_SECONDS, maior start_period + margem)` e o banco do ClamAV ganhou volume próprio (`clamav_db`). Registrado no runbook (item 25).

### 17.4 Pooler em modo sessão limita a 15 clientes

`FATAL: (EMAXCONNSESSION) max clients reached in session mode - pool_size: 15`. Com 12 serviços × 2 pools × `DATABASE_MAX_POOL_SIZE=5`, a soma estoura o limite do pooler (não o `max_connections` da instância).

**Correção:** pool de aplicação na conexão **direta** com role de aplicação e `DATABASE_MAX_POOL_SIZE=2` (piso da readiness). Se voltar a apertar, o caminho é subir o compute no Supabase — não basta mexer no pool.

### 17.5 RLS ativo + ausência de claim = linha invisível

Se o contexto não tem tenant, o hook grava `request.jwt.claims='{}'` e a RLS não devolve linha. O sintoma é "o registro não existe" quando na verdade existe. Ao escrever um comando de diagnóstico, **injete o tenant no contexto** (`appctx.WithTenantID`) — sem isso você reproduz um estado vazio que não é o real.

### 17.6 Segredo no log

O webhook do AbacatePay entrega o segredo em `?webhookSecret=…`; o middleware de log gravava o path cru e o segredo ia para o Loki em cada evento. Corrigido com redação de parâmetros sensíveis (`pkg/middleware/logger.go`, `safePath`) — ao criar rotas com segredo na query, **não** confie no default.

### 17.7 Trial + checkout pendente = 409 ao trocar de plano

Quem estava em teste e clicava em outro plano com um checkout em aberto recebia 409 e ficava preso. Hoje o checkout anterior é **substituído** (removido no provedor) e o handler mostra o motivo real do conflito em vez do texto genérico.

### 17.8 O build Go não é reproduzível

Reconstruir a mesma SHA gera imagens diferentes, e o pipeline recusa (`rebuild da mesma release produziu imagens divergentes`). Para re-deployar o mesmo código é preciso um commit novo. É por isso que aparecem commits de documentação/grafo no histórico.

### 17.9 Corrida na subida: serviço antes da dependência

`toca-auth` subiu antes de o DNS do Redis existir, ficou com cliente Redis nulo e derrubava **todo** pedido de OTP em panic (ponteiro tipado nulo dentro de interface passa por `!= nil`). Corrigido no código (fallback em memória) e no Compose (`depends_on` com `service_healthy` para Redis e RabbitMQ em 11 serviços).

### 17.10 Teste que quebra só à noite

Um teste de calendário comparava "hoje" com `toISOString()` (UTC) enquanto o componente usa data local: entre 21h e 24h em Brasília o teste reprovava sem defeito nenhum. Cuidado com fuso em teste é regra, não preciosismo.

### 17.11 Publicou evento sem consumidor

`property.capturing_broker_added` não tinha assinante: `NO_ROUTE` no broker, 10 tentativas e outbox em `FAILED` (§8.5). Antes de publicar, procure o consumidor no inventário gerado.

### 17.12 Rodar o serviço por engano dentro do Docker

A imagem tem `ENTRYPOINT` para o servidor: `docker run <imagem> /meu-binario` executa o **servidor** com `/meu-binario` como argumento, não o seu binário. Use `--entrypoint /meu-binario`. (Aconteceu nesta sessão: uma segunda instância do financeiro subiu por ~2 min com host network.)

### 17.13 Os comentários Swagger `@host` mentem sobre a porta

Vários `main.go` trazem comentários de Swagger com a porta errada: `toca-financial` diz `8085` (real **8083**), `toca-crm` diz `8083` (real **8084**), `toca-comm` diz `8081` (real **8086**). A autoridade é o `docker-compose.yml` (§11.1). Não copie porta de comentário de código.

### 17.14 Em dev, evento sem RabbitMQ "some" sem erro

`toca-crm`, `toca-deal`, `toca-portal` e `toca-signature` caem para um `InMemoryEventBus` quando o broker não está configurado. O `Publish` retorna sucesso e **ninguém recebe**. Se o teste de integração "não dispara o efeito do evento", verifique se o RabbitMQ está de pé antes de culpar o handler.

### 17.15 Falso positivo de schema em busca por `INSERT INTO`

Procurar quem escreve em `core.properties` via grep traz `toca-deal` como suspeito — mas todos os `INSERT INTO core.*` dele estão em arquivos `_test.go`. **Exclua testes** ao mapear dependências de banco (§11.1 já faz isso).

---

## 18. Referências cruzadas

### Por tema

| Tema | Documento canônico |
|---|---|
| Visão geral da arquitetura (histórico) | `docs/architecture/system-overview.md` |
| Papéis e rotas por serviço | `docs/architecture/microservices.md` + `docs/architecture/services/<serviço>/README.md` |
| Inventário **gerado** de rotas e eventos | `docs/architecture/generated/routes-events.md` |
| Mapa de integração por eventos | `docs/architecture/integracao-eventos.md` |
| Permissões (RBAC) | `docs/architecture/permissions.md` + `pkg/auth/permission_catalog.go` |
| Storage e banco | `docs/architecture/storage.md` |
| Glossário técnico | `docs/architecture/code-wiki.md` |
| Regras de migration e RLS | `supabase/migrations/GUIDELINES.md` |
| Deploy na VPS | `docs/deployment/hostinger.md` + `docs/deployment/production-deploy.md` |
| Deploy e rollback (runbook) | `docs/operations/runbooks/deploy-rollback.md` |
| Acesso à produção (SSH/túneis) | `docs/operations/access-production.md` |
| Diagnóstico de estado atual | `docs/ANALISE_DIAGNOSTICO.md` + `docs/TODO.md` |
| Visão de produto | `docs/product/plataforma-suite-imobiliarias.md` |
| Grafo de conhecimento (IA) | `graphify-out/README.md` |

### Ferramentas de orientação no repositório

```bash
# mapa de rotas e eventos, com arquivo:linha (não editar à mão)
node scripts/docs/check-docs.mjs --write

# grafo de conhecimento: consultas estruturais
./.venv/bin/graphify query "como o gateway encaminha para os serviços"
./.venv/bin/graphify path "pkg/events/contracts/deal_events.go" "toca-financial/cmd/toca-financial/main.go"

# inventário do que existe sem ler código
make check          # verificações estruturais
make test-go MODULE=pkg
```

---

## 19. Glossário rápido

| Termo | Significado no projeto |
|---|---|
| **tenant** | a imobiliária cliente (`tenant_id`, claim do JWT, coluna em quase toda tabela) |
| **lead** | interessado ainda não convertido em cliente |
| **roleta** | distribuição automática de leads entre corretores |
| **deal / negócio** | oportunidade em andamento na esteira (venda ou locação) |
| **esteira** | o funil/etapas de um negócio, do primeiro contato ao contrato |
| **proposta** | oferta formal dentro de um deal |
| **contrato** | instrumento gerado a partir da proposta aceita |
| **laudo / vistoria** | inspeção de entrada/saída de imóvel (toca-ops) |
| **repasse** | valor devido ao proprietário/parceiro após a cobrança |
| **comissão** | valor devido ao corretor/imobiliária |
| **inadimplência** | cobranças vencidas e o motor que as classifica |
| **DIMOB** | declaração fiscal de operações imobiliárias |
| **captação** | origem do imóvel/lead (parceria, anúncio, portal) |
| **portal do cliente** | visão do inquilino/proprietário (`/portal/*`) |
| **outbox** | tabela de eventos pendentes para entrega garantida |
| **DLQ** | dead-letter queue: fila de mensagens que falharam após retries |
| **release / SHA** | conjunto imutável de imagens identificado pela SHA do commit |
| **pipeline** | fases de deploy (`preflight` → `gate` → `apply` → `smoke` → `promote`) |
| **middleware** | função Gin que roda antes do handler (auth, permissão, log, timeout) |
| **claim** | campo do JWT usado pelo código (principalmente `app_metadata`) |

---

*Guia mantido junto com o código. Ao mudar arquitetura, rotas, eventos ou mecanismos transversais, atualize a seção correspondente — e, se o assunto tiver dono, prefira atualizar o documento canônico (§18) e manter aqui apenas o ponteiro.*
