# Trilha de auditoria centralizada (audit.events + /audit-trail)

Toda mutação relevante da plataforma é registrada em **um schema único**
(`audit.events`, Postgres) via `pkg/audit.Record` e exposta ao operador pela
página **/audit-trail** (frontend) que consome `GET /api/v1/audit-trail`
(toca-auth). Não existe mais trilha client-side: a página reflete o servidor.

## Arquitetura

- **Gravação:** `pkg/audit` (`pkg/audit/audit.go`). Cada serviço liga o
  recorder no boot com `audit.SetDefault(audit.NewRecorder(pgDB))`. O insert
  usa o **pool de serviço** (BYPASSRLS) e é adiado até o commit da transação
  gerenciada (`database.DeferUntilCommit`) — um rollback financeiro nunca
  deixa evento forense para dado que não existiu.
- **Falha nunca bloqueia o negócio:** erro de insert é logado
  (`event=audit.write_failed`); o log estruturado `event=audit.recorded` é o
  gancho de replay manual.
- **Contexto automático:** `tenant_id`, `actor_id`, `request_id` e `trace_id`
  saem do contexto da request. Sem conta autenticada (webhooks, reconciles,
  eventos), o actor sai como `actor_type=service`.
- **PII:** `Before`/`After` devem ser filtrados pelo caller
  (`pkg/pii.MaskForLog` + `audit.Snapshot`). Retenção é de 5 anos — um leak
  ali sobrevive a pedidos LGPD.
- **Retenção/particionamento:** `audit.events` é particionado mensalmente
  (`events_YYYY_MM`) com retenção de 5 anos.
- **Leitura:** `audit.List` (cross-tenant, cursor `created_before`, limit
  1..500). O handler de toca-auth decide o escopo de tenant no servidor:
  principal de tenant só lê o próprio tenant; a rota exige
  `system:view_audit_trail`. Consultas ao trail gravam meta-audit
  `audit.trail_queried` — quem auditou o auditor fica rastreável.

## Cobertura por serviço

| Serviço | Recorder | Eventos de domínio principais |
|---|---|---|
| toca-auth | ligado | `auth.*`, `company_member.*`, `company_invitation.*`, `access_profile.*`, `role_permissions.*`, `company.*` |
| toca-core | ligado | propriedades (`Property`), settings (`TenantSettings`, `webhook_endpoint`, `role_permissions`) |
| toca-crm | ligado | `lead.*`, `Broker`, `roulette_config` |
| toca-deal | ligado | `deal.*`, `contract.*`, `Document` |
| toca-financial | ligado | `Transaction`, `Charge`, `Commission`, `Transfer`, `PayoutOrder`, `Collection` |
| toca-ops | ligado | `ticket.*`, `maintenance`, `Inspection` |
| toca-comm | ligado | `WhatsAppMessage`, mensagens/in-app |
| toca-calendar | ligado | `appointment.created/updated/status_changed/deleted` |
| toca-portal | ligado | negações de autorização (`authz.denied`) |
| toca-signature | ligado | `signature.envelope_*` (criação, started, finished, canceled, expired, signer_signed/refused, reconciled) |
| toca-ai | ligado | negações de autorização (`authz.denied`) |
| toca-mcp | — (proxy puro do gateway, sem Postgres) | as mutações executadas via gateway são auditadas na origem |

**Negações de autorização** (`authz.denied`, `EntityType=http_route`) são
emitidas por `pkg/auth` em **todo** serviço que usa os guardas de permissão —
por isso o recorder está ligado mesmo em serviços sem eventos de domínio
próprios (portal, ai).

Regra de manutenção: serviço novo com pool Postgres deve ligar
`audit.SetDefault(audit.NewRecorder(pgDB))` no boot; serviço proxy sem banco
delega a auditoria ao serviço de origem.

## Frontend (/audit-trail)

- `toka/src/shared/services/audit.service.ts` — cliente de `GET /audit-trail`
  (filtros `entity_type`, `action`, `from`, `to`, `created_before`, `limit`).
- `toka/src/shared/pages/AuditTrail.tsx` — timeline expandível com badges por
  tipo de ação (create/update/delete/status), diff before→after com máscara
  PII (`maskAuditValue`), filtros servidor-side, busca client-side na página
  carregada, paginação por cursor ("Carregar mais") e export CSV.
- Labels traduzidos de `entity_type` vivem no mapa `ENTITY_TYPE_LABELS` da
  página; tipos novos sem label aparecem crus até alguém adicionar a tradução.
- Comportamento contratado: `docs/features/admin/audit-trail.feature`.

## Operação

- Verificar se a gravação está viva: conte eventos por ação na partição atual
  (`SELECT action, count(*) FROM audit.events WHERE created_at >= date_trunc('month', now()) GROUP BY 1 ORDER BY 2 DESC`).
- Gravação falhando silenciosamente: procurar `event=audit.write_failed` no
  Loki; o serviço continua operando.
- Cross-tenant com filtro de data aberto é varredura sequencial da partição
  ativa — use range de datas (`from`/`to`) em consultas de auditoria pesadas.
- LGPD: pedidos de apagamento não removem eventos de auditoria (5 anos de
  retenção legal); o runbook de [pedido LGPD](../operations/runbooks/lgpd-deletion-request.md)
  trata do mascaramento dos dados pessoais nas entidades, não no trail.
