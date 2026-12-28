# Validação — Jornada 01 (Captação → Locação operacional)

Data da revalidação: 2026-07-17
Versão: 2.0 (estado autoritativo + auditoria histórica)

Documento de auditoria comparando o BDD esperado em
[01-captacao-a-locacao.feature](./01-captacao-a-locacao.feature) com a implementação
real do **frontend** (`toka/`), **backend Go** (`toca-*`), **schema DB** (`supabase/`)
e aspectos transversais (WebSocket + Audit Trail).

## Revalidação de 17/07/2026 — estado autoritativo

**Estado atual:** ⚠️ executável apenas com exceções conhecidas. A integração com
portais, a conversão automática do proprietário, os gates de avanço do deal, o aceite
de lead, o polling de assinatura e os principais eventos realtime existem. A entrada
pública de leads, o webhook PIX e parte da cobertura de auditoria continuam impedindo
que a jornada seja considerada integralmente automática e rastreável.

**Gaps residuais:** **2 🔴** (A1, A7), **4 🟡** (M2, M3, M7, M8) e
**3 🟢** (B2, B3, B4).

| Capacidade revalidada | Evidência atual | Resultado |
|---|---|---|
| Publicação em portais | toca-portal expõe feed público, webhook, sync autenticado, histórico e estatísticas | A2 fechado |
| Captação → cliente | LeadService.HandlePropertyCapturedConvert e testes da assinatura CRM | A3 fechado |
| Avanço do deal | UpdateStatusAuthorized valida proposta aceita, partes completas e cônjuge | A4 fechado |
| Lead e tickets realtime | lead_assigned e os eventos de ticket chegam ao toca-comm e ao WebSocket interno | A5/A6 fechados |
| Assinatura e proposta | ContractDetails faz polling enquanto pendente e proposal_update é transmitido | M1/M4 fechados |
| Auditoria crítica | deal, CRM e financeiro têm cobertura ampla; criação de imóvel e aprovação de repasse ainda não são uniformes | A7 residual |
| Documentos e lead status | upload gera evento/in-app, mas não há broadcast document_uploaded; lead_status_changed não leva actor_user_id | M7/M8 residuais |

**Evidência executável:** consulta escopada do grafo em
graphify-out/graph.json; testes de toca-crm/internal/service,
toca-deal/internal/services e toca-deal/internal/handlers aprovados nesta revalidação.
O webhook PIX não foi inferido: as migrações registram que nunca foi conectado e o
fluxo atual ainda depende de conciliação manual.

> As seções seguintes preservam a auditoria inicial de 18/05/2026 para
> rastreabilidade. Seus percentuais e recomendações não representam o estado atual;
> use a seção acima e o resumo consolidado como fonte canônica.

## Resumo executivo histórico (18/05/2026)

| Camada | Status | Notas |
|---|---|---|
| **Frontend (React)** | ~70% funcional | Gaps em form público, integração com portais externos, polling Clicksign, timeline de atividades |
| **Backend (Go)** | ~67% funcional | Validações de transição de deal incompletas, WebSocket desconectado, webhook PIX ausente, convert automático faltando |
| **Schema DB** | 100% pronto | `audit.events` particionada por mês, com índices e RLS adequados |
| **WebSocket** | 9/11 eventos cobertos | `ticket_update` e `ticket_comment` sem publishers |
| **Audit Trail** | UI completa, persistência parcial | `audit.Record()` ausente em vários handlers críticos |
| **LGPD / PII** | ⚠️ Não confirmado | Masking não rastreado em chamadas `audit.Snapshot()` |

**Veredito**: a jornada é **executável de ponta a ponta** com **intervenção manual em 4 pontos**
(convertToClient, validações de negócio, WebSocket lead_assigned e webhook PIX). Para produção
sem intervenção, ~10 itens precisam de implementação ou correção.

---

## Gaps por severidade

### 🔴 ALTA — Bloqueia ou compromete a jornada

| # | Gap | Camada | Etapa | Recomendação |
|---|---|---|---|---|
| A1 | Formulário público para lead tenant não existe em `/toka` | Frontend | 4 | Confirmar se existe em domínio público separado (não-app) ou implementar landing pública |
| A2 | Integração com portais externos (Vivareal, etc.) é stub | Backend (toca-core) | 3 | Implementar `PropertyService.PublishToExternalPortals()` como listener de `property.status.changed (ADVERTISED)` |
| A3 | `convertToClient()` não acontece automaticamente | Backend (toca-crm) | 2 | Adicionar listener de `property.captured` em toca-crm que dispare `LeadService.ConvertToClient(ownerLeadId)` |
| A4 | Validações de negócio em `moveDeal` ausentes | Backend (toca-deal) | 9 | Implementar checks: `proposal_not_approved`, `parties_pending`, `spouse_missing` em `dealService.UpdateStatus` |
| A5 | WebSocket `lead_assigned` desconectado | Backend (toca-comm + toca-crm) | 5 | Wire publisher em `lead_roulette_service.AssignByRoulette()` → `hub.BroadcastEvent("lead_assigned", payload)` |
| A6 | `ticket_update` + `ticket_comment` sem WS | Backend (toca-ops/toca-support) | (transversal) | Publicar eventos no event bus quando ticket muda; expor via toca-comm para WS |
| A7 | `audit.Record()` ausente em handlers críticos | Backend (toca-deal, toca-crm, toca-core, toca-financial) | 16 | Adicionar chamadas em: `CreateDeal`, `UpdateDealStatus`, `CreateLead`, `CreateProperty`, `MarkChargePaid`, `Approve/ProcessTransfer` |

### 🟡 MÉDIA — UX prejudicada ou risco de compliance

| # | Gap | Camada | Etapa | Recomendação |
|---|---|---|---|---|
| M1 | Polling Clicksign de 15s não existe | Frontend (toka/services/signature) | 12 | Validar que webhooks cobrem 100% dos casos; se sim, atualizar BDD; senão, implementar polling em `ContractDetails.tsx` |
| M2 | PII masking não confirmado em audit | Backend (pkg/audit + pkg/pii) | 16 | Validar que `pkg/pii.MaskForLog()` é chamado antes de `audit.Snapshot()` em CPF, email, telefone, dados bancários |
| M3 | Webhook PIX (banco) não encontrado | Backend (toca-financial) | 14 | Implementar `POST /webhooks/pix` que dispara `chargeService.markPaid()` |
| M4 | `proposal_update` não publica WS | Backend (toca-deal) | 9 | Adicionar publish após `AcceptMyDealProposal` e mudanças de proposta |
| M5 | Aceitar/Rejeitar lead UI ambígua | Frontend (toka) | 6 | Verificar se notificação tem CTA explícito ou só badge; adicionar fluxo claro |
| M6 | Timeline "Atividades" em LeadDetails | Frontend (toka) | 6 | Verificar `LeadDetails.tsx` tab "Atividades" — se ausente, implementar entries: ligação, reunião, email, WhatsApp, nota |
| M7 | `document_uploaded` sem publisher WS | Backend (toca-deal/portal) | 10 | Publicar evento ao receber upload no `UploadMyChecklistItem` |
| M8 | `lead_status_changed` payload incompleto | Backend (toca-crm) | 5 | Enriquecer com `actor_user_id` para suprimir toast próprio (mesmo padrão de `deal_status_changed`) |

### 🟢 BAIXA — Cosmético ou divergência menor

| # | Gap | Camada | Etapa | Recomendação |
|---|---|---|---|---|
| B1 | Toast genérico vs personalizado com nome | Frontend (LeadsContext) | 1 | Trocar "Lead criado com sucesso" por "Lead "{nome}" criado com sucesso!" |
| B2 | Toast "Captação registrada" vs "Captação criada" | Frontend (CaptacaoWizard) | 2 | Alinhar verbo (BDD esperado: "criada") ou atualizar BDD |
| B3 | Labels "Criacao", "Edicao" sem acentos | Frontend (AuditTrail) | 16 | Adicionar acentos: "Criação", "Edição" |
| B4 | Confirmação visual de `convertToClient` ausente | Frontend (CaptacaoWizard) | 2 | Adicionar toast extra "Proprietário cadastrado como cliente" |

---

## Auditoria detalhada por etapa

### Etapa 1 — Captação de imóvel (lead proprietário) ✅⚠️

- **Frontend**: [Leads.tsx](toka/src/app/pages/Leads.tsx) + [LeadsContext.tsx](toka/src/app/context/LeadsContext.tsx:399) — funcional, `role = "owner"` atribuído.
- **Backend**: [toca-crm/.../lead_handler.go:101-150](toca-crm/internal/api/v1/handlers/lead_handler.go) `LeadHandler.Create()` com suporte a Role.
- **Gap (B1)**: Toast sem nome personalizado.

### Etapa 2 — CaptacaoWizard ✅⚠️

- **Frontend**: [CaptacaoWizard.tsx](toka/src/app/components/CaptacaoWizard.tsx) — funcional, 5 steps.
- **Backend**: [toca-core/.../captacao_handler.go:67-129](toca-core/internal/api/v1/handlers/captacao_handler.go) `Capturar()` com outbox `property.captured`.
- **Gap (A3)**: `convertToClient(ownerLeadId)` requer chamada manual via `POST /leads/:id/convert`. Não é disparado automaticamente pelo evento `property.captured`.
- **Gap (B2, B4)**: Verbo do toast + ausência de confirmação visual.

### Etapa 3 — Promover ao portfólio e anunciar ⚠️

- **Frontend**: [PropertyDetails.tsx](toka/src/app/pages/PropertyDetails.tsx) e [CaptacoesPage.tsx](toka/src/app/pages/CaptacoesPage.tsx) — funcionais.
- **Backend**: `property_handler.go` existe mas SEM listener para publicação em portais externos.
- **Gap (A2)**: Nenhum handler de integração com Vivareal/Imóvel Rápido/etc. encontrado.

### Etapa 4 — Lead de locação via formulário público ❌

- **Frontend**: SEM rota pública em `/toka` para captura.
- **Gap (A1)**: Crítico. Confirmar se a estratégia é landing externa (site institucional) ou se a SPA deve ter rota pública.

### Etapa 5 — Roleta distribui lead 🟡

- **Frontend**: [LeadsContext.tsx:178-226](toka/src/app/context/LeadsContext.tsx) consome WebSocket `lead_assigned`.
- **Backend**: [toca-crm/.../lead_roulette_service.go](toca-crm/internal/service/lead_roulette_service.go) `AssignByRoulette()` publica `LeadAssignedEvent` via RabbitMQ.
- **Gap (A5)**: WebSocket hub em `toca-comm` NÃO consome esse evento e NÃO faz broadcast para clientes web. Atualmente é via push notification apenas.
- **Gap (M8)**: Payload de `lead_status_changed` incompleto.

### Etapa 6 — Aceitar lead e fazer primeiro contato 🟡

- **Gap (M5)**: Fluxo de "aceitar" não explicitamente mapeado na UI.
- **Gap (M6)**: Aba "Atividades" em `LeadDetails.tsx` precisa ser confirmada.

### Etapa 7 — Agendar visita ✅

- **Frontend**: [Calendar.tsx](toka/src/app/pages/Calendar.tsx) funcional.
- **Backend**: [toca-calendar](toca-calendar/) endpoints `POST /appointments` e `GET /deals/:id/appointments` OK.
- **Notas**: Notificações de email/WhatsApp ao lead dependem de toca-comm (não auditado em profundidade).

### Etapa 8 — Criar deal na esteira ✅

- **Frontend**: [Esteira.tsx](toka/src/app/pages/Esteira.tsx) funcional.
- **Backend**: [toca-deal/.../routes.go](toca-deal/internal/api/v1/routes/routes.go) `POST /deals` funcional, valida lead/property.

### Etapa 9 — Proposta enviada e aceita 🟡

- **Frontend**: [PortalDealDetail.tsx:238-246](toka/src/apps/portal/pages/PortalDealDetail.tsx) usa `acceptProposal()`.
- **Backend**: [toca-deal](toca-deal/) `AcceptMyDealProposal` muda status para ACCEPTED.
- **Gap (M4)**: Após accept, **`proposal_update` WebSocket NÃO é publicado**, então colaboradores não veem em tempo real.

### Etapa 10 — Documentação ✅⚠️

- **Frontend**: [DocumentationTab.tsx](toka/src/app/components/esteira/DocumentationTab.tsx) funcional.
- **Backend**: `UploadMyChecklistItem` no toca-deal funcional.
- **Gap (M7)**: `document_uploaded` não publicado para WebSocket.

### Etapa 11 — Aprovação de análise ✅

- Permissão `deals:approve` validada em [Esteira.tsx:661-662](toka/src/app/pages/Esteira.tsx).
- Backend valida no handler `UpdateStatus` mas NÃO os 3 erros específicos do BDD (proposal_not_approved, parties_pending, spouse_missing).
- **Gap (A4)**: Validações de domínio ausentes.

### Etapa 12 — Contrato + Clicksign ✅⚠️

- **Frontend**: [ContractTab.tsx](toka/src/app/components/esteira/ContractTab.tsx) + `signature.service.ts` funcionais.
- **Backend**: [toca-signature](toca-signature/) com webhook handler completo, status transitions OK.
- **Gap (M1)**: BDD menciona polling de 15s. Implementação real usa **webhook apenas**. Necessário decidir se polling é mesmo necessário ou atualizar BDD.

### Etapa 13 — Gerar parcelas ✅

- **Backend**: [toca-financial/.../event_handler.go](toca-financial/internal/service/event_handler.go) `ContractSignedEventHandler` cria parcelas automaticamente. Atomic insert via outbox.

### Etapa 14 — Cliente paga via PIX ✅⚠️

- **Frontend**: [PortalFinance.tsx](toka/src/apps/portal/pages/PortalFinance.tsx) `openPayment()` funcional.
- **Backend**: `chargeService.markPaid()` existe.
- **Gap (M3)**: Webhook `POST /webhooks/pix` do banco **não encontrado** em toca-financial. Sem callback, o pagamento depende de marcação manual.

### Etapa 15 — Repasse ao proprietário ✅

- **Frontend**: [Rentals.tsx](toka/src/app/pages/Rentals.tsx) + [transfer.service.ts](toka/src/app/services/transfer.service.ts) funcionais.
- **Backend**: `transferService` existe com endpoints create/approve/process.

### Etapa 16 — Audit Trail ✅⚠️

- **Schema**: [audit.events particionada](supabase/migrations/20260515120200_create_audit_schema.sql), RLS por tenant, índices adequados.
- **Frontend**: [AuditTrail.tsx](toka/src/app/pages/AuditTrail.tsx) e [AuditTrailPanel.tsx](toka/src/app/components/AuditTrailPanel.tsx) com filtros, export CSV/PDF.
- **Gap (A7)**: Em handlers críticos (Deal, Lead, Property, Charge, Transfer), `audit.Record()` é raramente chamado. Eventos publicados via outbox NÃO garantem persistência em `audit.events`.
- **Gap (M2)**: Confirmação de uso de `pkg/pii.MaskForLog()` antes de `audit.Snapshot()` pendente.

---

## Auditoria de eventos WebSocket

| Evento | Origem (Go) | Consumidor (React) | Status |
|---|---|---|---|
| `lead_assigned` | ✅ `lead_roulette_service.AssignByRoulette` | ❌ Hub não retransmite (apenas InApp) | ⚠️ A5 |
| `deal_created` | ✅ `HandleDealCreated` (event_handler.go:27-87) | ✅ `useEsteiraRealtimeSync:49-52` | ✅ |
| `deal_status_changed` | ✅ via event bus | ✅ `handleDealStatusChanged` (suprime toast próprio) | ✅ |
| `deal_contract_signed` | ✅ `HandleDealContractSignedConvert` | ✅ `handleDealEvent:85` | ✅ |
| `proposal_update` | ⚠️ Consumer em toca-comm; deal service não publica | ✅ Handler:86 | ⚠️ M4 |
| `checklist_solicited` | ✅ Event consumer | ✅ Handler:87 | ✅ |
| `signature_update` | ✅ BroadcastEventToTenant | ✅ Handler:88 | ✅ |
| `ticket_update` | ❌ Não publicado | ✅ Handler em Chamados.tsx | ❌ A6 |
| `ticket_comment` | ❌ Não publicado | ✅ Handler em Chamados.tsx | ❌ A6 |
| `new_message` | ✅ `BroadcastMessage` (hub.go:118-152) | ✅ Messages.tsx | ✅ |
| `lead_status_changed` | ⚠️ Payload sem actor_user_id | ✅ PortalLeads + LeadsContext | ⚠️ M8 |

**Reliability (frontend)**:
- ✅ Dedupe 60s ([wsManager.ts:35-50](toka/src/app/lib/ws/wsManager.ts))
- ✅ Backoff exponencial até 30s
- ✅ Reconnect automático

---

## Auditoria de Audit Trail

**Schema** (`audit.events`, [migration](supabase/migrations/20260515120200_create_audit_schema.sql)):
- Colunas: `id, tenant_id, actor_id, actor_type, action, entity_type, entity_id, before, after, metadata, created_at`
- Particionada por mês
- Índices: `(tenant_id, created_at DESC)`, `(entity_type, entity_id, created_at DESC)`, `(actor_id, created_at DESC)`
- RLS: SELECT pelo tenant do JWT; INSERT via service pool (service role)

**Frontend** (filtros e exportação):
- ✅ 25 itens/página, paginação
- ✅ Filtros: ação, entidade, usuário, período, busca full-text
- ✅ Export CSV com BOM + separador `;`
- ✅ Export PDF via popup de impressão
- ✅ Diff visual com setas (old → new)

**Persistência** (`pkg/audit/audit.go`):
- API: `Record()`, `Snapshot()`, `Diff()`, `ListByEntity()`
- ⚠️ **Gap (A7)**: Em handlers críticos, `audit.Record()` é raramente chamado:
  - `CreateDeal`, `UpdateDealStatus` → ❌ não registra
  - `CreateLead` → ❌ não registra
  - `CreateProperty` → ❌ não registra
  - `MarkChargePaid` → ❌ não registra
  - `Approve/ProcessTransfer` → ❌ não registra
- Para garantir trilha completa, recomenda-se:
  1. Adicionar `audit.Record()` em cada handler de mutação.
  2. OU usar trigger SQL que popule `audit.events` a partir de mudanças no banco.
  3. OU criar listener genérico do outbox que persista em `audit.events`.

**LGPD**:
- ⚠️ **Gap (M2)**: `pkg/pii.MaskForLog()` existe (mencionado em [audit.go:17-20](pkg/audit/audit.go)) mas chamadas concretas não foram verificadas.
- Risco: emails, telefones e CPFs podem estar armazenados em texto plano em `audit.events` por 5 anos (período de retenção).
- **Ação**: auditar todas as chamadas `audit.Snapshot()` para confirmar que campos sensíveis passam por `MaskForLog()`.

---

## Plano de correção sugerido (priorizado)

### Sprint 1 — Bloqueios e fluxo automático (1-2 semanas)

1. **A3**: Listener `property.captured` em toca-crm que dispara `convertToClient(ownerLeadId)` automaticamente.
2. **A4**: Implementar validações `proposal_not_approved`, `parties_pending`, `spouse_missing` em [deal_service.go `UpdateStatus`](toca-deal/internal/services/deal_service.go).
3. **A5**: Wire `lead_roulette_service` → `hub.BroadcastEvent("lead_assigned", payload)` em toca-comm.
4. **A6**: Publicar `ticket.updated` e `ticket.comment.created` no event bus em toca-ops/toca-support.

### Sprint 2 — Integrações externas (1-2 semanas)

5. **A2**: Implementar `PropertyService.PublishToExternalPortals()` como listener de `property.status.changed (ADVERTISED)`. Suportar pelo menos 1 portal (Vivareal).
6. **M3**: Implementar `POST /webhooks/pix` em toca-financial. Cobrança paga via webhook do banco.
7. **A1**: Decisão estratégica — landing pública separada OU rota pública na SPA. Implementar conforme escolha.

### Sprint 3 — Observabilidade e compliance (1 semana)

8. **A7**: Adicionar `audit.Record()` em handlers críticos OU implementar listener genérico do outbox que persista em `audit.events`.
9. **M2**: Auditar `pkg/audit.Snapshot()` para garantir `pkg/pii.MaskForLog()` antes de persistir. Adicionar testes.
10. **M4, M7, M8**: Publicar `proposal_update`, `document_uploaded` e enriquecer `lead_status_changed` com `actor_user_id`.

### Sprint 4 — UX e cosméticos (1 semana)

11. **M1**: Decisão sobre polling Clicksign 15s — implementar ou atualizar BDD.
12. **M5, M6**: Esclarecer fluxo de aceitar lead + confirmar timeline de atividades em LeadDetails.
13. **B1, B2, B3, B4**: Correções cosméticas de toasts e labels.

---

## Próximos passos sugeridos

1. **Revisar este documento** com o time e priorizar as correções.
2. **Auditar próximas jornadas** seguindo o mesmo padrão:
   - Jornada 02 (Compra e venda) — validar comissão, NFS-e, DIMOB.
   - Jornada 05 (Inadimplência) — validar régua automática + acionamento de garantia + judicial.
   - Jornada 07 (Portal cliente completo) — validar OTP, assinatura via ClicksignWidget, autosave perfil.
3. **Criar tickets/issues** para cada item de severidade ALTA com base nesta auditoria.
4. **Implementar testes E2E Playwright** para os fluxos críticos após correções.

---

## Anexos

- BDD de referência: [01-captacao-a-locacao.feature](./01-captacao-a-locacao.feature)
- Schema audit: [supabase/migrations/20260515120200_create_audit_schema.sql](../../supabase/migrations/20260515120200_create_audit_schema.sql)
- Pkg audit: [pkg/audit/audit.go](../../pkg/audit/audit.go)
- Hub WebSocket: [toca-comm/internal/service/hub.go](../../toca-comm/internal/service/hub.go)
- Frontend WS manager: [toka/src/app/lib/ws/wsManager.ts](../../toka/src/app/lib/ws/wsManager.ts)
