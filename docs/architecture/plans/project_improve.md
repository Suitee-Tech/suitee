# Análise técnica e plano priorizado — Suitee (Toca + Toka)

> **Status:** análise histórica; o backlog canônico vigente está em `docs/TODO.md`.

## Context

O Suitee é uma plataforma de gestão imobiliária em monorepo: microsserviços Go (gateway + toca-auth, toca-core, toca-crm, toca-deal, toca-financial, toca-comm, toca-ops, toca-calendar, toca-portal, toca-signature, toca-ai) + toca-mcp (experimental) + frontend React/Vite/TS em `toka/`. Infra: Supabase Auth/Postgres/Storage (opcional conforme ambiente), Redis, RabbitMQ, Prometheus/Loki/Grafana (MinIO pode existir em dev/local para compatibilidade S3 e imgproxy). Pacotes compartilhados em `pkg/` (12 subpacotes, todos ativos).

**Motivação da análise:** o projeto **não tem usuários reais**; breaking changes são aceitáveis. O objetivo é atacar dívida técnica acumulada, remover legado e fechar gaps operacionais antes de escalar. O código é funcional e bem estruturado, mas acumulou scripts one-off, mega-componentes no frontend, gaps de observabilidade e inconsistências entre serviços que prejudicam manutenção.

**Decisões do usuário:**
- Escopo: plano completo (4 ondas).
- Área ativa (parties/esteira/deal): incluída na refatoração.
- toca-mcp: desabilitar no docker-compose e marcar como experimental no README.

**Regra de ouro:** não começar onda N sem critérios de entrega da N-1 verdes. O CI da Onda 2 é o catalisador de tudo que vem depois.

---

## Onda 1 — Remoção de legado e housekeeping
*~3h, risco zero, mergeable em PRs pequenos.*

### 1.1 Apagar scripts one-off da raiz
Artefatos já aplicados, poluem o root.

Remover:
- `check.py`
- `cookies.txt`
- `fix.sh`
- `fix_main_go.py`
- `patch_finance.js`
- `patch_tracing.py`
- `run.sh`
- `update_docker_compose.py`

**Esforço:** 10 min · **Risco:** baixo

### 1.2 Apagar `scripts/migrations/`
22 scripts Python de migrações já aplicadas (`fix_*`, `clean_*`, `update_*`). Git preserva histórico. Ler `scripts/migrations/README.md` antes e mover runbooks úteis para `docs/migrations/` se houver.

**Esforço:** 15 min · **Risco:** baixo

### 1.3 Remover `postman/`
Coleção redundante com Swagger (`make swagger-all` gera por serviço).

Remover:
- `postman/toca-dev.postman_environment.json`
- `postman/toca-project.postman_collection.json`

**Esforço:** 5 min · **Risco:** baixo

### 1.4 Mover `spec/*.md` → `docs/architecture/plans/`
10 specs de produto no diretório errado (`spec/` sugere API spec, induz confusão).

Tocar:
- `spec/*.md` (10 arquivos) → `docs/architecture/plans/`
- `README.md` — atualizar qualquer link para `spec/`

**Esforço:** 15 min · **Risco:** baixo

### 1.5 Deletar `ClientPortalLegacy.tsx` e sua rota
Wrapper de redirect. Novo portal em `/portal/deals/:dealId` já funciona standalone.

Tocar:
- `toka/src/app/pages/ClientPortalLegacy.tsx` — remover
- `toka/src/app/routes.tsx` — remover import e rota `/portal/:token`

**Esforço:** 10 min · **Risco:** baixo

### 1.6 Padronizar `COPY pkg/` nos Dockerfiles
Hoje: `toca-auth/Dockerfile`, `toca-mcp/Dockerfile`, `gateway/Dockerfile` usam `COPY pkg/ ./pkg/`; os 8 outros usam `COPY pkg/ ../pkg/`. Todos têm `replace` apontando `../pkg/` no `go.mod`, então os 3 dissidentes funcionam só porque o WORKDIR acaba em `/app/<svc>/` e `../pkg` resolve. Inconsistência é armadilha.

Padronizar os 3 para `../pkg/` (alinhar com a maioria).

Tocar:
- `gateway/Dockerfile`
- `toca-auth/Dockerfile`
- `toca-mcp/Dockerfile`

Validar: `docker compose -f docker-compose.yml build` dos 10 serviços.

**Esforço:** 1h · **Risco:** baixo-médio (build quebra na hora, detectável)

### 1.7 Completar `.env.example`
Faltam `APP_ENV`, `APP_MODE` usados em produção.

Tocar: `.env.example`

**Esforço:** 10 min · **Risco:** baixo

### 1.8 Desabilitar toca-mcp (decisão do usuário)
Marcar como experimental: mover para profile Docker `experimental` + documentar em README.

Tocar:
- `docker-compose.yml` — bloco `toca-mcp` ganha `profiles: ["experimental"]`
- `README.md` — seção "Experimental" com instrução `docker compose --profile experimental up`

**Esforço:** 15 min · **Risco:** baixo

### Critérios de entrega — Onda 1
- `ls /` sem scripts one-off; raiz limpa.
- `scripts/migrations/`, `postman/` e `spec/` ausentes (ou spec vazio).
- `docker compose -f docker-compose.yml build` completa para 10 serviços (sem toca-mcp no default).
- `docker compose -f docker-compose.prod.yml config` passa.
- `make swagger-all` continua funcionando.
- `make run` sobe stack sem toca-mcp; `docker compose --profile experimental up` sobe com ele.

---

## Onda 2 — Gaps críticos de infra, observabilidade e CI
*~10h, alto impacto. Pré-requisito para Onda 3.*

### 2.1 Adicionar Jaeger ao `docker-compose.yml` dev
5 serviços exportam para `jaeger:4317`, mas Jaeger só está definido em `docker-compose.prod.yml:105`. Tracing falha silenciosamente em dev.

Tocar: `docker-compose.yml` — portar bloco `jaeger` do prod, expor UI em `16686`.

**Esforço:** 30 min · **Risco:** baixo

### 2.2 Alinhar variáveis OTEL em todos os serviços
Hoje apenas `toca-core`, `toca-deal`, `toca-comm`, `toca-portal`, `toca-mcp` declaram `OTEL_EXPORTER_OTLP_ENDPOINT`. Os outros (`toca-auth`, `toca-crm`, `toca-financial`, `toca-ops`, `toca-calendar`) não, mas o código tenta inicializar tracing mesmo assim.

Tocar: `docker-compose.yml` — adicionar a env em todos os serviços Go.

**Esforço:** 20 min · **Risco:** baixo

### 2.3 CI com testes + lint + scan
`.github/workflows/deploy-hostinger.yml` vai direto push → build → deploy, sem gate de qualidade.

Criar `.github/workflows/ci.yml` disparado em PRs:
- `go test ./...` por serviço (matriz)
- `golangci-lint run` com config na raiz (criar `.golangci.yml` se não existir)
- `docker compose -f docker-compose.test.yml up -d && bash scripts/smoke-test.sh`
- `trivy image` nas imagens após build
- Frontend: `pnpm install --frozen-lockfile && pnpm lint && pnpm build` em `toka/`

`.github/workflows/deploy-hostinger.yml` — adicionar `needs: [ci]` no job `build-and-push`.

**Esforço:** 4-6h · **Risco:** médio (CI com jobs flaky gera noise — começar com lint+test, scan depois)

### 2.4 Trocar defaults inseguros do `docker-compose.yml`
`RABBITMQ_DEFAULT_USER=${...:-guest}` e `MINIO_ROOT_USER=${...:-minioadmin}` (com senhas default). Remover defaults, exigir vars no `.env`.

Tocar: `docker-compose.yml` linhas 61-62, 81-82 · `.env.example` já documenta (validar).

**Esforço:** 15 min · **Risco:** baixo

### 2.5 Fail-fast em `INTERNAL_API_KEY`
`pkg/clients/client.go:33-36` lê `os.Getenv("INTERNAL_API_KEY")` a cada request. Se vazio, requests inter-service retornam 401 silenciosamente.

Tocar:
- `pkg/clients/client.go` — ler no construtor, guardar em field
- `pkg/config/` — adicionar validação obrigatória em `LoadConfig`
- Cada `cmd/server/main.go` — falhar no startup se ausente (log fatal)

**Esforço:** 2h · **Risco:** baixo

### 2.6 Instrumentar toca-mcp com tracing (mesmo experimental)
Confirmado: `toca-mcp/main.go` não importa `pkg/tracing`. Como fica habilitado via profile (Onda 1.8), vale alinhar.

Tocar: `toca-mcp/main.go` — `tracing.InitProvider("toca-mcp")` no bootstrap + middleware OTEL no Gin.

**Esforço:** 1h · **Risco:** baixo

### Critérios de entrega — Onda 2
- `docker compose up` em dev sobe Jaeger; trace visível em `http://localhost:16686` ao bater endpoints de 3+ serviços.
- PR não faz merge se `go test`, `golangci-lint`, `pnpm lint` ou smoke test falharem.
- `docker compose up` sem `.env` falha com mensagem clara.
- Subir serviço sem `INTERNAL_API_KEY` → exit 1 com log do env faltando.

---

## Onda 3 — Resiliência e consistência do backend
*~30h, médio-alto esforço.*

### 3.1 Health checks: separar `/live` de `/ready`
Hoje `/health` em todos os serviços retorna 200 vazio. Kubernetes-style readiness não existe.

Criar `pkg/health/` (novo) com `ReadinessChecker` agregando:
- `mongo.Client.Ping()`
- `redis.Client.Ping()`
- `rabbitmq.Channel.IsClosed()`

Cada serviço expõe:
- `/live` → processo vivo (200 sempre)
- `/ready` → 503 se qualquer dependência crítica estiver down

Tocar: `pkg/health/` (novo), `internal/api/routes/routes.go` dos 9 serviços.

**Esforço:** 4h · **Risco:** baixo

### 3.2 Circuit breaker genérico em `pkg/clients/client.go`
`pkg/clients/client.go:69-88` faz retry linear burro (3x, 100ms). Só `toca-financial/internal/service/abacatepay_client.go` usa `sony/gobreaker`.

Extrair padrão para `pkg/clients`:
- Envolver `Do()` em `gobreaker.CircuitBreaker`
- Exponential backoff: 100ms → 400ms → 1.6s
- Expor métrica `circuit_breaker_state` para Prometheus

Tocar: `pkg/clients/client.go`, `toca-financial/internal/service/abacatepay_client.go` (migrar para client comum).

**Esforço:** 4h · **Risco:** médio (se errar, cascateia falhas fechadas; testar com toxiproxy ou latência simulada)

### 3.3 Migrations Mongo versionadas
Hoje índices são hardcoded em `cmd/server/main.go` de cada serviço (ex: `toca-auth/cmd/server/main.go:72-95`). Sem versionamento, falha silenciosa com `log.Warn`.

Adotar `golang-migrate/migrate` com driver Mongo. Por serviço: pasta `migrations/` com arquivos `NNNN_descricao.up.json` + `.down.json`.

Tocar:
- `pkg/database/migrate.go` (novo) — `RunMigrations(db, dir)`
- Cada `cmd/server/main.go` — chamar antes de iniciar servidor, fail-fast em erro
- Extrair índices atuais para migrations iniciais (`0001_initial_indexes`)

**Esforço:** 6h · **Risco:** médio (migration quebrada impede startup; garantir idempotência)

### 3.4 Consumer da DLQ com alertas
**Correção de contexto:** DLQ **já é declarada e bound** em [pkg/events/rabbitmq.go:301-324](pkg/events/rabbitmq.go:301). O gap real é que **ninguém consome a DLQ** — mensagens mortas ficam lá sem alerta nem reprocessamento.

Criar `pkg/events/dlq_consumer.go`:
- Consumer genérico da DLQ de cada event handler
- Incrementa métrica `rabbitmq_dlq_messages_total{event=...}`
- Loga payload + erro original
- Endpoint admin `POST /admin/dlq/:event/replay` para reprocessamento manual

Tocar: `pkg/events/`, cada serviço que subscreve eventos.

**Esforço:** 4h · **Risco:** baixo

### 3.5 Outbox pattern em eventos transacionais críticos
`contract.signed`, `deal.closed`, `lead.created` publicam no Rabbit sem transação com o save no Mongo. Se publish falhar ou processo cair entre save e publish → evento perdido.

Implementação mínima: coleção `outbox` por serviço + `OutboxPublisher` em goroutine drenando pendentes.

Tocar:
- `pkg/events/outbox.go` (novo) — writer transacional + publisher
- Cada save crítico: Mongo session/transaction fazendo `InsertOne(entity) + InsertOne(outbox_event)` atomicamente
- Bootstrap de publisher em cada serviço que emite eventos

**Esforço:** 8h · **Risco:** médio (bug aqui = duplicação em vez de perda; consumers já precisam ser idempotentes)

### 3.6 Padronização da camada HTTP
Hoje:
- `toca-auth` → `internal/api/v1/handlers` + `internal/api/routes` + `internal/api/middleware`
- `toca-crm` → `internal/api/handlers` + `internal/api/dto` + `internal/api/routes`
- `toca-deal`, `toca-financial`, `toca-comm`, `toca-ops`, `toca-calendar`, `toca-portal`, `toca-core` → `internal/api/handlers` + `internal/api/routes` (sem dto, sem v1)

Padrão alvo: `internal/api/v1/{handlers,dto,routes,middleware}` em todos.

Tocar: 7 serviços. Smoke test + testes da Onda 2 garantem não-regressão.

**Esforço:** 6h · **Risco:** médio (rotas podem quebrar; smoke test é a rede)

### 3.7 Validação centralizada
Hoje validação é ad-hoc via `binding:"required,gt=0"` em structs e `response.ValidationError(c, err.Error())` genérico.

Criar `pkg/validation/`:
- `Validator` com regras customizadas (`future_date`, `cpf_valid`, `cnpj_valid`)
- Retorno estruturado `{fields: [{field, message, code}]}`

Tocar: `pkg/validation/` (novo), substituir nos handlers conforme forem tocados.

**Esforço:** 3h + aplicação oportunística nos handlers · **Risco:** baixo

### Critérios de entrega — Onda 3
- `curl /ready` retorna 503 com Mongo/Redis/Rabbit down; `/live` continua 200.
- Parar Mongo 30s e voltar: breaker abre, aguarda backoff, fecha. Nenhuma msg perdida no Rabbit.
- `migrations/` contém arquivos versionados; startup loga "migration N applied" / "already applied". `db.getCollectionInfos()` bate com esperado.
- Forçar falha de publish: evento persiste em `outbox`, consumer recebe quando Rabbit volta.
- Parar consumer e publicar 10 msgs corrompidas → 10 no DLQ + métrica `rabbitmq_dlq_messages_total=10` no Grafana.
- `tree -L 4 toca-*/internal/api` mostra simetria.

---

## Onda 4 — Saúde estrutural do frontend
*~50h, incremental, bottom-up. Área ativa (parties/esteira/deal) incluída no final.*

### 4.1 Lazy loading de rotas
`toka/src/app/routes.tsx` (135 linhas) importa 50+ páginas estaticamente.

Converter: `const Dashboard = lazy(() => import("./pages/Dashboard"))`. Envolver com `<Suspense fallback={<Loading />}>`.

**Esforço:** 3h · **Risco:** baixo (testar navegação em cada rota)

### 4.2 Higiene: console.log e `any`
- **190 `console.log`** espalhados → substituir por `logger.debug()` local ou remover (maioria é debug trash).
- **~670 `any`** em TS → focar em `toka/src/app/services/` e `toka/src/app/context/` primeiro. Tipar retornos de fetch com types vindos do DTO.

**Esforço:** 4h (logs) + contínuo (any, junto com 4.3-4.7)

### 4.3 Instalar TanStack Query
`package.json` não tem react-query. Fetch+setState manual, cache ad-hoc em CRMContext.

Tocar:
- `toka/package.json` — `@tanstack/react-query` + devtools
- `toka/src/app/main.tsx` — `QueryClientProvider` no root
- Primeiras migrações: queries de `deal.service.ts` e `lead.service.ts`

**Esforço:** 2h setup + 6h migrar 3-4 queries críticas · **Risco:** médio

### 4.4 Fatiar `CRMContext.tsx` (2879 linhas)
God Object orquestrando leads, properties, deals, contracts, tickets, transactions, charges.

Dividir por domínio:
- `LeadsContext`
- `PropertiesContext`
- `ContractsContext`
- `TicketsContext`
- `ChargesContext`
- `DealsContext`

Estratégia: um slice por PR. Manter `CRMContext` como facade durante 1-2 releases para minimizar churn em consumidores.

Tocar: `toka/src/app/context/CRMContext.tsx` + novos `*Context.tsx` + propagar consumers.

**Esforço:** 12-14h · **Risco:** alto (muito state interdependente; CI da Onda 2 é essencial)

### 4.5 Normalizar `EsteiraDeal` ↔ `DealDTO`
Dois types paralelos:
- `EsteiraDeal` em `CRMContext.tsx:36-54`: `client` (nome), `clientId`, `property` (nome), `propertyId`, `stage` (PT), `avatarUrl`
- `DealDTO` em `deal.service.ts:159-186`: `type: SALE|RENT`, `status: NEGOTIATION|...`, `property_id`, `customer_id`, `parties[]`, `signers[]`

Adotar `DealDTO` como single source of truth. Derivar display (nome, avatar) via lookups. Remover `EsteiraDeal`.

Tocar: `toka/src/app/context/CRMContext.tsx`, `toka/src/app/services/deal.service.ts`, componentes consumidores (Esteira, EsteiraDealModal, EsteiraDealDetails).

**Esforço:** 6h · **Risco:** médio-alto (toca área ativa; autorizado pelo usuário)

### 4.6 Zod oportunístico em forms
Hoje Zod só em 6 forms (Login, PortalProfile, Onboarding, Leads, Empresas, AppointmentPickerDialog).

Criar `toka/src/app/schemas/` centralizado (`propertySchema`, `contractSchema`, `ticketSchema`, `partnerSchema`, `dealSchema`, `partySchema`). Aplicar conforme cada form for tocado.

**Esforço:** ~15h distribuídos (1h/form × 15 forms) · **Risco:** baixo

### 4.7 Decompor mega-componentes
**DocumentsTab.tsx (2020 linhas):** extrair para `toka/src/app/components/documents/`:
- `DocumentsList`, `DocumentUpload`, `DocumentPreview`, `DocumentFilters`

**EsteiraDealDetails.tsx (2990 linhas):** extrair abas em componentes especializados:
- `ProposalTab`, `DueDiligenceTab`, `ChecklistTab`, `SignersTab`, `DocumentsTab`, `HistoryTab`
- Cada um com próprio state isolado
- `EsteiraDealDetails` vira composer

**EsteiraDealModal.tsx (333 linhas):** menor, mas consolidar com o novo schema Zod da 4.6.

**Esforço:** 10h (DocumentsTab) + 16h (EsteiraDealDetails) + 2h (EsteiraDealModal) · **Risco:** alto (área ativa; autorizado). Coordenar com qualquer PR em vôo.

### 4.8 Testes de UI mínimos
2 test files no frontend inteiro. Meta realista: cobrir cada slice de context novo (4.4) + smoke test de rotas + form schemas (4.6).

Setup: `vitest` + `@testing-library/react`. Escopo:
- `*Context.test.tsx` para cada slice criado em 4.4
- `schemas/*.test.ts` para validação dos Zod schemas
- Smoke test de navegação com `<MemoryRouter>`

**Esforço:** 6h setup + 1h/context · **Risco:** baixo

### Critérios de entrega — Onda 4
- `pnpm build` mostra chunks por rota; initial bundle ≥30% menor.
- `grep -rn "console.log" toka/src` → 0.
- `CRMContext.tsx` < 500 linhas (só composição); slices < 400 linhas cada.
- `DocumentsTab.tsx` < 400 linhas (pasta com subcomponentes).
- `EsteiraDealDetails.tsx` < 600 linhas (composer); cada tab < 400 linhas.
- Uso de `any` em `services/` e `context/` reduzido em ≥60%.
- `@tanstack/react-query` em uso em ≥4 queries.
- Cada context novo tem teste + schemas Zod com testes.

---

## O que NÃO recomendo fazer agora

| Item | Por quê | Reavaliar quando |
|---|---|---|
| **i18n completo** | Zero demanda multi-idioma. Extrair 30-50 páginas custa 20-30h de plumbing. LLM extrai depois em minutos. | Primeiro cliente internacional. |
| **Saga pattern completo** | Outbox (3.5) + DLQ consumer (3.4) + idempotência resolvem 90% dos cenários. Saga é compensação distribuída que hoje não tem caso concreto no domínio. | Surgir fluxo com rollback multi-serviço (ex: cancelar contrato após cobrança emitida). |
| **Cobertura 70% imediata** | Hoje ~10-15%. Backfill gera testes de implementação (acoplados, frágeis) em vez de comportamento. | Meta 30-40% em 3 meses crescendo por disciplina: teste no próximo bug fix + handlers novos a partir da Onda 3. |
| **Reescrita completa do toca-mcp** | Decisão já tomada: desabilitar via profile (Onda 1.8). Polir código que pode ser descartado é desperdício. | Produto priorizar MCP como feature. |
| **Turborepo/Nx** | Com 1 dev, compose funciona. Ganho é estético. | Time > 3 devs ou build > 5min como gargalo real. |
| **GraphQL BFF no gateway** | Gateway atual é reverse-proxy puro. Schema+resolvers custam 40-60h sem resolver dor medida. | Frontend compondo 3+ serviços em tela crítica com N+1 medido. |
| **Migrar Mongo → Postgres** | 100+h, sem dor explícita. Replset já existe, drivers prontos. | Relatórios/agregações virarem gargalo e BI tool não dar conta. |
| **Feature flags avançadas** | Sem usuários, releases podem ser straight. `VITE_MULTI_PARTY_UI` via build-args é suficiente. | Rollout canário por subset de tenants. |
| **Rate limiter distribuído** | In-memory funciona com 1 gateway (prod tem 1). | Escalar gateway horizontalmente. |
| **Métricas de domínio ricas** | Ganho real só com usuários reais gerando sinal. | Primeiros tenants em produção. |

---

## Arquivos críticos

### Backend
- [docker-compose.yml](docker-compose.yml) — Onda 1.6, 1.8, 2.1, 2.2, 2.4
- [.github/workflows/deploy-hostinger.yml](.github/workflows/deploy-hostinger.yml) — Onda 2.3
- [pkg/clients/client.go](pkg/clients/client.go) — Onda 2.5, 3.2
- [pkg/events/rabbitmq.go](pkg/events/rabbitmq.go) — Onda 3.4
- [pkg/health/](pkg/health) (novo) — Onda 3.1
- [pkg/events/outbox.go](pkg/events/outbox.go) (novo) — Onda 3.5
- [pkg/validation/](pkg/validation) (novo) — Onda 3.7
- [pkg/database/migrate.go](pkg/database/migrate.go) (novo) — Onda 3.3
- [gateway/Dockerfile](gateway/Dockerfile), [toca-auth/Dockerfile](toca-auth/Dockerfile), [toca-mcp/Dockerfile](toca-mcp/Dockerfile) — Onda 1.6
- [toca-mcp/cmd/toca-mcp/main.go](toca-mcp/cmd/toca-mcp/main.go) — Onda 1.8, 2.6

### Frontend
- [toka/src/app/routes.tsx](toka/src/app/routes.tsx) — Onda 4.1
- [toka/src/app/context/CRMContext.tsx](toka/src/app/context/CRMContext.tsx) — Onda 4.4, 4.5
- [toka/src/app/services/deal.service.ts](toka/src/app/services/deal.service.ts) — Onda 4.3, 4.5
- [toka/src/app/components/EsteiraDealDetails.tsx](toka/src/app/components/EsteiraDealDetails.tsx) — Onda 4.7
- [toka/src/app/components/DocumentsTab.tsx](toka/src/app/components/DocumentsTab.tsx) — Onda 4.7
- [toka/src/app/components/EsteiraDealModal.tsx](toka/src/app/components/EsteiraDealModal.tsx) — Onda 4.7
- [toka/src/app/pages/ClientPortalLegacy.tsx](toka/src/app/pages/ClientPortalLegacy.tsx) — Onda 1.5
- [toka/package.json](toka/package.json) — Onda 4.3

### Removíveis
- `check.py`, `cookies.txt`, `fix.sh`, `fix_main_go.py`, `patch_finance.js`, `patch_tracing.py`, `run.sh`, `update_docker_compose.py`
- `scripts/migrations/` (22 arquivos)
- `postman/`
- `spec/*.md` (mover para `docs/architecture/plans/`)

---

## Verificação end-to-end

### Após Onda 1
```bash
ls /  # Sem scripts one-off
docker compose -f docker-compose.yml build  # 10 serviços compilam
docker compose -f docker-compose.prod.yml config  # Valida
make swagger-all  # Swagger regenera
make run  # Sobe sem toca-mcp
docker compose --profile experimental up toca-mcp  # Sobe MCP
```

### Após Onda 2
```bash
make run
# Bater endpoint em 3 serviços, ver trace em http://localhost:16686
# Abrir PR propositalmente com erro de lint → CI falha
docker compose up  # Sem .env → erro claro
# Remover INTERNAL_API_KEY e subir toca-auth → exit 1
```

### Após Onda 3
```bash
curl localhost:8081/ready  # 200
docker compose stop mongo && sleep 2 && curl localhost:8081/ready  # 503
docker compose start mongo
# Parar rabbit, publicar evento, ver outbox preencher, religar rabbit, ver drain
# Publicar mensagem corrompida → DLQ em 16686, métrica no Grafana
tree -L 4 toca-auth/internal/api toca-crm/internal/api  # Simetria
```

### Após Onda 4
```bash
cd toka && pnpm build
# Verificar chunks separados por rota, bundle inicial reduzido
pnpm test  # Passa
grep -rn "console.log" src/  # 0
wc -l src/app/context/CRMContext.tsx  # < 500
wc -l src/app/components/EsteiraDealDetails.tsx  # < 600
```

---

## Sequência sugerida

```
Dia 1:       Onda 1 completa (~3h em PRs pequenos)
Semana 1:    Onda 2 (~10h)
Semanas 2-3: Onda 3.1, 3.2, 3.3 (runtime)
Semana 4:    Onda 3.4, 3.5, 3.6, 3.7 (dados + padronização)
Mês 2:       Onda 4.1, 4.2, 4.3 (perf, higiene, setup)
Mês 2-3:     Onda 4.4, 4.5, 4.8 (arquitetura FE + testes)
Mês 3+:      Onda 4.6, 4.7 (Zod + decomposição de mega-components, área ativa)
```
