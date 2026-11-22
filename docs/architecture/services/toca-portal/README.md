# toca-portal (Portal / Integrações)

## Papel

- Endpoints públicos para feed e webhooks de integrações de portais.
- Gestão de integrações, sincronizações e estatísticas de portal.

## HTTP (via gateway)

- Prefixos: `/api/v1/portals`, `/api/v1/integrations`, `/api/v1/portal-stats`
- Porta: `8089`

## Rotas principais (API)

Fonte: `toca-portal/internal/handlers/router.go`.

- Público (sem JWT):
  - `GET /api/v1/portals/feed/:token`
  - `POST /api/v1/portals/webhook/:integrationID`
- Integrações (JWT):
  - `POST/GET /api/v1/integrations`
  - `GET/PATCH/DELETE /api/v1/integrations/:id`
  - Sync: `POST /api/v1/integrations/:id/sync`, `GET /api/v1/integrations/:id/syncs`
  - Stats por integração: `GET /api/v1/integrations/:id/stats/leads`
- Portal stats (JWT):
  - `GET /api/v1/portal-stats/dashboard`
  - `GET /api/v1/portal-stats/portal-leads`

## Adaptadores e contratos de portal

- `zap_imoveis`, `olx_grupo_zap` e `vivareal` usam o adaptador VRSync/XML.
- `chaves_na_mao` e `imovelweb` podem ser cadastrados no ambiente local, mas nascem
  como `pending_homologation` e usam `provider_xml` até que o schema/credencial
  oficial do portal seja configurado. O serviço falha fechado em vez de enviar
  VRSync para um contrato desconhecido.
- Leads Grupo OLX aceitam `Authorization: Basic` e usam `originLeadId` como chave
  de idempotência por tenant/integração. Integrações legadas continuam aceitando
  `X-Hub-Signature: sha256=...`.
- O formulário aceita `webhook_secret` apenas para escrita (nunca é devolvido
  pela API). Defina `PORTAL_CREDENTIALS_KEY` para cifrar feed tokens e segredos
  de webhook em AES-GCM no JSONB; registros antigos em plaintext continuam
  legíveis para permitir migração gradual.

## Eventos (RabbitMQ)

- Publica (quando aplicável):
  - `portal.lead_received` (consumido por `toca-comm` para notificação/triagem)
- Consome:
  - Não há subscribers diretos no serviço.

## Dados

- Postgres (schema `portal`), com isolamento por `tenant_id` (RLS quando usando Supabase Postgres).

## Chamadas para outros serviços

- Emite eventos consumidos pelo `toca-comm`.

## Código chave

- Router: `internal/handlers/router.go`
