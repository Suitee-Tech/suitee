# Auditoria de Consistência e Confiabilidade Enterprise — Suitee

> **Status documental:** snapshot histórico de 14/05/2026, preservado para
> rastreabilidade. As afirmações no corpo descrevem o momento da auditoria e
> não devem ser usadas como backlog ou diagnóstico atual. Para priorização,
> prevalecem o [diagnóstico consolidado](../ANALISE_DIAGNOSTICO.md), o
> [TODO canônico](../TODO.md) e o código testado.
>
> Status original: **Auditoria inicial — 2026-05-14**
> Escopo: backend Go (12 microsserviços + Gateway), Postgres (Supabase Postgres) com RLS, RabbitMQ.
> Foco: **consistência de dados cross-service**, **confiabilidade transacional**, **isolamento multi-tenant**.

## Adendo de estado verificado em 18/07/2026

Os principais achados desta auditoria originaram implementações posteriores.
Esta tabela evita que os detalhes históricos abaixo sejam lidos como lacunas
ainda abertas:

| Tema da auditoria inicial | Estado verificado |
|---|---|
| Outbox fire-and-forget | Eventos críticos usam outbox transacional; retry/backoff, limite de tentativas, estado `FAILED`, métricas e DLQ estão implementados. |
| Webhooks de assinatura sem RLS | `signature.webhook_events` recebeu RLS em migration posterior. O checker do repositório passa 57 migrations, 60 tabelas multi-tenant, duas exceções service-only e uma tabela removida. |
| Rotas `/admin/*` públicas | `/admin/*` saiu da allowlist pública; rotas administrativas usam `RequireInternalKey` ou permissão explícita. |
| Notificações duplicadas | O consumidor de comunicação deriva IDs determinísticos por evento/destinatário e protege disparos externos com idempotência. |
| Projeções sem refresh | `property.updated` e `lead.updated` possuem subscribers no `toca-deal`; reconciliação de signers e sweep de referências lógicas também existem. |
| Bypass de owner/admin | A regra foi centralizada em `auth.IsRootProfile`/`CorePermissionProvider` e produz audit trail. |
| Cobertura RLS de produção | O hardening de 18/07 retrofitou as tabelas de negócio restantes, corrigiu `search_path`, normalizou policies e reconciliou a colisão histórica de migration sem reescrever o passado. A inspeção produtiva encontrou 67 tabelas com `tenant_id`, todas com RLS; oito tabelas sem `tenant_id`/RLS não possuem grants para `anon`/`authenticated`. |

Itens como replay automático de eventos `FAILED`, autenticação de WebSocket
sem token na query e refresh de snapshots de broker precisam ser reconfirmados
no código antes de virar trabalho. As ondas e recomendações abaixo são
mantidas como registro da decisão original, não como checklist vigente.

Esta auditoria é o produto da Passada 1 do plano de hardening enterprise. Mapeia o estado atual das projeções, dos eventos, do isolamento por tenant e da resiliência de mensageria, classifica riscos por blast radius e detectabilidade, e propõe um plano de remediação em ondas. **Não modifica código** — implementação dos fixes vem em PRs separados escopados a partir desta lista.

---

## 1. Contexto e escopo

A plataforma Suitee é um SaaS B2B de gestão imobiliária dividido em 12 microsserviços Go que se comunicam **assincronamente via RabbitMQ** e **sincronamente via clientes HTTP tipados** ([`pkg/clients/`](../../pkg/clients/)). Os dados moram em Postgres (Supabase Postgres) multi-tenant via Row-Level Security ativada por `SET LOCAL request.jwt.claims`.

Os 5 últimos commits ([`262c7e0` → `49e1a24`](https://github.com/)) corrigiram um drift de status de signers entre `toca-deal` e `toca-signature` — com `syncAllDealSignersFromContract`, email fallback e snapshot caching. Esses fixes são **sintomáticos**: revelam classes inteiras de risco ainda não auditadas em outras projeções (idempotência de eventos, ordering, eventos perdidos silenciosamente, FKs lógicas que podem quebrar, propagação correta de `tenant_id`).

Esta auditoria existe para responder duas perguntas:

1. **Quais invariantes cross-service podem quebrar hoje sem alarme?**
2. **Qual é a ordem de prioridade para corrigi-las antes da próxima sprint de hardening?**

---

## 2. Modelo de propriedade de dados — quem é dono do quê

Cada entidade tem **um único serviço dono** que detém a fonte de verdade. Os demais consomem por **projeção** (cópia eventualmente consistente) ou por **chamada síncrona** (HTTP client).

| Entidade | Serviço dono | Onde mora | Projetada em |
|---|---|---|---|
| `User`, `Account`, `Company` | `toca-auth` | [`toca-auth/internal/domain/`](../../toca-auth/internal/domain/) | Todos (via JWT claims) |
| `Property` | `toca-core` | [`toca-core/internal/domain/core/property/`](../../toca-core/internal/domain/core/property/) | `Deal`, `Rental`, `PortalLead` |
| `Lead`, `Broker`, `Roulette` | `toca-crm` | [`toca-crm/internal/domain/`](../../toca-crm/internal/domain/) | `Deal.Parties`, `Deal.BrokerParticipations`, `Rental.TenantLeadID/OwnerLeadID` |
| `Deal`, `Contract`, `Document` | `toca-deal` | [`toca-deal/internal/domain/`](../../toca-deal/internal/domain/) | `Rental.DealID/ContractID` |
| `SignatureEnvelope` | `toca-signature` | [`toca-signature/internal/domain/envelope/`](../../toca-signature/internal/domain/envelope/) | `Deal.Signers`, `Contract.Signers` ⚠️ |
| `Rental`, `Charge`, `Commission`, `Invoice`, `Payment` | `toca-financial` | [`toca-financial/internal/domain/`](../../toca-financial/internal/domain/) | (nenhuma) |
| `Inspection`, `Maintenance`, `Ticket`, `Key` | `toca-ops` | [`toca-ops/internal/domain/`](../../toca-ops/internal/domain/) | (nenhuma) |
| `Appointment` | `toca-calendar` | [`toca-calendar/internal/domain/`](../../toca-calendar/internal/domain/) | (nenhuma) |
| `Message`, `Notification` | `toca-comm` | [`toca-comm/internal/domain/`](../../toca-comm/internal/domain/) | (nenhuma) |
| `Integration`, `PortalLead`, `Sync` | `toca-portal` | [`toca-portal/internal/domain/`](../../toca-portal/internal/domain/) | (nenhuma) |

⚠️ `Deal.Signers` e `Contract.Signers` são **projeções de `SignatureEnvelope.Signers`** — esta é a relação onde o drift mais recente foi corrigido. É o **caso canônico** de risco neste sistema.

---

## 3. Inventário de projeções cross-service

Projeção = campo persistido em um serviço que duplica dado de outro serviço. Stale projection = projeção que divergiu da fonte da verdade por evento perdido, fora de ordem ou nunca emitido.

| # | Projeção | Origem (fonte de verdade) | Destino | Sincronizada por | Reconciliação | Risco |
|---|---|---|---|---|---|---|
| 3.1 | `Deal.Signers[].Status` | `signature.Envelope.Signers[].Status` | `toca-deal` | Eventos `signature.signer_*` + `envelope_*` | **Sim** — `signature_deal_sync.syncAllDealSignersFromContract` (reativo, dispara em `MoveDealStatus`) | **P1** — coberto, mas reativo apenas |
| 3.2 | `Contract.Signers[].Status` | `signature.Envelope.Signers[].Status` | `toca-deal` | Eventos `signature.signer_signed`, `signature.envelope_finished` | Idempotente via early-exit em `MarkSignedExternally` | **P1** — id-match com email fallback |
| 3.3 | `Deal.Parties[].SignStatus` | `Deal.Signers[].Status` (intra-service) | `toca-deal` | Lógica interna ao agregado | Reaplicado ao salvar Deal | Baixo |
| 3.4 | `Rental.TenantLeadID/OwnerLeadID` (snapshot do nome?) | `crm.Lead` | `toca-financial` | Evento `deal.contract.signed` no `RentalService.CreateFromDeal` | **Não há** — se Lead for renomeado, Rental fica stale | **P1** — sem mecanismo de refresh |
| 3.5 | `Rental.PropertyID` (+ snapshot de endereço?) | `core.Property` | `toca-financial` | Evento `deal.contract.signed` | **Não há** — se imóvel mudar de endereço, Rental fica stale | **P1** — sem refresh |
| 3.6 | `Deal.BrokerParticipations[]` (nome/email do broker) | `crm.Broker` | `toca-deal` | Set inicial via API | **Não há** — broker renomeado fica desatualizado | **P2** — visual; comissão usa ID |
| 3.7 | `Charge.SentByLabel` (snapshot do operador) | `auth.User` | `toca-financial` | Definido no momento da geração | **Imutável por design** (snapshot histórico) | Baixo — intencional |
| 3.8 | `Deal.OwnerHints`, `CustomerHints` (commit `8668ad6`) | `crm.Lead` | `toca-deal` | Setado na criação para bypassar CRM lookup | **Imutável** | Baixo — intencional |
| 3.9 | `PortalLead` em `toca-portal` | `crm.Lead` | `toca-portal` | Eventos `lead.*` | **Não verificado** — handler em `toca-portal/internal/subscriber.go` | **P2** — auditar |
| 3.10 | `toca-comm.inapp_notifications` (cópia de eventos) | múltiplos | `toca-comm` | Vários eventos | INSERT direto sem dedup ([§5.B](#análise-de-idempotência-por-handler)) | **P1** — notificações duplicadas em retry |

**Padrão repetido**: serviços orquestradores (`Deal`, `Rental`) carregam IDs de várias entidades-fonte, mas **só `Deal.Signers` tem mecanismo de auto-heal**. Para os demais, qualquer mudança na origem **nunca propaga** ao destino — não é um drift por evento perdido, é a **ausência total** de evento de mudança.

---

## 4. Inventário de invariantes implícitas

Estas são propriedades que o sistema **assume verdadeiras** mas que **não são enforçadas** por constraint do DB ou validação central. Quebrar uma delas geralmente causa bug visível ao usuário mas raramente para a aplicação.

| # | Invariante | Onde é assumida | Onde é aplicada hoje | Risco de quebra |
|---|---|---|---|---|
| 4.1 | `len(Deal.Signers) == len(SignatureEnvelope.Signers)` para um Contract ativo | UI da Esteira, `signersStaleAgainstContract` | Auto-heal reativo em `MoveDealStatus` | Médio — coberto reativamente |
| 4.2 | `Deal.Signers[i].Email` é único dentro de um Deal | Email fallback em `UpdateSignerStatusByIDOrEmail` | Nada o garante | Médio |
| 4.3 | Cada `Rental.DealID` aponta para Deal com status `CONVERTED` | `RentalService.CreateFromDeal` | Setado na criação; não revalidado depois | Baixo |
| 4.4 | `tenant_id` no payload de evento == `tenant_id` do contexto que processa | Subscribers em `toca-deal/internal/services/signature_subscribers.go` | RLS + `WithTenantID` no handler | Baixo — coberto |
| 4.5 | `event.EventID()` é único globalmente | Dedup via `events.processed_events` ON CONFLICT | `pkg/events/rabbitmq.go:428` | Baixo — coberto |
| 4.6 | Evento `signer_viewed` chega antes de `signer_signed` para o mesmo signer | `MarkSignerViewedExternally` | **Nada** — handler não checa status atual antes de regredir | **Alto** — pode regredir SIGNED para VIEWED |
| 4.7 | Evento `envelope_started` chega antes de `signer_*` | UI espera passar por PENDING antes de VIEWED | **Nada** — order não enforçado | Médio |
| 4.8 | `Contract.Status == SIGNED` implica `Deal.Signers` todos SIGNED | Auto-heal em `MoveDealStatus` | `syncAllDealSignersFromContract` | Baixo — coberto |
| 4.9 | `Deal.OwnerID/CustomerID` referenciam Lead que existe | CRM lookup ou OwnerHints | Soft FK — não checado em runtime | Médio — pode quebrar UI |
| 4.10 | Schema do Postgres == schema esperado pelo Go | Migrations versionadas | Migrações em `supabase/migrations/` | Baixo |

---

## 5. Inventário de eventos

### 5.A — Mapa de eventos (30+ eventos detectados em [`pkg/events/contracts/`](../../pkg/events/contracts/))

| Evento | Publisher | Consumidor(es) | EventID? | tenant_id? |
|---|---|---|---|---|
| `deal.created` | `toca-deal` | `toca-comm` | ✓ | ✓ |
| `deal.status_changed` | `toca-deal` | `toca-comm` | ✓ | ✓ |
| `deal.converted` | *(removido em 2026-09-30)* | — | — | — |
| `deal.contract.signed` | `toca-deal` | `toca-financial`, `toca-comm`, `toca-crm` | ✓ | ✓ |
| `deal.party.due_diligence.updated` | `toca-deal` | **(nenhum)** | ✓ | ✓ |
| `proposal.sent` | `toca-deal` | `toca-comm` | ✓ | ✓ |
| `proposal.responded` | `toca-deal` | `toca-comm` | ✓ | ✓ |
| `signature.requested` | `toca-deal` | `toca-signature` | ✓ | ✓ |
| `signature.envelope_started` | `toca-signature` (webhook) | `toca-deal` | ✓ | ✓ |
| `signature.signer_viewed` | `toca-signature` (webhook) | `toca-deal`, `toca-comm` | ✓ | ✓ |
| `signature.signer_signed` | `toca-signature` (webhook) | `toca-deal`, `toca-comm` | ✓ | ✓ |
| `signature.envelope_finished` | `toca-signature` (webhook) | `toca-deal` (status + PDF), `toca-comm` | ✓ | ✓ |
| `signature.refused`, `signature.expired` | `toca-signature` (webhook) | `toca-deal`, `toca-comm` | ✓ | ✓ |
| `rental.created`, `rental.charge_overdue` | `toca-financial` | `toca-comm` | ✓ | ✓ |
| `invoice.paid` | `toca-financial` | `toca-financial` (reconciliação) | ✓ | ✓ |
| `lead.created`, `lead.assigned`, `lead.status_changed`, `lead.escalated` | `toca-crm` | `toca-comm` | ✓ | ✓ |
| `lead.converted` | `toca-deal` | **(nenhum)** | ✓ | ✓ |
| `signer.invited`, `checklist.solicited` | `toca-deal` | `toca-comm` | ✓ | ✓ |
| `ticket.created`, `ticket.status_changed`, `ticket.comment_added` | `toca-ops` | `toca-comm` | ✓ | ✓ |
| `appointment.updated`, `appointment.cancelled` | `toca-calendar` | `toca-comm` | ✓ | ✓ |
| `maintenance.requested`, `maintenance.completed` | `toca-ops` | `toca-financial` | ✓ | ✓ |
| `property.captured`, `property.capturing_broker_added` | `toca-core`/`toca-crm` | (analytics, comissão) | ✓ | ✓ |

**Observação positiva**: todo evento carrega `EventID` e `tenant_id` no payload, e os subscribers em `toca-deal` propagam o `tenant_id` ao contexto antes de escrever ([`signature_subscribers.go:31`](../../toca-deal/internal/services/signature_subscribers.go)).

### 5.B — Análise de idempotência por handler

| Evento → Consumidor | Estratégia | Risco de duplicação | Risco de ordering |
|---|---|---|---|
| `signature.envelope_started` → `toca-deal.MarkEnvelopeStartedExternally` | UPDATE com check `DRAFT→PENDING` | Baixo | **Alto** — se `signer_viewed` chegar antes |
| `signature.signer_viewed` → `toca-deal.MarkSignerViewedExternally` | UPDATE para VIEWED | Médio — sem guarda | **Alto** — pode regredir SIGNED→VIEWED ([`signature_subscribers.go:42`](../../toca-deal/internal/services/signature_subscribers.go)) |
| `signature.signer_signed` → `toca-deal.MarkSignerSignedExternally` | UPDATE com guarda de status | Baixo | Médio — protegido em [`contract_service.go:655`](../../toca-deal/internal/services/contract_service.go) |
| `signature.envelope_finished` → `toca-deal.MarkSignedExternally` | Early-exit + sync signers | Baixo | Baixo — terminal |
| `deal.contract.signed` → `toca-financial` (Rental) | INSERT com dedup por `EventID` | Baixo | Baixo |
| `proposal.sent` → `toca-comm` | INSERT in-app sem dedup | **Alto** — duplica notificação | Baixo |
| `proposal.responded` → `toca-comm` | INSERT in-app sem dedup | **Alto** | Baixo |
| `ticket.created/changed/commented` → `toca-comm` | INSERT in-app sem dedup | **Alto** | Médio |
| `lead.assigned` → `toca-comm` | INSERT + WhatsApp/SMS/Email | **Crítico** — duplica também canais externos | Baixo |
| `appointment.updated` → `toca-comm` | INSERT sem dedup | **Alto** | Baixo |
| `rental.created` → `toca-comm` | INSERT com dedup por `EventID` | Baixo | Baixo |
| Subscriber consumer global | `INSERT INTO events.processed_events ON CONFLICT DO NOTHING` ([`rabbitmq.go:428`](../../pkg/events/rabbitmq.go)) | Cobre todos os subscribers que checam | — |

**Conclusão**: a dedup global existe em `events.processed_events`, **mas só funciona se o handler consultar antes de agir**. Os handlers em `toca-deal` (signature) consultam; **a maioria dos handlers em `toca-comm` não**. Resultado: notificações duplicadas em retry, mensagens externas duplicadas em retry de `lead.assigned`.

---

## 6. Análise transacional (Outbox / DLQ / Ordering / Retry)

### 6.1 ⚠️ **Achado P0: Outbox implementado mas não usado**

O arquivo [`pkg/events/outbox.go`](../../pkg/events/outbox.go) define `RabbitMQEventBus.EnqueueOutbox()` que persiste o evento em `events.outbox_events` antes de publicar, com drainer assíncrono a cada 2s. **Nenhum código de produção chama `EnqueueOutbox()`**. Verificação:

```bash
grep -rn "EnqueueOutbox" --include="*.go" .
# pkg/events/outbox.go:24:func (b *RabbitMQEventBus) EnqueueOutbox(...) — única ocorrência
```

Todos os publishes em produção usam `eventBus.Publish()` direto no RabbitMQ ([`pkg/events/rabbitmq.go:202`](../../pkg/events/rabbitmq.go)) — e **descartam o erro com `_ =`** em quase todos os call sites:

```go
// toca-deal/internal/services/deal_service.go:366 (e 14 outros call sites)
_ = s.eventBus.Publish(ctx, evt)
```

**Consequências:**
- Se o RabbitMQ estiver indisponível, **o evento é perdido silenciosamente**. Não há retry, não há persistência, nem alarme.
- Se a transação do DB faz **rollback após** o publish, há **ghost events** — RabbitMQ entrega um evento referente a estado que nunca foi commitado.
- Se a transação **commit mas o publish falha**, o estado fica gravado sem que ninguém downstream saiba — invisible drift permanente.

**Esta é a causa raiz mais provável dos drifts de signer que motivaram os fixes recentes.** Auto-heal trata o sintoma; ativar o outbox elimina o vetor.

### 6.2 DLQ — incoming

[`pkg/events/dlq_consumer.go`](../../pkg/events/dlq_consumer.go) consome a Dead-Letter Queue do RabbitMQ (`toca.events.dlx`) e persiste em `events.dlq_events`. Permite replay manual via `POST /admin/events/dlq/replay/:message_id`. **Tem dois problemas:**

- **Sem alarme nem métrica Prometheus**: a tabela cresce sem ninguém saber. Em incidente, ela só é vista por consulta SQL manual.
- **Sem job de auto-replay com backoff**: replay só por humano clicando.

### 6.3 Retry e backoff

Para mensagens consumidas (subscribers): RabbitMQ retorna `Nack(false, false)` em erro, vai para DLX. Não há retry com backoff no próprio consumer.

Para o outbox (que estaria funcionando se fosse usado): incrementa `attempts` sem teto, eventos com `attempts > N` ficam presos sem mover para DLQ.

### 6.4 Ordering

RabbitMQ é **best-effort de ordering por queue** — qualquer multi-consumer ou redelivery quebra. Handlers que assumem ordem (`signer_viewed` antes de `signer_signed`) precisam **proteção explícita por status check**, hoje implementada apenas em `MarkSignerSignedExternally`, **não** em `MarkSignerViewedExternally`. Ver [§4.6](#4-inventário-de-invariantes-implícitas).

---

## 7. Análise multi-tenant — RLS e propagação de `tenant_id`

### 7.1 Fluxo do `tenant_id` (caminho feliz)

```
JWT (Authorization: Bearer …)
  └── pkg/auth/middleware.go:176 — lê claims.AppMetadata.TenantID
      └── pkg/context: appCtx.WithTenantID(ctx, tenantID)
          └── pkg/database/postgres.go:150 (BeforeAcquire) — SET LOCAL request.jwt.claims
              └── RLS policies: USING (tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid))
```

**Bom design.** O `BeforeAcquire` garante que toda conexão tirada do pool já carrega o tenant. Pool de service-role (`DATABASE_URI_SERVICE`) é separado para operações cross-tenant (drainers, DLQ replay).

### 7.2 Cobertura RLS por schema

Schemas com RLS ativada e policies por tenant (confirmado em [`supabase/migrations/`](../../supabase/migrations/)):

| Schema | RLS coverage | Achados |
|---|---|---|
| `auth`, `comm`, `core`, `crm` (mesa principal), `deal`, `financial`, `ai`, `signature` (envelopes) | ✓ | OK |
| `signature.webhook_events` | ✗ | ⚠️ **SEM RLS** — eventos webhook visíveis cross-tenant |
| `storage.objects` | ✓ folder-based por bucket | OK |
| `events.outbox_events`, `events.dlq_events`, `events.processed_events` | (service-role) | Não acessados via JWT |

### 7.3 Subscribers — restauração de contexto

Todos os handlers de eventos em `toca-deal` extraem `tenant_id` do payload e restauram via `pkgctx.WithTenantID(ctx, tenantID)` antes de chamar service ([`signature_subscribers.go`](../../toca-deal/internal/services/signature_subscribers.go)). **Padrão correto e consistente.**

**Risco**: se um payload chegar sem `tenant_id` (ex.: evento antigo), o handler retorna silenciosamente sem escrever. Isso é seguro (não vaza), mas torna o evento perdido invisivelmente.

### 7.4 Bypass paths

- [`pkg/auth/middleware.go:262`](../../pkg/auth/middleware.go) — `/admin/*` está em `isPublicEndpoint` e **não tem auth**. Qualquer handler montado nessa raiz precisa **validar tenant_id manualmente**. Hoje há pelo menos um (`/admin/events/dlq/replay/:message_id`) que opera por `message_id` global.
- [`pkg/auth/middleware.go:459`](../../pkg/auth/middleware.go) — `userProfile == "owner" || "admin"` curto-circuita o middleware de permissão. Comentário no código admite que é um bypass. Aceitável por design, mas precisa ser **documentado e auditado em logs**.
- Internal API key (`X-Internal-Key`) bypassa JWT mas **não** bypassa permissão — service-to-service calls precisam de `RequireInternalKey()` explícito ([`toca-financial/.../routes.go:131`](../../toca-financial/)).

---

## 8. Riscos priorizados

Cada item: descrição → blast radius → detectabilidade hoje → recomendação. **P0** = corrompe dados ou vaza entre tenants. **P1** = drift visível ao usuário, auto-recuperável ou recoverable manualmente. **P2** = degradação operacional ou risco que requer condições específicas.

### 8.1 — P0 — Outbox não usado em produção; events.Publish é fire-and-forget ✅ **mitigado**

- **Detalhe**: §6.1. Publish direto ao broker sem persistência, erro silenciado com `_ =` em ~30 call sites. RabbitMQ down → eventos perdidos para sempre.
- **Blast radius**: toda a cadeia Lead→Deal→Contract→Rental e notificações. Mais grave em `signature.signer_signed`, `deal.contract.signed`, `rental.created`.
- **Detectabilidade**: ZERO. Não há métrica de publish failure, não há tabela espelho.
- **Estado atual**:
  - **Onda 1**: `EventBus.PublishReliable` wirado em 13 call sites críticos (signature.\*, deal.contract.signed, rental.created). Persiste em `events.outbox_events` e o drainer assume o publish assíncrono com retry.
  - **Onda 2**: `MaxOutboxAttempts=10`, backoff exponencial, status `FAILED` para eventos esgotados.
  - **Onda 2**: 5 séries Prometheus (`events_outbox_publish_errors_total`, `events_outbox_failed_total`, `events_outbox_pending`, `events_outbox_failed_gauge`, `events_dlq_pending`).
  - **Follow-up (concluído)**: `EnqueueOutboxInTx(ctx, tx, event)` em [`pkg/events/outbox.go`](../../pkg/events/outbox.go) — atomicidade publish+commit aplicada em **todos os 13 call sites críticos**:
    - `RentalService.CreateFromDeal` ([`toca-financial`](../../toca-financial/internal/service/rental_service.go)) — rental.created
    - `WebhookService.Process` ([`toca-signature`](../../toca-signature/internal/service/webhook_service.go)) — 6 webhooks (signer_signed, envelope_finished, envelope_started, signer_viewed, refused, expired)
    - `EnvelopeService.Reconcile` ([`toca-signature`](../../toca-signature/internal/service/envelope_service.go)) — 4 paths de reconciliação manual
    - `ContractService.SignContract` + `MarkSignedExternally` ([`toca-deal`](../../toca-deal/internal/services/contract_service.go)) — contract.signed (in-app e webhook external mark)
  - Cada repo afetado expõe `CreateInTx`/`UpdateInTx` que aceita `*sqlx.Tx` (envelope, contract, deal, rental). Services usam `pgDB.RunInTx(ctx, func(tx) { ... })` para encapsular o business write + outbox INSERT.
  - Path legado preservado (sem db wirado) para testes que usam InMemory bus; mocks atualizados em toca-deal e toca-signature.

### 8.2 — P0 — `signature.webhook_events` sem RLS

- **Detalhe**: §7.2. Schema `signature.webhook_events` não tem RLS ativada. Webhook payloads podem expor cross-tenant.
- **Blast radius**: vazamento de PII de assinantes (nome, email, telefone) entre clientes da plataforma.
- **Detectabilidade**: nenhuma — só por auditoria.
- **Recomendação**: nova migration adicionando `ENABLE ROW LEVEL SECURITY` + policy `USING (tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid))`. Coluna `tenant_id` deve ser preenchida no inserção do webhook (já está, via `webhook_service.go`).

### 8.3 — P0 — Rotas `/admin/*` sem autenticação

- **Detalhe**: §7.4. `isPublicEndpoint` em [`pkg/auth/middleware.go:262`](../../pkg/auth/middleware.go) inclui `/admin`. Endpoints como `/admin/events/dlq/replay/:message_id` aceitam qualquer chamada.
- **Blast radius**: replay de evento DLQ por qualquer agente externo → loops de notificação, regressão de estado, possível DoS.
- **Detectabilidade**: depende de WAF; localmente, nenhuma.
- **Recomendação**: remover `/admin/` da allowlist; exigir `X-Internal-Key` + permissão `events:replay`. Ou mover replay para CLI/admin UI behind JWT.

### 8.4 — P1 — Handlers em `toca-comm` sem idempotência

- **Detalhe**: §5.B. INSERTs em `inapp_notifications` e disparos externos (WhatsApp, Email, SMS) sem dedup por `EventID`.
- **Blast radius**: usuários recebem notificações duplicadas; em retry de `lead.assigned`, o broker recebe múltiplos WhatsApps.
- **Detectabilidade**: feedback do usuário; sem métrica.
- **Recomendação**: cada handler deve checar `events.processed_events` antes de agir (pattern já presente no consumer global, mas só ack — o handler pode executar 2x se há fila redelivery dentro do mesmo connection cycle). Mais robusto: ON CONFLICT por `(EventID, channel)` em `inapp_notifications`.

### 8.5 — P1 — `signature.signer_viewed` pode regredir signer SIGNED→VIEWED ✅ **mitigado**

- **Detalhe**: §5.B linha 2. Handler `MarkSignerViewedExternally` ([`signature_subscribers.go:42`](../../toca-deal/internal/services/signature_subscribers.go)) faz UPDATE sem checar status atual. Se webhook viewed chegar reordenado após signed, signer volta a VIEWED.
- **Blast radius**: UI da Esteira mostra signer pendente; auto-heal corrige na próxima transição, mas usuários veem inconsistência temporária.
- **Detectabilidade**: usuário reporta.
- **Recomendação**: guarda explícita — `if currentStatus in (SIGNED, REFUSED) { return }`. Mesma proteção que `MarkSignerSignedExternally` já tem.
- **Estado atual (auditoria revisada)**: O guard de regressão signer-level já existe em [`contract_service.go:898-901`](../../toca-deal/internal/services/contract_service.go) — a auditoria inicial não localizou esse trecho. Onda 2 adicionou uma proteção complementar contract-level (`if c.Status == StatusSigned { return }`) que cobre o caso de drift no array `Signatories[]` onde o guard signer-level seria contornado.

### 8.6 — P1 — Projeções de Lead/Property em snapshots downstream

- **Detalhe**: §3 itens 3.4 e 3.5. Após inspeção mais cuidadosa, `Rental` em `toca-financial` armazena apenas IDs (`TenantLeadID`, `OwnerLeadID`, `PropertyID`) — sem snapshot de nome/endereço — então não está sujeito a drift nesse aspecto. Os snapshots reais que podem ficar stale são:
  - `Contract.PropertyTitle` em `toca-deal` (snapshot de Property.Title no momento da criação do contrato).
  - `fiscal.OwnerName` em `toca-financial` (snapshot intencional para NFS-e/DIMOB — preservado por design para refletir dados do momento da emissão).
- **Blast radius (refinado)**: UI da Esteira / portal cliente mostra título de imóvel desatualizado se a propriedade for renomeada após o contrato; reports fiscais propositalmente capturam o momento.
- **Detectabilidade**: usuário reporta visual; sem alarme.
- **Estado atual (Onda 2 parcial)**: publishers `lead.updated` e `property.updated` foram adicionados em [`toca-crm/internal/service/lead_service.go`](../../toca-crm/internal/service/lead_service.go) e [`toca-core/internal/service/property_service.go`](../../toca-core/internal/service/property_service.go) — qualquer mudança em campos visíveis (nome/email/telefone/role do Lead; título/status/listing/endereço/preço do Property) gera evento via outbox. Subscribers que refresh-em `Contract.PropertyTitle` em `toca-deal` ficam como follow-up.
- **Recomendação restante**: implementar subscriber em `toca-deal` que escuta `property.updated`, busca contratos com `Contract.PropertyID == evt.PropertyID` e atualiza `PropertyTitle`. Idem para `lead.updated` se outros snapshots de Lead forem identificados.

### 8.7 — P1 — Outbox drainer (quando ativado) e DLQ sem retry máximo

- **Detalhe**: §6.2, §6.3. `attempts` incrementa sem teto; mensagens em DLQ ficam sem replay automático.
- **Blast radius**: backlog silencioso após qualquer falha sistêmica.
- **Detectabilidade**: nenhuma.
- **Recomendação**: `MAX_OUTBOX_ATTEMPTS = 10` → move para `events.dlq_events`. Job opcional de auto-replay com backoff exponencial (10min, 30min, 2h, 12h).

### 8.8 — P1 — DLQ sem alarme nem métricas

- **Detalhe**: §6.2. `events.dlq_events` cresce sem alerta. Sem dashboard de eventos parados.
- **Blast radius**: incidentes invisíveis até manifestação do efeito downstream.
- **Detectabilidade**: nenhuma.
- **Recomendação**: exportar contadores Prometheus de `events.dlq_events` por `event_name` e `tenant_id`. Alerta Grafana em `dlq_size > 10` por 5min.

### 8.9 — P1 — `Deal.OwnerID/CustomerID` sem FK enforçada

- **Detalhe**: §4.9. Soft FK para `crm.Lead`. Apagar um Lead deixa Deal apontando para nada.
- **Blast radius**: UI da Esteira quebra; OwnerHints é fallback parcial.
- **Detectabilidade**: erro 404 em CRM lookup ou exceção JSON.
- **Recomendação**: (a) prevenção: trigger Postgres em DELETE de Lead com Deal ativo; (b) reativo: job semanal que lista Deals com Owner/Customer fantasma.

### Recovery operacional — deals stuck no gate "Concluído"

Quando um operador reporta o sintoma "card mostra 2/2 assinados mas o botão Concluído dá toast 'todos signatários precisam assinar'", o caminho de recovery é:

1. **Inspecionar logs** do toca-deal. A partir do follow-up bug-fix de 2026-05-14 ([deal_service.go](../../toca-deal/internal/services/deal_service.go)), o auto-heal em `MoveDealStatus` agora emite linhas estruturadas com `deal=… tenant=… signer_id=… signer_email=… status=…` quando o gate falha mesmo após sync. Isso aponta exatamente qual signer não foi reconciliado.
2. **Disparar reconcile manual** via admin endpoint (requer `X-Internal-Key`):
   ```
   POST /admin/deals/{deal_id}/reconcile-signers?tenant_id={tenant_id}
   ```
   Forçar uma sync imediata via [`ReconciliationService.ReconcileSingleDeal`](../../toca-deal/internal/services/reconciliation_service.go), sem esperar o ciclo de 6h da cron.
3. **Pedir ao usuário tentar Concluído novamente** — o gate agora deve passar.
4. Se ainda falhar: o problema está no nível Contract.Signatories ⇄ Envelope.Signers (drift mais profundo). Triagem em `signature.envelopes` direto.

### 8.10 — P2 — Auto-heal é puramente reativo

- **Detalhe**: §3.1. `syncAllDealSignersFromContract` só roda em `MoveDealStatus`. Deals que nunca transicionam ficam stale indefinidamente.
- **Blast radius**: deals "esquecidos" no funil.
- **Detectabilidade**: usuário reporta.
- **Recomendação**: cron semanal `reconcile-signer-projections` que consulta `signature.envelopes` e força auto-heal para cada deal com signer PENDING e envelope FINISHED há mais de 24h.

### 8.11 — P2 — Hardcode de bypass para `owner`/`admin` no middleware ✅ **mitigado**

- **Detalhe**: §7.4. `userProfile in (owner, admin)` curto-circuita permissões.
- **Blast radius**: qualquer comprometimento de uma conta owner expõe tudo do tenant.
- **Detectabilidade**: logs de auth se houver auditoria.
- **Recomendação**: longo prazo — promover essas roles ao próprio `permissionRepo` em vez de hardcode. Imediato: garantir auditoria em todas as rotas com `RequirePermission` chamadas por owner/admin.
- **Estado atual**:
  - **Onda 3**: audit log estruturado adicionado em todo bypass (`event=auth.permission_bypass`).
  - **Follow-up (concluído)**: hardcode `userProfile == "owner" || "admin"` substituído por `auth.IsRootProfile(profile)` ([`pkg/auth/roles.go`](../../pkg/auth/roles.go)). A decisão de bypass foi **centralizada no `CorePermissionProvider.GetRolesMap`** ([`pkg/auth/core_permission_provider.go`](../../pkg/auth/core_permission_provider.go)) — qualquer caller que passar pelo provider recebe o bypass automaticamente, com a mesma audit trail. O middleware mantém um espelho do check para o caso `functional_role == ""` (owner/admin podem não ter functional_role atribuída e o catalog requer uma).
  - Test `TestIsRootProfile` pin a lista de profiles root (`owner`, `admin` case-insensitive). Tightening/loosening dispara revisão de segurança.
  - **Próxima evolução possível**: tenants poderiam definir profiles customizados além de owner/admin no catalog. Não há demanda hoje — mantido como ideia para o futuro.

### 8.12 — P2 — Bearer token em query param (WebSocket)

- **Detalhe**: §7. WebSocket aceita `?token=` na URL. Aparece em logs de proxy.
- **Recomendação**: validar que Nginx/Traefik não loga query params; ou migrar para subprotocolo de WebSocket.

### 8.13 — P2 — `Deal.BrokerParticipations` nome/email não refresh

- **Detalhe**: §3 item 3.6. Broker renomeado fica desatualizado em deals históricos.
- **Recomendação**: dashboard sempre lê de `crm.Broker` por ID quando exibe; ou consumir `broker.updated`.

---

## 9. Recomendações históricas de hardening — em ondas

> Esta seção preserva o plano original. Vários itens foram concluídos conforme
> o adendo acima; não execute a lista sem revalidar o estado atual.

### Onda 1 — Próxima sprint (P0)

1. **Ativar outbox para eventos críticos** primeiro (`signature.*`, `deal.contract.signed`, `rental.created`, `lead.assigned`). Pattern: substituir `_ = bus.Publish(ctx, evt)` por `bus.EnqueueOutbox(ctx, evt)` dentro da transação do repositório. Quando provado, expandir para todos os 30+ publish sites.
2. **Migration RLS em `signature.webhook_events`**.
3. **Fechar `/admin/*` em `isPublicEndpoint`**; exigir auth.

### Onda 2 — 2-3 sprints (P1)

4. Dedup explícita em handlers de `toca-comm` (especialmente `lead.assigned`, `proposal.sent`, `ticket.*`).
5. Guard de status em `MarkSignerViewedExternally`.
6. Métricas Prometheus em `outbox_pending`, `outbox_failed`, `dlq_size` + alertas Grafana.
7. Limite máximo de `attempts` no outbox + auto-replay com backoff.
8. Eventos `lead.updated`, `property.updated` e consumo em `toca-financial` para refresh de projeções.

### Onda 3 — Backlog técnico (P2)

9. Job semanal proativo de reconciliação de projeções (não só Deal.Signers, mas Rental snapshots).
10. Promover roles `owner`/`admin` ao permissionRepo.
11. Auditoria de WebSocket auth.
12. Cobertura de tests cross-service (hoje há `pkg/database/rls_test.go` mas pouca cobertura de fluxos completos).

---

## Apêndice A — Fluxos críticos verificados

### A.1 — `Lead → Deal → Contract → SignatureEnvelope → Rental`

```
toca-crm                  toca-deal                 toca-signature          toca-financial
   │                          │                          │                       │
   ├─ POST /leads             │                          │                       │
   │  (Lead criado)           │                          │                       │
   ├─ lead.created ──────────► (handler em toca-deal?) ──┐                       │
   │                          │                          │                       │
   │                          ├─ POST /deals             │                       │
   │                          │  (Deal criado, Parties)  │                       │
   │                          ├─ POST /contracts         │                       │
   │                          │  (Contract DRAFT)        │                       │
   │                          ├─ signature.requested ──► (Envelope criado)       │
   │                          │                          │                       │
   │                          ◄── signature.envelope_started ──┐                 │
   │                          │  (Contract → PENDING_SIGNATURE)│                 │
   │                          ◄── signature.signer_viewed ─────┤                 │
   │                          ◄── signature.signer_signed ─────┤  ⚠️ ordering!    │
   │                          ◄── signature.envelope_finished ─┘                 │
   │                          │  (Contract → SIGNED + sync signers)              │
   │                          ├─ deal.contract.signed ──────────────────────────►│
   │                          │  (transição CONVERTED)                   (Rental criado)
   │                          │                                                  │
   │                                                                rental.created → toca-comm
```

**Pontos críticos verificados:**

- ✓ `tenant_id` propagado em cada evento e restaurado em cada handler.
- ✓ Auto-heal de signers ativo em `MoveDealStatus`.
- ✗ Publish é fire-and-forget — qualquer falha de RabbitMQ entre `toca-signature` e `toca-deal` corrompe o fluxo silenciosamente.
- ✗ Reordenação de eventos `signature.signer_*` regride status.

### A.2 — `Property (Core) → Deal → Rental`

```
toca-core              toca-deal            toca-financial
   │                       │                      │
   ├─ POST /properties     │                      │
   ├─ property.captured ──►(no-op em toca-deal)   │
   │                       ├─ POST /deals (link PropertyID)
   │                                              │
   │                       └─ deal.contract.signed ──► Rental.PropertyID = X (snapshot)
   │                                              │
   ├─ PATCH /properties/X — endereço mudou        │
                                              (Rental fica stale, nenhum evento)
```

⚠️ **Rental.PropertyID é apenas um ID; relatórios financeiros que dependem de endereço ficam stale.** Não há evento `property.updated`.

### A.3 — `Lead (CRM) → Account (Auth) — conversão de lead em cliente`

Conforme [§2](#2-modelo-de-propriedade-de-dados--quem-é-dono-do-quê) e [§3](#3-inventário-de-projeções-cross-service): `Lead.AccountID` aponta para Account criado em `toca-auth`. Fluxo não auditado em profundidade nesta passada — deixar para Onda 3 se priorizado.

---

## Apêndice B — Métricas e alertas faltantes para detectar drift

Hoje há logging stderr (`log.Printf`) e métricas básicas Prometheus no Gateway. Para detectar os drifts catalogados, faltam:

| Métrica/alerta | Cobertura proposta | Severidade |
|---|---|---|
| `outbox_pending_count` (gauge) | Por serviço; alerta se > 100 por 5min | P0 |
| `outbox_failed_publish_total` (counter) | Por evento; alerta em qualquer increment > 0 | P0 |
| `dlq_size` (gauge) | Por `event_name`, `tenant_id`; alerta > 10 | P1 |
| `signer_projection_drift_total` (counter) | Incrementar em `signersStaleAgainstContract == true` | P1 |
| `event_handler_duration` (histogram) | Por evento; útil para latência | P2 |
| `auth_admin_bypass_total` (counter) | Cada vez que `userProfile in (owner,admin)` curto-circuita permissão | P2 |
| `webhook_signature_event_age` (histogram) | `now - received_at` em `signature.webhook_events`; detecta atraso de processing | P2 |

---

## Referências de arquivos

- Eventos: [`pkg/events/contracts/`](../../pkg/events/contracts/), [`pkg/events/outbox.go`](../../pkg/events/outbox.go), [`pkg/events/dlq_consumer.go`](../../pkg/events/dlq_consumer.go), [`pkg/events/rabbitmq.go`](../../pkg/events/rabbitmq.go)
- Multi-tenancy: [`pkg/context/context.go`](../../pkg/context/context.go), [`pkg/database/postgres.go`](../../pkg/database/postgres.go), [`pkg/auth/middleware.go`](../../pkg/auth/middleware.go)
- Auto-heal pattern (modelo): [`toca-deal/internal/services/signature_deal_sync.go`](../../toca-deal/internal/services/signature_deal_sync.go), [`toca-deal/internal/services/contract_service.go`](../../toca-deal/internal/services/contract_service.go)
- Subscribers (modelo de propagação de tenant): [`toca-deal/internal/services/signature_subscribers.go`](../../toca-deal/internal/services/signature_subscribers.go)
- Migrations RLS: [`supabase/migrations/`](../../supabase/migrations/)
- Doc de eventos pré-existente (revisão recomendada à luz desta auditoria): [`docs/architecture/integracao-eventos.md`](./integracao-eventos.md)
