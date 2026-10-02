# Plano Beta — Notificações Transacionais por E-mail (Resend)

> Status: **proposta para implementação beta**. Mapeia os fluxos transacionais
> importantes, o que já existe no código, as lacunas e o plano de entrega em
> fases. Complementa `docs/domain/email-resend.md` (que cobre apenas os e-mails
> de autenticação já implementados).

---

## 1. Objetivo do beta

Habilitar o canal **e-mail (Resend)** para as notificações transacionais
importantes da operação imobiliária, reutilizando a infraestrutura de eventos
já existente, com as seguintes entregas:

1. **Atribuição de lead ao corretor** → e-mail para o corretor.
2. **Atualização do negócio** (status, propostas, contrato) → e-mail para as
   partes (cliente, corretor/operador).
3. **Eventos e agendas** (visitas/compromissos criados, confirmados,
   reagendados, cancelados) → e-mail para cliente e corretor.
4. **Recomendações do corretor** ("Sugestão do seu corretor") → e-mail para o
   cliente.
5. **Mensagens não visualizadas após 30 min** → lembrete por e-mail para o
   participante que não leu.

O critério de beta é **precisão e contenção**: nenhum e-mail duplicado
(idempotência), nenhum e-mail para quem está com o app aberto (supressão por
presença), nenhum e-mail para quem desligou a categoria (opt-out), e cooldown
para não virar spam.

---

## 2. Estado atual (o que já existe e funciona)

### 2.1 Canal de e-mail (Resend)

- `toca-comm/internal/service/email_service.go` — `EmailService` sobre a API
  do Resend (`POST /emails`), com:
  - `SendRawEmail(to, subject, html)` — HTML cru.
  - `sendTemplateEmail(to, templateID, vars)` — templates hospedados no Resend
    (usados hoje pelos e-mails de auth: boas-vindas, reset, convite, OTP).
  - `buildEmailHTML(title, body, btnText, btnURL, disclaimer)` — layout
    padrão Suitee (logo, botão CTA verde, disclaimer) usado pelos e-mails de
    convite de cliente e de parceria.
  - `frontendLink(path)` — monta links absolutos a partir de `FRONTEND_URL`.
- Config: `RESEND_API_KEY`, `RESEND_FROM_ADDRESS`/`EMAIL_FROM`,
  `FRONTEND_URL` (presentes em `.env.beta.example`).
- Timeout + circuit breaker via `pkg/clients/HTTPClient`; **1 tentativa** por
  envio (evita duplicata em falha ambígua).

### 2.2 Barramento de eventos (RabbitMQ + outbox)

- `pkg/events` — `EventBus` com `PublishReliable` (outbox Postgres +
  drainer; entrega **at-least-once**; consumidores precisam ser idempotentes).
- Filas duráveis nomeadas por consumidor (ex.: `comm_lead_assigned`,
  `comm_deal_status_changed`, `comm_appointment_updated`…).
- DLQ com replay administrativo (`rb.StartDLQConsumers()` +
  `events.RegisterDLQAdminRoutes`).

### 2.3 Consumidor central de notificações (`toca-comm`)

`toca-comm/internal/service/event_consumer.go` (`EventConsumer`) já assina os
eventos de domínio e hoje entrega **apenas notificação in-app**:

| Evento | Fila | Hoje notifica |
|---|---|---|
| `deal.created` | `comm_deal_created` | cria canal do negócio + broadcast WS |
| `deal.status_changed` | `comm_deal_status_changed` | cliente (in-app, `/portal/deals/:id`) |
| `proposal.sent` | `comm_proposal_sent` | cliente (in-app) |
| `proposal.responded` | `comm_proposal_responded` | operadores do canal do negócio (in-app) |
| `deal.contract.signed` | `comm_deal_contract_signed` | cliente (in-app) |
| `checklist.solicited` | `comm_checklist_solicited` | cliente (in-app) |
| `appointment.updated` | `comm_appointment_updated` | cliente (in-app) |
| `appointment.cancelled` | `comm_appointment_cancelled` | cliente (in-app) |
| `lead.assigned` | `comm_lead_assigned` | corretor (in-app, tipo `lead_assigned`) |
| `lead.status_changed` | `comm_lead_status_changed` | cliente (in-app) |
| `client.visit.requested` | `toca-comm.client.visit.requested` | corretor (in-app) |
| `partnership.invited/accepted` | — | admins: **in-app + E-MAIL** ✅ |

**O padrão de e-mail transacional já existe e funciona** nos handlers de
parceria (`partnership.invited` / `partnership.accepted`): resolve destinatário
→ `dispatchExternalIdempotent(eventID, "email", …)` → `SendRawEmail` com
`buildEmailHTML`. É esse padrão que o beta replica para os demais fluxos.

### 2.4 Infraestrutura de suporte já pronta

- **Idempotência de disparo externo**: `comm.sent_externals`
  (`event_id, channel, recipient_id`) via
  `repository/sent_externals.go` + `dispatchExternalIdempotent`.
- **Idempotência in-app**: `DeriveNotificationID` +
  `CreateIdempotent`.
- **Presença em tempo real**: `Hub` (WebSocket) mantém clientes por
  `tenantID/userID/role` — base para "não mandar e-mail para quem está online".
- **Resolução de destinatários**:
  - Admins da empresa: `AuthClient.ListCompanyMembersInternal` (retorna
    `AccountID` + `Email`).
  - Clientes: `crm.leads` (e-mail do lead; `AccountID` para o portal).
  - Corretores: `crm.brokers` (`metadata->>'Email'`) — o repo do comm já
    consulta essa tabela em `AccountBelongsToTenant`; falta apenas um método
    `BrokerEmailByID`.
- **Mensagens com estado de leitura**: `comm.messages` com
  `metadata->>'readby'` (array de account IDs), canais com `participants` e
  `muted_by`.
- **Motor agendado com lock multi-pod**: precedente em `toca-financial`
  (`DelinquencyService`/`ReminderRuleService` — ticker + advisory lock Postgres).

### 2.5 Lacunas identificadas (o que o beta precisa construir)

| # | Lacuna | Onde | Status |
|---|---|---|---|
| L1 | `lead.assigned` declara canal "e-mail", mas o dispatcher real era um **Noop** (`event_consumer.go:96`) — e-mail de atribuição nunca saía | toca-comm | ✅ F1 — `EmailNotifier` substitui o noop |
| L2 | Payload de `lead.assigned` não carregava nome do lead (só `lead_id`) — assunto genérico "Lead <uuid>" | toca-crm (roulette + assign manual) | ✅ F1 — `lead_name` adicionado |
| L3 | Corretores não tinham resolução de e-mail no comm (só admins de empresa e clientes) | toca-comm (repo novo) | ✅ F0 — `EmailRecipientResolver` |
| L4 | Recomendação de imóvel (`PUT .../recommended-property` em crm e deal) **não publica nenhum evento** | toca-crm + toca-deal | ✅ F3 — `lead.recommended_property_set` / `deal.recommended_property_set` |
| L5 | `appointment.created` era publicado, mas o comm **não assinava**; payloads de `appointment.updated/cancelled` **não carregavam `agent_id`** (corretor nunca era notificado) | toca-calendar + pkg/events/contracts | ✅ F2 — contratos estendidos + filas `comm_appointment_created` e `comm_client_visit_requested_email` |
| L6 | Não existia tabela de preferências/opt-out de e-mail por usuário | toca-comm | ✅ F0 — `comm.notification_prefs` |
| L7 | Não existia motor de lembrete de mensagens não lidas | toca-comm | ✅ F3 — `ChatReminderEngine` (ticker + advisory lock + janelas) |

---

## 3. Regras transversais do beta

1. **Idempotência obrigatória.** Todo e-mail passa por
   `dispatchExternalIdempotent` com o `eventID` do evento de origem. O motor de
   lembrete usa eventID sintético estável (ver §8).
2. **Supressão por presença.** Se o destinatário está **online** (cliente WS
   ativo no `Hub` para `tenantID+userID`), o e-mail é **pulado** — a
   notificação in-app já chegou em tempo real. Exceções decididas em beta:
   `lead.assigned` e `deal.contract.signed` enviam mesmo online (marcos
   críticos que o corretor/cliente não pode perder).
3. **Supressão do ator.** Quem executou a ação não recebe e-mail da própria
   ação (ex.: `ActorUserID` em `deal.status_changed`).
4. **Cooldown por categoria.** Máximo de **1 e-mail por destinatário por
   categoria a cada 60 min** (ex.: rajada de mudanças de status no mesmo
   negócio vira 1 e-mail, com resumo "houve N atualizações"). Implementado no
   helper de dispatch (consulta `sent_externals` recente).
5. **Opt-out por categoria.** Tabela nova `comm.notification_prefs`
   (`user_id`, `tenant_id`, `category`, `enabled`). Corretores/operadores:
   tudo ligado por padrão (e-mails transacionais de trabalho). Clientes:
   `deal_updates` e `recommendations` permitem opt-out; `appointments`
   (agenda) permanece sempre ativa no beta. Link "gerenciar preferências" e
   footer de descadastro em todo e-mail.
6. **Degradação segura.** Falha de envio de e-mail **nunca** derruba o
   processamento do evento (log + métrica + DLQ quando aplicável); a
   notificação in-app continua sendo o caminho primário.
7. **Links certos por persona.**
   - Corretor/operador → app admin (`/leads/:id`, `/agenda`, `/esteira/deals/:id`, `/messages/:channel`).
   - Cliente → portal (`/portal/deals/:id`, `/portal/login?email=…` para OTP).

---

## 4. Mapa dos fluxos transacionais

### F1 — Atribuição de lead ao corretor

| Item | Detalhe |
|---|---|
| Gatilhos | Roleta (automática, `lead_roulette_service.go`) e atribuição manual (`lead_service.go Update`, quando muda `assigned_broker_id`). Reatribuição também dispara. |
| Evento | `lead.assigned` (payload: `lead_id`, `tenant_id`, `broker_id`, `channels`, `stage`, `method`, `tags`) |
| Publicador | toca-crm (roleta: `PublishReliable` via `publishAsync`; manual: idem) |
| Consumidor | `comm_lead_assigned` (toca-comm) — já cria in-app + tenta dispatcher externo por canal |
| Destinatário | **Corretor atribuído** (1 e-mail) |
| Conteúdo | Assunto: `Novo lead atribuído: {nome}` · corpo: nome, origem/etapa (`stage`), método (roleta/manual), tags, CTA "Ver lead" → `/leads/:id` |
| Idempotência | `sent_externals` com `eventID` do evento + `email` + broker |
| Mudanças | **L1**: implementar dispatcher de e-mail real (não-noop) no `EventConsumer`; **L2**: enriquecer payload com `lead_name` (roleta e manual); **L3**: resolver e-mail do corretor via `crm.brokers` |
| Fora do beta | Lembretes de aceite/rejeição pendente (SLA) — manter como está hoje |

### F2 — Atualização do negócio para as partes

| Fluxo | Evento (fila) | Parte notificada por e-mail | Conteúdo / CTA |
|---|---|---|---|
| Mudança de etapa/status | `deal.status_changed` (`comm_deal_status_changed`) | **Cliente** (cada `customer_account_id`, menos o ator) | "Seu negócio avançou: {etapa}" → `/portal/deals/:id` |
| Nova proposta | `proposal.sent` (`comm_proposal_sent`) | **Cliente** | "Nova proposta de R$ X" → `/portal/deals/:id` |
| Resposta do cliente à proposta | `proposal.responded` (`comm_proposal_responded`) | **Corretor/operadores do canal do negócio** | "Cliente aceitou/rejeitou/enviou contraproposta" → `/esteira/deals/:id` |
| Contrato assinado (todas as partes) | `deal.contract.signed` (`comm_deal_contract_signed`) | **Cliente** + **admins da empresa** | "Contrato assinado" → portal / esteira |
| Documentos solicitados | `checklist.solicited` (`comm_checklist_solicited`) | **Cliente** | "Envie: {documento}" → portal |

- Resolução de e-mail: cliente → e-mail do lead/`toca_auth.accounts`;
  corretor/operador → e-mail do broker (`crm.brokers`) ou admins
  (`ListCompanyMembersInternal`); participantes do canal do negócio como fonte
  de "quem é operador do deal".
- **Lacuna**: nada a criar em eventos — os consumidores já existem; o trabalho
  é adicionar o braço de e-mail em cada handler (mesmo padrão das parcerias) +
  cooldown (mudanças rápidas de status no mesmo deal agregam).
- **Beta incluído**: status, propostas, contrato, checklist. **Fase 2**:
  assinaturas (envelope/signer events), due diligence, chamados (ticket.*).

### F3 — Eventos e agendas

| Fluxo | Evento | E-mail para | Conteúdo / CTA |
|---|---|---|---|
| Visita/compromisso criado (corretor agenda) | `appointment.created` (**assinado — F2**, fila `comm_appointment_created`) | **Cliente** (só com `customer_account_id` vinculado) | "Compromisso agendado: {título}" → portal |
| Visita solicitada pelo cliente | `client.visit.requested` (fila `comm_client_visit_requested_email`) | **Corretor** | "{cliente} solicitou visita para {data}" → `/agenda?compromisso=:id` |
| Compromisso confirmado | `appointment.updated` (status=Confirmado) | **Cliente** + **Corretor** | Confirmação de data/hora |
| Compromisso reagendado | `appointment.updated` (status=Reagendado) | **Cliente** + **Corretor** | Nova data/hora |
| Compromisso cancelado | `appointment.updated` (status=Cancelado) **ou** `appointment.cancelled` | **Cliente** + **Corretor** | Cancelamento (+ horário original) |

- **L5**: estender `AppointmentUpdatedEventPayload`/`AppointmentCancelledEventPayload`
  com `agent_id` (corretor responsável) e título do compromisso; assinar
  `appointment.created` no comm com fila `comm_appointment_created`.
- Status do calendário: `Pendente, Agendado, Confirmado, Reagendado, Em
  Andamento, Concluido, Cancelado`; tipos: `Visita, Reuniao, Vistoria,
  Assinatura, Entrega`.
- Regra beta: e-mail só para **Confirmado/Reagendado/Cancelado** + criação com
  cliente vinculado (`customer_account_id`). `Pendente/Em Andamento/Concluido`
  permanecem só in-app.

### F4 — Recomendações do corretor ("Sugestão do seu corretor")

| Item | Detalhe |
|---|---|
| Gatilhos | `PUT /leads/:id/recommended-property` (toca-crm) e `PUT /deals/:id/recommended-property` (toca-deal) |
| Hoje | Grava `recommended_property_id` + snapshot e exibe no portal. **Eventos novos publicados (L4 ✅)** |
| Eventos | `lead.recommended_property_set` e `deal.recommended_property_set` — payload compartilhado `RecommendedPropertyEventPayload` (`pkg/events/contracts/recommendation_events.go`): `tenant_id`, `lead_id/deal_id`, `property_id`, snapshot (título, bairro, cidade, estado, preço, foto), `broker_id`, `customer_account_ids` |
| Consumidor | filas `comm_lead_recommended_property` / `comm_deal_recommended_property` (toca-comm) |
| Destinatário | **Cliente** (e-mail do lead/portal) |
| Conteúdo | "Sugestão do seu corretor: {título}" — bairro/cidade + preço · CTA "Ver imóvel" → portal |
| Regras | Opt-out disponível (categoria `recommendations`); cooldown; se cliente online → só in-app |
| Fase 2 | Notificar também quando o cliente solicita visita sobre a recomendação (`client.visit.requested` já cobre) |

### F5 — Lembrete de mensagens não visualizadas (30 min)

| Item | Detalhe |
|---|---|
| Gatilho | Mensagem de chat (canal de negócio, suporte ou portal) **não lida após 30 min** |
| Fonte de dados | `comm.messages` (`sent_at`, `metadata->>'readby'`) + `comm.channels` (`participants`, `muted_by`) |
| Destinatário | Cada participante que (a) não é o remetente, (b) não está em `readby`, (c) não mutou o canal, (d) está offline, (e) ainda não recebeu lembrete para essa conversa |
| Conteúdo | "Você tem mensagem não lida de {remetente} em {canal}" + trecho (≤140 chars) + CTA `/messages/:channel` (interno) ou portal (cliente) |
| Frequência | Varredura a cada **5 min**; **1 lembrete por grupo de mensagens não lidas** (canal + participante + última mensagem não lida). Enquanto o topo do não lido não mudar, o grupo é o mesmo e **nenhum lembrete novo sai**. Mensagem nova depois do lembrete forma um grupo novo e pode ser lembrada de novo, respeitando o cooldown de anti-spam |
| Idempotência | eventID sintético estável ancorado no grupo: `chat_reminder:{channel_id}:{participant_id}:{latest_unread_message_id}` em `sent_externals` |
| Motor | `ChatReminderEngine` em toca-comm (`toca-comm/internal/service/chat_reminder_engine.go`): ticker 5 min + `pg_try_advisory_lock` (padrão toca-financial #445) + query de candidatos em `repository/chat_reminders.go` — **implementado (F3 ✅)** |
| Fase 2 | Resumo diário (digest) em vez de lembretes individuais, para clientes |

### F6 — Follow-up de proposta sem resposta (lembrete temporal)

Aplica ao follow-up de proposta a mesma semântica do lembrete de chat: **a
chave de idempotência é o grupo, não a janela de tempo**.

| Item | Detalhe |
|---|---|
| Gatilho | Proposta aguardando resposta (`SENT` = cliente deve responder; `COUNTER_OFFER` = corretor deve responder) além do limiar da cadência |
| Cadência | Estágio 1 **3 dias** após o envio; estágios seguintes **7 dias** após o anterior; teto de **3** lembretes por proposta e idade máxima de **30 dias** da pendência (env: `PROPOSAL_FOLLOWUP_STAGE1_DAYS`, `PROPOSAL_FOLLOWUP_GAP_DAYS`, `PROPOSAL_FOLLOWUP_MAX_STAGES`, `PROPOSAL_FOLLOWUP_MAX_AGE_DAYS`) |
| Grupo | (proposta + estágio). Enquanto o estágio não avança, toda varredura republica o **mesmo** `event_id` e o dedup de `comm.sent_externals` colapsa — nunca dois e-mails pelo mesmo grupo |
| Idempotência | Chave lógica `DeriveNotificationID(proposal_id, "proposal_followup", stage)` + `comm.sent_externals` único por `(event_id, channel, recipient_id)`. O consumidor deriva a chave do **payload**, não de `evt.EventID()`: evento publicado pelo outbox chega com o id da **linha do outbox** como `MessageId` (`publishRaw(..., doc.ID)`), novo a cada publicação — usá-lo faria retry do drainer/replay da DLQ virar segundo e-mail |
| Estado no agregado | `Proposal.follow_ups` (contador) e `follow_up_last_at` (âncora da próxima janela). O mark acontece **depois** do publish: queda entre os dois republica o mesmo `event_id` em vez de perder o lembrete |
| Destinatário | `SENT` → cliente/contraparte (contas de portal + e-mails diretos das partes sem conta); **cópia** para o corretor responsável. `COUNTER_OFFER` → corretor/operador |
| Motor | `ProposalFollowUpEngine` em toca-deal (`internal/services/proposal_followup_engine.go`): ticker 1h (env `PROPOSAL_FOLLOWUP_INTERVAL_MINUTES`, 0 desliga) + `pg_try_advisory_lock` + varredura cross-tenant `ListProposalsAwaitingResponse` |
| Consumidor | Fila `comm_proposal_followup_email` (`proposal.followup_due`) no toca-comm, categoria `proposals` (entra no opt-out "Propostas e contrapropostas" e no cooldown) |
| Métricas | `proposal_followup_scanned_total`, `proposal_followup_enqueued_total`, `comm_email_sent_total{category="proposals"}`, `comm_email_skipped_total{reason}` |
| Regra | Respondida (`ACCEPTED`/`REJECTED`) ou negócio `CONVERTED`/`CANCELLED`: a régua para. Proposta nova é grupo novo |

### F6.1 — Auditoria dos lembretes temporais (por que só estes repetiam)

Antes de generalizar a correção, todos os produtores periódicos do monorepo
foram auditados (`time.NewTicker`/timers, réguas e workers com lock). A regra
adotada é: **lembrete temporal é ancorado no estado do sujeito, nunca na
janela da varredura**.

| Lembrete temporal | Chave de idempotência | Repetia por janela? |
|---|---|---|
| Chat não lido (toca-comm) | era `…:{hora}` → agora `…:{última mensagem não lida}` | **sim — corrigido (F3)** |
| Follow-up de proposta (toca-deal) | `proposal_followup:{proposal_id}:{stage}` | não (nasceu com a regra — F6) |
| Régua financeira (`reminder_rule_service.go`) | `alreadyRemindedOn(charge, dia)`; cada regra casa em um único dia do vencimento | não |
| SLA de 1º contato (toca-crm) | flag de estado `FirstContactSLAViolatedAt` | não |
| SLA da roleta / escalonamento | transição de estado (`EscalationLevel++`, desatribuição) | não |
| Inadimplência (`charge.overdue`) | `DeriveNotificationID(charge, tipo)` — estável entre ticks | não |
| Worker de visitas (30 s) | publica só na transição e limpa `visit_operation` | não |
| Reajuste / reconciliação / portal sync / signature | não emitem notificação | — |

### F6.2 — Achados de execução (a auditoria não era só sobre repetição)

Ao validar a régua no beta apareceram dois motores temporais que **nunca
rodavam**, pelo mesmo motivo: trabalho de worker sem tenant no contexto saindo
pelo pool de aplicação, que roda sob RLS (`applyJWTClaimsHook` lê o tenant do
ctx; sem claims, a policy nega). Ficavam silenciosos porque o log resumia
"0".

| Motor | Sintoma | Causa | Correção |
|---|---|---|---|
| Follow-up de proposta (toca-deal) | `scanned=0` com proposta pendente no banco | varredura + mark no pool de aplicação, `context.Background()` | `ListProposalsAwaitingResponse` no pool de serviço (`QueryServiceRows`) + `MarkProposalFollowUp` (`jsonb_set` pontual via `ExecServiceRows`); tick com `scanned=0` passa a logar |
| Régua financeira (toca-financial) | `[Reminder Engine] tick complete: tenants=0` com regra ativa no banco | `ListDistinctTenantIDs` no pool de aplicação + iteração sem claims | lista de tenants no pool de serviço + `WithTenantID` por tenant na iteração |
| Inadimplência (toca-financial) | `0 overdue` mesmo com cobranças vencidas | `ListPendingPastDue(ctx, tenant)` sem claims no contexto do loop | `WithTenantID` por tenant (leitura) e por cobrança (processamento) |

Regra para código novo:
1. se um lembrete nasce de varredura periódica, a chave de idempotência deriva
   do **estado do sujeito** (id + estágio/estado), nunca do horário, do dia ou
   do id da publicação;
2. se o trabalho nasce de um worker, a leitura **cross-tenant** sai pelo pool de
   serviço e o **trabalho por tenant** roda com `WithTenantID` no contexto —
   pool de aplicação sem claims enxerga zero linhas;
3. um sweep que "não acha nada" precisa logar isso: silêncio é indistinguível de
   quebra.

---

## 5. Arquitetura de envio (novos componentes em `toca-comm`)

```
evento (RabbitMQ/outbox)
   └─> EventConsumer (handlers existentes)
          ├─ in-app (hoje)          [sem mudança]
          └─ EmailNotifier (novo)   [novo braço]
                ├─ 1. resolve destinatário + e-mail (EmailRecipientResolver)
                ├─ 2. checa opt-out (comm.notification_prefs)
                ├─ 3. checa presença online (Hub) + ator + cooldown
                ├─ 4. dispatchExternalIdempotent(eventID,"email",recipient)
                └─ 5. EmailService.SendTransactional(categoria, to, vars)
                       └─ buildEmailHTML (beta) → Resend
```

**Componentes novos (F0/F1 implementados):**

1. **`EmailRecipientResolver`** (repo `toca-comm/internal/repository/recipient_resolver.go`):
   - `ParticipantEmailByID(tenantID, participantID)` → corretor
     (`crm.brokers.metadata->>'Email'`) ou conta (`toca_auth.accounts`).
   - `LeadEmailByID(tenantID, leadID)` → `crm.leads`.
2. **`EmailNotifier`** (service `toca-comm/internal/service/email_notifier.go`):
   aplica as regras transversais do §3 na ordem: flag global → flag da
   categoria → opt-out (`comm.notification_prefs`) → presença online (Hub) →
   cooldown por categoria (`sent_externals.category`) → e-mail resolvido →
   idempotência (`RegisterIfFirst`) → `SendRawEmail`. Helpers `BuildEmail` e
   `FrontendLink` para montar o HTML no layout padrão.
3. **Prefs**: migração `20261002120000_create_comm_notification_prefs.sql` +
   repo `email_prefs.go`; `sent_externals` ganhou coluna `category` +
   índice (`20261002130000_comm_sent_externals_category.sql`) para cooldown
   por categoria.
4. **Braços de e-mail nos handlers do `EventConsumer`**: helpers
   `notifyClientEmail` / `notifyBrokerEmail` / `notifyOperatorEmail` por
   persona (links de portal vs app), usados nos handlers de F1.
5. **`ChatReminderEngine`** (§8) + tela de preferências — fases F3/F4.

**Config beta (env):**

```
COMM_EMAIL_ENABLED=true                    # kill-switch global
COMM_EMAIL_LEAD_ASSIGNED=true
COMM_EMAIL_DEAL_UPDATES=true
COMM_EMAIL_APPOINTMENTS=true
COMM_EMAIL_RECOMMENDATIONS=true
COMM_EMAIL_CHAT_REMINDERS=true
COMM_EMAIL_COOLDOWN_MINUTES=60
COMM_CHAT_REMINDER_AFTER_MINUTES=30
```

---

## 6. Templates e conteúdo

**Beta: HTML cru via `buildEmailHTML`** (precedente: e-mails de parceria já em
produção). Vantagem: zero dependência de publicar templates no Resend por
ambiente; desvantagem: ajuste de copy exige deploy. **Pós-beta**: migrar cada
categoria para template Resend (React Email) com as mesmas variáveis.

| Categoria | Variáveis | CTA |
|---|---|---|
| `lead_assigned` | nome do lead, origem, método, tags | Ver lead |
| `deal_status` | nome do cliente/negócio, etapa antiga → nova | Acompanhar no portal / esteira |
| `proposal_sent` | valor, negócio | Ver proposta |
| `proposal_responded` | cliente, ação (aceitou/rejeitou/contraproposta), valor | Ver negociação |
| `contract_signed` | negócio, imóvel | Ver contrato |
| `checklist_requested` | documento | Enviar documento |
| `appointment_created/confirmed/rescheduled/cancelled` | tipo, data, hora, endereço/imóvel, corretor | Ver agenda / portal |
| `visit_requested` | cliente, data, hora | Ver agenda |
| `recommendation` | imóvel, bairro, cidade, valor, foto | Ver imóvel |
| `chat_reminder` | remetente, canal, trecho da mensagem | Responder |

Regras de copy: idioma pt-BR; identificar a imobiliária/tenant (remetente
`RESEND_FROM_ADDRESS` e logo); disclaimer de "como gerenciar estas notificações"
com link de preferências; nunca expor dado sensível completo no trecho de chat.

---

## 7. Preferências e opt-out (escopo beta)

- Migração: `comm.notification_prefs (user_id, tenant_id, category, enabled,
  updated_at)` — unique `(user_id, tenant_id, category)`. Ausência de linha =
  ligado (default).
- Categorias: `lead_assigned`, `deal_updates`, `proposals`,
  `appointments`, `recommendations`, `chat_reminders`.
- Endpoint (app admin e portal): `GET/PUT /notifications/email-prefs` no
  toca-comm, autenticado; footer de todo e-mail linka direto
  (`/preferencias` ou `/portal/preferencias`).
- **Regra de negócio beta**: `appointments` não desligável para clientes
  (agenda é compromisso assumido); `lead_assigned` não desligável para
  corretores. As demais categorias são opt-out livre.
- Fase 2: opt-out por tenant (config da imobiliária) e digest diário.

---

## 8. Motor de lembrete de chat (design)

```
ticker 5min (survive a rebuild do router — padrão main.go do toca-financial)
  ├─ advisory lock Postgres (multi-pod: só 1 processa por tick)
  ├─ query: canais abertos com mensagens em [30min, 24h]
  │     onde existe participante P:
  │       P ≠ sender · P ∉ readby · P ∉ muted_by · P offline no Hub
  │       · sem dispatch `chat_reminder:{canal}:{P}:{janela-atual}` em sent_externals
  │       · último lembrete para (P, canal) há ≥ 60min
  ├─ resolve e-mail de P (broker | cliente | conta)
  ├─ envia via EmailNotifier (categoria chat_reminders, sem supressão
  │     de cooldown duplo — o lock/janela já controla)
  └─ métricas: mensagens candidatas, lembretes enviados, suprimidos (online/mute)
```

- Chave de grupo: `chat_reminder:{channel_id}:{participant_id}:{latest_unread_message_id}`
  (a mensagem mais recente ainda não lida é a âncora do grupo; a antiga janela
  arredondada) garante idempotência entre ticks concorrentes e após redelivery.
- Presença: novo helper `Hub.IsUserOnline(tenantID, userID)` (o Hub já mantém
  `clients[tenant][user]`).
- Respeita `COMM_EMAIL_CHAT_REMINDERS` e opt-out do usuário.
- Falha de um destinatário não interrompe o lote (log + segue).

---

## 9. Mudanças fora do toca-comm

| Serviço | Mudança |
|---|---|
| **toca-crm** | Enriquecer `LeadAssignedEvent` com `lead_name` (roleta + assign manual); publicar `lead.recommended_property_set` no `SetRecommendedProperty` (payload com snapshot + `customer_account_id` + `broker_id`). |
| **toca-deal** | Publicar `deal.recommended_property_set` no `SetRecommendedProperty` (mesmo shape, com `deal_id`). |
| **toca-calendar** | Incluir `agent_id` (e título) nos payloads de `appointment.updated`/`appointment.cancelled` (compatível — aditivo). |
| **pkg/events/contracts** | Novos contratos para os eventos de recomendação; campos novos nos contratos de appointment. |
| **toka (frontend)** | Tela de preferências de e-mail (admin + portal) consumindo `GET/PUT /notifications/email-prefs`. Sem mudança no NotificationBell. |

---

## 10. Observabilidade e testes

**Observabilidade**

- Métricas Prometheus (padrão `pkg/metrics`):
  `comm_email_sent_total{category, tenant}`,
  `comm_email_skipped_total{reason=online|actor|optout|cooldown|no_email}`,
  `comm_email_failed_total{category}`,
  `comm_chat_reminder_candidates_total`, `comm_chat_reminder_sent_total`,
  `proposal_followup_scanned_total`, `proposal_followup_enqueued_total`.
- Logs: `resend_id` no sucesso; erro detalhado no fracasso.
- DLQ já existente: eventos reprocessáveis sem duplicar e-mail (por causa da
  idempotência em `sent_externals`).

**Testes**

- Unitários por handler (padrão dos testes de parceria): payload inválido →
  skip; opt-out → skip; online → skip; ator → skip; cooldown → agrega; sucesso
  → registro em `sent_externals`; redelivery → 0 segundo envio.
- Contratos do `EmailService` (padrão `email_service_contract_test.go`).
- Testes do motor: janelas, mute, presença, lock, idempotência sintética.
- **Cenários manuais no beta** (tenant de teste + inbox real):
  1. Roleta atribui lead com canal e-mail → corretor recebe 1 e-mail.
  2. Corretor online com app aberto → não recebe e-mail (recebe sino).
  3. Operador muda etapa do negócio → cliente recebe; operador não recebe.
  4. Corretor recomenda imóvel → cliente recebe com foto e link do portal.
  5. Corretor agenda/reagenda/cancela visita → cliente recebe os 3.
  6. Enviar mensagem para cliente offline → 30 min depois chega 1 lembrete.
     Enquanto a mensagem continuar sem leitura, **não chega outro** (um lembrete
     por grupo); ao ler, o participante deixa de ser candidato. Mensagem nova
     depois do lembrete gera um novo grupo (novo lembrete, após o cooldown).
  7. Matar RabbitMQ no meio → replay da DLQ não duplica e-mail.
  8. Proposta sem resposta: escolher um negócio do tenant de teste cuja
     proposta `SENT` já passou do limiar (`stage1_days`), ou baixar
     `PROPOSAL_FOLLOWUP_STAGE1_DAYS=1` na VPS antes do teste. O cliente recebe
     **um** e-mail de follow-up e o corretor a cópia; ticks seguintes com a
     proposta ainda pendente **não** reenviam. Responder a proposta (ou criar
     proposta nova) muda o comportamento conforme F6.

---

## 11. Sequenciamento do beta

| Fase | Entregas | Critério de saída | Status |
|---|---|---|---|
| **F0 — Fundação** | Dispatcher de e-mail real + `EmailRecipientResolver` + `EmailNotifier` + migração `comm.notification_prefs` (+ `sent_externals.category`) + env flags + helper `SendTransactional` | E-mail de teste por categoria chega; prefs gravam; flags cortam | ✅ implementada |
| **F1 — Fluxos P0** | E-mails: `lead.assigned` (+ payload enriquecido), `deal.status_changed`, `proposal.sent/responded`, `deal.contract.signed`, `checklist.solicited` | Cenários 1–3 passam; sem duplicatas em replay | ✅ implementada |
| **F2 — Agenda** | Extensão dos contratos de appointment (`agent_id`), assinatura de `appointment.created`, e-mails de visita (cliente + corretor), `client.visit.requested` por e-mail | Cenários 4 (agenda) passa; corretor e cliente notificados | ✅ implementada |
| **F3 — Recomendações + chat** | Eventos de recomendação (crm/deal) + e-mail; `ChatReminderEngine` com lock/presença/janelas | Cenários 5–7 passam; 1 lembrete por grupo de não lidas (sem repetição) | ✅ implementada |
| **F4 — Polimento** | Tela de preferências (admin + portal), cooldown tuning, métricas dash, migração para templates Resend, digest | Opt-out ponta a ponta; dash verde por 2 semanas | ✅ preferências (backend+UI) e métricas; templates/digest pós-beta |
| **F6 — Follow-up de proposta** | Régua temporal de proposta sem resposta: motor em toca-deal + `proposal.followup_due` + e-mail ao cliente e cópia ao corretor | 1 lembrete por grupo (proposta + estágio); nenhum reenvio por varredura | ✅ implementada |

**Rollout**: ligar por tenant (flags no `.env.beta` + prefs), começar com o
tenant de teste, depois 1 imobiliária piloto, depois geral.

---

## 11.1 Deploy no ambiente beta (VPS Hostinger)

### Pré-requisitos

- `.env.beta` na VPS com as novas variáveis (copiar o bloco `COMM_EMAIL_*` do
  `.env.beta.example` — `COMM_EMAIL_ENABLED=true` e as categorias desejadas).
- Régua de follow-up de proposta (F6, lida pelo **toca-deal**):
  `PROPOSAL_FOLLOWUP_INTERVAL_MINUTES` (default 60; `0` desliga o sweep),
  `PROPOSAL_FOLLOWUP_STAGE1_DAYS` (3), `PROPOSAL_FOLLOWUP_GAP_DAYS` (7),
  `PROPOSAL_FOLLOWUP_MAX_STAGES` (3; `0` desliga a régua) e
  `PROPOSAL_FOLLOWUP_MAX_AGE_DAYS` (30; régua para de cobrar pendência mais
  velha que isso, evitando rajada em base antiga no primeiro deploy). O e-mail em si
  continua sob os gates do toca-comm (categoria `proposals`).
- `EMAIL_API_KEY` (Resend) já presente no `.env.beta` (o compose mapeia para
  `RESEND_API_KEY`); `FRONTEND_URL`/`PUBLIC_FRONTEND_URL` apontando para
  `https://beta.suitee.com.br` para os links dos e-mails saírem corretos.
- Aprovação do operador para as migrations novas (o migration-gate exige
  `MIGRATION_APPROVAL_SHA` na primeira execução):
  - `supabase/migrations/20261002120000_create_comm_notification_prefs.sql`
  - `supabase/migrations/20261002130000_comm_sent_externals_category.sql`

### Passos

1. **Build e deploy** (imagens `toca-comm`, `toca-crm`, `toca-deal`,
   `toca-calendar`, `toka-frontend` são afetadas):
   ```bash
   make build-beta IMAGE_TAG=<sha-cheia-do-commit>
   make deploy-beta IMAGE_TAG=<sha-cheia-do-commit>
   ```
   O `deploy` roda o preflight de migrations (gate com aprovação), constrói e
   faz o release rolling; as duas migrations novas são aplicadas via Supabase
   CLI na fase `apply`.
2. **Conferir flags no container**:
   ```bash
   docker exec toca-comm env | grep COMM_EMAIL
   # COMM_EMAIL_ENABLED=true, categorias conforme .env.beta
   ```
3. **Verificar migrations**:
   ```bash
   # tabela de preferências existe?
   docker exec <supabase-db> psql "$MIGRATION_DATABASE_URI" \
     -c "\d comm.notification_prefs"
   # coluna category no ledger?
   docker exec <supabase-db> psql "$MIGRATION_DATABASE_URI" \
     -c "\d comm.sent_externals" | grep category
   ```

### Smoke test no beta (tenant de teste)

1. Atribuir um lead (roleta ou manual) com canal e-mail ligado na config da
   roleta → corretor recebe "Novo lead atribuído: {nome}".
2. Mudar etapa de um negócio com cliente do portal → cliente recebe
   "Atualização do seu negócio"; operador online não recebe e-mail.
3. Agendar/confirmar/reagendar/cancelar visita → cliente e corretor recebem.
4. Recomendar imóvel → cliente recebe "Sugestão do seu corretor".
5. Mensagem para cliente offline → após 30 min, **1 lembrete por grupo** de
   mensagens não lidas (não repete enquanto continuar sem leitura).
6. Sino (admin e portal) → seção "E-mails" lista as 6 categorias; toggles
   travados conforme persona; opt-out corta o envio na hora.
7. `curl -s .../api/v1/metrics | grep comm_email` (gateway interno) → séries
   `comm_email_sent_total`, `comm_email_skipped_total`,
   `comm_chat_reminder_sent_total` presentes.

### Rollback

- **Parar o canal sem redeploy**: `COMM_EMAIL_ENABLED=false` no `.env.beta` e
  `docker compose up -d toca-comm` (recreate com a env nova) — as
  notificações in-app continuam intactas.
- **Categoria específica**: desligar a flag `COMM_EMAIL_*` correspondente.
- **Reverter código**: `make deploy-beta IMAGE_TAG=<sha-anterior>` (migrations
  novas são aditivas e convivem com a versão anterior).

---

## 12. Fora do escopo do beta (registrado para depois)
- Assinaturas por e-mail (`signature.*`, signer events) — fase 2.
- Chamados (`ticket.*`) por e-mail — fase 2.
- Lembretes de SLA de lead (aceite/rejeição) — fase 2.
- Proprietários como parte notificada em negócios de captação — fase 2.
- WhatsApp/SMS nestes mesmos fluxos (o dispatcher fica pronto; ativação é
  decisão de produto por canal).
- Push web (aba fechada) — ver limitação documentada em
  `system-notifications.md`.
- Internacionalização de templates.
