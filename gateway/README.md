# gateway

> API Gateway central da plataforma Suitee — ponto único de entrada HTTP que roteia requisições para os microserviços internos.

## Responsabilidade

O gateway é a borda pública do ecossistema Toca/Suitee. Ele recebe todas as requisições externas (frontend, aplicativos mobile, bots de portais) e as encaminha por proxy para os serviços internos corretos via reverse proxy HTTP.

Além do roteamento, o gateway aplica políticas de segurança transversais: CORS (allowlist configurável com suporte a subdomínios de portais multi-tenant), rate limiting por IP, headers de segurança, bloqueio de rotas `/internal/*` na borda pública, timeout de 60 segundos por requisição (exceções: `/ai/chat` e `/ws`), e controle de acesso a assinaturas (`RequireActiveSubscription`).

As métricas Prometheus são servidas em uma porta interna separada (padrão `9091`), não exposta na borda pública, seguindo boas práticas de segurança.

## Endpoints principais

| Método | Rota | Descrição |
|--------|------|-----------|
| `ANY` | `/health` | Health check (sem autenticação) |
| `ANY` | `/health/deep` | Health check profundo (Redis) |
| `*` | `/api/v1/auth/*` | Proxy → toca-auth |
| `*` | `/api/v1/financial/*` | Proxy → toca-financial |
| `*` | `/api/v1/leads/*`, `/brokers/*`, `/customers/*` | Proxy → toca-crm |
| `*` | `/api/v1/deals/*`, `/contracts/*`, `/documents/*` | Proxy → toca-deal |
| `*` | `/api/v1/channels/*`, `/notifications/*`, `/ws` | Proxy → toca-comm |
| `*` | `/api/v1/portals/*`, `/integrations/*` | Proxy → toca-portal |
| `*` | `/api/v1/signature/*` | Proxy → toca-signature |
| `*` | `/api/v1/ai/*` | Proxy → toca-ai |
| `GET` | `/metrics` | Métricas Prometheus (porta interna `9091`) |

> As rotas `/internal/*` são **bloqueadas na borda** — só acessíveis pela rede interna do compose.

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `PORT` | Não | Porta pública do gateway (default `8080`) |
| `FRONTEND_URL` | Não | URL do frontend para redirect interno (default `http://localhost:5173`) |
| `CORS_ALLOWED_ORIGINS` / `ALLOWED_ORIGINS` | Não | Origins permitidas no CORS |
| `PUBLIC_SITE_CORS_ORIGIN` | Não | Padrão de origem da zona pública multi-tenant (ex.: `https://*.imoveis.suitee.com.br`) |
| `AUTH_SERVICE_URL` | Não | URL do toca-auth (default `http://toca-auth:8081`) |
| `CORE_SERVICE_URL` | Não | URL do toca-core (default `http://toca-core:8082`) |
| `FINANCIAL_SERVICE_URL` | Não | URL do toca-financial (default `http://toca-financial:8083`) |
| `CRM_SERVICE_URL` | Não | URL do toca-crm (default `http://toca-crm:8084`) |
| `DEAL_SERVICE_URL` | Não | URL do toca-deal (default `http://toca-deal:8085`) |
| `COMM_SERVICE_URL` | Não | URL do toca-comm (default `http://toca-comm:8086`) |
| `OPS_SERVICE_URL` | Não | URL do toca-ops (default `http://toca-ops:8087`) |
| `CALENDAR_SERVICE_URL` | Não | URL do toca-calendar (default `http://toca-calendar:8088`) |
| `PORTAL_SERVICE_URL` | Não | URL do toca-portal (default `http://toca-portal:8089`) |
| `AI_SERVICE_URL` | Não | URL do toca-ai (default `http://toca-ai:8092`) |
| `SIGNATURE_SERVICE_URL` | Não | URL do toca-signature (default `http://toca-signature:8093`) |
| `SITES_SERVICE_URL` | Não | URL do toca-sites (default `http://toca-sites:8094`) |
| `REDIS_URI` | Não | URI do Redis para cache e rate limiting (default `redis://redis:6379`) |
| `APP_ENV` | Não | Ambiente (`development`, `production`) |
| `APP_MODE` | Não | Modo Gin (`debug`, `release`) |
| `PLATFORM_ACCESS_CONTROL_ENABLED` | Não | Ativa gate de assinatura ativa (`true`/`false`) |
| `GATEWAY_METRICS_PORT` | Não | Porta do listener interno de métricas (default `9091`; `0` desliga) |

## Como rodar localmente

```bash
cp env.example .env
make run
```

## Testes

```bash
make test
```

## Dependências externas

- **Redis** — cache de requisições e rate limiting por IP
- Todos os microserviços internos (toca-auth, toca-core, toca-financial, toca-crm, toca-deal, toca-comm, toca-ops, toca-calendar, toca-portal, toca-ai, toca-signature, toca-sites)

## Documentação relacionada

- [`docs/`](../docs/) — documentação geral da plataforma
