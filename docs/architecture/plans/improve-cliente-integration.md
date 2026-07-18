# Plano: Interface do Cliente End-to-End

## Status

Este documento é um plano. O repositório atualmente usa Postgres (frequentemente Supabase Postgres) como banco; referências ao banco anterior devem ser adaptadas para Postgres/JSONB.

## Contexto

A plataforma Suitee/TOCA tem a maioria das funcionalidades estruturadas (models, routes, páginas), mas muitas **não funcionam ponta a ponta** entre operador e cliente. O objetivo é fazer todas as features funcionarem bidirecionalmente, com comunicação assíncrona via eventos (RabbitMQ) e atualizações em tempo real (WebSocket).

**Estado Atual:**
- Auth do portal (OTP) funciona
- Esteira digital e propostas funcionam parcialmente (sem notificações real-time para o cliente)
- Messaging funciona mas sem polish (sem read receipts, typing indicators no portal)
- PortalLeads é um skeleton com `any[]`
- Chamados do operador é uma tabela básica sem detail view, sem thread de comentários, sem workflow completo
- PortalChamados cria maintenance tickets mas sem acompanhamento detalhado
- toca-ops conecta ao RabbitMQ mas NÃO inicia consumers de eventos
- toca-comm só consome 4 eventos (deal.created, client.ticket.created, client.appointment.requested, client.document.uploaded)
- Eventos como deal.status_changed, proposal.sent, proposal.responded NÃO são consumidos para notificar o portal
- Calendar é unidirecional (cliente pede, operador vê, mas operador não notifica cliente de mudanças)

---

## Fase 1: Infraestrutura de Eventos (Fundação)

Pré-requisito para todas as outras fases. Expandir o barramento de eventos para suportar notificações bidirecionais.

### 1.1 Novos contratos de eventos

**Arquivo:** `pkg/events/contracts/ticket_events.go` (novo)
- `TicketCreatedEvent` — { ticket_id, deal_id, tenant_id, customer_account_id, type, category, subject }
- `TicketStatusChangedEvent` — { ticket_id, deal_id, tenant_id, old_status, new_status, customer_account_id, assigned_to_id }
- `TicketCommentAddedEvent` — { ticket_id, tenant_id, comment_id, author_id, author_type ("operator"|"client") }

**Arquivo:** `pkg/events/contracts/proposal_events.go` (novo)
- `ProposalSentEvent` — { deal_id, tenant_id, proposal_id, value, customer_account_ids[] }
- `ProposalRespondedEvent` — { deal_id, tenant_id, proposal_id, action ("accepted"|"rejected"|"counter_offer"), customer_account_id }

**Arquivo:** `pkg/events/contracts/calendar_events.go` (novo)
- `AppointmentUpdatedEvent` — { appointment_id, deal_id, tenant_id, status, date, customer_account_id }
- `AppointmentCancelledEvent` — { appointment_id, deal_id, tenant_id, reason, customer_account_id }

### 1.2 Enriquecer eventos existentes

**Arquivo:** `toca-deal/internal/services/deal_service.go`
- Em `UpdateStatus()`: incluir `customer_account_ids[]` no evento `deal.status_changed` (extrair de `deal.Signers`)
- Em `AddProposal()`: publicar novo evento `proposal.sent`
- Em `AcceptMyDealProposal()`: publicar `proposal.responded` com action=accepted
- Em `RejectMyDealProposal()`: publicar `proposal.responded` com action=rejected/counter_offer

### 1.3 Novos consumers no toca-comm

**Arquivo:** `toca-comm/internal/service/event_consumer.go` — expandir `Start()`:

| Evento | Ação |
|--------|------|
| `deal.status_changed` | Notificação in-app + WebSocket para customer_account_ids |
| `proposal.sent` | Notificação in-app + WebSocket "Nova proposta recebida" |
| `proposal.responded` | Notificação in-app + WebSocket para operadores do deal |
| `ticket.status_changed` | Notificação in-app + WebSocket para client e operador |
| `ticket.comment_added` | Notificação in-app + WebSocket para a outra parte |
| `appointment.updated` | Notificação in-app + WebSocket para cliente |
| `appointment.cancelled` | Notificação in-app + WebSocket para cliente |

### 1.4 WebSocket event types

**Arquivo:** `toka/src/app/lib/ws/wsManager.ts` — já suporta wildcard subscriptions. Os novos event types serão:
- `deal_status_changed`
- `proposal_update`
- `ticket_update`
- `ticket_comment`
- `appointment_update`

---

## Fase 2: Sistema de Chamados/Tickets (Build Completo)

**A feature que o usuário disse estar "não implementada de jeito nenhum."** Atualmente existe apenas maintenance tickets básicos. Precisamos de um sistema de chamados completo.

### 2.1 Novo domínio no toca-ops

**Arquivo:** `toca-ops/internal/domain/ticket/ticket.go` (novo)
```
TicketType: "support" | "maintenance" | "billing" | "documentation" | "general"
TicketStatus: "open" | "assigned" | "in_progress" | "awaiting_client" | "resolved" | "closed"
TicketPriority: "low" | "medium" | "high" | "urgent"

Ticket {
  ID, TenantID, DealID, PropertyID
  Type, Category, Subject, Description
  Status, Priority
  RequesterAccountID, RequesterName, RequesterEmail
  AssignedToID, AssignedToName
  Comments []Comment
  CreatedAt, UpdatedAt, ResolvedAt, ClosedAt
}

Comment {
  ID, AuthorID, AuthorName, AuthorType ("client"|"operator")
  Content string
  Attachments []string
  CreatedAt
}
```

**Arquivo:** `toca-ops/internal/domain/ticket/repository.go` (novo) — interface do repositório

**Arquivo:** `toca-ops/internal/repository/ticket_postgres.go` (novo) — implementação Postgres

### 2.2 Service layer

**Arquivo:** `toca-ops/internal/service/ticket_service.go` (novo)
- `Create(ctx, req)` — criar ticket + publicar `ticket.created`
- `List(ctx, tenantID, filters)` — paginado, filtrável por status/type/assignee
- `GetByID(ctx, tenantID, id)` — com comments
- `UpdateStatus(ctx, tenantID, id, newStatus)` — publicar `ticket.status_changed`
- `Assign(ctx, tenantID, id, assigneeID)` — publicar `ticket.assigned`
- `AddComment(ctx, tenantID, id, comment)` — publicar `ticket.comment_added`
- `ListByRequester(ctx, accountID)` — para portal

### 2.3 HTTP handlers e rotas

**Arquivo:** `toca-ops/internal/api/handlers/ticket_handler.go` (novo)

**Arquivo:** `toca-ops/internal/api/routes/routes.go` — adicionar:
```
// Tickets
ticketsGroup := v1.Group("/tickets")
  POST ""           -> Create
  GET ""            -> List (com filtros)
  GET "/:id"        -> GetByID
  PATCH "/:id/status"  -> UpdateStatus
  PATCH "/:id/assign"  -> Assign
  POST "/:id/comments" -> AddComment

// Internal (chamado pelo toca-deal)
internalGroup.POST("/tickets", ticketHandler.Create)
internalGroup.GET("/tickets/by-requester/:accountID", ticketHandler.ListByRequester)
internalGroup.POST("/tickets/:id/comments", ticketHandler.AddComment)
internalGroup.GET("/tickets/:id", ticketHandler.GetByIDInternal)
```

### 2.4 Setup no main.go

**Arquivo:** `toca-ops/cmd/server/main.go`:
- Criar `ticketRepo`, `ticketService`, `ticketHandler`
- Passar `ticketService` para `SetupRouter`
- Adicionar indexes para collection `tickets`: `tenant_id`, `tenant_id+status`, `tenant_id+requester_account_id`

### 2.5 Gateway routing

**Arquivo:** `gateway/cmd/server/main.go` — adicionar:
```go
r.Any("/api/v1/tickets", reverseProxy(opsServiceURL))
r.Any("/api/v1/tickets/*path", reverseProxy(opsServiceURL))
```

### 2.6 OpsClient extension

**Arquivo:** `pkg/clients/ops_client.go` — adicionar métodos:
- `CreateTicket(ctx, tenantID, req) (*Ticket, error)`
- `ListTicketsByRequester(ctx, tenantID, accountID) ([]Ticket, error)`
- `GetTicketByID(ctx, tenantID, id) (*Ticket, error)`
- `AddTicketComment(ctx, tenantID, ticketID, comment) error`

### 2.7 Client-portal proxy no toca-deal

**Arquivo:** `toca-deal/internal/api/routes/routes.go` — adicionar ao grupo `clientPortal`:
```go
clientPortal.GET("/deals/:id/tickets", dealHandler.GetMyDealTickets)
clientPortal.POST("/deals/:id/tickets", dealHandler.CreateMyDealTicket)
clientPortal.GET("/tickets/:id", dealHandler.GetMyTicket)
clientPortal.POST("/tickets/:id/comments", dealHandler.AddMyTicketComment)
```

**Arquivo:** `toca-deal/internal/api/handlers/deal_handler.go` — adicionar handlers
**Arquivo:** `toca-deal/internal/services/deal_service.go` — adicionar métodos com verificação de ownership

### 2.8 Frontend: Portal (cliente)

**Arquivo:** `toka/src/app/pages/PortalChamados.tsx` — reescrever:
- Tabs: "Todos" | "Suporte" | "Manutenção" | "Financeiro"
- Lista de tickets com badge de status, prioridade, data
- Formulário de criação com tipo, categoria, subject, description
- Detail view com thread de comentários
- Input de comentário com envio
- WebSocket subscription para `ticket_update` e `ticket_comment`

**Arquivo:** `toka/src/app/services/portal.service.ts` — adicionar:
- `getDealTickets(dealId): Promise<Ticket[]>`
- `createDealTicket(dealId, req): Promise<Ticket>`
- `getTicketById(ticketId): Promise<Ticket>`
- `addTicketComment(ticketId, content): Promise<Comment>`

### 2.9 Frontend: Operador

**Arquivo:** `toka/src/app/pages/Chamados.tsx` — reescrever completamente:
- Dashboard com contadores por status
- Tabela com filtros: status, tipo, prioridade, assignee
- Panel de detalhe lateral com thread de comentários
- Ações: Atribuir, Iniciar, Solicitar Info, Resolver, Fechar
- Input de comentário/resposta
- WebSocket subscription para novos tickets em real-time

**Arquivo:** `toka/src/app/services/ticket.service.ts` — expandir:
- `getById(id): Promise<Ticket>`
- `assign(id, assigneeId): Promise<void>`
- `addComment(id, content): Promise<Comment>`
- `updateStatus(id, status): Promise<void>`

---

## Fase 3: Leads no Portal (Enriquecer)

### Backend

**Arquivo:** `toca-deal/internal/api/handlers/deal_handler.go` — `GetMyLeads`:
- Enriquecer com: property title (do toca_core), broker name, status traduzido
- Retornar timeline de status do lead

**Arquivo:** `toca-crm/internal/service/lead_service.go`:
- No `UpdateStatus()`, garantir que o evento `lead.status_changed` inclua `customer_account_id`

### Frontend

**Arquivo:** `toka/src/app/pages/PortalLeads.tsx` — reescrever:
- Interface `PortalLead` tipada (remover `any[]`)
- Card por lead com: imóvel (foto+endereço), status badge colorido, broker atribuído, última atualização
- WebSocket subscription para `lead_status_changed`
- Usar `portalService.getLeads()` em vez de `portalApi.get` direto

**Arquivo:** `toka/src/app/services/portal.service.ts`:
- Adicionar `getLeads(): Promise<PortalLead[]>`

---

## Fase 4: Propostas (Completar o Loop)

### Backend

**Arquivo:** `toca-deal/internal/services/deal_service.go`:
- Em `AddProposal()`: publicar `proposal.sent` com customer_account_ids
- Em `RejectMyDealProposal()`: suportar campo opcional `counter_value` no request body

**Arquivo:** `toca-deal/internal/api/handlers/deal_handler.go`:
- Expandir `RejectProposalRequest` com campo `counter_value *float64`

### Frontend

**Arquivo:** `toka/src/app/pages/PortalDealDetail.tsx`:
- Adicionar campo `counter_value` no modal de contraproposta
- WebSocket subscription para `proposal_update` (refresh deal data quando operador envia nova proposta)

**Arquivo:** `toka/src/app/pages/Esteira.tsx` (ou detail view equivalente):
- Indicador visual quando cliente responde a proposta
- WebSocket subscription para `proposal.responded`

---

## Fase 5: Calendário Bidirecional

### Backend

**Arquivo:** `toca-calendar/internal/service/appointment_service.go`:
- No `Update()` e `Delete()`: publicar `appointment.updated` / `appointment.cancelled` com customer_account_id (extrair do deal vinculado)

**Arquivo:** `toca-deal/internal/services/deal_service.go`:
- Adicionar `GetMyDealAppointmentById()` para detalhe individual

### Frontend

**Arquivo:** `toka/src/app/pages/PortalDealDetail.tsx`:
- Status indicators para appointments (confirmado, cancelado, reagendado)
- WebSocket subscription para `appointment_update`
- Opção de cancelar agendamento pelo portal

**Arquivo:** `toka/src/app/pages/Calendar.tsx` (operador):
- Badge "Portal" em appointments criados pelo cliente
- Botões confirmar/reagendar para appointments do portal

---

## Fase 6: Messaging (Polish)

### Backend

**Arquivo:** `toca-comm/internal/api/handlers/websocket_handler.go`:
- Verificar que auth do WebSocket funciona com JWT do portal (OTP tokens usam mesmo JWT_SECRET)

### Frontend

**Arquivo:** `toka/src/app/hooks/usePortalChannels.ts`:
- Adicionar read receipt tracking (call `POST /channels/:id/read` ao visualizar)
- Subscribe para `channel_updated` (novo canal criado)

**Arquivo:** `toka/src/app/pages/PortalMessages.tsx`:
- Suporte a file attachments
- Mostrar contexto do canal (nome do deal, propriedade) no header
- Read receipt display (checkmarks)

---

## Fase 7: Manutenção & Vistorias (Eventos)

### Backend

**Arquivo:** `toca-ops/internal/service/maintenance_service.go`:
- Na mudança de status: publicar `ticket.status_changed`
- O event bus já está disponível (injetado via `main.go`)

### Frontend

**Arquivo:** `toka/src/app/pages/PortalChamados.tsx`:
- Timeline de status por ticket de manutenção
- WebSocket subscription para `ticket_update`
- Ability to add comments

**Arquivo:** `toka/src/app/pages/Maintenance.tsx` (operador):
- Badge "Portal" para tickets criados pelo cliente
- Thread de comunicação com o cliente dentro do ticket

---

## Fase 8: Portal Support Page (Dinâmico)

**Arquivo:** `toka/src/app/pages/PortalSupport.tsx`:
- Buscar info do broker do deal ativo dinamicamente
- Mostrar nome, foto, telefone, email, WhatsApp do broker real

**Arquivo:** `toca-deal/internal/api/routes/routes.go`:
- Adicionar `GET /client-portal/deals/:id/broker` — retorna info do broker via CRM

---

## Ordem de Implementação

| # | Fase | Dependência | Escopo |
|---|------|-------------|--------|
| 1 | Eventos (Fase 1) | — | Backend: contracts + consumers |
| 2 | Chamados (Fase 2) | Fase 1 | Full-stack novo sistema |
| 3 | Propostas (Fase 4) | Fase 1 | Backend eventos + Frontend polish |
| 4 | Leads (Fase 3) | Fase 1 | Backend enrich + Frontend rewrite |
| 5 | Calendário (Fase 5) | Fase 1 | Backend eventos + Frontend |
| 6 | Manutenção (Fase 7) | Fase 1 | Backend eventos + Frontend |
| 7 | Messaging (Fase 6) | — | Frontend polish |
| 8 | Support (Fase 8) | — | Backend endpoint + Frontend |

---

## Verificação

### Testes End-to-End (por feature)
1. **Chamados**: Cliente cria ticket no portal → Operador vê em tempo real → Operador comenta → Cliente recebe notificação → Operador resolve → Cliente vê status atualizado
2. **Propostas**: Operador envia proposta → Cliente recebe notificação → Cliente contrapropõe → Operador vê em tempo real
3. **Leads**: Lead criado pelo operador → Cliente vê no portal com status e dados do imóvel → Status muda → Portal atualiza
4. **Calendário**: Cliente agenda visita → Operador vê → Operador confirma/reagenda → Cliente recebe notificação
5. **Messaging**: Operador envia mensagem → Cliente recebe via WebSocket → Cliente responde → Operador vê
6. **Manutenção**: Cliente cria ticket → Operador recebe notificação → Operador atualiza status → Cliente vê atualização

### Como testar
1. `make run` — subir toda a stack
2. Fazer login como operador na interface principal
3. Fazer login como cliente no portal (OTP)
4. Executar cada fluxo acima verificando notificações em ambos os lados
5. Verificar logs do RabbitMQ (management UI porta 15672) para confirmar eventos fluindo
6. Verificar WebSocket messages no DevTools do browser

### Arquivos Críticos
- `toca-comm/internal/service/event_consumer.go` — hub de notificações
- `toca-deal/internal/services/deal_service.go` — orquestrador do portal
- `toca-ops/internal/api/routes/routes.go` — rotas do novo sistema de tickets
- `toka/src/app/pages/PortalChamados.tsx` — página principal de chamados do portal
- `toka/src/app/pages/Chamados.tsx` — página de chamados do operador
- `toka/src/app/pages/PortalLeads.tsx` — página de leads do portal
- `gateway/cmd/server/main.go` — routing do gateway
- `pkg/events/contracts/` — contratos de eventos
