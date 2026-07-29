# Plano: Refinamento End-to-End da Experiência Cliente ↔ Operador

## Status

Este documento é um plano e pode não refletir a implementação atual em todos os pontos. O projeto atualmente usa Postgres (frequentemente Supabase Postgres) como banco e Supabase Storage como padrão.

## Contexto

A **Suitee Platform** é um SaaS B2B de gestão imobiliária em microsserviços Go (gateway + serviços de domínio) + SPA React (`toka`) que abriga **dois frontends isolados na mesma aplicação**:

- **Operador** (imobiliária): rotas `/leads`, `/esteira`, `/financeiro`, `/mensagens`, `/agenda` com RBAC via `lib/permissions/catalog.ts` (126 permissions, 9 roles); auth por senha.
- **Cliente** (inquilino/comprador/fiador): rotas `/portal/*` com auth passwordless (OTP email/whatsapp) e layout mobile-first (`PortalLayout`).

A exploração (frontend, backend, infraestrutura) e a validação arquitetural apontaram que a experiência end-to-end está **funcionalmente quebrada em pontos críticos** — não por ausência de features, mas por **violação de limites de serviço no backend** e **lacunas específicas de UI no portal do cliente e no operador**. Em particular:

1. `toca-deal` acessa dados de outros domínios diretamente no banco em vez de chamar os serviços donos desses domínios, resultando em (a) dados inconsistentes, (b) zero notificação ao operador quando o cliente cria tickets/visitas, (c) risco de vazamento de cobranças e (d) schemas duplicados fora de sincronização.
2. `PortalMessages.tsx` é um chatbot simulado — o cliente **nunca conversa de verdade** com seu corretor, mesmo com toda a infraestrutura de `toca-comm` (channels, typing, reactions, read receipts) pronta do lado do operador.
3. `toca-comm.ListChannels` exige `tenant_id` não-nulo, mas o JWT do portal tem `tenant_id=""` (cliente pode estar em múltiplas imobiliárias), então qualquer tentativa de o portal consumir `/api/v1/channels` falha em 2 camadas.
4. Cliente abre chamado em `PortalChamados.tsx`, o ticket grava em `toca_ops` diretamente, e o operador **não tem página correspondente** — `Maintenance.tsx` lista inspeções/vistorias, não tickets de manutenção.
5. `PortalProfile.tsx` tem botão "Editar dados" desabilitado ("Em breve"). Cliente não pode atualizar telefone, endereço, preferências.
6. `CRMContext.tsx` tem 2.623 linhas gerindo leads, deals, properties, appointments, charges, transfers, collections, keys, inspections em um único contexto. Toda página do operador é refém desse mega-estado sem cache, sem invalidation, sem React Query.
7. Zero observabilidade (sem OTEL/Jaeger/Prometheus/Grafana/Loki) — impossível validar que um fluxo end-to-end passa corretamente por gateway → deal → financial → comm.
8. No ambiente local, MinIO/imgproxy podem existir como infraestrutura auxiliar; em produção o storage padrão é Supabase Storage. Tratar uploads via provider configurado (`STORAGE_PROVIDER`).

O objetivo desta entrega é **reparar essas inconsistências** em ordem de prioridade para que o fluxo cliente → portal → backend → operador seja **consistente, observável e testável** ponta a ponta, seguindo as melhores práticas de microsserviços (limites bem definidos, comunicação explícita, eventos para side-effects, BFF para agregação, um único estado canônico por domínio).

---

## Estratégia de Execução

O trabalho é fatiado em **5 fases (P0–P4)** ordenadas de maior impacto/risco pra menor. Cada fase é independente o suficiente para ser entregue e validada sozinha. A ordem de execução é rígida apenas para P0; P1+ podem paralelizar por worktree.

| Fase | Objetivo | Entregas centrais |
|---|---|---|
| **P0** | Parar o sangramento: corrigir violações de limite + destravar mensagens e notificações | HTTP clients inter-serviço, eventos `client.*`, canal de deal auto-provisionado, endpoint `client-portal/channels` |
| **P1** | Fechar o loop UI operador ↔ cliente | `/chamados`, Perfil 360°, `PortalProfile` edit, `PortalMessages` real, `PortalLeads`, scaffolds Reports/Fiscal |
| **P2** | Reads canônicos + observabilidade mínima | Charges/appointments via HTTP client, OTEL + Jaeger, correção do filtro de charges |
| **P3** | Qualidade técnica do frontend | React Query incremental por domínio, split `CRMContext`, OpenAPI codegen, singleton WebSocket hub |
| **P4** | Resiliência e infra | MinIO + presigned URLs, Prometheus/Grafana/Loki, `pkg/clients/coreClient` + cache de permissions, E2E tests críticos |

---

## Fase P0 — Reparar limites de serviço e destravar mensagens

**Impacto**: corrige dados corrompidos, destrava notificações e mensagens, fecha um bug de autorização (vazamento de charges).

### P0.1 — `pkg/clients/` : HTTP clients inter-serviço

Criar pacote compartilhado com clients tipados para chamadas serviço→serviço, autenticados via `INTERNAL_API_KEY`. Replicar o padrão já usado em `toca-deal/internal/services/deal_service.go` (`InviteSigner`, linhas ~1130-1198).

Arquivos a criar:
- `pkg/clients/client.go` — base HTTP client com retry, timeout 5s, circuit-break simples, propagação de `traceparent`
- `pkg/clients/financial_client.go` — `ListChargesByCustomer(ctx, dealID, customerAccountID, role)`, `ListChargesByDeal(ctx, dealID)`
- `pkg/clients/ops_client.go` — `CreateMaintenanceTicket(ctx, req)`, `ListMaintenanceTicketsByProperty(ctx, propertyID)`
- `pkg/clients/calendar_client.go` — `CreateAppointment(ctx, req)`, `ListAppointmentsByDeal(ctx, dealID)`
- `pkg/clients/comm_client.go` — `EnsureChannelForDeal(ctx, req)`, `ListChannelsByParticipant(ctx, accountID)`, `PushInAppNotification(ctx, accountID, payload)`

Usar `os.Getenv("FINANCIAL_SERVICE_URL")` etc. — env vars **já existem** em `docker-compose.yml` (linhas 325-335 do gateway já referenciam `*_SERVICE_URL`). Adicionar as que faltarem.

### P0.2 — Refatorar writes cruzados de `toca-deal`

Arquivo: `toca-deal/internal/services/deal_service.go`

- **`CreateMyDealMaintenanceTicket`** (~linha 398): remover write direto em `toca_ops.maintenance_tickets`. Substituir por `opsClient.CreateMaintenanceTicket(...)` e, em sucesso, publicar `client.ticket.created` em RabbitMQ.
- **`CreateMyDealAppointment`** (~linha 478-509): remover geração de sequence number e write direto em `toca_calendar`. Substituir por `calendarClient.CreateAppointment(...)` e publicar `client.appointment.requested`.
- **`UploadMyChecklistItem`** (~linha 527): manter write local no `deal` mas publicar `client.document.uploaded` com `{dealID, itemID, fileName, tenantID, customerAccountID}`.

### P0.3 — Refatorar reads cruzados de `toca-deal` (parcial)

Mesmo arquivo: `toca-deal/internal/services/deal_service.go`

- **`GetMyDealCharges`** (~linha 278): **CRÍTICO — há bug de autorização aqui**. O filtro atual (`$or: [{tenant_party_id: customerID}, {owner_id: ownerID}, {tenant_party_id: ownerID}]`) pode retornar cobranças do proprietário pro locatário e vice-versa. Substituir por `financialClient.ListChargesByCustomer(ctx, dealID, accountID, deal.Role)` — onde o `financial` aplica a filtragem canônica. Adicionar endpoint correspondente em `toca-financial/internal/api/routes/routes.go` e `toca-financial/internal/api/handlers/charge_handler.go`.
- **`GetMyDealMaintenanceTickets`** (~linha 357): substituir por `opsClient.ListMaintenanceTicketsByProperty(ctx, propertyID, filters)`.

### P0.4 — Eventos `client.*` em RabbitMQ

Arquivo: `pkg/events/rabbitmq.go` já tem o bus. Adicionar publishers em `toca-deal/internal/services/deal_service.go`:

| Evento | Payload | Consumidores |
|---|---|---|
| `client.document.uploaded` | `{dealID, itemID, fileName, tenantID, customerAccountID, timestamp}` | `toca-comm` → notifica operador assigned |
| `client.ticket.created` | `{ticketID, dealID, tenantID, propertyID, customerAccountID, priority, category}` | `toca-comm` → notifica operador + broker; `toca-ops` já owner |
| `client.appointment.requested` | `{appointmentID, dealID, tenantID, date, propertyID, customerAccountID}` | `toca-comm` → notifica broker; `toca-calendar` já owner |
| `client.proposal.accepted/rejected` | `{dealID, proposalID, tenantID, customerAccountID, decisionAt}` | `toca-deal` (move stage), `toca-comm` (notifica broker), `toca-financial` (se accepted, prepara boletos) |
| `deal.created` | `{dealID, tenantID, brokerIDs, customerAccountID}` | `toca-comm` → auto-cria channel tipo `deal` |

Criar consumidor em `toca-comm/internal/service/event_consumer.go`:
- subscribe `client.*` → gera notification in-app + disparo email/whatsapp
- subscribe `deal.created` → cria channel via `MessageService.CreateChannel` com `type=deal`, `entity_id=dealID`, `participants=[customerAccountID, ...brokerIDs]`

### P0.5 — Endpoint `/client-portal/deals/:id/channel` (ponte comm)

O portal JWT tem `tenant_id=""` — chamar `/api/v1/channels` diretamente é **bloqueado** por `message_service.go:121` (`tenant ID is required`).

Solução: criar em `toca-deal/internal/api/routes/routes.go` (no grupo `clientPortal` linhas 77-94) e `toca-deal/internal/api/handlers/deal_handler.go`:

- `GET /client-portal/deals/:id/channel` → valida que `accountID` do JWT é signatário/owner do deal (via `findMyDeal` existente), chama `commClient.EnsureChannelForDeal(dealID, tenantID_do_deal)` e retorna `{channel_id, participants}`.
- `GET /client-portal/channels` → lista todos os channels onde o `accountID` do JWT é participante (cross-tenant, via `commClient.ListChannelsByParticipant(accountID)`).

Em `toca-comm`: adicionar o método `ListChannelsByParticipant(ctx, accountID)` (sem exigir tenantID) em `message_service.go` + rota interna equivalente `/internal/channels?participant=`. Proteger com `INTERNAL_API_KEY`.

Em `gateway/cmd/server/main.go` (após linha 242): as rotas já passam via `/api/v1/client-portal/*` → `dealServiceURL`. Nada a adicionar.

### P0.6 — Fix do filtro de `GetMyDealCharges` no novo endpoint de financial

Em `toca-financial`: criar handler que recebe `dealID + customerAccountID + role` e filtra corretamente:
- Se role = `LOCATARIO` → retorna charges onde `tenant_party_id = customerAccountID`
- Se role = `PROPRIETARIO` → retorna charges onde `owner_id = customerAccountID`
- Nunca faz `$or` misturando os dois

### Verificação P0

1. `make run` + `make seed-mock`
2. Login cliente: `POST /api/v1/auth/otp/request` + `/verify` com email semeado
3. `GET /api/v1/client-portal/deals` retorna deals do cliente
4. `POST /api/v1/client-portal/deals/:id/maintenance` cria ticket — verificar persistência no domínio ops e checar RabbitMQ que `client.ticket.created` foi publicado
5. Login operador (outra aba): `GET /api/v1/notifications/inapp` retorna notificação do ticket criado
6. `POST /api/v1/client-portal/deals/:id/appointments` cria visita — idem
7. `GET /api/v1/client-portal/deals/:id/charges` como inquilino retorna apenas charges do `tenant_party_id` — testar com dados de proprietário na mesma propriedade para confirmar que não vazam

---

## Fase P1 — UI end-to-end operador ↔ cliente

### P1.1 — Operador: página `/chamados`

Arquivo novo: `toka/src/app/pages/Chamados.tsx`

- Lista de tickets (`maintenance` do tipo ticket do cliente, distinto de vistoria)
- Filtros: status (aberto/em progresso/resolvido), prioridade, deal, propriedade, criado por
- Ações: assign a broker, mudar status, adicionar comentário interno, ver timeline, abrir detalhes
- Permission: `tickets:read`, `tickets:write` (adicionar em `lib/permissions/catalog.ts`)
- Serviço: `toka/src/app/services/ticket.service.ts` (novo) — CRUD via `/api/v1/maintenance` (rota de `toca-ops`)
- Rota: adicionar em `toka/src/app/routes.tsx` após `/manutencao`
- Sidebar: adicionar item em `toka/src/app/components/Layout.tsx`
- Separar domínio: `Maintenance.tsx` continua com vistorias/inspeções; `Chamados.tsx` trata tickets. Adicionar campo `ticket_type: 'inspection' | 'customer_request'` na entidade ops para distinguir.

### P1.2 — Operador: Perfil 360° do cliente

Arquivo novo: `toka/src/app/components/ClientContextDrawer.tsx` (drawer lateral) + `toka/src/app/pages/ClientProfile.tsx` (página full)

Entrada: via botão em `LeadDetails.tsx`, `EsteiraDealDetails.tsx` e menu de contexto da lista de leads.

Seções (tabs):
1. **Dados pessoais** — nome, emails, telefones, documentos, endereço, origem/fonte
2. **Leads** — todos os leads desse `account_id` (mesmo client, múltiplas captações)
3. **Negócios** — todos deals onde o cliente é signer/customer
4. **Financeiro** — charges, invoices, status de inadimplência
5. **Visitas** — appointments (passadas + futuras)
6. **Chamados** — tickets abertos pelo cliente
7. **Documentos** — checklist items uploaded
8. **Mensagens** — thread do channel de deal com esse cliente
9. **Timeline** — eventos agregados (merge de `client.*` events)

Backend: adicionar endpoint `GET /api/v1/customers/:accountId/summary` em `toca-auth` (ou `toca-crm`) que retorna `{leads, deals, tickets_count, open_charges, next_visit, unread_messages}` agregando via HTTP clients internos. Essa rota é só para o operador com permission `customers:read`.

### P1.3 — Cliente: `PortalProfile` editável

Arquivo: `toka/src/app/pages/PortalProfile.tsx`

Remover botão "Em breve". Implementar formulário com react-hook-form + zod:
- Nome, email (read-only), telefone, endereço, preferências de notificação (email/whatsapp)
- Chamar `PATCH /api/v1/auth/me` — rota já existe em `toca-auth/internal/api/routes/routes.go:148` (`auth.GET("/me"`), mas é GET. Adicionar `auth.PATCH("/me")` com handler `authHandler.UpdateMe` validando que `functional_role == 'cliente'` só pode atualizar campos permitidos (nunca role/permissions).

### P1.4 — Cliente: `PortalMessages` real

Arquivo: `toka/src/app/pages/PortalMessages.tsx`

Remover chatbot estático (194 linhas de bot hardcoded). Substituir por:

1. Na entrada: `GET /api/v1/client-portal/channels` (novo endpoint P0.5) → lista canais por deal
2. Seleção de channel → `GET /api/v1/channels/:id/messages` (rota de `toca-comm` existente — valida participant, não precisa tenant)
3. Envio: `POST /api/v1/channels/:id/messages`
4. WebSocket: via `toca-comm/internal/api/handlers/websocket_handler.go` em `ws://gateway/api/v1/ws?token=...`

Ajuste necessário em `toca-comm/internal/service/message_service.go`: adicionar fast-path para listar mensagens quando o usuário é participant validado mesmo que `tenant_id=""`. Hoje `GetMessages` provavelmente exige tenant — verificar e adicionar caminho `isParticipantOfChannel(channelID, accountID)` antes de aplicar filtro de tenant.

Novo hook frontend: `toka/src/app/hooks/usePortalChannels.ts` — abstrai load + send + subscribe WS.

### P1.5 — Cliente: `PortalLeads`

Arquivo novo: `toka/src/app/pages/PortalLeads.tsx` + rota `/portal/leads`

Mostra os leads/captações abertos pelo cliente (seus interesses em imóveis), histórico de propostas enviadas/recebidas, status do atendimento. Backend: usar `GET /api/v1/client-portal/leads` (a adicionar em `toca-crm` — similar ao `findMyDeal`, busca por `account_id`+`email`).

### P1.6 — Operador: scaffolds de Reports e FiscalReports

Arquivos: `toka/src/app/pages/Reports.tsx` e `toka/src/app/pages/FiscalReports.tsx`

Adicionar scaffolds funcionais mínimos:
- **Reports**: 6 KPI cards (leads novos, conversão, tempo médio no pipeline, receita gerada, comissões pagas, inadimplência) + 3 gráficos Recharts (funil por estágio, receita mensal, top corretores)
- **FiscalReports**: tabela de NF-e emitidas + botão "Gerar NF-e" chamando `POST /api/v1/fiscal/generate` (serviço já existe em `toca-financial`)

Remove o status "Em breve" das páginas vazias.

### Verificação P1

1. Operador abre `/chamados` → vê ticket criado pelo cliente em P0
2. Operador muda status do ticket → cliente vê atualização no `PortalChamados`
3. Operador clica em nome do cliente em `LeadDetails` → drawer 360° abre com tabs populadas
4. Cliente edita perfil em `/portal/perfil` → operador vê dados atualizados em `Settings > Members`
5. Cliente abre `/portal/mensagens` → vê canal do deal → envia "Olá" → operador recebe em `/mensagens` em tempo real (via WS)
6. Operador responde → cliente recebe (via WS)

---

## Fase P2 — Observabilidade mínima + reads canônicos

### P2.1 — OpenTelemetry + Jaeger

Adicionar em `pkg/tracing/otel.go`:
- Setup OTLP exporter
- Middleware Gin para injetar spans em cada request
- Propagação de `traceparent` header

Em cada `cmd/server/main.go` dos serviços:
```go
shutdown := tracing.InitTracer(ctx, "toca-deal")
defer shutdown(ctx)
router.Use(tracing.GinMiddleware())
```

Atualizar `pkg/clients/client.go` para propagar o header `traceparent` nas chamadas inter-serviço.

`docker-compose.yml`: adicionar serviço `jaeger`:
```yaml
jaeger:
  image: jaegertracing/all-in-one:1.60
  ports:
    - "16686:16686"  # UI
    - "4317:4317"    # OTLP gRPC
  environment:
    COLLECTOR_OTLP_ENABLED: "true"
```

Cada serviço recebe `OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4317`.

### P2.2 — Completar reads canônicos

As refatorações P0.3 cobriram charges e tickets. Falta:
- `GetMyDealAppointments` → usar `calendarClient.ListAppointmentsByDeal`
- Qualquer outro read em `toca-deal/internal/services/deal_service.go` que faça `s.mongoClient.Database("toca_*")` — grep defensivo.

### Verificação P2

1. Criar ticket via portal do cliente
2. Abrir Jaeger em `http://localhost:16686` → ver trace com spans: `gateway → toca-deal → toca-ops → toca-comm (notification)`
3. Validar que latência de cada span é razoável (<200ms)

---

## Fase P3 — Qualidade técnica do frontend

### P3.1 — React Query + split incremental de `CRMContext`

Arquivo: `toka/src/app/context/CRMContext.tsx` (2.623 linhas)

**Ordem de extração** (definida pelo Plan agent como menor risco primeiro):
1. **Finance** → `toka/src/app/context/FinanceContext.tsx` + hooks RQ: `useCharges`, `useTransfers`, `useCollections`
2. **Ops** → `OpsContext.tsx` + `useTickets`, `useInspections`, `useKeys`
3. **Calendar** → `CalendarContext.tsx` + `useAppointments`
4. **Leads** → `LeadContext.tsx` + `useLeads`, `useLead`
5. **Deals/Contracts** → `DealContext.tsx` + `useDeals`, `useDeal`, `useContract`

Durante migração: CRMContext re-exporta os hooks como passthrough. Nenhuma página precisa mudar até que o domínio esteja inteiramente extraído.

Adicionar ao `package.json`: `@tanstack/react-query` + `@tanstack/react-query-devtools`. Wrap em `App.tsx` com `QueryClientProvider`.

### P3.2 — Singleton WebSocket hub

Arquivo novo: `toka/src/app/lib/ws/wsManager.ts`

- Module-level singleton (não React hook)
- Owns ONE WebSocket connection
- `subscribe(eventType, callback) → unsubscribeId`
- Reconnect com backoff exponencial + jitter
- Dedup por message ID
- Catch-up: on reconnect, chamar `GET /api/v1/channels/:id/messages?since=<last_seen>` para todas assinaturas ativas de channel

Atualizar 4 call-sites que abrem conexão hoje: `CRMContext.tsx`, `NotificationBell.tsx`, `Messages.tsx`, `LeadRoulette.tsx`. Todos passam a consumir `wsManager.subscribe(...)`.

Novo hook: `useWsSubscription(eventType, handler)` só para ergonomia.

### P3.3 — OpenAPI codegen para tipos TS

- Cada serviço já gera Swagger via `swag init` (ver `Makefile:swagger-all`). Verificar que cada `docs/swagger.json` está atualizado.
- Adicionar script `scripts/generate-frontend-types.sh` que coleta todos os swagger.json dos serviços, merge em um único OpenAPI e roda `openapi-typescript` → `toka/src/app/types/api.generated.ts`
- Progressivamente substituir tipos em `data.ts` e nos services pelos gerados
- Commit hook: regerar em pre-commit

### P3.4 — Configurar QueryClient com defaults sãos

```ts
new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: (failureCount, err) => !isAuthError(err) && failureCount < 2,
      refetchOnWindowFocus: false,
    },
    mutations: { retry: 1 },
  },
});
```

Invalidation por evento WS: `wsManager.subscribe('deal.updated', (evt) => queryClient.invalidateQueries({ queryKey: ['deals', evt.dealId] }))`.

### Verificação P3

1. `pnpm dev` sobe sem erros
2. Devtools de React Query mostra queries por domínio com cache funcional
3. Abrir duas abas como operador: ação em uma (mover deal de stage) reflete na outra via WS + invalidation
4. Monitorar Network: apenas uma conexão WS por aba (não 4+)

---

## Fase P4 — Infra, resiliência e testes

### P4.1 — MinIO em `docker-compose.yml`

Adicionar serviço:
```yaml
minio:
  image: minio/minio:latest
  command: server /data --console-address ":9001"
  ports:
    - "9000:9000"
    - "9001:9001"
  environment:
    MINIO_ROOT_USER: ${MINIO_ROOT_USER}
    MINIO_ROOT_PASSWORD: ${MINIO_ROOT_PASSWORD}
  volumes:
    - minio_data:/data
  healthcheck:
    test: ["CMD", "curl", "-f", "http://localhost:9000/minio/health/live"]
```

Adicionar vars em `.env.example`: `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, `MINIO_BUCKET_DOCUMENTS=toca-documents`, `MINIO_BUCKET_AVATARS=toca-avatars`.

Atualizar `pkg/storage/` para usar bucket via presigned URL (upload direto do cliente quando possível). Migrar `toca-deal/internal/services/deal_service.go` `UploadMyChecklistItem` para gerar presigned PUT URL em vez de receber multipart.

Script: `scripts/migrate-uploads-to-minio.sh` já existe — validar e executar em dev.

### P4.2 — `pkg/clients/core_client.go` + cache Redis de permissions

Problema identificado: 4 serviços lêem `toca_core.role_permissions` diretamente. Substituir por:
- Endpoint em `toca-core`: `GET /api/v1/me/permissions` (retorna permissions do usuário logado)
- `core_client.go` em `pkg/clients/`: chama o endpoint com cache Redis TTL 30s (`perms:<tenant>:<user>`)
- Substituir os 4 `PermissionRepository` por `coreClient.GetPermissions(ctx)` em `toca-crm`, `toca-deal`, `toca-financial` (e `toca-auth` se aplicável)

### P4.3 — Prometheus + Grafana + Loki (opcional nesta fase)

Adicionar ao `docker-compose.yml`:
- `prometheus` (scrape `/metrics` de cada serviço)
- `grafana` (pre-provisioned dashboards via volume)
- `loki` + `promtail` (agrega logs Docker)

Cada serviço Go expõe `/metrics` via `github.com/prometheus/client_golang/prometheus/promhttp`. Middleware Gin para contadores (request duration, status code, path).

Dashboards mínimos (JSON em `docs/observability/`):
- Request rate por serviço
- Error rate por endpoint
- Latência p50/p95/p99
- RabbitMQ queue depth

### P4.4 — E2E tests críticos (Playwright)

Arquivo: `toka/e2e/end-to-end.spec.ts`

Cobrir o happy path identificado na fase de plano:
1. Operador cria lead com email do cliente
2. Operador envia convite (`POST /leads/:id/invite`)
3. Cliente recebe OTP, faz login, acessa `/portal`
4. Cliente envia documento checklist
5. Operador vê notificação, aprova documento
6. Operador cria proposal
7. Cliente aceita proposal via `PortalDealDetail`
8. Contract é gerado, cliente assina
9. `toca-financial` gera charge
10. Cliente paga (mock), recebe recibo
11. Cliente abre ticket de manutenção
12. Operador vê em `/chamados`, muda status
13. Cliente/operador trocam mensagens via canal do deal

Quando P1-08 provisionar Auth/Storage e seed efêmeros, integrar estes cenários
às specs `fullStack`. Até lá, `make test-e2e-isolated` executa dois gates
independentes — smoke Docker e Playwright determinístico com API stub — e não
comprova sozinho os 13 passos abaixo.

### Verificação P4

1. Upload de documento vai pro MinIO (`http://localhost:9001` console confirma objeto)
2. Restart do container `toca-deal` não apaga documentos
3. Grafana dashboard mostra tráfego, erros e latências
4. A suíte `fullStack` efêmera passa os 13 passos

---

## Arquivos Críticos a Modificar

### Backend
- `toca-deal/internal/services/deal_service.go` — **o arquivo mais crítico**, concentra as violações de limite
- `toca-deal/internal/api/routes/routes.go` — adicionar rotas `/client-portal/channels` e `/client-portal/deals/:id/channel`
- `toca-deal/internal/api/handlers/deal_handler.go` — novos handlers para os endpoints acima
- `toca-comm/internal/service/message_service.go` — fast-path para participant validation sem tenant
- `toca-comm/internal/service/event_consumer.go` — **novo**, consome `client.*` + `deal.created`
- `toca-financial/internal/api/handlers/charge_handler.go` — novo endpoint com filtro canônico
- `toca-auth/internal/api/v1/handlers/auth_handler.go` — `PATCH /auth/me` para portal
- `toca-ops/internal/domain/maintenance/maintenance.go` — adicionar `ticket_type` field
- `pkg/clients/*.go` — **novo pacote**, base + 5 clients
- `pkg/events/events.go` — adicionar constantes `client.*`
- `gateway/cmd/server/main.go` — revisar rotas `/client-portal/*` (já roteiam para deal) e garantir que novos endpoints `/customers/:id/summary` têm rota

### Frontend
- `toka/src/app/pages/PortalMessages.tsx` — **reescrita**, remove bot, integra `toca-comm`
- `toka/src/app/pages/PortalProfile.tsx` — habilitar edição
- `toka/src/app/pages/PortalChamados.tsx` — (ajuste menor) consumir `client.ticket.*` WS events
- `toka/src/app/pages/Chamados.tsx` — **novo**, operador gerencia tickets
- `toka/src/app/pages/ClientProfile.tsx` — **novo**, Perfil 360°
- `toka/src/app/pages/PortalLeads.tsx` — **novo**, client vê seus leads
- `toka/src/app/pages/Reports.tsx` / `FiscalReports.tsx` — scaffolds funcionais
- `toka/src/app/components/ClientContextDrawer.tsx` — **novo**, drawer lateral 360°
- `toka/src/app/context/CRMContext.tsx` — **split gradual** em P3
- `toka/src/app/services/ticket.service.ts` — **novo**
- `toka/src/app/hooks/usePortalChannels.ts` — **novo**
- `toka/src/app/lib/ws/wsManager.ts` — **novo**, singleton WS hub
- `toka/src/lib/permissions/catalog.ts` — adicionar `tickets:read`, `tickets:write`, `customers:read`
- `toka/src/app/routes.tsx` — novas rotas
- `toka/src/app/components/Layout.tsx` — item `/chamados` no sidebar do operador

### Infra
- `docker-compose.yml` — adicionar `jaeger`, `minio`, (opcional) `prometheus`, `grafana`, `loki`
- `.env.example` — documentar vars de MinIO e OTEL
- `Makefile` — target `observability-up` que sobe só stack de observabilidade
- `scripts/generate-frontend-types.sh` — **novo**, OpenAPI→TS codegen

---

## Utilitários e Padrões Existentes a Reusar

- **HTTP request inter-serviço** — padrão já em `deal_service.go:1130-1198` (`InviteSigner`) com `INTERNAL_API_KEY` e `X-Internal-Key` header. Usar como base de `pkg/clients/client.go`.
- **RabbitMQ event bus** — `pkg/events/rabbitmq.go` tem `Publish`/`Subscribe` prontos com deduplicação via `processed_events` collection (TTL 7 dias). Não recriar.
- **Auth middleware** — `pkg/auth/middleware.go` injeta `accountID`, `tenantID`, `email`, `functionalRole` no context. Usar `context.GetAccountID(ctx)` como já usado em `deal_handler.go:1142`.
- **Response helpers** — `pkg/response/` tem `Success`, `Unauthorized`, `Forbidden`, `ValidationError`, `InternalServerError`. Não inventar novos formatos.
- **React permissions guard** — `<RequirePermission permission="...">` e `<Can permission="...">` em `lib/permissions/`. Novos itens de menu/rota devem usar.
- **Radix UI + Shadcn components** — reusar `Dialog`, `Sheet`, `Tabs`, `Card`, `Badge` para `ClientContextDrawer` e `Chamados.tsx`. Não importar libs novas.
- **WebSocket hook atual** — `toka/src/app/hooks/useWebSocket.ts` é o ponto de partida para refatorar em `wsManager.ts`.
- **Portal API axios instance** — `toka/src/app/services/portal-api.ts` já tem interceptors específicos para JWT do cliente. Usar como base para `ticket.service.ts` do cliente.

---

## Verificação End-to-End (fluxo completo do cliente)

Após P0 + P1, o fluxo "cliente do zero até chamado resolvido" deve passar por 13 passos observáveis:

1. **Operador convida** — em `Leads.tsx`, clicar "Convidar para Portal" em um lead → `POST /api/v1/leads/:id/invite` → evento `lead.invited` → toca-comm envia email com link OTP
2. **Cliente recebe email** — abre link, chega em `/portal/login` → preenche email → `POST /api/v1/auth/otp/request` → recebe código
3. **Cliente verifica OTP** — `POST /api/v1/auth/otp/verify` → JWT (tenant_id="") + redirect `/portal`
4. **Dashboard** — `GET /api/v1/client-portal/deals` retorna o deal → exibe em `PortalDashboard`
5. **Deal detail** — `GET /api/v1/client-portal/deals/:id` + checklist + charges + appointments via HTTP clients canônicos
6. **Upload documento** — `POST /api/v1/client-portal/deals/:id/checklist/:itemId/upload` → grava no MinIO via presigned URL → publica `client.document.uploaded` → operador recebe notificação in-app
7. **Agendar visita** — `POST /api/v1/client-portal/deals/:id/appointments` → deal chama `calendarClient.Create` → evento `client.appointment.requested` → broker recebe notificação + visita aparece em `/agenda`
8. **Ver cobranças** — `GET /api/v1/client-portal/deals/:id/charges` → deal chama `financialClient.ListChargesByCustomer(accountId, role=LOCATARIO)` → retorna apenas charges do locatário (sem vazar do proprietário)
9. **Abrir chamado** — `POST /api/v1/client-portal/deals/:id/maintenance` → deal chama `opsClient.CreateMaintenanceTicket` → evento `client.ticket.created` → operador recebe notification + vê em `/chamados`
10. **Mensagens** — `PortalMessages` chama `GET /api/v1/client-portal/channels` → cliente vê canal do deal → envia mensagem → WS notifica operador → operador responde → cliente vê em tempo real
11. **Operador acessa Perfil 360°** — em `LeadDetails` clica nome do cliente → `ClientContextDrawer` abre → tab Tickets mostra o chamado de P9, tab Visitas mostra a agendada em P7, tab Financeiro mostra charge de P8
12. **Operador resolve ticket** — `PATCH /api/v1/maintenance/:id/status` → evento `ticket.resolved` → cliente vê em `PortalChamados` via WS
13. **Traceamento** — Jaeger UI mostra trace completo do request "create ticket" passando por `gateway → toca-deal → toca-ops → toca-comm (notification)` com latência de cada span

Cada um desses passos é um teste E2E em `toka/e2e/end-to-end.spec.ts`. Se qualquer um falhar, um checkpoint anterior está quebrado.

---

## Notas Finais

- **Nada de nova service dedicada para o client portal.** O Plan agent validou: `toca-deal` já aloja `/client-portal/*` e o gateway já roteia. Refinar é melhor que extrair. Se o BFF crescer além de 1.500 linhas, reconsiderar em fase futura.
- **Migração do `CRMContext` é incremental.** Não tentar P3.1 em um único PR. Cada domínio extraído deve ir como PR próprio com shim de compatibilidade.
- **Eventos `client.*` são a pedra angular** — sem eles, nenhuma das notificações entre portal e operador funciona. São o primeiro item de P0 depois dos HTTP clients.
- **Observabilidade (P2.1) é ferramenta do dev, não do user.** Sem Jaeger, validar P0 e P1 é chute. Por isso entra cedo, apesar de aparentemente baixa prioridade de negócio.
- **Secrets** — `INTERNAL_API_KEY` já existe; reutilizar para os novos HTTP clients. Não inventar novo mecanismo.
- Depois de cada fase concluída, rodar `make dev-mock && make test-e2e-isolated` antes de avançar; quando P1-08 estiver concluído, incluir também as specs `fullStack`.
