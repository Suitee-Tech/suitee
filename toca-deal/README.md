# toca-deal

> Microserviço responsável pela gestão de negócios, contratos, documentos, checklists e esteira digital da plataforma Suitee.

## Responsabilidade

O toca-deal é o coração da esteira digital imobiliária. Ele gerencia o ciclo de vida completo de um negócio (deal): desde a criação e movimentação de status (proposta, negociação, aprovação, contrato, assinado) até o encerramento. Suporta o fluxo de aprovação por valor configurável (consultando a política do toca-auth via cache) e validação de co-corretagem em parcerias.

O serviço controla contratos de locação e venda com suporte a geração de texto, envio para assinatura eletrônica (via toca-signature), readjuste de aluguel, aditivos, rescisão e cálculo de multa. Um sistema de **checklist de documentos** permite solicitar e receber uploads de partes (locatário, proprietário, fiadores) com escaneamento antivírus (ClamAV).

A **Central de Documentos** unifica todos os arquivos relacionados a um negócio: contratos assinados, documentos de identidade, laudos de vistoria e comprovantes. O portal do cliente (`/client-portal`) expõe as informações relevantes do negócio para o usuário com papel `cliente`, incluindo visualização de proposta, agendamento de visitas, abertura de chamados de manutenção e favoritos de imóveis.

## Endpoints principais

| Método | Rota | Permissão | Descrição |
|--------|------|-----------|-----------|
| `GET` | `/api/v1/deals` | `deals:read` | Listar negócios |
| `POST` | `/api/v1/deals` | `deals:write` | Criar negócio |
| `GET` | `/api/v1/deals/:id` | `deals:read` | Buscar negócio |
| `PATCH` | `/api/v1/deals/:id/status` | `deals:write` | Mover status da esteira |
| `POST` | `/api/v1/deals/:id/proposals` | `deals:write` | Adicionar proposta |
| `POST` | `/api/v1/deals/:id/accept-counter-offer` | `deals:approve` | Aceitar contraproposta |
| `GET` | `/api/v1/deals/:id/contracts` | `contracts:read` | Contratos do negócio |
| `GET` | `/api/v1/deals/:id/documents` | `documents:read` | Documentos do negócio |
| `GET` | `/api/v1/deals/:id/checklist` | `deals:read` | Checklist de documentos |
| `POST` | `/api/v1/deals/:id/checklist/:itemId/solicit` | `deals:write` | Solicitar item ao cliente |
| `GET` | `/api/v1/contracts` | `contracts:read` | Listar contratos |
| `POST` | `/api/v1/contracts` | `contracts:write` | Criar contrato |
| `POST` | `/api/v1/contracts/:id/send-for-signature` | `contracts:write` | Enviar para assinatura |
| `POST` | `/api/v1/contracts/:id/sign` | `contracts:sign` | Assinar contrato |
| `POST` | `/api/v1/contracts/:id/terminate` | `contracts:write` | Rescindir contrato |
| `POST` | `/api/v1/contracts/:id/readjust` | `contracts:write` | Readjustar valor de aluguel |
| `POST` | `/api/v1/contracts/:id/amend` | `contracts:write` | Criar aditivo |
| `GET` | `/api/v1/documents` | `documents:read` | Central de Documentos |
| `POST` | `/api/v1/documents/upload` | `documents:write` | Upload de documento |
| `GET` | `/api/v1/client-portal/deals` | `cliente` (JWT) | Negócios do cliente |
| `GET` | `/api/v1/client-portal/deals/:id/signature` | `cliente` (JWT) | Status de assinatura |
| `POST` | `/api/v1/client-portal/deals/:id/tickets` | `cliente` (JWT) | Abrir chamado de manutenção |

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `PORT` | Não | Porta do serviço (default `8085`) |
| `APP_ENV` | Não | Ambiente (`development`, `production`) |
| `APP_MODE` | Não | Modo Gin (`debug`, `release`) |
| `DATABASE_URI` | Sim | URI de conexão com o Postgres |
| `DATABASE_URI_SERVICE` | Não | URI para pool de serviço (BYPASSRLS) |
| `DATABASE_NAME` | Sim | Nome do banco (`toca_deal`) |
| `SUPABASE_URL` | Sim | URL do projeto Supabase |
| `SUPABASE_JWKS_URL` | Sim | URL do JWKS para validação de JWT |
| `RABBITMQ_URI` | Não | URI do RabbitMQ para eventos |
| `INTERNAL_API_KEY` | Sim | Chave para rotas internas |
| `AUTH_SERVICE_URL` | Não | URL do toca-auth para política de aprovação (default `http://localhost:8081`) |
| `SIGNATURE_SERVICE_URL` | Não | URL do toca-signature para dispatch de assinatura |
| `APPROVAL_POLICY_CACHE_TTL_SECONDS` | Não | TTL do cache da política de aprovação (default `300`) |
| `APPROVAL_POLICY_STALE_TTL_SECONDS` | Não | TTL stale da política de aprovação (default `3600`) |
| `APPROVAL_POLICY_FETCH_TIMEOUT_MS` | Não | Timeout de fetch da política (default `800`) |
| `TOCA_DEAL_APPROVAL_THRESHOLD_BRL` | Não | Valor de alçada fallback em BRL (≤ 0 desliga) |
| `CLAMAV_URL` | Sim (produção) | Endereço do ClamAV para antivírus nos uploads |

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

- **PostgreSQL** — negócios, contratos, documentos, checklists e partes
- **RabbitMQ** — publicação de eventos (`deal.contract.signed`, `contract.terminated`, etc.) e recepção de eventos de assinatura
- **Supabase** — validação de JWT e storage de documentos
- **toca-auth** — política de aprovação por valor de negócio
- **toca-signature** — criação e gestão de envelopes de assinatura eletrônica
- **toca-core** — permissões RBAC e parcerias entre empresas
- **ClamAV** — antivírus no funil de uploads de documentos

## Documentação relacionada

- [`docs/`](../docs/) — documentação geral da plataforma
