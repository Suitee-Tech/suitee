# Gateways de Pagamento Multi-Tenant (v3.0)

Cada imobiliária configura suas próprias credenciais de gateway em **Configurações Financeiras → Gateway de Pagamento** (`/configuracoes/financeiro?tab=payment-gateway`). Segredos (`api_key`, `webhook_secret`, `webhook_key`) são criptografados com **AES-256-GCM versionado (`v2:<key_version>:<nonce>:<ct>`) e AAD obrigatório** (`tenant_id|gateway_config_id|provider|environment|field_name`) e nunca são expostos em respostas `GET`, logs, eventos ou `GRANT SELECT` para `authenticated`/`toca_app`.

> [!IMPORTANT]
> A assinatura SaaS da plataforma (`platform_subscriptions`) é **totalmente independente** e usa exclusivamente `ABACATEPAY_API_KEY` / `ABACATEPAY_WEBHOOK_SECRET` (API v2). Não há fallback para `PAYMENT_GATEWAY_*`.

---

## 1. Provedores suportados (7 adaptadores)

| Provider | Base URL (Prod / Sandbox) | Ping | Autenticação do Webhook | Cancelamento remoto | Observações |
|---|---|---|---|---|---|
| `asaas` | `https://api.asaas.com/v3` / `https://api-sandbox.asaas.com/v3` | `GET /myAccount/status` | Header `asaas-access-token` (`hmac.Equal`) | `DELETE /payments/:id` | Resolve/cria `cus_...` por CPF/CNPJ; calcula tarifa via `value - netValue` |
| `abacatepay` | `https://api.abacatepay.com/v1` | `GET /customer/list` | `X-Webhook-Secret` obrigatório + `X-Webhook-Signature` HMAC-SHA256 **Base64** (chave pública fixa `ABACATEPAY_WEBHOOK_PUBLIC_KEY`) | Não suportado na v1 (`SupportsCancel=false`) | Rejeita `devMode=true` em `production`; envelope v1 (`id: log_...`, `event: billing.paid`) |
| `stripe` | `https://api.stripe.com/v1` | `GET /balance` | `Stripe-Signature` (`t=<ts>,v1=<hex>`, skew ±5 min, suporta rotação) | `POST /checkout/sessions/:id/expire` | `checkout.session.completed` só confirma com `payment_status == "paid"`; duplica `metadata` no `PaymentIntent` |
| `pagarme` | `https://api.pagar.me/core/v5` | `GET /orders?size=1` | Core v5 Basic Auth (`sk:`); fallback legado `X-Hub-Signature` (`sha1=`/`sha256=`) apenas sem `Authorization` | `DELETE /charges/:id` | Separa `PSPOrderID` (`or_...`) e `PSPChargeID` (`ch_...`); `individual`/`company` + `CPF`/`CNPJ` |
| `mercadopago` | `https://api.mercadopago.com` | `GET /users/me` | Manifesto `x-signature` + `x-request-id` (skew ±5 min, bloqueia IPN sem assinatura) | Expira `preference` via `PUT /checkout/preferences/:id` (antes de `PUT /v1/payments/:id`) | `WebhookEnricher` busca `GET /v1/payments/:id`; soma `fee_details` somente `fee_payer == "collector"` |
| `generic` | URL customizada (HTTPS + SSRF guard) | Sem ping | Header configurável (`hex`/`base64`, **SHA-256 apenas**; `sha1` recusado) | Não suportado | Gerenciamento de link externo + entrega de webhook customizado |
| `sandbox` | Interno (`<PUBLIC_FRONTEND_URL>/pagamentos/sandbox/:chargeId#token=...`) | Sempre OK | HMAC-SHA256 real em `X-Gateway-Signature` (fail-closed sem segredo) | No-op idempotente | Zero rede externa; token HMAC trafega somente em `#token=` (fragmento) e `Authorization: Sandbox <token>` |

---

## 2. Variáveis de ambiente

| Variável | Serviço | Obrigatória | Descrição |
|---|---|---|---|
| `PAYMENT_GATEWAY_CREDENTIALS_ENC_KEY` | `toca-financial` | sim (multi-tenant) | Chave mestra AES-256 (64 chars hex) para criptografia das credenciais |
| `PAYMENT_GATEWAY_ACTIVE_KEY_VERSION` | `toca-financial` | não (default `1`) | Versão ativa gravada em novos envelopes `v2` |
| `PAYMENT_GATEWAY_CREDENTIALS_ENC_KEYS` | `toca-financial` | não | Keyring para rotação sem downtime (`1:<hex64>,2:<hex64>`) |
| `PAYMENT_GATEWAY_SANDBOX_TOKEN_KEY` | `toca-financial` | recomendada | Chave dedicada de assinatura HMAC dos tokens do checkout simulado |
| `PAYMENT_GATEWAY_ALLOW_ENV_FALLBACK` | `toca-financial` | `false` em prod | Fail-closed: `POST /charges/:id/payment-link` retorna `409 payment_gateway_not_configured` até a imobiliária configurar seu próprio gateway |
| `PAYMENT_GATEWAY_ALLOW_SANDBOX_IN_PROD` | `toca-financial` | default `true` | Kill-switch global para permitir/bloquear o simulador isolado (`is_sandbox=true`) em `production` |
| `ABACATEPAY_WEBHOOK_PUBLIC_KEY` | `toca-financial` | recomendada (AbacatePay) | Chave pública fixa da AbacatePay usada para validar `X-Webhook-Signature` em Base64 |
| `TRUSTED_PROXIES` | `gateway`, `toca-financial` | sim em prod | CIDRs da VPC/proxy para resolução real de `ClientIP` (rate limit e allowlist de IP) |
| `PUBLIC_GATEWAY_URL` | `toca-financial` | sim | Base HTTPS pública para montar `/webhooks/payment/<webhook_key>` |
| `PUBLIC_FRONTEND_URL` | `toca-financial` | sim | Base HTTPS do app para montar `/pagamentos/sandbox/:chargeId#token=...` |

---

## 3. Segurança, RBAC, Step-Up e Isolamento

- **Permissão:** `finance:manage_gateway` (default apenas `admin`). `finance:read` lista configs mascaradas (URL de webhook exibida com `••••<last6>` sem `finance:manage_gateway`).
- **Step-up 2FA:** mutações em `production` (`PUT`, `activate`, `rotate-webhook-key`, `DELETE`) exigem `security_code` validado em `POST /api/v1/auth/internal/verify-step-up` (chave Redis `mfa:stepup:...` isolada do login, sem `prevHash`, exigência de `TwoFactorEnabled` e fail-closed `503` sem Redis em release). Rate limit por `(service, account_id)` (20/min).
- **Rate limit no gateway:** `/webhooks/payment` e `/webhooks/payment/*` limitados a `300/min` por IP (sem usar `webhook_key` na chave do bucket) + anti-enumeração de `60` respostas `404/min` por IP (`payment_webhook_404`).
- **SSRF & IPv4-mapped IPv6:** `NewSSRFProtectedHTTPClient` resolve DNS uma vez no `DialContext`, aplica `.Unmap()`, bloqueia IPs privados/loopback/link-local/CGNAT e recusa redirects. `allowedIP` também aplica `.Unmap()`.
- **Isolamento sandbox:** `financial.charges.is_sandbox` é imutável por trigger; listagens, DRE, fluxo de caixa, DIMOB, reconciliação, inadimplência, lembretes, razão e portal ignoram `is_sandbox = true`. O checkout público `/api/v1/public/sandbox-checkout/:chargeId` lê token somente de `Authorization: Sandbox <token>`, responde com `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`, `Cache-Control: no-store` e retorna `404` para qualquer cobrança real.
- **Zero boleto fantasma:** `ChargeService.Cancel` e `contract.terminated` enfileiram `cancel_payment_link` em `financial.payment_gateway_pending_actions`; o worker drena com `FOR UPDATE SKIP LOCKED` e executa o HTTP `CancelPaymentLink` **fora** da transação SQL (protegendo o `ServicePool` de 2 conexões).

---

## 4. Rotas principais

- Admin (`toca-financial`, via `gateway`):
  - `GET /api/v1/financial-settings/payment-gateways` (`finance:read`)
  - `PUT /api/v1/financial-settings/payment-gateways/:provider/:environment` (`finance:manage_gateway`, step-up em `production`)
  - `POST /api/v1/financial-settings/payment-gateways/test` (`finance:manage_gateway`)
  - `POST /api/v1/financial-settings/payment-gateways/:id/activate` (`finance:manage_gateway`, step-up em `production`, override auditado `>= 15` chars se checklist incompleto)
  - `POST /api/v1/financial-settings/payment-gateways/:id/disable` (`finance:manage_gateway` — move para `webhook_only` quando há cobranças abertas)
  - `POST /api/v1/financial-settings/payment-gateways/:id/rotate-webhook-key` (`finance:manage_gateway`, step-up em `production`, `grace_hours` 0–72)
  - `DELETE /api/v1/financial-settings/payment-gateways/:id` (`finance:manage_gateway`, step-up em `production`)
  - `GET /api/v1/financial-settings/payment-gateways/audit` (`finance:read`, cursor `(received_at DESC, id DESC)`)
  - `POST /api/v1/financial-settings/payment-gateways/:id/sandbox-charge` (`finance:manage_gateway`)
  - `POST /api/v1/financial-settings/payment-gateways/simulate` (`finance:manage_gateway`, 12 cenários)
- Público:
  - `POST /webhooks/payment/:webhook_key` (multi-tenant; `/webhooks/payment` mantido apenas para legado)
  - `GET` / `POST /api/v1/public/sandbox-checkout/:chargeId` (e `/simulate`)

---

## 5. Runbook Operacional (Deploy, Rotação e Rollback)

### Ondas de deploy (`.github/workflows/deploy-aws.yml`)
1. **Banco (antes dos serviços):** aplicar [20261229190000_tenant_payment_gateways.sql](../../supabase/migrations/20261229190000_tenant_payment_gateways.sql) e [20261230160000_gateway_health_and_pending_actions.sql](../../supabase/migrations/20261230160000_gateway_health_and_pending_actions.sql) via `scripts/migrate-rds.sh` (já re-revoga CRUD nas 7 tabelas novas após o `GRANT` global e mantém `rotations` append-only).
2. **Secrets/SSM e variáveis ECS:** criar e injetar `PAYMENT_GATEWAY_CREDENTIALS_ENC_KEY`, `PAYMENT_GATEWAY_SANDBOX_TOKEN_KEY` e (se aplicável) `ABACATEPAY_WEBHOOK_PUBLIC_KEY` no `toca-financial`, mantendo `PAYMENT_GATEWAY_ALLOW_ENV_FALLBACK=false` e definindo explicitamente `PAYMENT_GATEWAY_ALLOW_SANDBOX_IN_PROD` (`false` por padrão em release). No `toca-comm`, definir `COMM_PAYMENT_EVENTS_ENABLED=true` (e opcionalmente `COMM_EMAIL_FINANCE_RECEIPTS`, `COMM_EMAIL_FINANCE_BILLING`, `COMM_EMAIL_FINANCE_OPS_ALERTS`) para ativar `comm_charge_paid`, `comm_payment_failed` e `comm_payment_refunded_review`.
3. **Onda 1:** `toca-auth` e `toca-financial` (aguardar `services-stable`).
4. **Onda 2:** `gateway` (aguardar `services-stable`).
5. **Onda 3:** demais serviços e `toka`.

### Rotação de chave mestra (`v1 → v2`)
1. Gerar nova chave de 32 bytes hex.
2. Configurar `PAYMENT_GATEWAY_CREDENTIALS_ENC_KEYS="1:<old>,2:<new>"` e `PAYMENT_GATEWAY_ACTIVE_KEY_VERSION=2`.
3. Novos registros/atualizações passam a gravar `v2:2:...`; registros `v2:1:...` continuam sendo descriptografados automaticamente.
4. Após re-criptografar todas as linhas para `key_version = 2`, remover a chave `1` do keyring.

### Rollback
- **Aplicação:** fazer redeploy da tag `sha-<anterior>` em ordem reversa (`toka` → `gateway` → `toca-financial`/`toca-auth`).
- **Desligamento emergencial de sandbox em prod:** setar `PAYMENT_GATEWAY_ALLOW_SANDBOX_IN_PROD=false` no `toca-financial` (sem alterar banco).
- **Falha em gateway específico de um cliente:** usar `disable` (vai automaticamente para `webhook_only` se houver cobranças abertas, preservando o recebimento de webhooks atrasados).

### Alarmes CloudWatch recomendados (pré-GA)
- `payment_webhook_5xx` > 5 em 5 min (`toca-financial`).
- `payment_gateway_pending_actions` com `status = 'failed_permanent'` > 0.
- Taxa de `429` no grupo `payment_webhook_404` no `gateway` (varredura de chaves).
- `503` em `/api/v1/auth/internal/verify-step-up` (indisponibilidade de Valkey/Redis).
- Latência p95 > 5s nas chamadas externas de PSP.

### Pareceres jurídicos pendentes (pré-Go-Live em `suitee-prod`)
Os itens abaixo não bloqueiam dev/sandbox, mas exigem sign-off formal antes de tráfego real em produção:
1. Conta segregada para caução (`2.1.08`, Lei 8.245/91 art. 38 §2º).
2. `gateway_fee_bearer='payer'` (mantido **desligado** na UI até validação legal).
3. Cláusulas-padrão ANPD Res. 19/2024 (CPCs) para transferência internacional (Stripe).
4. Política de retenção (5 anos fiscal vs prescrição civil).
5. Risco de custódia/subadquirência (BCB Res. 80/150).
6. Teto de multa/juros (10% locação vs 2% CDC / Lei 14.905/2024 Selic − IPCA).
7. Aditivo de Termos de Uso para BYOK (credenciais do cliente).

---

## 6. Validação automatizada

```bash
# Unitários + corrida (Go)
(cd pkg && GOWORK=off go test -race ./crypto/... ./middleware/... ./timeutil/... ./auth/... ./events/contracts/... ./metrics/... ./clients/...)
(cd toca-auth && GOWORK=off go test -race ./internal/service/... -run "TestMFAService_VerifyScopedStepUp|TestMFA_")
(cd gateway && GOWORK=off go test -race ./internal/middleware/...)
(cd toca-financial && GOWORK=off go test -race ./internal/domain/gatewayconfig/... ./internal/providers/... ./internal/repositories/... ./internal/services/... ./internal/handlers/...)

# RLS e sintaxe de migration
(cd scripts/check-migrations-rls && GOWORK=off go build -o /tmp/check-migrations-rls .) && /tmp/check-migrations-rls && rm -f /tmp/check-migrations-rls
bash -n scripts/migrate-rds.sh

# Frontend (toka)
cd toka && pnpm lint:types && pnpm lint:boundaries && pnpm lint:design && pnpm lint:text-floor && pnpm lint:copy
cd toka && pnpm vitest run src/shared/pages/Settings/IntegrationsTab.test.tsx src/apps/portal/pages/SandboxCheckoutPage.test.tsx
cd toka && pnpm build
```
