# Load tests — k6 scripts

> Status: cenários iniciais para a Onda 7 do hardening enterprise.

Cada arquivo `.js` aqui é executável com [k6](https://k6.io/) standalone:

```bash
k6 run scripts/load/lead-intake.js \
  --env BASE_URL=https://staging.suitee.com.br \
  --env TOKEN=$(cat /tmp/staging.token)
```

## Cenários

- `lead-intake.js` — POST `/api/v1/leads` a 1000 req/min sustentado por 5min, depois ramp-up a 3000/min. Mede:
  - `http_req_duration` p99 (objetivo: < 500ms)
  - taxa de 5xx (objetivo: < 0.1%)
  - `rate_limit_rejected_total` no `/metrics` do gateway

- `webhook-signature.js` — POST `/api/v1/signature/webhook` com payloads sintéticos da Clicksign. 500 req/min. Mede o lag `webhook_signature_event_age_seconds`.

- `deal-listing.js` — GET `/api/v1/deals?limit=50` representando o uso real da esteira. 5000 req/min, 50 VUs concorrentes.

## CI gate

`.github/workflows/load.yml` (a criar) roda os 3 cenários em ambiente isolado (`docker-compose.test.yml`) e compara o p99 contra um baseline armazenado em `scripts/load/baseline.json`. Regressão > 20% reprova o PR.

## Como atualizar o baseline

Após uma melhoria intencional de performance:
```bash
k6 run --summary-export=summary.json scripts/load/deal-listing.js
# Inspecionar e copiar p99 + median para o baseline
```

Manter o histórico em git para que rollbacks de performance sejam visíveis em `git log`.
