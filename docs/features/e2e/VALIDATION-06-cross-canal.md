# Validação — Jornada 06 (Comunicação Cross-Canal)

Data da revalidação: 2026-07-17
Versão: 2.0 (estado autoritativo + auditoria histórica)

Documento de auditoria comparando o BDD esperado em
[06-cross-canal-suporte.feature](./06-cross-canal-suporte.feature) com a implementação
real do **frontend** (`Chamados.tsx`, `PortalChamados.tsx`, `NotificationBell.tsx`,
`Messages.tsx`) e **backend Go** (`toca-ops`, `toca-comm`, `toca-financial`).

> **Nota**: gaps já cobertos em auditorias anteriores não são repetidos.

## Revalidação de 17/07/2026 — estado autoritativo

**Estado atual:** ⚠️ tickets são transmitidos em tempo real, atribuição notifica o
responsável e comentários do portal são idempotentes e filtrados por visibilidade.
Ainda não existe, porém, uma UI administrativa para criar nota interna, o frontend
não trata todos os quatro tipos de notificação e a criação do canal de suporte não
ocorre no evento de ticket.

**Gaps residuais:** **3 🔴** (A1, A3, A4), **4 🟡** (M2, M3, M4, M5) e
**3 🟢** (B1, B2, B3).

| Capacidade revalidada | Evidência atual | Resultado |
|---|---|---|
| Visibilidade de comentários | Backend possui CommentVisibility e portal filtra/força comentários públicos; Chamados não oferece seletor de nota interna | A1 parcial |
| Atribuição realtime | Assign publica ticket.assigned; toca-comm gera notificação e WebSocket, com testes | A2 fechado |
| Tipos no NotificationBell | assigned, comment e status são tratados; ticket_created cai como notificação genérica | A3 parcial |
| Canal de suporte | Canal é garantido após deal.contract.signed, não após ticket.created como exige a jornada | A4 parcial |
| Idempotência | client_request_id é deduplicado no backend e enviado pelo portal; admin não o usa | A5 fechado, M5 residual |
| Reenvio de cobrança | Finance aciona notifyCharge, mas não há cooldown e cada chamada gera novo envio | M1 fechado, M4 residual |
| Segurança/contrato | Máquina de estados de ticket, detecção de push, metadata de anexos e naming canônico seguem pendentes | M2/M3/B1/B3 residuais |

**Evidência executável:** consulta escopada do grafo em
graphify-out/graph.json; testes aprovados em toca-ops/internal/services,
toca-ops/internal/models/ticket e toca-comm/internal/service.

> As seções seguintes preservam a auditoria inicial de 18/05/2026 para
> rastreabilidade. Inclusive a correção retroativa abaixo pertence a esse histórico;
> use a seção acima e o resumo consolidado como fonte canônica.

## 🔄 Correção retroativa de auditoria anterior

A auditoria da **Jornada 01 (A6)** reportou que `ticket_update` + `ticket_comment` **não tinham publishers WS**. Esta auditoria detalhada **revisa esse achado**:

| Evento esperado no BDD | Evento real publicado | Status |
|---|---|---|
| `ticket_update` | `ticket.created`, `ticket.status_changed` | ✅ Existe (nome diferente) |
| `ticket_comment` | `ticket.comment_added` | ✅ Existe (nome diferente) |

Os eventos **são publicados** pelo `TicketService` (toca-ops) e mapeados pelo `event_consumer` (toca-comm) para in-app notification + WebSocket broadcast (`BroadcastEventToTenantInternal` para operadores). Frontend consome via `useWsSubscription("ticket_update")` e `("ticket_comment")` — funciona.

**A divergência é apenas de naming entre BDD e implementação**. Atualizar o gap J01 A6 para "padronizar nomes" em vez de "ausente".

---

## Resumo executivo histórico (18/05/2026)

| Camada | Status | Notas |
|---|---|---|
| **WebSocket tickets (front + back)** | ✅ ~85% | Funciona; nomenclatura BDD vs backend é divergente mas operacional |
| **Atribuir / Status transitions** | ✅ ~90% | Implementado; falta evento `ticket.assigned` + validação de transição |
| **Notificação in-app (NotificationCenter)** | ⚠️ ~60% | Backend publica corretamente; **frontend não reconhece tipos de ticket** |
| **Canal de suporte vinculado ao contract** | ⚠️ ~40% | Modelo suporta vinculação; criação automática ausente |
| **Comentário público vs interno** | ❌ 0% | **Modelo `Comment` não tem `is_public`/`visibility`** — risco de vazamento de notas internas |
| **Reenvio de boleto** | ⚠️ ~50% | Funciona em Rentals.tsx; ausente em Finance.tsx |
| **Retry de mensagem** | ⚠️ ~70% | Portal tem; admin Chamados não tem; backend sem `client_request_id` para idempotência |
| **Push notification permission** | ❌ Sem detecção | Sem fallback email visível |
| **Audit trail tickets** | ⚠️ Gap herdado | `audit.Record()` não chamado (J01 A7) |

**Veredito**: Jornada 06 é **~75% funcional**. Real-time WebSocket e workflow de status estão sólidos. Gaps críticos: comentários sem distinção pública/interna (privacy issue), notificações in-app sem reconhecimento de tipo de ticket, criação automática de canais.

---

## Gaps por severidade

### 🔴 ALTA

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| A1 | **Modelo `Comment` sem `is_public`/`visibility`** — privacy issue: notas internas do operador são vistas pelo cliente | Backend ([toca-ops/.../ticket.go:68-76](toca-ops/internal/domain/ticket/ticket.go)) | 6 | Adicionar campo `is_public bool` em `Comment`. Endpoint `POST /tickets/:id/comments` aceitar flag. Cliente só recebe `is_public=true`. Frontend Chamados.tsx adicionar toggle "Comentário interno" |
| A2 | **`TicketService.Assign()` não publica evento `ticket.assigned`** | Backend ([toca-ops/.../ticket_service.go:156-173](toca-ops/internal/service/ticket_service.go)) | 4 | Publicar `ticket.assigned` em `Assign()`. Atualmente apenas persiste; sem trigger para notificar assignee |
| A3 | **NotificationCenter não reconhece tipos de ticket** | Frontend ([NotificationBell.tsx:44-66](toka/src/app/components/NotificationBell.tsx)) | 3 | Apenas `lead_assigned` e `chat_message` reconhecidos (linhas 49, 57). Adicionar handlers para `ticket_created`, `ticket_assigned`, `ticket_status_changed`, `ticket_comment_added` |
| A4 | **Canal "support" não é criado automaticamente** quando ticket é criado | Backend (toca-comm) | 5 | Modelo `Channel` suporta `entity_id=contract_id + entity_type="contract"`. Adicionar listener de `ticket.created` em toca-comm que dispare `EnsureChannelForSupport(contractID)` |
| A5 | **Comentários sem idempotência (`client_request_id`)** — retry duplica | Backend ([toca-ops/.../ticket_handler.go:45-50](toca-ops/internal/api/v1/handlers/ticket_handler.go)) | 5, 13 (variação retry) | Adicionar `client_request_id` no `AddCommentRequest`. Deduplicate no service por `(ticket_id, client_request_id, author_id)` |

### 🟡 MÉDIA

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| M1 | **Reenvio de boleto ausente em Finance.tsx** (existe em Rentals.tsx) | Frontend | 7 | Adicionar botão "Reenviar boleto" no detalhe da cobrança em /financeiro. Chamar mesmo endpoint `POST /charges/:id/notify` já implementado |
| M2 | **Detecção de permission de push ausente** + fallback email | Frontend (PortalDashboard ou app shell) | Variação push | Adicionar `Notification.permission` check ao montar app. Se "denied", configurar fallback automático para email/in-app conforme `settings:manage_notifications` |
| M3 | **Validação de transição de status ausente** — permite closed → reopened sem critérios | Backend ([toca-ops/.../ticket_service.go:116-154](toca-ops/internal/service/ticket_service.go)) | 4-11 | Adicionar máquina de estados explícita. Ex: closed só pode ir para open com motivo + role específica |
| M4 | **Reenvio de boleto sem rate limit** | Backend (toca-financial) | 7 | Múltiplas chamadas dentro de 5 min disparam múltiplos emails ao cliente. Adicionar dedupe em janela curta |
| M5 | **Retry de comentário em admin (Chamados.tsx) ausente** | Frontend | 13 (variação) | Portal tem retry; admin não. Adicionar mesmo UX em `onAddComment()` quando falha |

### 🟢 BAIXA

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| B1 | Granularidade de tipo em attachments ausente | Backend (Comment.Attachments) | 11 (variação) | Hoje só URLs. Adicionar metadata: type (photo/document/audio), size, mime |
| B2 | `BroadcastEventToTenant()` permite broadcast amplo | Backend (hub.go) | 8 | Sem evidência de uso em tickets atualmente, mas API pública que pode vazar dados |
| B3 | Naming divergente entre BDD e backend (`ticket_update` vs `ticket.created`) | Backend ou BDD | 2 | Padronizar: ou backend publica `ticket_update` ou BDD usa `ticket.*` |

---

## Auditoria detalhada por etapa

### Etapa 1 — Cliente abre chamado pelo portal ✅

- Já coberto em J07. Funciona.

### Etapa 2 — WebSocket notifica admin ✅

- **Frontend**: [Chamados.tsx:55-62](toka/src/app/pages/Chamados.tsx) — `useWsSubscription("ticket_update")` e `("ticket_comment")` recarregam lista e detalhe.
- **Backend**:
  - `ticketService.Create()` ([ticket_service.go:38-85](toca-ops/internal/service/ticket_service.go)) publica `ticket.created` via `PublishReliable`.
  - `event_consumer.go` (toca-comm) mapeia `ticket.created` → notificação in-app + `BroadcastEventToTenantInternal` (operadores).
- **Status**: Funciona. Divergência de naming (`ticket_update` no BDD vs `ticket.created` no backend) é apenas semântica.

### Etapa 3 — Notificação in-app + push para Diego ⚠️

- **Backend**: Publica notificação corretamente para operadores com `role != "cliente"`.
- **Frontend (NotificationBell)**: ❌ **Gap A3** — só reconhece `lead_assigned` e `chat_message`. Sem handlers para tipos de ticket.

### Etapa 4 — Diego atribui chamado ✅⚠️

- **Frontend**: ✅ [Chamados.tsx:80-86](toka/src/app/pages/Chamados.tsx) `onAssignToMe()` chama `ticketService.assign()`.
- **Backend**: ✅ [ticket_service.go:156-173](toca-ops/internal/service/ticket_service.go) persiste `assigned_to_id` + `assigned_to_name`. Muda status `open → assigned`.
- **Gap A2 CRÍTICO**: Não publica evento `ticket.assigned`. Outros operadores e o cliente não recebem notificação.

### Etapa 5 — Canal vinculado em /mensagens ⚠️

- **Backend modelo**: ✅ `Channel.EntityID + EntityType="contract"` permite vinculação ([message.go:29-45](toca-comm/internal/domain/message/message.go)).
- **Gap A4**: Sem criação automática quando ticket de suporte é criado. Canais hoje são manuais ou via integração externa.

### Etapa 6 — Comentário público vs interno ❌

- **Backend**: ❌ Modelo `Comment` sem campo `is_public` ([ticket.go:68-76](toca-ops/internal/domain/ticket/ticket.go)). Todos os comentários são igualmente visíveis.
- **Frontend**: Renderiza badge "Operador" ou "Cliente" mas sem distinção de visibilidade.
- **Gap A1 CRÍTICO**: Privacy issue. Notas internas (ex: "cliente é difícil") seriam visíveis no portal.

### Etapa 7 — Disparar reenvio de boleto ⚠️

- **Backend**: ✅ `POST /charges/:id/notify` funcional ([charge_service.go `NotifyWithOptions`](toca-financial/internal/service/charge_service.go)) — email + in-app + WhatsApp (Noop).
- **Frontend**:
  - ✅ Existe em [Rentals.tsx:1048-1075](toka/src/app/pages/Rentals.tsx) `handleSendChargeReminder()`.
  - ❌ **Gap M1**: ausente em Finance.tsx (página /financeiro detalhe de cobrança).
- **Gap M4**: Sem rate limit.

### Etapa 8 — Gabriela responde via Portal ✅

- Já coberto em J07. WebSocket `new_message` funciona.

### Etapa 9 — Status "Aguardando cliente" ✅

- Backend marca corretamente. Frontend exibe badge.

### Etapa 10-11 — Cliente paga, Diego resolve/fecha ✅

- Status transitions funcionais.
- **Gap M3**: Sem validação de transição (closed → reopened permitido sem critérios).

### Etapa 12 — Audit trail ⚠️

- **Frontend**: ✅ [AuditTrailPanel.tsx:74,202-203](toka/src/app/components/AuditTrailPanel.tsx) tem filtro por `entityType="ticket"`.
- **Backend**: ⚠️ **Gap herdado J01 A7** — `audit.Record()` não chamado em handlers de ticket. Sem persistência em `audit.events`.

### Variação — Manutenção com fotos ✅

- Já coberto em J04/J07. Limite 5 fotos funciona.

### Variação — Push bloqueada ❌

- **Gap M2**: Sem detecção de `Notification.permission` no portal. Sem fallback automático para email.

### Variação — Falha e retry ⚠️

- **Frontend PortalMessages**: ✅ Implementado (J07).
- **Frontend Chamados.tsx**: ❌ **Gap M5**.
- **Backend**: ❌ **Gap A5** — Sem `client_request_id` para idempotência. Retry duplica comentário.

---

## Pontos positivos

- ✅ `useWsSubscription("ticket_update")` e `("ticket_comment")` no frontend
- ✅ `ticket.created`, `ticket.status_changed`, `ticket.comment_added` publicados pelo backend
- ✅ `event_consumer.go` mapeia eventos para in-app + WS broadcast
- ✅ Hub diferencia `BroadcastEventToTenantInternal` (operadores) vs amplo
- ✅ Upload de anexos via Supabase Storage com presigned URLs
- ✅ Idempotência via `sent_externals` para notificações de cobrança
- ✅ Limite de 5 fotos para manutenção via Portal
- ✅ Workflow completo de status (open → assigned → in_progress → awaiting_client → resolved → closed)
- ✅ Frontend PortalChamados consome `ticket_update`/`ticket_comment` em tempo real

---

## Comparação cross-jornada

| Aspecto | J01 | J02 | J04 | J05 | J07 | **J06** |
|---|---|---|---|---|---|---|
| Frontend ~ % | 70% | 70% | 40% | 80% | 96% | **75%** |
| Backend ~ % | 67% | 60% | 75% | 60% | 80% | **80%** |
| Bugs frontend | 0 | 0 | 0 | 2 | 0 | **0** |
| WebSocket coverage | (gap WS J01) | — | — | — | (CORS) | **✅ corrigido** |
| Privacy issues | (audit) | — | — | — | (PII risk) | **🔴 Comments públicos** |

A Jornada 06 tem o **melhor real-time end-to-end** entre as auditadas, mas o **modelo de comentários sem privacy** é gap crítico não detectado antes.

---

## Plano de correção sugerido

### Sprint 1 — Privacy + Notification (1-2 semanas)

1. **A1**: Adicionar `is_public` em `Comment` (toca-ops) + filtro no portal + toggle no admin.
2. **A3**: NotificationCenter reconhecer tipos de ticket no frontend.
3. **A2**: Publicar `ticket.assigned` no `Assign()` (toca-ops) + handler em event_consumer.

### Sprint 2 — Canais e idempotência (1 semana)

4. **A4**: Listener de `ticket.created` em toca-comm para `EnsureChannelForSupport(contractID)`.
5. **A5**: `client_request_id` em `AddCommentRequest` + dedupe no service.
6. **M1**: Botão "Reenviar boleto" em Finance.tsx.

### Sprint 3 — Refinamentos (1 semana)

7. **M2**: Detecção de permission de push + fallback email no portal.
8. **M3**: Validação de transição de status (state machine explícita).
9. **M4**: Rate limit em `POST /charges/:id/notify`.
10. **M5**: Retry de comentário em Chamados.tsx (admin).
11. **B3**: Padronizar naming entre BDD e backend (decisão).
12. **B1**: Granularidade de attachments.

---

## Próximos passos sugeridos

1. **Priorizar A1 (privacy comments)** — risco real de vazamento de dados sensíveis.
2. **Atualizar gap J01 A6** no VALIDATION-SUMMARY: WS events existem mas com naming divergente.
3. **Continuar auditoria** das 4 jornadas restantes:
   - Jornada 03 (Roleta) — pools + SLA + qualificação
   - Jornada 08 (Portal proprietário) — repasses + IRPF
   - Jornada 09 (Multi-tenant) — isolamento por `tenant_id`
   - Jornada 10 (Auditoria + LGPD) — cobertura audit trail

---

## Anexos

- BDD: [06-cross-canal-suporte.feature](./06-cross-canal-suporte.feature)
- Auditorias anteriores: [VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md), [VALIDATION-02](./VALIDATION-02-compra-venda.md), [VALIDATION-04](./VALIDATION-04-vistoria-encerramento.md), [VALIDATION-05](./VALIDATION-05-inadimplencia.md), [VALIDATION-07](./VALIDATION-07-portal-cliente.md)
- Ticket domain: [toca-ops/internal/domain/ticket/ticket.go](../../toca-ops/internal/domain/ticket/ticket.go)
- Ticket service: [toca-ops/internal/service/ticket_service.go](../../toca-ops/internal/service/ticket_service.go)
- Event consumer: [toca-comm/internal/service/event_consumer.go](../../toca-comm/internal/service/event_consumer.go)
- Hub: [toca-comm/internal/service/hub.go](../../toca-comm/internal/service/hub.go)
- Frontend Chamados: [toka/src/app/pages/Chamados.tsx](../../toka/src/app/pages/Chamados.tsx)
- NotificationBell: [toka/src/app/components/NotificationBell.tsx](../../toka/src/app/components/NotificationBell.tsx)
