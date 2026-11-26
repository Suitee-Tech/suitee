# Gateway de Pagamento — Configuração

## Provedores suportados

| Provider | Uso | Sandbox / Base URL |
|----------|-----|--------------------|
| `sandbox` | Dev/teste local (determinístico, sem rede) | — |
| `asaas` | Pix/boleto BR | `https://sandbox.asaas.com/v3` |
| `abacatepay` | Pix BR | `https://api.abacatepay.com/v1` |
| `stripe` | Cartão + Pix (internacional) | `https://api.stripe.com/v1` (usar `sk_test_...`) |
| `generic` | Qualquer gateway via webhook manual | — |

> [!NOTE]
> `PAYMENT_GATEWAY_PROVIDER` não definido (ou vazio) → nenhum gateway é instanciado.
> O endpoint de geração de link retorna **409 Conflict** enquanto não houver provider configurado.

---

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `PAYMENT_GATEWAY_PROVIDER` | sim | `asaas` \| `stripe` \| `abacatepay` \| `generic` \| `sandbox` |
| `PAYMENT_GATEWAY_API_KEY` | sim (exceto `sandbox`/`generic`) | Chave de API do provedor |
| `PAYMENT_GATEWAY_WEBHOOK_SECRET` | recomendada | Segredo HMAC / token para verificação de webhook |
| `PAYMENT_GATEWAY_BASE_URL` | não | Override da URL base (útil para testes / staging) |
| `PAYMENT_GATEWAY_WEBHOOK_ALLOWED_IPS` | não | IPs autorizados, separados por vírgula |
| `PAYMENT_GATEWAY_SUCCESS_URL` | não | URL de redirecionamento após pagamento (Stripe) |
| `PAYMENT_GATEWAY_CANCEL_URL` | não | URL de redirecionamento em cancelamento (Stripe) |
| `PAYMENT_GATEWAY_WEBHOOK_HEADER` | não | Header de assinatura (padrão: `X-Gateway-Signature`) |

---

## Configuração rápida — Asaas Sandbox

1. Criar conta em <https://sandbox.asaas.com>  
2. Gerar API Key em **Configurações → Integrações**  
3. Adicionar ao `.env`:

```env
PAYMENT_GATEWAY_PROVIDER=asaas
PAYMENT_GATEWAY_API_KEY=<sua_api_key_sandbox>
PAYMENT_GATEWAY_BASE_URL=https://sandbox.asaas.com/v3
PAYMENT_GATEWAY_WEBHOOK_SECRET=<token configurado no painel Asaas>
```

4. Registrar o webhook no painel Asaas:  
   `<PUBLIC_GATEWAY_URL>/webhooks/payment`  
   > O Asaas envia o `access_token` do painel no header `asaas-access-token` —  
   > configure `PAYMENT_GATEWAY_WEBHOOK_SECRET` com o mesmo valor.

5. Validar:

```bash
curl http://localhost:8080/api/v1/payment-gateway/status
```

> [!TIP]
> IPs padrão do Asaas para allowlist:
> `52.67.12.68`, `34.197.86.75`, `18.231.33.221`, `52.0.68.237`, `54.207.19.133`

---

## Configuração rápida — AbacatePay

1. Criar conta em <https://app.abacatepay.com>  
2. Gerar API Key em **Configurações**  
3. Adicionar ao `.env`:

```env
PAYMENT_GATEWAY_PROVIDER=abacatepay
PAYMENT_GATEWAY_API_KEY=<sua_api_key>
PAYMENT_GATEWAY_WEBHOOK_SECRET=<webhookSecret do painel AbacatePay>
```

4. Registrar webhook no painel AbacatePay:  
   `<PUBLIC_GATEWAY_URL>/webhooks/payment`  
   > AbacatePay assina com HMAC-SHA256 no header `X-Webhook-Signature`.

---

## Configuração rápida — Stripe

1. Criar conta em <https://dashboard.stripe.com>  
2. Obter a chave de teste em **Developers → API keys**  
3. Criar um webhook em **Developers → Webhooks** apontando para:  
   `<PUBLIC_GATEWAY_URL>/webhooks/payment`  
   Eventos necessários: `checkout.session.completed`, `payment_intent.succeeded`,  
   `payment_intent.payment_failed`, `charge.refunded`  
4. Copiar o **Signing secret** (`whsec_...`)  
5. Adicionar ao `.env`:

```env
PAYMENT_GATEWAY_PROVIDER=stripe
PAYMENT_GATEWAY_API_KEY=sk_test_<...>
PAYMENT_GATEWAY_WEBHOOK_SECRET=whsec_<...>
PAYMENT_GATEWAY_SUCCESS_URL=https://app.example.com/payment/success
PAYMENT_GATEWAY_CANCEL_URL=https://app.example.com/payment/cancel
```

> [!IMPORTANT]
> Stripe usa HMAC-SHA256 com timestamp no header `Stripe-Signature` (formato `t=<ts>,v1=<hmac>`).
> **Nunca** exponha `sk_live_...` no `.env` de desenvolvimento.

---

## Teste local do webhook (sandbox genérico)

```bash
curl -s -X POST http://localhost:8080/webhooks/payment \
  -H "Content-Type: application/json" \
  -d '{"charge_id":"<id>","amount_cents":5000,"event_type":"payment.confirmed"}'
```

## Teste local do webhook — Asaas simulado

```bash
curl -s -X POST http://localhost:8080/webhooks/payment \
  -H "Content-Type: application/json" \
  -H "asaas-access-token: <PAYMENT_GATEWAY_WEBHOOK_SECRET>" \
  -d '{
    "event": "PAYMENT_RECEIVED",
    "payment": {
      "id": "pay_test_123",
      "value": 150.00,
      "externalReference": "<charge_id>"
    }
  }'
```

## Teste local do webhook — AbacatePay simulado

```bash
# Calcule a assinatura HMAC-SHA256 do body com seu PAYMENT_GATEWAY_WEBHOOK_SECRET
BODY='{"event":"BILLING_PAID","data":{"id":"billing_test","amount":5000,"metadata":{"charge_id":"<charge_id>"}}}'
SIG=$(echo -n "$BODY" | openssl dgst -sha256 -hmac "<PAYMENT_GATEWAY_WEBHOOK_SECRET>" | awk '{print $2}')
curl -s -X POST http://localhost:8080/webhooks/payment \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Signature: $SIG" \
  -d "$BODY"
```

---

## Fluxo de integração

```
Frontend         toca-financial           Gateway (Asaas/Stripe/AbacatePay)
   |                   |                           |
   |-- POST /charges -->|                           |
   |                   |-- CreatePaymentLink ------>|
   |                   |<-- PaymentLink.URL --------|
   |<-- payment URL ---|                           |
   |                   |                           |
   |-- acessa URL ----->|                           |
   |                   |<-- POST /webhooks/payment -|
   |                   |   (assinatura verificada)  |
   |                   |-- MarkPaidByGateway()      |
   |                   |-- emit charge.paid         |
```

---

## Executar testes dos gateways

```bash
cd toca-financial && GOWORK=off go test ./internal/providers/... \
  -v -run "TestAsaas|TestAbacate|TestStripe|TestSandbox" 2>&1 | tail -60
```
