# toca-deal (Esteira / Contratos) — Orchestrator/Saga

## Papel

- Orquestra propostas, deals, contratos, templates e documentos.
- Emite eventos de downstream para financeiro/comunicação/agenda/assinatura e consolida o estado a partir de callbacks e eventos consumidos.

## HTTP (via gateway)

- Prefixos: `/api/v1/deals`, `/api/v1/contracts`, `/api/v1/contract-templates`, `/api/v1/documents`, `/api/v1/portal`, `/api/v1/client-portal/*`
- Porta: `8085`

## Rotas principais (API)

Fonte: `toca-deal/internal/api/v1/routes/routes.go`.

- Interno (internal key):
  - `GET /api/v1/deal/internal/deals/:id`
  - `GET /api/v1/deal/internal/contracts/:id`
  - `GET /api/v1/deal/internal/documents/:id/content`
- Portal legado:
  - `GET /api/v1/portal/:token`
  - `GET /api/v1/portal/:token/checklist`
  - `PATCH /api/v1/portal/:token/checklist/:itemId/upload`
- Client portal (JWT role `cliente`):
  - `GET /api/v1/client-portal/deals/mine`
  - `GET /api/v1/client-portal/deals/:id`
  - `GET /api/v1/client-portal/proposals/mine`
  - `POST /api/v1/client-portal/proposals/:id/respond`
  - `POST /api/v1/client-portal/uploads/presign`
  - `POST /api/v1/client-portal/appointments/request`
  - `POST /api/v1/client-portal/maintenance/request`
  - `POST /api/v1/client-portal/tickets`
- Deals:
  - `POST/GET /api/v1/deals`
  - `GET/PATCH/DELETE /api/v1/deals/:id`
  - Propostas, signers, parties, checklist e auditoria como sub-recursos de deal
- Contracts:
  - `POST/GET /api/v1/contracts`
  - `GET/PATCH/DELETE /api/v1/contracts/:id`
  - Ações: `send-for-signature`, `terminate`, `readjust`, `amend`
- Templates:
  - CRUD em `/api/v1/contract-templates` e `/api/v1/checklist-templates`
- Documents:
  - CRUD, upload/download, versionamento e listagem por entidade em `/api/v1/documents`

## Eventos (RabbitMQ)

- Publica (principais):
  - `deal.created`
  - `deal.status_changed`
  - `proposal.sent`
  - `proposal.responded`
  - `signer.invited`, `signer.signed`
  - `signature.requested` (aciona assinatura)
  - Eventos de portal: `ticket.*`, `client.ticket.created`, `client.appointment.requested`, `checklist.solicited`
- Consome (principais):
  - Eventos de assinatura (`signature.*`) vindos de `toca-signature`
  - `lead.updated` e `property.updated` para manter agregados coerentes
  - Eventos operacionais (inspeção/manutenção) para refletir na esteira
  - Eventos financeiros de cobrança/escalonamento quando aplicável (ex.: `collection.escalated`)

## Chamadas para outros serviços

- Assíncrono (padrão):
  - Publica eventos consumidos por `toca-comm`, `toca-financial`, `toca-calendar`, `toca-ops`, `toca-signature`.
- Síncrono (quando necessário):
  - Pode chamar serviços donos via HTTP interno (clients tipados em `pkg/clients`) para leituras/validações.

## Integrações externas

- Assinatura é delegada ao `toca-signature` (Clicksign + webhooks).

## Dados

- Postgres (schema `deal`), com isolamento por `tenant_id` (RLS quando usando Supabase Postgres).

## Código chave

- Rotas: `internal/api/v1/routes/routes.go`
- Contratos de eventos: `pkg/events/contracts/deal_events.go`, `pkg/events/contracts/signature_events.go`, `pkg/events/contracts/proposal_events.go`
