# toca-signature

> Microserviço responsável pela assinatura eletrônica de contratos via integração com a Clicksign.

## Responsabilidade

O toca-signature orquestra o ciclo de vida de envelopes de assinatura eletrônica junto à Clicksign. Quando o toca-deal solicita a assinatura de um contrato (via evento `signature.requested` ou chamada interna), o serviço cria um envelope na Clicksign, adiciona os signatários, e acompanha o progresso de assinaturas via webhook. Ao final (`envelope_finished`), publica eventos para o toca-deal atualizar o status do contrato.

O serviço suporta **credenciais Clicksign por tenant** (armazenadas cifradas em Postgres via `CLICKSIGN_CREDENTIALS_ENC_KEY`), com fallback para credenciais globais de ambiente. Suporta dois esquemas de autenticação na API Clicksign (`raw` e `bearer`) e tem um modo sandbox configurável.

Um **reconciliador periódico** (`ReconcileSweeper`) verifica envelopes presos em estado `RUNNING` no nosso lado que já estão finalizados na Clicksign — tolerância a webhooks atrasados ou perdidos. O serviço também gera PDFs a partir de contratos HTML via integração com **Gotenberg** antes de enviá-los à Clicksign.

## Endpoints principais

| Método | Rota | Permissão | Descrição |
|--------|------|-----------|-----------|
| `POST` | `/webhooks/clicksign` | HMAC + IP allowlist | Webhook de eventos da Clicksign |
| `GET` | `/api/v1/signature/envelopes` | `contracts:read` | Listar envelopes |
| `GET` | `/api/v1/signature/envelopes/:id` | `contracts:read` | Buscar envelope por ID |
| `GET` | `/api/v1/signature/envelopes/by-contract/:contractId` | `contracts:read` | Envelope de um contrato |
| `GET` | `/api/v1/signature/envelopes/:id/events` | `contracts:read` | Histórico de eventos do envelope |
| `POST` | `/api/v1/signature/envelopes/:id/cancel` | `contracts:write` | Cancelar envelope |
| `POST` | `/api/v1/signature/envelopes/:id/resend` | `contracts:write` | Reenviar convite ao signatário |
| `POST` | `/api/v1/signature/envelopes/:id/reconcile` | `contracts:write` | Reconciliar envelope com Clicksign |
| `POST` | `/api/v1/signature/envelopes/:id/signers` | `contracts:write` | Adicionar signatário |
| `PATCH` | `/api/v1/signature/envelopes/:id/signers/:signerId` | `contracts:write` | Editar signatário |
| `GET` | `/api/v1/signature/config` | `contracts:read` | Configuração de assinatura do tenant |
| `PUT` | `/api/v1/signature/admin/clicksign-credentials` | `settings:manage_integrations` | Salvar credenciais Clicksign por tenant |
| `GET` | `/api/v1/signature/admin/clicksign-credentials` | `settings:manage_integrations` | Consultar credenciais do tenant |
| `GET` | `/api/v1/signature/internal/envelopes/by-contract/:contractId` | Internal Key | Buscar envelope (uso interno toca-deal) |
| `POST` | `/api/v1/signature/internal/envelopes/by-contract/:contractId` | Internal Key | Criar envelope (uso interno) |

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `PORT` | Não | Porta do serviço (default `8093`) |
| `APP_ENV` | Não | Ambiente (`development`, `production`) |
| `APP_MODE` | Não | Modo Gin (`debug`, `release`) |
| `DATABASE_URI` | Sim | URI de conexão com o Postgres |
| `DATABASE_URI_SERVICE` | Não | URI para pool de serviço (BYPASSRLS) |
| `DATABASE_NAME` | Sim | Nome do banco (`toca_signature`) |
| `SUPABASE_URL` | Sim | URL do projeto Supabase |
| `SUPABASE_JWKS_URL` | Sim | URL do JWKS para validação de JWT |
| `RABBITMQ_URI` | Não | URI do RabbitMQ para eventos |
| `INTERNAL_API_KEY` | Sim | Chave para rotas internas |
| `CORE_SERVICE_URL` | Não | URL do toca-core |
| `DEAL_SERVICE_URL` | Não | URL do toca-deal |
| `PUBLIC_GATEWAY_URL` | Sim (produção) | URL pública do gateway — usada para derivar a URL do webhook Clicksign |
| `WEBHOOK_PUBLIC_URL` | Não | Override da URL do webhook (quando há CDN na frente do gateway) |
| `CLICKSIGN_BASE_URL` | Não | URL base da API Clicksign (default sandbox) |
| `CLICKSIGN_ACCESS_TOKEN` | Sim | Token de acesso à API Clicksign |
| `CLICKSIGN_WEBHOOK_SECRET` | Sim (produção) | Secret para validar assinatura HMAC do webhook |
| `CLICKSIGN_ENVIRONMENT` | Não | Ambiente Clicksign (`sandbox`, `production`) |
| `CLICKSIGN_AUTH_SCHEME` | Não | Esquema de autenticação (`raw` ou `bearer`; default `raw`) |
| `CLICKSIGN_WEBHOOK_ALLOWED_IPS` | Não | Allowlist de IPs do webhook Clicksign (vazio desabilita verificação) |
| `CLICKSIGN_CREDENTIALS_ENC_KEY` | **Sim (produção)** | Chave hex AES para cifrar credenciais por tenant em repouso |
| `GOTENBERG_URL` | Não | URL do Gotenberg para renderizar contratos HTML→PDF (vazio desabilita) |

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

- **Clicksign** — provedor de assinatura eletrônica (sandbox e produção)
- **PostgreSQL** — envelopes, signatários e credenciais por tenant
- **RabbitMQ** — eventos `signature.requested` (do toca-deal) e publicação de `signer_signed`/`envelope_finished`
- **Supabase** — validação de JWT
- **Gotenberg** — renderização de contratos HTML para PDF antes do upload à Clicksign
- **toca-deal** — consulta de contratos e partes para criação de envelopes

## Documentação relacionada

- [`docs/`](../docs/) — documentação geral da plataforma
- [`docs/signature/`](../docs/signature/) — documentação da integração com a Clicksign
