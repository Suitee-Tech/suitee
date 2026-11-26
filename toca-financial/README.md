# toca-financial

> Microserviço responsável por toda a gestão financeira da plataforma Suitee: cobranças, comissões, repasses, transações, inadimplência e relatórios.

## Responsabilidade

O toca-financial cobre o ciclo financeiro completo dos negócios imobiliários de locação e venda. Para locações, gerencia a geração automática de cobranças mensais (`RentalChargeConfig`), o controle de inadimplência com acordos parcelados (`CollectionService`), os repasses mensais ao proprietário (`TransferService`), e as contas de consumo variável (água, luz). Para vendas, controla o plano de cobrança pré-assinatura (`SaleBillingPlan`) e a orquestração de ordens de pagamento (`PayoutOrchestrationService`).

O serviço também mantém o ledger contábil via `JournalService` (plano de contas, lançamentos a débito/crédito), emite NFSe através de provedor fiscal, gera o TXT da DIMOB e informes de rendimentos anuais para proprietários, e integra com gateways de pagamento configuráveis (AbacatePay, Asaas, Stripe) para geração de links e processamento de webhooks.

Reagindo a eventos do RabbitMQ (`deal.contract.signed`, `charge.paid`, `maintenance.requested`, `contract.terminated`, `contract.readjusted`, `inspection.deductions_recorded`), o serviço materializa automaticamente cobranças, comissões e repasses quando contratos são assinados, e reconcilia obrigações financeiras ao longo do ciclo de vida do contrato.

## Endpoints principais

| Método | Rota | Permissão | Descrição |
|--------|------|-----------|-----------|
| `GET` | `/api/v1/charges` | `charges:read` | Listar cobranças |
| `POST` | `/api/v1/charges` | `charges:write` | Criar cobrança manual |
| `POST` | `/api/v1/charges/:id/pay` | `charges:write` | Dar baixa em cobrança |
| `POST` | `/api/v1/charges/:id/payment-link` | `charges:write` | Gerar link de pagamento |
| `POST` | `/api/v1/charges/:id/reconcile-manual` | `finance:write` | Reconciliar manualmente |
| `GET` | `/api/v1/commissions` | `finance:read` | Listar comissões |
| `POST` | `/api/v1/commissions` | `finance:write` | Criar comissão manual |
| `POST` | `/api/v1/commissions/:id/approve` | `finance:write` | Aprovar comissão |
| `POST` | `/api/v1/commissions/:id/pay` | `finance:write` | Pagar comissão |
| `GET` | `/api/v1/transactions` | `finance:read` | Listar transações do ledger |
| `GET` | `/api/v1/transfers` | `finance:read` | Listar repasses ao proprietário |
| `POST` | `/api/v1/transfers` | `finance:write` | Criar repasse manual |
| `GET` | `/api/v1/rentals` | `rentals:read` | Listar locações ativas |
| `GET` | `/api/v1/payout-orders` | `finance:read` | Listar ordens de pagamento |
| `GET` | `/api/v1/reports/financial/dre` | `finance:read` | DRE consolidado |
| `GET` | `/api/v1/reports/financial/cashflow` | `finance:read` | Fluxo de caixa |
| `GET` | `/api/v1/reports/financial/kpis` | `finance:read` | KPIs financeiros |
| `GET` | `/api/v1/financial-settings` | `finance:read` | Configurações financeiras do tenant |
| `GET` | `/api/v1/client-portal/rentals` | `cliente` (JWT) | Locações do cliente |
| `GET` | `/api/v1/client-portal/transfers` | `cliente` (JWT) | Repasses do proprietário |
| `GET` | `/api/v1/client-portal/charges` | `cliente` (JWT) | Cobranças do cliente |
| `POST` | `/webhooks/payment` | HMAC | Webhook de gateway de pagamento |
| `POST` | `/webhooks/abacatepay` | HMAC | Webhook de assinaturas SaaS |

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `PORT` | Não | Porta do serviço (default `8083`) |
| `APP_ENV` | Não | Ambiente (`development`, `production`) |
| `APP_MODE` | Não | Modo Gin (`debug`, `release`) |
| `DATABASE_URI` | Sim | URI de conexão com o Postgres |
| `DATABASE_URI_SERVICE` | Não | URI para pool de serviço (BYPASSRLS) |
| `DATABASE_NAME` | Sim | Nome do banco (`toca_financial`) |
| `SUPABASE_URL` | Sim | URL do projeto Supabase |
| `SUPABASE_JWKS_URL` | Sim | URL do JWKS para validação de JWT |
| `RABBITMQ_URI` | Não | URI do RabbitMQ para eventos |
| `INTERNAL_API_KEY` | Sim | Chave para rotas internas |
| `PLATFORM_SUBSCRIPTIONS_ENABLED` | Não | Habilita assinaturas SaaS (`true`/`false`) |
| `PAYMENT_GATEWAY_API_KEY` | Não | Chave do gateway de pagamento |
| `ABACATEPAY_DEV_MODE` | Não | Modo sandbox do AbacatePay (`true`/`false`) |
| `ABACATEPAY_WEBHOOK_SECRET` | Não | Secret HMAC do webhook AbacatePay |
| `ABACATEPAY_WEBHOOK_ALLOWED_IPS` | Não | IPs permitidos para webhook AbacatePay |
| `PUBLIC_FRONTEND_URL` | Não | URL pública do frontend (para links de checkout) |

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

- **PostgreSQL** — armazenamento de cobranças, comissões, repasses, transações e ledger
- **RabbitMQ** — eventos de domínio (`deal.contract.signed`, `charge.paid`, `contract.terminated`, etc.)
- **Supabase** — validação de JWT
- **AbacatePay / Asaas / Stripe** — gateways de pagamento (configurável via `PAYMENT_GATEWAY_PROVIDER`)
- **toca-deal** — consulta de contratos e partes
- **toca-crm** — resolução de nomes de proprietários e corretores
- **toca-comm** — envio de notificações de cobrança
- **toca-core** — permissões e fuso horário do tenant

## Documentação relacionada

- [`docs/`](../docs/) — documentação geral da plataforma
