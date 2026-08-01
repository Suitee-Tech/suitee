# Suitee Platform - Code Wiki Completo

> Plataforma moderna de gestão imobiliária B2B SaaS. Arquitetura de microsserviços em Go com frontend React, multi-tenant, event-driven.

**Versão:** Agosto 2026 | **Stack:** Go 1.25+, React 18 + Vite, Postgres (Supabase), RabbitMQ, Redis, Docker Compose

---

## 1. Visão Geral da Arquitetura

A Suitee Platform adota uma **arquitetura de microsserviços** com 14 serviços Go + 1 serviço Python (OCR) + 1 frontend React SPA. Cada microsserviço é dono do seu próprio domínio de negócio e schema no Postgres, comunicando-se de forma síncrona (HTTP via API Gateway) e assíncrona (RabbitMQ com outbox transacional).

```
┌─────────────────────────────────────────────────────────────────┐
│                        Navegador / Cliente                        │
└──────────────┬──────────────────────────────────────────────────┘
               │
               ▼
┌──────────────────────────────────────────────────────────────────┐
│                     toka-frontend (React SPA)                      │
│                Porta 5173 (dev) / 3000 (Docker)                   │
└──────────────┬──────────────────────────────────────────────────┘
               │ HTTP (API Gateway)
               ▼
┌──────────────────────────────────────────────────────────────────┐
│                     gateway (API Gateway)                          │
│                Porta 8080 — Reverse Proxy + CORS                  │
└───┬──────┬──────┬──────┬──────┬──────┬──────┬──────┬──────┬──────┘
    │      │      │      │      │      │      │      │      │
    ▼      ▼      ▼      ▼      ▼      ▼      ▼      ▼      ▼
┌──────┐┌──────┐┌──────┐┌──────┐┌──────┐┌──────┐┌──────┐┌──────┐┌──────┐
│ Auth ││ Core ││ Fin. ││ CRM  ││ Deal ││ Comm ││Ops   ││Calend││Portal│
│:8081 ││:8082 ││:8083 ││:8084 ││:8085 ││:8086 ││:8087 ││:8088 ││:8089 │
└──┬───┘└──┬───┘└──┬───┘└──┬───┘└──┬───┘└──┬───┘└──┬───┘└──┬───┘└──┬───┘
   │       │       │       │       │       │       │       │       │
   └───────┴───────┴───────┴───────┴───────┴───────┴───────┴───────┘
                         │                    │
                    RabbitMQ              Postgres
                   (Eventos)            (Supabase RLS)
                         │
              ┌──────────┴──────────┐
              ▼                     ▼
        ┌──────────┐         ┌──────────┐
        │ toca-ai  │         │toca-sig. │
        │  :8092   │         │  :8093   │
        └────┬─────┘         └──────────┘
             │
      ┌──────┴──────┐
      ▼             ▼
┌──────────┐  ┌──────────┐
│ toca-mcp │  │ toca-ocr │
│  :8090   │  │  :5001   │
└──────────┘  └──────────┘
```

### Componentes de Infraestrutura

| Componente | Porta | Função |
|-----------|-------|--------|
| **Postgres** | 5432 | Banco de dados principal (Supabase ou local) |
| **Redis** | 6379 | Cache, rate limiting, sessões |
| **RabbitMQ** | 5672 / 15672 | Message broker + painel de gestão |
| **MinIO** | 9000 / 9001 | Object storage S3-compatible (local dev) |
| **imgproxy** | 8091 | Redimensionamento/otimização de imagens on-the-fly |
| **Jaeger** | 16686 / 4317 | Distributed tracing (OTLP) |
| **Prometheus** | 9090 | Métricas e alertas |
| **Loki** | 3100 | Agregação de logs |
| **Grafana** | 3001 | Dashboards de observabilidade |
| **Gotenberg** | 3000 (interno) | Conversão HTML → PDF (contratos) |

---

## 2. Responsabilidades dos Módulos

### 2.1 Biblioteca Compartilhada (`pkg/`)

Módulo Go central compartilhado por todos os microsserviços. Não é um serviço independente — é importado como dependência local (`github.com/oginoino/toca/pkg`).

| Submódulo | Arquivo(s) Principal(is) | Responsabilidade |
|-----------|--------------------------|------------------|
| `pkg/database/` | [postgres.go](../../pkg/database/postgres.go) | Conexão Postgres com pgxpool + sqlx. Dual-pool (tenant-scoped + service_role). Injeção automática de JWT claims via `BeforeAcquire` para RLS. Timeout de statement derivado do deadline do request. |
| `pkg/auth/` | [middleware.go](../../pkg/auth/middleware.go) | Middleware Gin de autenticação JWT (validação via JWKS do Supabase). Suporte a WebSocket via `Sec-WebSocket-Protocol`. Extração de `tenant_id`, `account_id`, `functional_role` dos claims. |
| `pkg/auth/` | [permission_catalog.go](../../pkg/auth/permission_catalog.go) | Catálogo de ~50 permissões granulares RBAC organizadas por módulo: `leads:*`, `properties:*`, `deals:*`, `contracts:*`, `finance:*`, `tickets:*`, `customers:*`, `reports:*`, `company:*`, `partnerships:*`, `settings:*`, `system:*`. |
| `pkg/auth/` | [roles.go](../../pkg/auth/roles.go) | Definição de perfis funcionais: `admin`, `gestor`, `corretor`, `operacoes`, `financeiro`, `marketing`, `auditor`. |
| `pkg/auth/` | [middleware.go](../../pkg/auth/middleware.go#L399-L449) | `RequireInternalKey()` — protege endpoints `/admin/*` com comparação constant-time de API key + rate limiting por IP. |
| `pkg/auth/` | [middleware.go](../../pkg/auth/middleware.go#L648-L725) | `RequirePermission(provider, perm)` — middleware ABAC/RBAC que consulta permissões dinâmicas por tenant. |
| `pkg/events/` | [events.go](../../pkg/events/events.go) | Interface `EventBus` com `Publish` (fire-and-forget) e `PublishReliable` (outbox transacional). |
| `pkg/events/` | [outbox.go](../../pkg/events/outbox.go) | Implementação do padrão Transactional Outbox. `EnqueueOutboxInTx()` para atomicidade com a transação de negócio. Drainer background com backoff exponencial (até 10 tentativas, cap de 30min), DLQ para eventos que exaurem tentativas. |
| `pkg/events/` | [rabbitmq.go](../../pkg/events/rabbitmq.go) | Conexão e channels RabbitMQ. Declaração de exchanges/queues. |
| `pkg/events/` | [dlq_consumer.go](../../pkg/events/dlq_consumer.go) | Consumidor de DLQ com endpoint admin `/admin/dlq/replay`. |
| `pkg/events/` | [dedup.go](../../pkg/events/dedup.go) | Deduplicação de eventos por consumidor (idempotência). |
| `pkg/clients/` | [http_client.go](../../pkg/clients/http_client.go) | HTTP Client compartilhado com circuit breaker (`gobreaker`), retry com exponential backoff + full jitter, parsing de header `Retry-After`, injeção de tracing OTel. |
| `pkg/clients/` | Diversos `*_client.go` | Clients tipados para cada microsserviço: `auth_client.go`, `core_client.go`, `crm_client.go`, `deal_client.go`, `financial_client.go`, `comm_client.go`, `ops_client.go`, `signature_client.go`, `calendar_client.go`, `ai_client.go`, `sms_zenvia_client.go`. |
| `pkg/storage/` | [storage.go](../../pkg/storage/storage.go) | Interface `Service` de storage com operações `Upload`, `Delete`, `GetURL`, `GetPresignedURL`, `GetPresignedPutURL`. Implementações para Supabase, S3/MinIO e local. |
| `pkg/storage/` | [image.go](../../pkg/storage/image.go) | Otimização e validação de imagens. |
| `pkg/logger/` | [logger.go](../../pkg/logger/logger.go) | Logger estruturado com suporte a contexto. |
| `pkg/middleware/` | Diversos | Middlewares Gin genéricos: CORS, recovery, request ID, timeout, security headers, logger. |
| `pkg/context/` | [context.go](../../pkg/context/context.go) | Funções helper para propagação de `tenant_id`, `account_id`, `user_email`, `user_role`, `auth_token` via `context.Context`. |
| `pkg/config/` | [config.go](../../pkg/config/config.go) | Configuração de database unificada (`DatabaseConfig`) usada por todos os serviços. |
| `pkg/domain/` | valueobjects | Value objects de domínio: `Email`, `Money`, `Phone`, `TenantID`. |
| `pkg/validation/` | [validator.go](../../pkg/validation/validator.go) | Validação de documentos (CPF/CNPJ), nomes, telefones. |
| `pkg/response/` | [response.go](../../pkg/response/response.go) | Formatadores padronizados de resposta HTTP (success, error, paginated). |
| `pkg/pagination/` | [cursor.go](../../pkg/pagination/cursor.go) | Paginação baseada em cursor. |
| `pkg/health/` | [health.go](../../pkg/health/health.go) / [gin.go](../../pkg/health/gin.go) | Health checks padronizados. |
| `pkg/metrics/` | [metrics.go](../../pkg/metrics/metrics.go) / [business.go](../../pkg/metrics/business.go) | Métricas Prometheus (negócio + técnicas). |
| `pkg/tracing/` | [otel.go](../../pkg/tracing/otel.go) | Configuração de OpenTelemetry (traces + propagação). |
| `pkg/gdpr/` | [anonymize.go](../../pkg/gdpr/anonymize.go) | Anonimização de dados PII para conformidade LGPD. |
| `pkg/pii/` | [pii.go](../../pkg/pii/pii.go) | Detecção e mascaramento de PII. |
| `pkg/pdf/` | [renderer.go](../../pkg/pdf/renderer.go) | Renderização de PDFs. |
| `pkg/exports/` | [generator.go](../../pkg/exports/generator.go), [service.go](../../pkg/exports/service.go), [worker.go](../../pkg/exports/worker.go) | Geração de exports/relatórios em background com job queue. |
| `pkg/audit/` | [audit.go](../../pkg/audit/audit.go) | Registro de trilha de auditoria. |

### 2.2 API Gateway (`gateway/`)

**Porta:** 8080 | **Entrypoint:** [cmd/gateway/main.go](../../gateway/cmd/gateway/main.go) | **Config:** [internal/config/config.go](../../gateway/internal/config/config.go)

Ponto único de entrada HTTP. Reverse proxy stateless que roteia por prefixo de path para cada microsserviço.

| Handler | Arquivo | Rotas |
|---------|---------|-------|
| `RegisterAuth` | [handlers/auth.go](../../gateway/internal/handlers/auth.go) | `/api/v1/auth/*`, `/api/v1/companies/*`, `/api/v1/settings/*` |
| `RegisterCore` | [handlers/core.go](../../gateway/internal/handlers/core.go) | `/api/v1/properties/*`, `/api/v1/captacao/*`, `/api/v1/partnerships/*`, `/api/v1/company-settings/*`, `/api/v1/me/permissions/*` |
| `RegisterCRM` | [handlers/crm.go](../../gateway/internal/handlers/crm.go) | `/api/v1/leads/*`, `/api/v1/brokers/*`, `/api/v1/customers/*` |
| `RegisterDeal` | [handlers/deal.go](../../gateway/internal/handlers/deal.go) | `/api/v1/deals/*`, `/api/v1/contracts/*`, `/api/v1/portal/*` |
| `RegisterFinancial` | [handlers/core.go](../../gateway/internal/handlers/core.go) — via arquivo próprio | `/api/v1/charges/*`, `/api/v1/invoices/*`, `/api/v1/rentals/*`, `/api/v1/payments/*` |
| `RegisterComm` | [handlers/comm.go](../../gateway/internal/handlers/comm.go) | `/api/v1/messages/*`, `/api/v1/channels/*`, `/api/v1/notifications/*`, `/api/v1/ws` |
| `RegisterOps` | [handlers/ops.go](../../gateway/internal/handlers/ops.go) | `/api/v1/maintenance/*`, `/api/v1/tickets/*`, `/api/v1/inspections/*` |
| `RegisterCalendar` | handlers | `/api/v1/appointments/*` |
| `RegisterPortal` | [handlers/portal.go](../../gateway/internal/handlers/portal.go) | `/api/v1/portals/*`, `/api/v1/integrations/*` |
| `RegisterAI` | [handlers/ai.go](../../gateway/internal/handlers/ai.go) | `/api/v1/ai/*` |
| `RegisterSignature` | handlers | `/api/v1/signature/*` |

**Padrão de roteamento:** Cada handler registra `r.Any(prefix, pxy.ReverseProxy(serviceURL))` e `r.Any(prefix + "/*path", pxy.ReverseProxy(serviceURL))`, delegando autenticação/autorização ao serviço destino.

### 2.3 Serviços de Domínio

#### `toca-auth` — Identity & Access Management (:8081)

**Entrypoint:** [cmd/server/main.go](../../toca-auth/cmd/server/main.go) | **Config:** [internal/app/config.go](../../toca-auth/internal/app/config.go)

- Gestão de usuários, contas (individual/company), convites, fluxos de login/OTP/reset de senha
- Integração com Supabase Auth para autenticação
- Injeção de `tenant_id` e `functional_role` nos `app_metadata` do JWT
- Publica eventos de ciclo de vida de usuário/convite consumidos por `toca-comm`
- Endpoints: `/api/v1/auth/login`, `/api/v1/auth/refresh`, `/api/v1/auth/otp`, `/api/v1/auth/register`, `/api/v1/auth/invitations`, `/api/v1/auth/forgot-password`, `/api/v1/auth/reset-password`

#### `toca-core` — Core Imobiliário (:8082)

**Entrypoint:** [cmd/toca-core/main.go](../../toca-core/cmd/toca-core/main.go) | **Config:** [internal/app/config.go](../../toca-core/internal/app/config.go)

Domínio central de imóveis e dados mestres:
- **Property:** Cadastro de imóveis com características, preço, mídia, proprietários. Máquina de estados: `prospecting` → `available` → `reserved` → `sold/rented`.
- **Captação:** Fluxo de captação de novos imóveis (proprietário + corretores captadores)
- **Address:** Validação de endereço via ViaCEP (com cache e fallback `best_effort`)
- **Partnership:** Parcerias e franquias entre tenants, compartilhamento de portfólio
- **Settings:** Configurações da empresa (tenant-scoped)
- **Permissions:** Provider de permissões dinâmicas (RBAC por tenant)
- Storage de mídia dos imóveis (Supabase/S3)
- Publica eventos de propriedade/captação; consome `deal.status_changed`

#### `toca-crm` — CRM e Relacionamento (:8084)

**Entrypoint:** [cmd/server/main.go](../../toca-crm/cmd/server/main.go) | **DTOs:** [internal/api/v1/dto/dto.go](../../toca-crm/internal/api/v1/dto/dto.go)

- **Lead:** Representa um potencial cliente. Estados: `new` → `contacted` → `qualified` → `converted` / `lost`. Histórico de interações (timeline).
- **Broker:** Cadastro e gestão de corretores com comissionamento
- **Roulette:** Distribuição automática de leads entre corretores (round-robin ou ponderada por desempenho)
- **Customer:** Clientes convertidos
- Publica `lead.created`, `lead.assigned`, `lead.status_changed`, `lead.converted`, `broker.updated`
- Consome eventos de propriedade para enriquecimento de leads
- Integração HTTP com `toca-auth` para dados de usuário

#### `toca-deal` — Esteira de Negócios e Contratos (:8085)

**Entrypoints:** [cmd/server/main.go](../../toca-deal/cmd/server/main.go), [cmd/toca-deal/main.go](../../toca-deal/cmd/toca-deal/main.go)

Orquestrador central (padrão Saga) dos fluxos de proposta e contrato:
- **Deal:** Negociação de venda/aluguel com propostas, contrapropostas, splits de comissão
- **Contract:** Contrato jurídico. Estados: `DRAFT` → `AWAITING_SIGNATURES` → `SIGNED` → `ACTIVE` → `TERMINATED`
- **Template:** Modelos de contrato com mapeamento de variáveis (placeholders → dados reais do imóvel/cliente)
- **Document:** Gestão documental (upload, validação, categorização)
- **Portal (client):** Experiência do cliente (proprietário/inquilino) para acompanhamento de propostas

**Eventos publicados:** `deal.created`, `deal.status_changed`, `proposal.sent`, `proposal.responded`, `contract.created`, `contract.signed`, `signature.requested`
**Eventos consumidos:** Status de assinatura (`toca-signature`), mudanças em lead/property, inspeções (`toca-ops`)
**Dependências HTTP:** `toca-core`, `toca-financial`, `toca-calendar`, `toca-ops`, `toca-comm`, `toca-signature`

#### `toca-financial` — Financeiro (:8083)

**Entrypoint:** Documentação em [toca-financial/docs/](../../toca-financial/docs/)

- **Rental:** Contrato de locação ativo, base para cobranças recorrentes
- **Charge:** Cobrança individual (aluguel, taxa, multa)
- **Invoice:** Fatura consolidada
- **Transaction:** Movimentação financeira (receita/despesa)
- **Commission:** Comissão de corretor vinculada a deals
- **Collection:** Cobrança e inadimplência
- Integração com gateway de pagamento (AbacatePay)
- Upload de comprovantes via storage provider
- Consome `contract.*` para iniciar cobranças; publica `invoice.paid`, `rental.created`, `charge.overdue`, `collection.escalated`

#### `toca-comm` — Comunicação (:8086)

**Entrypoint:** [cmd/server/main.go](../../toca-comm/cmd/server/main.go) | **Hub:** [internal/service/hub.go](../../toca-comm/internal/service/hub.go)

- **E-mail transacional:** Via Resend (templates: welcome, reset-password, invite-company)
- **Notificações in-app:** Canal de notificações internas
- **WebSocket:** Conexões em tempo real para atualizações live (novos leads, mudanças na esteira)
- Consome praticamente todos os eventos de domínio para disparar notificações
- Templates HTML versionados ([welcome.html](../../toca-comm/welcome.html), [reset-password.html](../../toca-comm/reset-password.html), [invite-company.html](../../toca-comm/invite-company.html))

#### `toca-ops` — Operações (:8087)

**Entrypoint:** [cmd/server/main.go](../../toca-ops/cmd/server/main.go) | **Models:** [internal/models/key/key.go](../../toca-ops/internal/models/key/key.go)

- **Key:** Controle de chaves físicas de imóveis (empréstimo, devolução)
- **Maintenance:** Ordens de manutenção
- **Ticket/Chamado:** Sistema de tickets para solicitações
- **Inspection/Vistoria:** Vistorias de entrada/saída/periódicas
- Publica eventos de maintenance/inspection/ticket
- Consome `deal.contract.signed` para agendar vistorias automáticas

#### `toca-calendar` — Agenda (:8088)

**Entrypoint:** [cmd/server/main.go](../../toca-calendar/cmd/server/main.go)

- **Appointment:** Agendamentos de visitas, vistorias, reuniões
- Publica `appointment.updated`, `appointment.cancelled`

#### `toca-portal` — Portal e Integrações (:8089)

**Entrypoint:** [cmd/toca-portal/main.go](../../toca-portal/cmd/toca-portal/main.go)

- Integrações com portais imobiliários externos
- Experiência do cliente (proprietário/inquilino)
- Publica eventos de portal; endpoints de estatísticas e feeds
- Depende de `toca-core` e `toca-crm` para dados

#### `toca-signature` — Assinatura Eletrônica (:8093)

**Entrypoint:** [cmd/server/main.go](../../toca-signature/cmd/server/main.go)

- Integração com **Clicksign** para assinatura eletrônica de contratos
- Webhook público para receber atualizações de status de envelopes/signatários
- Geração de PDF via **Gotenberg** (HTML → PDF) antes do envio para assinatura
- Estados: envelope criado → signatário visualizou → assinou → envelope finalizado/recusado/expirado
- Consome `signature.requested` do `toca-deal`
- Publica eventos de evolução da assinatura

#### `toca-ai` — Inteligência Artificial (:8092)

**Entrypoint:** [cmd/toca-ai/main.go](../../toca-ai/cmd/toca-ai/main.go) | **Router:** [internal/handlers/router.go](../../toca-ai/internal/handlers/router.go)

- Chat e conversas contextuais com IA (streaming SSE)
- Tool calls via integração MCP com `toca-mcp`
- Extração de documentos via `toca-ocr`
- Provider: **DeepSeek** (modelo configurável, default: `deepseek-v4-flash`)
- Endpoints: `/api/v1/ai/chat`, `/api/v1/ai/conversations`

#### `toca-mcp` — MCP Server (:8090)

**Entrypoint:** [main.go](../../toca-mcp/main.go)

- Servidor MCP (Model Context Protocol) para expor ferramentas internas à IA
- Conecta-se ao Gateway para chamar APIs internas conforme toolset habilitado
- Governança e autorização de tool calls

#### `toca-ocr` — OCR e Extração de Documentos (:5001, interno)

**Entrypoint:** [app/main.py](../../toca-ocr/app/main.py) | **Stack:** Python, FastAPI, Docling, EasyOCR

- Único serviço Python do stack
- Converte documentos (PDF/imagem) em markdown/texto com score de confiança
- Sem porta pública — acessível apenas na rede Docker interna via `toca-ai`
- Cache de modelos DL em volume `docling_models`
- Healthcheck generoso (120s start_period) devido ao download de modelos

---

## 3. Descrições de Funções e Componentes-Chave

### 3.1 Conexão com Banco de Dados (`pkg/database/postgres.go`)

```go
// PostgresDB — wrapper sobre sqlx.DB + pgxpool.Pool com dual-pool
type PostgresDB struct {
    *sqlx.DB                    // Pool tenant-scoped (com RLS)
    pool        *pgxpool.Pool   // Pool pgx nativo
    ServicePool *pgxpool.Pool   // Pool service_role (bypass RLS)
}
```

**Funções principais:**

| Função | Descrição |
|--------|-----------|
| `ConnectPostgres(ctx, cfg)` | Estabelece conexão dual-pool. Configura `BeforeAcquire` para injetar `request.jwt.claims` a cada checkout de conexão, ativando RLS por tenant. |
| `applyJWTClaimsHook(ctx, conn)` | Callback executado a cada `Acquire()`. Define `request.jwt.claims` com `tenant_id` e `account_id`. Configura `statement_timeout` derivado do deadline do request (com margem de 1.5s para o middleware de timeout retornar 504 antes do DB matar a query). |
| `QueryServiceRows/QueryServiceRow/ExecService` | Métodos que usam o pool `service_role` (bypass RLS). Usados por workers cross-tenant (outbox drainer, DLQ replay, SLA redirects). |
| `RunInTx(ctx, fn)` | Executa função dentro de transação SQL com rollback automático em panic. |
| `WithTx(ctx, tx)` / `TxFromCtx(ctx)` | Propagação de transação via contexto para repositórios. |
| `Exec/QueryRow/Query(ctx, ...)` | Métodos transaction-aware: usam `tx` do contexto se disponível, senão usam pool padrão. |

### 3.2 Event Bus e Outbox Pattern (`pkg/events/`)

```go
type EventBus interface {
    Publish(ctx context.Context, event Event) error
    PublishReliable(ctx context.Context, event Event) error  // Outbox
    Subscribe(eventName string, handler EventHandler) error
    SubscribeWithQueue(queueName string, eventName string, handler EventHandler) error
}
```

**Fluxo Outbox Transacional:**
1. Serviço inicia `RunInTx()` para operação de negócio
2. Dentro da tx, chama `bus.EnqueueOutboxInTx(ctx, tx, event)` — insere na tabela `events.outbox_events`
3. Commit da tx persiste negócio + evento atomicamente
4. Drainer background (a cada 2s) lê `PENDING`, publica no RabbitMQ
5. Sucesso → `PUBLISHED`; Falha → backoff exponencial (1s, 2s, 4s... capped 30min, máx 10 tentativas)
6. Exaustão de tentativas → `FAILED` (DLQ)

### 3.3 Autenticação e Autorização (`pkg/auth/`)

**Fluxo de Autenticação:**
1. Cliente envia `Authorization: Bearer <jwt>`
2. Middleware valida JWT contra JWKS do Supabase (`RS256` ou `ES256`)
3. Extrai claims: `account_id`, `email`, `tenant_id`, `functional_role`, `permission`
4. Propaga para `context.Context` via funções `pkg/context`
5. Conexão Postgres recebe `tenant_id` no `BeforeAcquire` → RLS filtra por tenant

**Middleware de Autorização:**
- `RequirePermission(provider, "leads:write")` — Consulta provider (tenant-scoped) para verificar se `functional_role` tem a permissão
- `RequireAnyPermission(provider, "finance:read", "finance:export")` — Uma das permissões basta
- `RequireFunctionalRole("admin", "gestor")` — Restringe por papel funcional
- `RequireInternalKey()` — Protege `/admin/*` com API key + rate limit (60 req/min/IP)
- `InternalOrMiddleware(cfg)` — Aceita JWT ou chave interna (para chamadas inter-serviço)
- Root profiles (`admin`/`owner`) bypassam checagem de permissão (auditado)

**Catálogo de Permissões (`permission_catalog.go`):**
- ~50 permissões organizadas por módulo
- Cada permissão define `DefaultRoles`: quais `functional_roles` têm acesso por padrão
- Módulos: Menus (6), Leads (7), Corretores (3), Imóveis (5), Esteira (4), Contratos (4), Modelos (3), Documentos (4), Financeiro (4), Cobranças (2), Fiscal (2), Locação (3), Chamados (2), Clientes (1), Relatórios (2), Empresa (2), Parcerias (2), Conteúdo Compartilhado (2), Configurações (5), Sistema (1)

### 3.4 HTTP Client com Resiliência (`pkg/clients/http_client.go`)

```go
type HTTPClient struct {
    BaseURL     string
    HTTPClient  *http.Client
    breaker     *gobreaker.CircuitBreaker
    headers     HeaderSetter
    maxAttempts int
}
```

- **Circuit Breaker:** Abre após 5 falhas consecutivas, fecha após 30s, permite 3 requests de teste
- **Retry:** Exponential backoff com full jitter (base 100ms, cap 5s). Máximo 3 tentativas por chamada.
- **Retry-After:** Respeita header `Retry-After` do upstream (segundos ou HTTP-date)
- **Retryable statuses:** 5xx, 408 (Request Timeout), 429 (Too Many Requests). 4xx não são retentados.
- **Tracing:** Propaga contexto OTel via `propagation.HeaderCarrier`

### 3.5 Storage Abstraction (`pkg/storage/storage.go`)

Interface unificada com implementações para:
- **Supabase Storage:** URLs assinadas, buckets públicos/privados
- **S3/MinIO:** Para ambiente local/dev
- **Local:** Para testes

Operações: `Upload`, `Delete`, `GetURL`, `GetPresignedURL`, `GetPresignedPutURL`, `IsPrivate`.

### 3.6 Frontend — Estrutura de Rotas (`toka/src/app/routes.tsx`)

O frontend utiliza **React Router v7** com lazy loading e code splitting:

```
/ (AdminRoot)
├── /login                    → LoginPage (lazy)
├── /forgot-password          → ForgotPasswordPage (lazy)
├── /reset-password           → ResetPasswordPage (lazy)
├── /invite                   → AcceptInvitePage (lazy)
├── /company-selection        → CompanySelectionPage (lazy)
├── /onboarding               → OnboardingPage (lazy)
├── /privacy                  → PrivacyPage (lazy)
├── /portal/*                 → Portal routes (portalRouteRegistry)
└── (ProtectedRoute)
    ├── /inteligencia         → InteligenciaPage (lazy)
    └── (AdminLayout)
        ├── /                 → Dashboard
        ├── /leads            → Leads
        ├── /properties       → Properties
        ├── /deals            → Esteira (pipeline)
        ├── /contracts        → Contracts
        ├── /finance          → Finance
        ├── /rentals          → Rentals
        ├── /messages         → Messages
        ├── /calendar         → Calendar
        ├── /chamados         → Chamados (tickets)
        ├── /reports          → Reports
        ├── /documents        → Documents
        ├── /partners         → Partners
        ├── /payouts          → Payouts
        ├── /settings         → Settings
        └── /audit            → AuditTrail
```

### 3.7 Frontend — Camada de API (`toka/src/shared/services/api.ts`)

**HTTP Client (Axios):**
- Base URL: `VITE_API_URL` (default: `http://localhost:8080/api/v1`)
- `withCredentials: true` para cookies HttpOnly (refresh token)
- Token JWT em memória (`cachedAccessToken`) + header `Authorization: Bearer`
- `X-Tenant-Id` do `localStorage("current_company_id")`
- Auto-refresh em 401 com `POST /auth/refresh` (cookie HttpOnly)
- `SESSION_HINT_KEY` no localStorage para evitar refresh desnecessário em tabs novas
- WebSocket URL derivada do API URL (`ws://` + `/api/v1/ws`)
- `toGatewayUrl()` reescreve URLs internas de storage para o origin do gateway
- `publishApiMutation()` para sincronização entre tabs

### 3.8 Frontend — Design System e Componentes (`toka/src/shared/ui/`)

Sistema de componentes baseado em **Radix UI** (headless) + **Tailwind CSS v4**:
- 40+ componentes: `button`, `card`, `dialog`, `drawer`, `dropdown-menu`, `form`, `input`, `select`, `table`, `tabs`, `sidebar`, `calendar`, `chart`, `command`, `sheet`, `popover`, `tooltip`, `skeleton`, `badge`, `avatar`, `accordion`, `collapsible`, `carousel`, `pagination`, `progress`, `separator`, `slider`, `switch`, `toggle`, `breadcrumb`, `menubar`, `scroll-area`, `resizable`, `hover-card`, `input-otp`, `radio-group`, `checkbox`, `label`, `textarea`, `phone-input`, `cep-input`, `money-input`, `spinner`, `sonner` (toast), `surface`

**Tema:** Suporte a dark mode via CSS custom properties + Tailwind.

---

## 4. Dependências e Relacionamentos

### 4.1 Grafo de Dependências entre Serviços

```
gateway ──► toca-auth, toca-core, toca-financial, toca-crm, toca-deal,
            toca-comm, toca-ops, toca-calendar, toca-portal, toca-signature,
            toca-ai

toca-deal ──► toca-core, toca-financial, toca-calendar, toca-ops, toca-comm,
              toca-signature (HTTP direto)
toca-crm  ──► toca-auth (HTTP direto)
toca-financial ──► toca-core, toca-deal (HTTP direto)
toca-portal ──► toca-core, toca-crm (HTTP direto)
toca-signature ──► toca-deal, toca-core (HTTP direto)
toca-ai ──► toca-mcp, toca-ocr, gateway (HTTP direto)
toca-mcp ──► gateway (HTTP direto)
```

### 4.2 Fluxo de Eventos Principal (Cenário: Lead → Contrato Assinado)

```
[Portal/Form] ──► toca-crm (lead.created)
                      │
                      ├──► toca-comm (notificação novo lead)
                      │
                      ▼
                  [Corretor qualifica lead]
                      │
                      ▼
                  toca-deal (deal.created)
                      │
                      ├──► toca-comm (notificação)
                      ├──► toca-calendar (agendar visita)
                      │
                      ▼
                  [Proposta aceita]
                      │
                      ▼
                  toca-deal (contract.created)
                      │
                      ├──► toca-signature (signature.requested)
                      │       │
                      │       └──► Clicksign (envia envelope)
                      │              │
                      │              └──► Webhook → toca-signature
                      │                     │
                      │                     └──► toca-deal (signature.signed)
                      │
                      ├──► toca-comm (contrato disponível)
                      │
                      ▼
                  toca-deal (deal.status_changed → "won")
                      │
                      ├──► toca-financial (rental.created)
                      │       │
                      │       └──► Gera cobranças recorrentes
                      │
                      ├──► toca-core (atualiza status imóvel)
                      │
                      └──► toca-ops (agenda vistoria)
```

### 4.3 Dependências de Tecnologia

**Backend (Go modules):**
```
pkg/               → biblioteca compartilhada (sem dependências de serviços)
toca-auth/         → pkg
toca-core/         → pkg
toca-crm/          → pkg
toca-deal/         → pkg
toca-financial/    → pkg
toca-comm/         → pkg
toca-ops/          → pkg
toca-calendar/     → pkg
toca-portal/       → pkg
toca-signature/    → pkg
toca-ai/           → pkg
toca-mcp/          → pkg
gateway/           → pkg
```

**Frontend (pnpm workspace):**
```
toka/
├── React 18, React Router v7
├── Tailwind CSS v4
├── Radix UI (headless components)
├── MUI (Material UI) v9 (ícones e componentes específicos)
├── Supabase JS SDK
├── Axios
├── docxtemplater, pizzip, jspdf (documentos)
├── Vitest (testes unitários)
└── Playwright (E2E)
```

### 4.4 Dependências de Infraestrutura

Cada serviço declara dependências de healthcheck no `docker-compose.yml`:
- `toca-auth`: redis (healthy)
- `toca-core`: rabbitmq (healthy), minio (started), toca-signature (healthy)
- `toca-deal`: rabbitmq (healthy), minio (started)
- `toca-signature`: rabbitmq (healthy), gotenberg (healthy)
- `toca-financial`, `toca-crm`, `toca-comm`, `toca-ops`, `toca-calendar`: rabbitmq (healthy)
- `toca-portal`: rabbitmq (healthy), toca-core (healthy), toca-crm (healthy)
- `toca-mcp`: gateway (healthy)
- `toca-ai`: toca-mcp (healthy), gateway (healthy). toca-ocr é intencionalmente NÃO dependency (carregamento lazy, falha graceful com retry via DLQ)
- `gateway`: todos os serviços (healthy)
- `toka-frontend`: gateway (healthy)

---

## 5. Estrutura de Diretórios

```
toca/
├── gateway/               # API Gateway (Go)
│   ├── cmd/gateway/       # Entrypoint
│   ├── internal/
│   │   ├── config/        # Configuração (URLs dos serviços, CORS)
│   │   ├── handlers/      # Rotas por domínio (auth, core, crm, etc.)
│   │   └── middleware/    # CORS middleware
│   └── Dockerfile
├── pkg/                   # Biblioteca compartilhada (Go)
│   ├── audit/             # Trilha de auditoria
│   ├── auth/              # JWT, RBAC, middleware, permission catalog
│   ├── captacao/          # Sincronização de captação
│   ├── clients/           # HTTP clients tipados + circuit breaker
│   ├── cmd/               # CLI utilities
│   ├── config/            # Config de database
│   ├── context/           # Context propagation helpers
│   ├── database/          # Postgres wrapper (pgxpool + sqlx + RLS)
│   ├── domain/            # Value objects (Email, Money, Phone, TenantID)
│   ├── events/            # EventBus, outbox, RabbitMQ, DLQ, dedup
│   ├── exports/           # Job queue de exports/relatórios
│   ├── gdpr/              # Anonimização LGPD
│   ├── health/            # Health check endpoints
│   ├── logger/            # Logger estruturado
│   ├── metrics/           # Métricas Prometheus
│   ├── middleware/         # CORS, recovery, request ID, timeout, security
│   ├── pagination/        # Cursor pagination
│   ├── pdf/               # Renderização PDF
│   ├── pii/               # Detecção/mascaramento PII
│   ├── response/          # HTTP response formatadores
│   ├── storage/           # Storage abstraction (Supabase, S3, local)
│   ├── tracing/           # OpenTelemetry setup
│   └── validation/        # CPF/CNPJ, nome, telefone, e-mail
├── toca-auth/             # Serviço de autenticação
├── toca-core/             # Serviço core imobiliário
├── toca-crm/              # Serviço de CRM
├── toca-deal/             # Serviço de deals/contratos (orchestrator)
├── toca-financial/        # Serviço financeiro
├── toca-comm/             # Serviço de comunicação
├── toca-ops/              # Serviço de operações
├── toca-calendar/         # Serviço de agenda
├── toca-portal/           # Serviço de portal
├── toca-signature/        # Serviço de assinatura eletrônica
├── toca-ai/               # Serviço de IA
├── toca-mcp/              # MCP server
├── toca-ocr/              # OCR (Python/FastAPI)
├── toka/                  # Frontend React SPA
│   ├── src/
│   │   ├── app/           # Core da aplicação
│   │   │   ├── components/# Componentes de layout, UI wrappers
│   │   │   ├── config/    # Flags, LGPD
│   │   │   ├── hooks/     # useContracts, useDealQuery, etc.
│   │   │   ├── lib/       # i18n, ws, formatação
│   │   │   ├── pages/     # Páginas (lazy loaded)
│   │   │   ├── queries/   # React Query hooks
│   │   │   ├── services/  # API client, imgproxy
│   │   │   ├── tokens/    # Design tokens
│   │   │   ├── types/     # Tipos TypeScript
│   │   │   └── utils/     # Formatação, máscaras
│   │   ├── apps/          # Sub-aplicações (admin, portal)
│   │   ├── features/      # Features isoladas (esteira)
│   │   ├── lib/           # Supabase client, React Query, runtime env
│   │   ├── shared/        # Código compartilhado (refatoração em andamento)
│   │   └── styles/        # CSS global, dark mode, tema, Tailwind
│   ├── e2e/               # Testes Playwright (15 specs)
│   └── files/             # Assets estáticos (favicon, logo)
├── supabase/              # Migrations SQL, seed, config
├── scripts/               # Scripts de infra, deploy, dev, smoke tests
├── docs/                  # Documentação
│   ├── architecture/      # ADRs, auth, microservices, storage
│   ├── deployment/        # Guia Hostinger
│   ├── development/       # Run local, testing
│   ├── domain/            # Documentação de domínio
│   ├── features/          # Specs por feature
│   ├── observability/     # Configs Prometheus, Loki, Grafana
│   ├── operations/        # Runbooks, DR, on-call, SLOs
│   ├── product/           # Features de produto
│   ├── signature/         # Documentação Clicksign
│   └── supabase/          # Migrations, status, storage buckets
├── docker-compose.yml     # Stack principal
├── docker-compose.beta.yml
├── docker-compose.prod.yml
├── docker-compose.test.yml
├── docker-compose.local-db.yml
├── Makefile               # Orquestração (build, up, down, test, deploy)
├── .env.example           # Template de variáveis de ambiente
└── .golangci.yml          # Config de lint Go
```

---

## 6. Configuração e Variáveis de Ambiente

### 6.1 Variáveis Críticas (todas em `.env`)

| Variável | Descrição | Obrigatória |
|----------|-----------|:---:|
| `SUPABASE_URL` | URL da API Supabase | Sim |
| `SUPABASE_ANON_KEY` | Chave anônima do Supabase | Sim |
| `SUPABASE_SERVICE_ROLE_KEY` | Chave service_role (bypass RLS) | Sim |
| `SUPABASE_JWKS_URL` | URL do JWKS para validação JWT | Sim |
| `DATABASE_URI` | Conexão Postgres (app, tenant-scoped) | Sim |
| `DATABASE_URI_SERVICE` | Conexão Postgres (service_role) | Sim |
| `INTERNAL_API_KEY` | Chave para comunicação inter-serviço | Sim |
| `RABBITMQ_URI` | Conexão RabbitMQ (amqp://) | Sim |
| `RABBITMQ_DEFAULT_USER` | Usuário RabbitMQ | Sim |
| `RABBITMQ_DEFAULT_PASS` | Senha RabbitMQ | Sim |
| `FRONTEND_URL` | URL do frontend (CORS, links em e-mails) | Não |
| `STORAGE_PROVIDER` | `supabase`, `s3`, ou `local` | Não |
| `S3_ENDPOINT` / `S3_ACCESS_KEY` / `S3_SECRET_KEY` / `S3_REGION` | Config S3/MinIO | Não |
| `EMAIL_API_KEY` | API key do Resend (envio de e-mails) | Não |
| `DEEPSEEK_API_KEY` | API key DeepSeek (IA) | Sim (toca-ai) |
| `CLICKSIGN_ACCESS_TOKEN` | Token Clicksign (assinatura) | Não |
| `PAYMENT_GATEWAY_API_KEY` | Gateway de pagamento (AbacatePay) | Não |

### 6.2 Pools de Conexão

- `DATABASE_MAX_POOL_SIZE`: Default 1 (local) / 5-15 (prod). Baixo para evitar saturação do pooler Supabase.
- `DATABASE_MIN_POOL_SIZE`: Default 0.
- `pgxpool` + `sqlx` compartilham o mesmo pool para garantir que o `BeforeAcquire` (RLS) seja aplicado em todas as queries.
- `DATABASE_URI_SERVICE` deve ser diferente de `DATABASE_URI` em produção para permitir bypass real de RLS.

---

## 7. Como Executar o Projeto

### Pré-requisitos

| Ferramenta | Versão |
|-----------|--------|
| Docker + Docker Compose | Latest |
| Go | 1.25+ |
| Node.js | 24.18.0 |
| pnpm | 10.15.0 |
| Supabase CLI | 2.107.0+ |
| Make | Qualquer versão |

### Passo 1: Configuração

```bash
git clone <repo-url>
cd toca
cp .env.example .env
# Editar .env com os valores reais (Supabase, DeepSeek, etc.)
```

### Passo 2: Iniciar Stack Completa

```bash
# Validar pré-requisitos
make doctor ENV=local

# Build e up de todos os serviços
make up ENV=local
```

O comando `make up ENV=local`:
1. Inicia Supabase local (`supabase start`)
2. Builda imagens Docker de todos os 14+ serviços Go
3. Sobe infraestrutura (Redis, RabbitMQ, MinIO, Jaeger, Prometheus, Loki, Grafana)
4. Sobe todos os microsserviços com healthchecks
5. Sobe o API Gateway (porta 8080)

### Passo 3: Frontend (Desenvolvimento)

```bash
make frontend-install
cd toka && pnpm dev
# Acessar http://localhost:5173
```

Alternativa Dockerizada:
```bash
make run-frontend
# Acessar http://localhost:3000
```

### Passo 4: Seed de Dados

```bash
make dev-mock
```

### Parar e Limpar

```bash
# Parar mantendo volumes
make down ENV=local

# Parar e remover volumes (reset total)
make reset ENV=local CONFIRM=reset
```

### Principais Targets do Makefile

| Comando | Descrição |
|---------|-----------|
| `make up ENV=local` | Build + up completo |
| `make down ENV=local` | Stop containers |
| `make logs SERVICE=toca-deal FOLLOW=0` | Logs de um serviço |
| `make restart SERVICE=gateway` | Restart de um serviço |
| `make doctor ENV=local` | Validar pré-requisitos |
| `make check` | shell + compose + RLS checks |
| `make test` | Testes Go backend + frontend unitários |
| `make test-e2e` | Playwright E2E (CI) |
| `make test-go MODULE=pkg` | Testes de um módulo Go |
| `make lint-backend` | golangci-lint em todos os módulos |
| `make frontend-check` | Lint + test + build frontend |
| `make ci` | Checks completos + coverage gate |
| `make swagger-all` | Gerar docs Swagger em todos os serviços |
| `make build-beta` / `make deploy-beta` | Deploy ambiente beta (Hostinger) |
| `make build-prod` / `make deploy-prod` | Deploy produção (Hostinger) |

### URLs de Acesso (Desenvolvimento Local)

| Serviço | URL |
|---------|-----|
| **Frontend (HMR)** | http://localhost:5173 |
| **Frontend (Docker)** | http://localhost:3000 |
| **API Gateway** | http://localhost:8080 |
| **RabbitMQ Management** | http://localhost:15672 |
| **MinIO Console** | http://localhost:9001 |
| **Jaeger UI** | http://localhost:16686 |
| **Grafana** | http://localhost:3001 |
| **Prometheus** | http://localhost:9090 |

### Swagger por Serviço

Cada microsserviço expõe seu próprio Swagger na porta interna:

- Auth: http://localhost:8081/api/v1/swagger/index.html
- Core: http://localhost:8082/api/v1/swagger/index.html
- Financial: http://localhost:8083/api/v1/swagger/index.html
- CRM: http://localhost:8084/api/v1/swagger/index.html
- Deal: http://localhost:8085/api/v1/swagger/index.html
- Comm: http://localhost:8086/api/v1/swagger/index.html
- (Demais serviços seguem o mesmo padrão)

---

## 8. Padrões e Convenções

### 8.1 Multi-Tenancy

- Isolamento via `tenant_id` em todas as tabelas
- RLS (Row Level Security) no Postgres: políticas que filtram por `auth.jwt() -> 'app_metadata' ->> 'tenant_id'`
- `tenant_id` propagado via contexto (`pkg/context`) → JWT claims → `BeforeAcquire` hook no pgxpool
- Pool `service_role` separado para operações cross-tenant (outbox, DLQ)

### 8.2 Eventos

- **Nomenclatura:** `{aggregate}.{event}` (ex: `lead.created`, `deal.status_changed`)
- **Outbox Transactional:** Atomicidade negócio + evento via `EnqueueOutboxInTx()`
- **Deduplicação:** Por consumidor, usando event ID
- **DLQ:** Eventos que exaurem tentativas (10) vão para `events.dlq_events`; replay via `/admin/dlq/replay`
- **Métricas:** `outbox_pending`, `outbox_failed`, `dlq_pending` expostas no Prometheus

### 8.3 Health Checks

- Todos os serviços expõem `/health` ou `/ready`
- Docker healthchecks usam `wget --spider` nos endpoints
- Dependências entre containers usam `depends_on: condition: service_healthy`

### 8.4 Logging e Observabilidade

- **Logs:** Logger estruturado em `pkg/logger` (JSON, contexto-aware)
- **Métricas:** Prometheus via `pkg/metrics` (técnicas + negócio)
- **Tracing:** OpenTelemetry (OTLP gRPC para Jaeger), propagação entre serviços
- **Logs centralizados:** Promtail → Loki → Grafana

---

## 9. Testes

### Estrutura de Testes

| Tipo | Ferramenta | Localização |
|------|-----------|-------------|
| Unitários (Go) | `go test` | `*_test.go` em cada módulo |
| Unitários (Frontend) | Vitest | `toka/src/**/*.test.ts` |
| E2E (Frontend) | Playwright | `toka/e2e/*.spec.ts` |
| Stack Smoke | Bash | `scripts/test-stack.sh` |
| Deployment Pipeline | Bash | `scripts/deployment/*_test.sh` |
| Migration Gate | Bash | `scripts/deployment/migration-gate_test.sh` |

### Specs Playwright (15 specs)

`login.spec.ts`, `signup-step1-4.spec.ts`, `home.spec.ts`, `leads.spec.ts`, `new-lead.spec.ts`, `deal-pipeline.spec.ts`, `roulette-pipeline.spec.ts`, `auth.spec.ts`, `forgot-password.spec.ts`, `onboarding.spec.ts`, `health.spec.ts`, `runtime-smoke.spec.ts`

### Coverage Gate

```bash
make test-coverage        # Gera coverage-summary.txt
make test-coverage-gate   # Compara com baselines em scripts/coverage-baselines.tsv
```

---

## 10. CI/CD e Deploy

### Pipeline CI (`.github/workflows/ci.yml`)

1. `make check` — shell + compose + RLS
2. `make lint-backend` — golangci-lint em todos os módulos Go
3. `make frontend-check` — lint + testes + build frontend
4. `make test-coverage-gate` — coverage mínimo por módulo
5. `make test-deployment` — scripts de deploy

### Deploy Produção (Hostinger VPS)

```bash
make deploy-prod IMAGE_TAG=<sha>
```

Fluxo:
1. Sincroniza snapshot Git write-once para VPS
2. Constrói imagens na VPS
3. Gate de migrations (validação `migration-gate_test.sh`)
4. Readiness check de todos os serviços
5. Smoke público
6. Em caso de falha: rollback da release pendente

---

## 11. Como Contribuir

1. Identificar o serviço responsável pelo domínio
2. Criar entidade de domínio + repositório
3. Expor endpoints via Handler/Router
4. Gerar Swagger (`swag init`)
5. Atualizar `docker-compose.yml` se houver novas dependências
6. Atualizar rotas no Gateway (`gateway/internal/handlers/`)
7. Adicionar permissões no catálogo (`pkg/auth/permission_catalog.go`) se aplicável
8. Seguir convenções de multi-tenancy (RLS, tenant_id em todas as tabelas)
9. Eventos devem usar outbox transacional para atomicidade

---

## 12. Glossário

| Termo | Significado |
|-------|-------------|
| **Esteira** | Pipeline de negócios (deals): proposta → negociação → contrato → fechamento |
| **Captação** | Processo de registrar novo imóvel no portfólio com proprietário e corretores |
| **Roleta** | Sistema de distribuição automática de leads entre corretores |
| **Tenant** | Empresa/cliente isolado no sistema multi-tenant |
| **RLS** | Row Level Security — política de segurança no Postgres que filtra linhas por tenant |
| **Outbox** | Padrão transactional outbox: eventos persistidos na mesma transação que os dados |
| **DLQ** | Dead Letter Queue — fila de eventos que falharam após todas as tentativas |
| **Saga** | Padrão de orquestração de transações distribuídas (toca-deal) |
| **Gotenberg** | Serviço de conversão HTML → PDF usado para gerar contratos |
| **Clicksign** | Provedor de assinatura eletrônica integrado |
| **Resend** | Provedor de e-mail transacional |
| **DeepSeek** | Provider LLM para o serviço de IA |
| **Docling** | Biblioteca Python para extração de documentos (OCR) |
| **imgproxy** | Serviço de redimensionamento e otimização de imagens on-the-fly |
