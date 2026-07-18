# SLOs / SLIs — Suitee Platform

> Status: instrumentado e avaliado pelo Prometheus; regras versionadas em [`docs/observability/prometheus/alerts.yml`](../observability/prometheus/alerts.yml).
> Janela de avaliação: 28 dias rolantes salvo indicação em contrário.
> Fonte das métricas: `/metrics` em cada serviço (Prometheus).

Service Level Objectives são contratos com o produto, não com a infra. Cada SLO abaixo é um compromisso público — incidentes que o quebrem viram postmortem (template em `postmortem-template.md`).

## 1. Disponibilidade por serviço

| Serviço crítico | SLO | SLI (Prometheus) |
|---|---|---|
| `toca-auth` | 99.9% | `sum(rate(http_requests_total{service="toca-auth",status=~"5.."}[5m])) / sum(rate(http_requests_total{service="toca-auth"}[5m])) < 0.001` |
| `toca-deal` | 99.9% | idem com `service="toca-deal"` |
| `toca-signature` | 99.5% | idem (dependência externa Clicksign reduz o teto) |
| `toca-financial` | 99.9% | idem |
| Gateway | 99.95% | idem com `service="gateway"` |
| Outros (core/crm/comm/ops/calendar/portal/ai) | 99.5% | idem |

Burn rate de erro mensal:
- 99.9% → 43.2min/mês de error budget
- 99.5% → 3.6h/mês
- 99.95% → 21.6min/mês

Alertas multi-burn-rate avaliados pelo Prometheus:
- **Fast**: 1h e 5min consumindo > 14.4× budget → page imediato
- **Slow**: 24h consumindo > 1× budget → ticket P2

## 2. Latência

| Endpoint group | Objetivo | SLI |
|---|---|---|
| Síncrono leve (`GET /api/v1/...`) | p99 < 500ms | `histogram_quantile(0.99, sum(rate(http_request_duration_seconds_bucket{method="GET"}[5m])) by (le))` |
| Síncrono pesado (gera PDF) | p99 < 2s | mesma fórmula filtrada por `path=~".*sign|.*pdf"` |
| Auth (`/api/v1/auth/login`) | p99 < 800ms | filtrar por path `auth/login` |
| AI (`/api/v1/ai/...`) | p99 < 8s | filtrar por path `ai/` |

## 3. Erro

| Métrica | Objetivo |
|---|---|
| 5xx rate global | < 0.1% |
| 4xx rate (exceto 401/403) | < 1% — alto indica bug client, não SLO |
| Outbox PENDING > 100 por > 5min | alerta P1 |
| Outbox FAILED > 0 | alerta P0 (eventos perdidos para sempre se ignorados) |
| DLQ > 10 por > 5min | alerta P1 |

## 4. Consistência de eventos

| SLI | Objetivo |
|---|---|
| Lag publish→consume p99 (`event_handler_duration_seconds` + tempo entre publish e ack) | < 10s |
| `webhook_signature_event_age_seconds` p99 | < 30s |
| `signer_projection_drift_total` rate | < 1/h por tenant em regime estável |

## 5. Business KPIs (monitorados mas sem SLO formal)

Métricas em [pkg/metrics/business.go](../../pkg/metrics/business.go):
- `mrr_cents{tenant_id}` — MRR per tenant
- `active_deals_by_stage{stage,tenant_id}` — funil de cada cliente
- `deal_conversions_total{from_stage,to_stage}` — transições
- `time_to_contract_seconds`, `time_to_conversion_seconds` — speed do time
- `rentals_created_total`, `invoice_paid_total{type}` — saída financeira

Dashboards Grafana correspondentes: `business-overview` e `funnel-by-tenant`.

## Como ler / propor mudanças

- Cada SLO acima é discutido em retro mensal.
- Subir um número (de 99.5% → 99.9%, por exemplo) exige aval do time owner do serviço — apertar SLO sem capacity correspondente compra dívida operacional.
- Baixar um número exige aval de produto — afrouxar SLO afeta o contrato com clientes enterprise.
- Sempre que SLO mudar, atualizar:
  1. Esta tabela
  2. Alertas Grafana correspondentes
  3. SLA com clientes (se publicado)

## Cobertura operacional versionada

| SLI/risco | Regra |
|---|---|
| Scrape/disponibilidade | `SuiteeServiceUnavailable`, `SuiteeAIChainServiceDown` |
| Error budget 99,9% | `SuiteeHTTPErrorBudgetFastBurn`, `SuiteeHTTPErrorBudgetSlowBurn` |
| Latência HTTP/IA | `SuiteeHTTPP99LatencyHigh`, `SuiteeAIHTTPP99LatencyHigh` |
| Outbox/DLQ | `SuiteeOutboxBacklog`, `SuiteeOutboxPermanentFailure`, `SuiteeDLQBacklog` |
| Event handlers | `SuiteeEventHandlerP99LatencyHigh` |
| Drift de signatários/webhook | `SuiteeSignerProjectionDrift`, `SuiteeSignatureWebhookLag` |
| OCR | `SuiteeOCRModelsNotReady` |
| Provedores | `SuiteeProviderCircuitOpen`, `SuiteeSignedPDFFailures` |

O Compose monta as regras no Prometheus e o CI executa `promtool check config`, portanto nomes de métricas e sintaxe PromQL são revisados junto com o código. A notificação externa (paging/chat/e-mail) continua sendo uma configuração do ambiente; as regras e severidades já são independentes do canal escolhido.
