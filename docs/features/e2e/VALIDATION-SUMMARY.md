# Validação E2E — Resumo Consolidado

Data da revalidação: 2026-07-17
Versão: 2.1 — dez jornadas revalidadas com evidência de grafo, código e testes

Este documento separa a auditoria histórica da revalidação atual. As contagens atuais
representam lacunas **residuais**; uma implementação parcial continua contada na
severidade original. Não se inferiu sucesso apenas pela existência de modelo, rota ou
evento: o estado exige ligação observável entre as camadas ou teste focado compatível.

## Status por jornada

| Jornada | Status | VALIDATION | Gaps 🔴 | Gaps 🟡 | Gaps 🟢 |
|---|---|---|---:|---:|---:|
| 01 — Captação → Locação operacional | ⚠️ Revalidada | [VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md) | 2 | 4 | 3 |
| 02 — Compra e Venda completa | ⚠️ Revalidada | [VALIDATION-02](./VALIDATION-02-compra-venda.md) | 6 | 7 | 0 |
| 03 — Lead → Qualificação → Roleta | ⚠️ Revalidada | [VALIDATION-03](./VALIDATION-03-roleta.md) | 0 | 5 | 1 |
| 04 — Vistoria → Saída → Distrato | ⚠️ Revalidada | [VALIDATION-04](./VALIDATION-04-vistoria-encerramento.md) | 4 | 5 | 3 |
| 05 — Inadimplência → Judicial | ⚠️ Revalidada | [VALIDATION-05](./VALIDATION-05-inadimplencia.md) | 1 | 6 | 1 |
| 06 — Comunicação cross-canal | ⚠️ Revalidada | [VALIDATION-06](./VALIDATION-06-cross-canal.md) | 3 | 4 | 3 |
| 07 — Portal cliente completo | ⚠️ Revalidada | [VALIDATION-07](./VALIDATION-07-portal-cliente.md) | 0 | 8 | 2 |
| 08 — Portal proprietário | ⚠️ Revalidada | [VALIDATION-08](./VALIDATION-08-portal-proprietario.md) | 2 | 5 | 1 |
| 09 — Multi-tenant workspaces | ⚠️ Revalidada | [VALIDATION-09](./VALIDATION-09-multi-tenant.md) | 0 | 7 | 3 |
| 10 — Auditoria E2E + LGPD | ⚠️ Revalidada | [VALIDATION-10](./VALIDATION-10-auditoria-lgpd.md) | 5 | 10 | 2 |

**Cobertura:** revalidação atual **10/10 (100%)**, com **23 🔴, 61 🟡 e
19 🟢 residuais**. Esses números medem lacunas ainda existentes; não somam os itens
históricos já implementados.

### Leitura executiva atual

- Compra e venda ganhou matching, contraproposta, policy de aprovação por tenant e
  comissão SALE; NFS-e municipal, DIMOB de venda e repasse líquido ainda bloqueiam o E2E.
- Cobrança possui canais Meta/Zenvia, lock, garantia e judicialização; seguradora real,
  consistência de status e retorno do imóvel permanecem pendentes.
- Portais têm origem WebSocket restrita, finanças e banking; faltam hardening de OTP,
  KPIs do investidor, notificação de repasse e solicitação de encerramento pelo cliente.
- Auditoria/LGPD evoluiu no backend, mas a página global não consome o endpoint e os
  direitos de acesso/exclusão ainda não atravessam todos os serviços.
- Captação/locação fechou portais, conversão, gates do deal e realtime; formulário
  público tenant, webhook PIX e auditoria uniforme ainda faltam.
- Roleta agora conclui o caminho aceitar/rejeitar/primeiro contato/desqualificar; o
  modelo de SLA, seus KPIs e a validação de qualificação ainda precisam convergir.
- Vistoria possui checklist, fotos, diff e multa; o pedido de encerramento no portal e
  a cadeia automática de laudo/distrato/Clicksign permanecem abertos.
- Comunicação tem atribuição realtime, visibilidade no backend e idempotência no
  portal; faltam notas internas no admin, todos os tipos no sino e canal por ticket.
- Multi-tenant possui troca de empresa e banco de serviço fail-closed; cache,
  convenção de storage, auditoria before/after e métricas ainda exigem hardening.

> **P1-07 está concluído no escopo de auditoria:** as dez jornadas foram
> revalidadas e seus gaps residuais foram registrados. Isso não significa que os
> **23/61/19 gaps funcionais** estejam implementados ou encerrados.

---

## Inventário histórico (auditoria de maio de 2026 — não usar como backlog atual)

### Top gaps críticos registrados na auditoria inicial

Ordenados por impacto e dependência:

| Rank | Gap | Camada | Jornadas afetadas | Sprint |
|---|---|---|---|---|
| 1 | **NFS-e sem integração municipal real + cert. digital + multi-município** | toca-financial | 02, 04 (vistorias), 05 | 2 |
| 2 | **DIMOB sem geração de TXT no layout RFB** | toca-financial | 02, 08 | 3 |
| 3 | **Informe de Rendimentos genérico (sem agregação por owner)** | toca-financial | 02, 08 | 3 |
| 4 | **WhatsApp dispatcher é Noop** — canal crítico de cobrança não envia | toca-comm | 05, 06 | 1 |
| 5 | **SMS dispatcher é Noop** | toca-comm | 05, 06 | 2 |
| 6 | **Comissão SALE automática inexistente** (só rental) | toca-financial | 02 | 1 |
| 7 | **Match Properties / Cruzamento Inteligente** sem endpoint | toca-crm | 02, 03 | 1 |
| 8 | **Approval gate por valor (> R$ 500k)** ausente | toca-deal | 02 | 1 |
| 9 | **`audit.Record()` ausente em handlers críticos** | múltiplos | 01, 10 | 3 |
| 10 | **PII masking não confirmado no audit** | pkg/audit + pkg/pii | 01, 10 | 3 |
| 11 | **Validações de domínio em `moveDeal` ausentes** (`proposal_not_approved`, `parties_pending`, `spouse_missing`) | toca-deal | 01, 02 | 1 |
| 12 | **`convertToClient()` não automático** após captação | toca-crm | 01, 02 | 1 |
| 13 | **BUG**: Acionamento de Garantia seta status errado (`LEGAL_ACTION` em vez de `GUARANTEE_ACTIVATED`) | Frontend | 05 | 1 (1 dia) |
| 14 | **BUG**: Rescisão não atualiza `rental.status='TERMINATED'` | Frontend | 05 | 1 (1 dia) |
| 15 | **Acionamento de Garantia end-to-end ausente** (sem modelo, endpoint nem integração com seguradoras) | toca-financial | 05 | 3 |
| 16 | **CORS aberto no WebSocket** (`CheckOrigin: return true`) — risco CSRF | toca-comm | 07 (transversal) | 0 (1-2 dias) |
| 17 | **Checklist por cômodo (UI vistoria)** não existe — feature central da J04 inexistente | Frontend | 04 | 1 (2 sem) |
| 18 | **Diff visual entrada vs saída** não existe — sem comparação para identificar danos | Frontend | 04 | 1 (parte de 17) |
| 19 | **Geração PDF Laudo Vistoria** ausente — campo `ReportURL` existe mas sem job/template | Backend (toca-ops) | 04 | 3 |
| 20 | **Geração PDF Distrato** ausente — apenas evento publicado, sem documento | Backend (toca-deal/toca-signature) | 04 | 3 |
| 21 | **Botão + endpoint "Solicitar Encerramento"** ausente (cliente não pode iniciar) | Frontend + Backend | 04 | 2 |
| 22 | **Fórmula multa 3 meses decrescentes** não implementada | Backend (toca-deal) | 04 | 2 |
| 23 | **Comentários de tickets sem `is_public`/`visibility`** — privacy issue (notas internas visíveis no portal) | Backend (toca-ops) | 06 | 1 |
| 24 | **`TicketService.Assign()` não publica `ticket.assigned`** — assignee não recebe notificação | Backend (toca-ops) | 06 | 1 |
| 25 | **NotificationCenter sem handlers para tipos de ticket** | Frontend (NotificationBell) | 06 | 1 |
| 26 | **Canal "support" não criado automaticamente** para contract | Backend (toca-comm) | 06 | 2 |
| 27 | **Comentários sem idempotência (`client_request_id`)** — retry duplica | Backend (toca-ops) | 06 | 2 |
| 28 | **Endpoint `POST /leads/:id/accept-assignment`** ausente — corretor não pode aceitar lead | Backend (toca-crm) | 03 | 1 |
| 29 | **Endpoint `POST /leads/:id/reject-assignment`** ausente | Backend (toca-crm) | 03 | 1 |
| 30 | **SLA Primeiro Contato (1h) não gerenciado** — Worker só monitora PENDING_ACCEPTANCE | Backend (toca-crm) | 03 | 2 |
| 31 | **AcceptLeadModal + countdown SLA visual** ausentes no frontend | Frontend | 03 | 1 |
| 32 | **Botão "Desqualificar" não existe** em LeadDetails | Frontend | 03 | 3 |
| 33 | **Visualização do matching de especialidade** ausente (debug roteamento) | Frontend | 03 | 4 |
| 34 | ~~**Isolamento de `transfers` por `account_id` ausente** — owner A pode baixar comprovante de owner B (mesmo tenant) — **RISCO LGPD/PRIVACY**~~ | Backend (toca-financial) | 08 | **RESOLVIDO** |
| 35 | ~~**Download receipt sem validação cross-account** (`transfer.owner_lead.account_id == JWT.account_id`)~~ | Backend (toca-financial) | 08 | **RESOLVIDO** |
| 36 | ~~**Endpoint `GET /client-portal/transfers`** ausente — owner não tem como listar repasses~~ | Backend (toca-financial) | 08 | **RESOLVIDO** |
| 37 | ~~**"Meus Repasses" sem UI** no PortalFinance — owner não vê histórico de repasses~~ | Frontend | 08 | **RESOLVIDO** |
| 38 | ~~**"Declaração para IR" desabilitada** em PortalMenu — item bloqueado no menu~~ | Frontend | 08 | **RESOLVIDO** |
| 39 | ~~**Informe de Rendimentos placeholder** — backend gera entry genérica sem agregação por owner~~ | Backend (toca-financial) | 08, 02 | **RESOLVIDO** |
| 40 | ~~**Endpoint `GET /client-portal/charges`** com filtragem por owner ausente~~ | Backend (toca-financial) | 08 | **RESOLVIDO** |
| 41 | ~~**`transfer.processed` event não publicado** — sem trigger para notificação ao owner~~ | Backend (toca-financial) | 08 | **RESOLVIDO** |
| 42 | **PortalProfile sem campos bancários** — owner não atualiza dados de PIX/conta | Frontend | 08 | 2 |
| 43 | **Backend `PATCH /auth/me` não aceita campo `banking`** | Backend (toca-auth) | 08 | 2 |
| 44 | **Variação A — parceiro investidor sem dashboard KPIs** (receita, inadimplência, vacância) | Frontend + Backend | 08 | 4 |
| 45 | **Sem dropdown "Trocar empresa" no avatar** — usuário precisa logout para trocar | Frontend | 09 | 0 (1-2 dias) |
| 46 | **`audit.Record()` ausente em toca-crm** (Lead.Create/Assign/Disqualify/RouletteAssign + RouletteConfigService) | Backend (toca-crm) | 10 | 1 |
| 47 | **`audit.Record()` ausente em toca-auth** (Login + Settings.UpdatePermissions) | Backend (toca-auth) | 10 | 1 |
| 48 | **`audit.Record()` ausente em toca-ops** (Ticket.Create/Comment/Assign) | Backend (toca-ops) | 10 | 1 |
| 49 | **Endpoint `GET /audit-trail` global ausente** (existe só per-entity) | Backend (toca-core/auth) | 10 | 2 |
| 50 | **Updates registram apenas `after`, sem `before` snapshot** — diff impossível | Backend (toca-deal) | 10 | 1 |
| 51 | **4 entidades ausentes em ENTITY_TYPES frontend** (lead, setting, auth, roulette_config) | Frontend | 10 | 1 |
| 52 | **PII masking ausente no frontend audit-trail** (CPF, banking visíveis ao admin) | Frontend | 10 | 3 |
| 53 | **Export assíncrono não implementado** (períodos > 30d travam) | Backend + Frontend | 10 | 2 |
| 54 | **Endpoint LGPD `GET /lgpd/me/data` (Art. 9 acesso) ausente** — risco multa ANPD | Backend (toca-auth) | 10 | 3 |
| 55 | **Endpoint LGPD `DELETE /lgpd/me/account` (Art. 18 esquecimento) ausente** | Backend (toca-auth) | 10 | 3 |
| 56 | **Política de Privacidade + aceite ausente** — sem consentimento válido (Art. 8) | Frontend + Backend | 10 | 3 |
| 57 | **Consentimento marketing ausente** em user_preferences (sem opt-in/out estruturado) | Backend | 10 | 3 |

---

## Mapa de gaps por camada

### Frontend (`toka/`)

| Gap | Severidade | Jornada |
|---|---|---|
| Formulário público para lead tenant | 🔴 | 01 |
| **BUG**: Acionamento Garantia com status `LEGAL_ACTION` (deveria `GUARANTEE_ACTIVATED`) | 🔴 | 05 |
| **BUG**: Rescisão não atualiza `rental.status='TERMINATED'` | 🔴 | 05 |
| Alerta visual COUNTER_OFFER no Kanban | 🟡 | 02 |
| Botão "Aceitar Contraproposta" diferenciado | 🟡 | 02 |
| Approval gate por valor (sem alerta UI) | 🟡 | 02 |
| Distribuição automática 40/60 comissão | 🔴 | 02 |
| NFS-e form completo na UI | 🟡 | 02 |
| Score de match visual na sidebar | 🟢 | 02 |
| Timeline "Atividades" em LeadDetails | 🟡 | 01 |
| Fluxo "aceitar lead" ambíguo na UI | 🟡 | 01 |
| Toasts genéricos (vs personalizados) | 🟢 | 01 |
| Labels sem acentos ("Criacao", "Edicao") | 🟢 | 01 |
| PortalFinance "Vence em X dias" para OVERDUE (deveria "Vencida há X dias") | 🟡 | 05 |
| Régua de cobrança sem visualização em RentalDetails | 🟡 | 05 |
| Cálculo de juros + multa não exibido no PortalFinance | 🟡 | 05 |
| Template WhatsApp genérico (variáveis vs valores) | 🟡 | 05 |
| Dashboard portal: lembrete "Proposta disponível" ausente em PROPOSAL stage | 🟡 | 07 |
| OTP message: "Código de verificação enviado..." vs BDD "Código enviado..." | 🟢 | 07 |
| Email confirmation flow não implementado | 🟢 | 07 |
| **Checklist por cômodo (UI completa)** não existe | 🔴 | 04 |
| **Upload de fotos por item do checklist (UI)** não existe | 🔴 | 04 |
| **Diff visual vistoria entrada vs saída** não existe | 🔴 | 04 |
| **Botão "Solicitar Encerramento" no portal cliente** ausente | 🔴 | 04 |
| Toast "Cobrança lançada com sucesso!" ausente em Maintenance | 🟡 | 04 |
| Vistoria Periódica sem diferenciação visual | 🟡 | 04 |
| Orquestração: laudo → PDF → anexar contrato → Clicksign | 🟡 | 04 |
| Mensagem "Ticket criado" vs "Solicitação criada" | 🟢 | 04 |
| Dropdown tipo de vistoria (Entrada/Saída/Periódica) ausente | 🟢 | 04 |
| **NotificationCenter não reconhece tipos de ticket** (só `lead_assigned` e `chat_message`) | 🔴 | 06 |
| Reenvio de boleto ausente em Finance.tsx (existe em Rentals.tsx) | 🟡 | 06 |
| Detecção de push permission + fallback email ausente no portal | 🟡 | 06 |
| Retry de comentário em Chamados.tsx (admin) ausente | 🟡 | 06 |
| **AcceptLeadModal + countdown SLA visual** não existem | 🔴 | 03 |
| **Botão "Desqualificar" não existe** em LeadDetails | 🔴 | 03 |
| **Visualizar matching de especialidade** ausente | 🔴 | 03 |
| KPI "Tempo Médio SLA" é mock hardcoded | 🟡 | 03 |
| Alerta admin "Leads não atribuídos" ausente | 🟡 | 03 |
| SLA-pause automático com lógica unclear no frontend | 🟡 | 03 |
| **"Meus Repasses" sem UI** em PortalFinance | 🔴 | 08 |
| **"Declaração para IR" desabilitada** em PortalMenu | 🔴 | 08 |
| **PortalProfile sem campos bancários** | 🔴 | 08 |
| **Variação A — dashboard parceiro investidor** ausente | 🔴 | 08 |
| Dashboard owner sem widgets específicos (próximo repasse, inadimplência) | 🟡 | 08 |
| PortalFinance não lê query param `rental_id` | 🟡 | 08 |
| Notificação push de repasse sem badge "Financeiro" | 🟡 | 08 |
| Sem confirmação visual após atualizar dados bancários | 🟢 | 08 |
| **Sem dropdown "Trocar empresa" no avatar dropdown** | 🔴 | 09 |
| Sem toast/feedback no 401 (vínculo removido) | 🟡 | 09 |
| Cache reset usa key genérica (sem company_id) | 🟡 | 09 |
| `selectCompany()` não invalida queryClient direto (race condition) | 🟡 | 09 |
| **4 entidades ausentes em ENTITY_TYPES** (lead, setting, auth, roulette_config) | 🔴 | 10 |
| **PII masking ausente no /audit-trail** (CPF/banking visíveis) | 🔴 | 10 |
| Períodos predefinidos ausentes (24h/7d/30d) | 🟡 | 10 |
| Filtro por `entity_id` ausente (LGPD alvo) | 🟡 | 10 |
| Indicação visual "autor=sistema (roleta)" ausente | 🟡 | 10 |
| Metadados (regra, pool) não renderizados na expansão | 🟡 | 10 |

### Backend Go (`toca-*`)

| Gap | Severidade | Microsserviço | Jornada |
|---|---|---|---|
| WhatsApp dispatcher é Noop | 🔴 | toca-comm | 05, 06 |
| SMS dispatcher é Noop | 🔴 | toca-comm | 05, 06 |
| Acionamento de Garantia end-to-end ausente | 🔴 | toca-financial | 05 |
| Match Properties / Cruzamento sem endpoint | 🔴 | toca-crm | 02 |
| Comissão SALE automática inexistente | 🔴 | toca-financial | 02 |
| Approval gate por valor | 🔴 | toca-deal | 02 |
| Validações `parties_pending`, `spouse_missing` | 🔴 | toca-deal | 01, 02 |
| `convertToClient()` não automático | 🔴 | toca-crm | 01, 02 |
| Integração portais externos é stub | 🔴 | toca-core | 01 |
| WebSocket `lead_assigned` desconectado | 🔴 | toca-comm | 01 |
| ~~`ticket_update` + `ticket_comment` sem publishers~~ — **corrigido em J06**: eventos `ticket.created`, `ticket.status_changed`, `ticket.comment_added` existem; divergência é só de naming | 🟢 | toca-ops | 01 → 06 |
| `audit.Record()` ausente em handlers | 🔴 | múltiplos | 01 |
| Scheduler sem lock distribuído (multi-instância duplica disparos) | 🔴 | toca-financial | 05 |
| Negociação NÃO pausa régua automaticamente | 🔴 | toca-financial | 05 |
| Judicial sem metadados (número processo, vara, advogado) | 🔴 | toca-financial | 05 |
| `proposal_update` não publicado WS | 🟡 | toca-deal | 01 |
| Webhook PIX (banco) ausente | 🟡 | toca-financial | 01 |
| Endpoint dedicado "aceitar contraproposta" | 🟡 | toca-deal | 02 |
| Transfer type explícito (commission vs rental) | 🟡 | toca-financial | 02 |
| Status "Vendido" sem listener para portais | 🟡 | toca-core | 02 |
| Lead buyer fields nested vs top-level | 🟡 | toca-crm | 02 |
| Integração real Serasa | 🟡 | toca-deal | 02 |
| `lead_status_changed` sem actor_user_id | 🟡 | toca-crm | 01 |
| `document_uploaded` sem publisher WS | 🟡 | toca-deal | 01 |
| Naming `LEGAL_ACTION` vs `JUDICIAL` divergente | 🟡 | toca-financial | 05 |
| Rescisão não atualiza Property para "Em Análise" | 🟡 | toca-core | 05 |
| Sem `notification_preferences` (LGPD opt-out) | 🟡 | toca-comm | 05 |
| **CORS aberto no WebSocket** (CSRF risk) | 🔴 | toca-comm | 07 |
| Erros PT-BR no accept-invite não mapeados (7 traduções) | 🟡 | toca-auth | 07 |
| `UpdateMe` sem validações server-side (firstname/lastname/phone) | 🟡 | toca-auth | 07 |
| `UpdateMe` sem audit log (LGPD-sensible) | 🟡 | toca-auth | 07 |
| Rate limit ausente em OTP (request + verify, brute force) | 🟡 | toca-auth | 07 |
| Rate limit ausente em `/client-portal/*` endpoints | 🟡 | toca-deal/toca-financial | 07 |
| PII leak risk no `RequestSignatureKey` (security by obscurity) | 🟡 | toca-deal | 07 |
| OTP code length divergente (spec 8 vs backend 6-8) | 🟡 | toca-auth | 07 |
| **Geração PDF Laudo Vistoria** ausente (`ReportURL` vazio) | 🔴 | toca-ops | 04 |
| **Geração PDF Distrato** ausente (apenas evento publicado) | 🔴 | toca-deal/toca-signature | 04 |
| **Endpoint `POST /client-portal/rentals/:id/terminate-request`** ausente | 🔴 | toca-deal | 04 |
| **Fórmula multa 3 meses decrescentes** não implementada | 🔴 | toca-deal | 04 |
| Modo "Descontar Proprietário" stub (comentário "future: deduction on transfer") | 🟡 | toca-financial | 04 |
| Endpoint dedicado agendamento fornecedor com data + `notify_tenant` | 🟡 | toca-ops | 04 |
| Endpoint dedicado upload fotos vistoria | 🟡 | toca-ops | 04 |
| Eventos `inspection_created` / `inspection_completed` não publicados | 🟡 | toca-ops | 04 |
| Comparação visual entrada vs saída sem validação backend | 🟢 | toca-ops | 04 |
| Relatório consolidado de locação encerrada | 🟢 | toca-financial | 04 |
| **Comentários sem `is_public`/`visibility`** (privacy issue) | 🔴 | toca-ops | 06 |
| **`Assign()` não publica `ticket.assigned`** | 🔴 | toca-ops | 06 |
| **Canal `support` não criado automaticamente** para contract | 🔴 | toca-comm | 06 |
| **Comentários sem idempotência (`client_request_id`)** | 🔴 | toca-ops | 06 |
| Validação de transição de status ausente (closed → reopened) | 🟡 | toca-ops | 06 |
| Reenvio de boleto sem rate limit | 🟡 | toca-financial | 06 |
| Granularidade de tipo em attachments ausente | 🟢 | toca-ops | 06 |
| `BroadcastEventToTenant()` permite broadcast amplo (risco mínimo) | 🟢 | toca-comm | 06 |
| Padronizar naming `ticket_update`/`ticket_comment` vs `ticket.created` | 🟢 | toca-ops + BDD | 06 |
| **Endpoint `POST /leads/:id/accept-assignment`** ausente | 🔴 | toca-crm | 03 |
| **Endpoint `POST /leads/:id/reject-assignment`** ausente | 🔴 | toca-crm | 03 |
| **SLA Primeiro Contato (1h) não gerenciado** após aceite | 🔴 | toca-crm | 03 |
| SLA aceite vs primeiro contato sem campo separado em `SLATier` | 🟡 | toca-crm | 03 |
| Qualification submission sem validação contra `QualFields` | 🟡 | toca-crm | 03 |
| Disqualify sem fluxo estruturado (sem endpoint dedicado) | 🟡 | toca-crm | 03 |
| `SLAWorkerInterval` hardcoded (1 min) | 🟡 | toca-crm | 03 |
| RouletteHistory sem `previous_index`/`new_index` (debug round-robin) | 🟢 | toca-crm | 03 |
| **Isolamento `transfers` por `account_id` ausente** (LGPD/Privacy) | 🔴 | toca-financial | 08 |
| **Download receipt sem validação cross-account** | 🔴 | toca-financial | 08 |
| **Endpoint `GET /client-portal/transfers`** ausente | 🔴 | toca-financial | 08 |
| **Endpoint `GET /client-portal/charges`** específico portal ausente | 🔴 | toca-financial | 08 |
| **`transfer.processed` event não publicado** | 🔴 | toca-financial | 08 |
| **Backend `PATCH /auth/me` não aceita `banking`** | 🔴 | toca-auth | 08 |
| Endpoint KPIs portfolio (parceiro investidor) ausente | 🟡 | toca-financial | 08 |
| Evento `rental.termination_requested` ausente (gap herdado J04) | 🟡 | toca-deal | 08, 04 |
| `DATABASE_URI_SERVICE` fallback (sem validação startup) | 🟡 | pkg/database | 09 |
| Storage folder convention edge case (uploads fora de `/tenant_id/`) | 🟡 | infra/storage | 09 |
| Audit `company.switched` não publicado em SwitchContext | 🟡 | toca-auth | 09 |
| Lazy migration `functional_role` default sem warning | 🟡 | toca-auth | 09 |
| Race condition `last_company_id` durante refresh token | 🟡 | toca-auth | 09 |
| **`audit.Record()` ausente em toca-crm** (Lead.* + RouletteConfig) | 🔴 | toca-crm | 10 |
| **`audit.Record()` ausente em toca-auth** (Login + Settings.UpdatePermissions) | 🔴 | toca-auth | 10 |
| **`audit.Record()` ausente em toca-ops** (Ticket.*) | 🔴 | toca-ops | 10 |
| **Endpoint `GET /audit-trail` global ausente** | 🔴 | toca-core ou toca-auth | 10 |
| **Updates só registram `after`, sem `before` snapshot** (Diff impossível) | 🔴 | toca-deal | 10 |
| **Export assíncrono CSV/PDF ausente** | 🔴 | toca-core | 10 |
| **Endpoint LGPD `GET /lgpd/me/data` (Art. 9)** ausente | 🔴 | toca-auth | 10 |
| **Endpoint LGPD `DELETE /lgpd/me/account` (Art. 18)** ausente | 🔴 | toca-auth | 10 |
| **Política Privacidade + `POST /terms/accept`** ausentes | 🔴 | toca-auth | 10 |
| **Consentimento marketing ausente** em user_preferences | 🔴 | toca-auth | 10 |
| External_id Clicksign não em audit contract_signed | 🟡 | toca-deal | 10 |
| Hash PDF assinado não em audit | 🟡 | toca-deal/toca-signature | 10 |
| Hook automático slog PII masking ausente | 🟡 | pkg/pii + observability | 10 |
| Audit de mudanças de consentimento ausente | 🟡 | toca-auth | 10 |
| TTL automático `audit.events` (sem cron DROP PARTITION > 5y) | 🟡 | pkg/audit / cron | 10 |
| Sub-processadores não documentados (Clicksign, Twilio, Supabase, Resend) | 🟡 | docs/compliance | 10 |
| CPF/banking em JSONB plaintext (não encriptado em rest) | 🟡 | toca-crm, toca-auth | 10 |
| Brute force lockout via 5 login_failed em 1min ausente | 🟡 | toca-auth | 10 |

### Integrações Fiscais (NFS-e, DIMOB, Informe)

| Gap | Severidade | Componente |
|---|---|---|
| NFS-e sem integração municipal real | 🔴 | toca-financial / pkg/nfse |
| NFS-e sem certificado digital / assinatura XML | 🔴 | toca-financial / pkg/nfse |
| NFS-e sem suporte multi-municípios | 🔴 | toca-financial |
| DIMOB sem geração de TXT no layout RFB | 🔴 | toca-financial |
| Informe genérico (1 para todos) | 🔴 | toca-financial |
| Informe sem cálculo IRRF | 🔴 | toca-financial |
| Cancelamento NFS-e funcional | 🟡 | toca-financial |
| DIMOB sem job assíncrono | 🟡 | toca-financial |

### Compliance & Observabilidade

| Gap | Severidade | Componente |
|---|---|---|
| PII masking não confirmado em `audit.Snapshot()` | 🟡 | pkg/audit + pkg/pii |
| `audit.Record()` ausente em handlers | 🔴 | múltiplos |

---

## Roadmap unificado (16 semanas)

### Sprint 0 — Bugs e segurança crítica (3-4 dias)

**Objetivo**: corrigir KPIs quebrados na Jornada 05 + fechar risco de CSRF + **eliminar vazamento de transfers (LGPD)** + UX gap multi-tenant.

- Frontend: `handleGarantia()` setar `status='GUARANTEE_ACTIVATED'` (não `LEGAL_ACTION`)
- Frontend: `handleRescisao()` chamar `rentalService.terminate(rentalId)`
- Backend (toca-comm): `CheckOrigin` no WebSocket validar contra env `PORTAL_ORIGIN` / `ADMIN_ORIGIN`
- Backend (toca-ops): `is_public`/`visibility` em comments + filtro no portal endpoints
- Backend (toca-financial): validar `transfer.owner_lead.account_id == JWT.account_id` em `GetByID` + `Receipt` — **RISCO LGPD/PRIVACY**
- Frontend: adicionar item "Trocar empresa" no avatar dropdown (J09 A1) + toast no 401 (J09 M1)

### Sprint 1 — Bloqueios e fluxo automático (2 semanas)

**Objetivo**: destravar fluxos de captação, esteira, venda e cobrança via WhatsApp.

- toca-crm: listener de `property.captured` → dispara `convertToClient(ownerLeadId)`
- toca-crm: implementar `LeadService.MatchProperties(leadID)` + endpoints
- toca-deal: validações `proposal_not_approved`, `parties_pending`, `spouse_missing` em `UpdateStatus`
- toca-deal: approval gate configurável por valor (`> R$ 500k` ou threshold por tenant)
- toca-financial: branch SALE em `ContractSignedEventHandler` com distribuição automática 40/60
- toca-comm: wire `lead_assigned` no hub WebSocket
- toca-comm: **integrar WhatsApp dispatcher** (Twilio ou Z-API ou UltraMsg) — canal crítico para cobrança
- toca-financial: **pausar régua** quando Collection `status='NEGOTIATED'`
- toca-financial: **lock distribuído** no scheduler (pg_advisory_lock)
- toca-auth: **rate limit** em OTP (request + verify) e em `UpdateMe`
- toca-auth: **validações server-side** em `UpdateMe` (firstname/lastname/phone)
- toca-deal/toca-financial: **rate limit** em endpoints `/client-portal/*`
- toca-financial: **`GET /client-portal/transfers`** filtrando por `owner_lead.account_id`
- toca-financial: **`GET /client-portal/charges`** específico para portal (owner + tenant)
- toca-financial: publicar evento **`transfer.processed`** + handler que notifica owner
- Frontend (PortalFinance): seção/aba **"Meus Repasses"** para owner
- Backend (toca-crm): **`audit.Record()`** em LeadService.Create/Assign/Disqualify/RouletteAssign + RouletteConfigService.Update — pré-requisito do cenário principal J10
- Backend (toca-auth): **`audit.Record()`** em Login (com IP/user-agent) + SettingsService.UpdatePermissions/UpdateNotifications
- Backend (toca-ops): **`audit.Record()`** em TicketService.Create/Comment/Assign
- Backend (toca-deal): `Snapshot()` antes de updates para capturar `before` (diff frontend depende)
- Frontend (AuditTrail): adicionar `lead`, `setting`, `auth`, `roulette_config` em `ENTITY_TYPES` + labels

### Sprint 2 — NFS-e real + SMS + dados bancários (3-4 semanas)

**Objetivo**: emitir NFS-e conforme ABRASF nas 3 capitais principais + SMS.

- pkg/nfse: adapter ABRASF + clientes municipais (SP, RJ, BH)
- pkg/cert: integração com certificado digital A1/A3
- pkg/xml-signer: assinatura XML conforme padrão municipal
- toca-financial: form completo de emissão (frontend + backend)
- toca-financial: cancelamento dentro do prazo legal
- toca-ops: publishers `ticket.updated` e `ticket.comment.created`
- toca-comm: **integrar SMS dispatcher** (Twilio ou Zenvia)
- toca-auth: estender schema `accounts.metadata.individual.banking` + handler aceitar `banking` em `UpdateProfile`
- Frontend (PortalProfile): seção **"Dados Bancários"** (banco, agência, conta, tipo, PIX) + toast "Pendente validação"
- Backend (toca-core ou toca-auth): **`GET /audit-trail` global** com filtros tenant/entity/action/period + paginação
- Backend (toca-core): **Export CSV/PDF assíncrono** com job queue + notification quando pronto
- Frontend (AuditTrail): períodos predefinidos + filtro `entity_id` + indicação visual "autor=sistema" + render `metadata`
- Backend (toca-auth): **brute force lockout** (5 login_failed em 1min) — pré-requisito J10 + UX login

### Sprint 3 — DIMOB, Informe, garantias e observabilidade (3 semanas)

**Objetivo**: fechar conformidade fiscal anual + acionamento de garantia + audit trail completo.

- toca-financial: gerador DIMOB no layout PGD da Receita
- toca-financial: `GenerateInformes` por owner_id com cálculo IRRF + PDF + email
- toca-financial: job assíncrono para DIMOB grandes
- toca-financial: endpoint `GET /client-portal/income-report?year=X`
- Frontend (PortalMenu): habilitar item **"Declaração para IR"** + criar rota `/portal/informe-rendimentos` com 4 blocos do BDD
- **LGPD P0 legal (toca-auth):** `GET /lgpd/me/data` (Art. 9 acesso, SLA 15d, JSON com leads/deals/audit mascarado)
- **LGPD P0 legal (toca-auth):** `POST /lgpd/erasure-request` (Art. 18 esquecimento) + validação identidade + orquestra `pkg/gdpr.AnonymizeAccount`
- **LGPD P0 legal (frontend + backend):** página Política de Privacidade + `POST /terms/accept` + audit `user.terms_accepted`
- **LGPD P0 legal (toca-auth):** campos `consent.marketing_email/sms/whatsapp/data_sharing` em `user_preferences` + `PUT /lgpd/consent` + audit `user.consent_updated`
- Frontend (AuditTrail): **PII masking** automático (CPF, banking) com base em tagging do backend
- pkg/pii: **hook slog** para mascaramento automático via tags struct `pii:"cpf"` (evita esquecimento manual)
- Backend (toca-deal): incluir `external_id` Clicksign + `pdf_hash` em audit de `contract_signed`
- toca-financial: **modelo `GuaranteeActivation`** + endpoint + integração com Seguro Fiança
- toca-financial: **metadados de `JudicialProcess`** (número, vara, advogado, valor causa, audiência)
- pkg/audit: `audit.Record()` em handlers críticos (Deal, Lead, Property, Charge, Transfer, Collection)
- pkg/pii: validar uso de `MaskForLog()` em `audit.Snapshot()` (LGPD)

### Sprint 4 — Integrações externas e webhooks (2-3 semanas)

**Objetivo**: integrações externas que dependem de terceiros.

- toca-core: integração com portais externos (Vivareal MVP)
- toca-core: listener `property.status.changed (sold/rented)` → unpublish
- toca-financial: webhook PIX do banco
- toca-deal: integração real com API Serasa (opcional, custo/benefício)
- toca-deal: endpoint `AcceptCounterOffer(dealId, proposalId)` dedicado
- toca-deal: publicar `proposal_update` no event bus
- toca-deal: publicar `document_uploaded` quando upload feito

### Sprint 5 — UX e refinamentos (1-2 semanas)

**Objetivo**: lapidar UX baseado nos achados.

- Frontend (Esteira): alerta visual COUNTER_OFFER no Kanban + botão diferenciado
- Frontend (LeadDetails): timeline "Atividades" completa
- Frontend (Notifications): fluxo claro de aceitar lead
- Frontend (Audit): labels com acentos
- Frontend (Toasts): personalizar com nomes
- Frontend (PropertyDetails): score de match visual
- Frontend (PortalFinance): "Vencida há X dias" para OVERDUE + breakdown juros/multa
- Frontend (PortalDashboard): lembrete "Proposta disponível" em PROPOSAL stage
- Frontend (PortalLogin): ajustar mensagem OTP ("Código enviado" vs "Código de verificação enviado")
- Frontend (RentalDetails): aba "Lembretes" com histórico
- Frontend (Inadimplencia): template WhatsApp com valores reais + editável por tenant
- Backend: enriquecer `lead_status_changed` com `actor_user_id`
- Backend: adicionar coluna `type` em transfers
- Backend: padronizar `LEGAL_ACTION` vs `JUDICIAL`
- Backend: listener para Property após rescisão
- Backend: `notification_preferences` (opt-out LGPD)
- Backend (toca-auth): mapear 7 erros PT-BR no accept-invite
- Backend (toca-auth): audit log em `UpdateMe`
- Backend (toca-auth): padronizar OTP em 8 dígitos
- Backend (toca-deal): validar `mySigner.AccountID == callerAccountID` em `GetMyDealSignature`
- Frontend (PortalDashboard): widgets owner-specific (próximo repasse, inadimplência da carteira)
- Frontend (PortalFinance): ler `rental_id` via query param para filtrar
- Frontend (PortalNotifications): badge "Financeiro" para `type="transfer_processed"`
- Backend + Frontend: dashboard **parceiro investidor** (variação A J08) — endpoint `GET /client-portal/portfolio/kpis` (receita, inadimplência, vacância) + UI agregada
- Backend (toca-auth `SwitchContext`): `audit.Record("company.switched", account_id)` com from/to tenant_id
- Backend (pkg/database): validar `DATABASE_URI_SERVICE` distinto em startup + falha se igual ao pool
- Backend: validar convenção `/tenant_id/...` em todos os uploads + testes
- Backend (cron job): rotina `DROP PARTITION audit.events_YYYY_MM` quando > 5 anos
- Backend (toca-crm + toca-auth): encriptar CPF/banking em rest (`pgcrypto.pgp_sym_encrypt` + migration)
- Documentação: criar `docs/compliance/sub-processors.md` (Clicksign, Twilio, Supabase, Resend) + DPA status
- Documentação: runbook de notificação de incidente (Art. 33 ANPD 72h)

### Sprint 6 — Forma pública e finalização (1 semana)

- Decisão estratégica: landing pública externa OU rota pública na SPA para captura de lead tenant
- Implementação conforme decisão

**Total estimado**: 12-16 semanas (3-4 meses).

---

## Decisões estratégicas pendentes

### D1 — Compliance fiscal: build ou buy?

NFS-e, DIMOB e Informe são complexos e mudam por município/ano. Opções:
- **Build interno**: 3-4 sprints, manutenção contínua, controle total.
- **SaaS de terceiros**: Migrate, NFE.io, eNotas — paga por NFS-e/mês, deixa compliance com o fornecedor.

**Recomendação**: **buy** para NFS-e (3 munícipios mínimos é caro de manter) + **build** para DIMOB e Informe (lógica interna, sem dependência municipal).

### D2 — Polling Clicksign de 15s

O BDD menciona polling no frontend. A implementação real usa **webhook apenas**. Decisão:
- Atualizar BDD para refletir webhook-only (recomendado se webhook é confiável)
- OU implementar polling como fallback para casos onde webhook falha

### D3 — Formulário público de captura de lead

A Jornada 01 etapa 4 espera lead chegando "via formulário público no site". O `/toka` é SPA admin. Decisão:
- Landing pública separada (site institucional)
- Rota pública na SPA (`/captura/lead` sem auth)
- Integração via API com formulário de terceiros (HubSpot, RD Station)

### D4 — Integração com portais externos

Cada portal (Vivareal, Imóvel Rápido, OLX, etc.) tem API + custos. Decisão:
- Lista de portais prioritários
- Pago vs gratuito por anúncio
- MVP: implementar 1 portal (sugestão: Vivareal) com adapter genérico

---

## Próximos passos imediatos

1. **Fix Sprint 0 (3-4 dias)** — bugs J05 (A1/A2) + CORS WebSocket (J07 A1) + comentários sem visibility (J06 A1) + **isolamento transfers J08 A1/A11 (LGPD)** + UX trocar empresa (J09 A1) + toast 401 (J09 M1). Bloqueadores produção/privacy/UX.
2. **Sprint 3 LGPD (P0 legal)** — endpoints `GET /lgpd/me/data` e `DELETE /lgpd/me/account` são **obrigação legal** (Art. 9/18 LGPD). Multa ANPD: até 2% faturamento ou R$ 50M. Risco contínuo e crescente.
3. **Sprint 1 audit coverage** — sem `audit.Record()` em CRM/Ops/Auth, cenário principal J10 BDD é literalmente impossível (busca por `lead_assigned` retorna vazio).
4. **Revisar este sumário** com time técnico + produto + comercial + jurídico (LGPD).
5. **Tomar D1, D2, D3, D4** (decisões estratégicas).
6. **Criar issues** para cada gap 🔴 das 10 Jornadas.
7. **Penetration test cross-tenant** — testar 2 tenants reais (J09 é teoricamente seguro, mas vale verificar com user real).
8. **Considerar DPO interno ou externo** dado o volume de dados pessoais sensíveis (CPF, banking, endereços, histórico financeiro).

---

## Anexos

- BDD jornadas: [docs/features/e2e/](./README.md)
- Auditoria detalhada Jornada 01: [VALIDATION-01-captacao-a-locacao.md](./VALIDATION-01-captacao-a-locacao.md)
- Auditoria detalhada Jornada 02: [VALIDATION-02-compra-venda.md](./VALIDATION-02-compra-venda.md)
- Auditoria detalhada Jornada 05: [VALIDATION-05-inadimplencia.md](./VALIDATION-05-inadimplencia.md)
- Auditoria detalhada Jornada 04: [VALIDATION-04-vistoria-encerramento.md](./VALIDATION-04-vistoria-encerramento.md)
- Auditoria detalhada Jornada 03: [VALIDATION-03-roleta.md](./VALIDATION-03-roleta.md)
- Auditoria detalhada Jornada 06: [VALIDATION-06-cross-canal.md](./VALIDATION-06-cross-canal.md)
- Auditoria detalhada Jornada 07: [VALIDATION-07-portal-cliente.md](./VALIDATION-07-portal-cliente.md)
- Auditoria detalhada Jornada 08: [VALIDATION-08-portal-proprietario.md](./VALIDATION-08-portal-proprietario.md)
- Auditoria detalhada Jornada 09: [VALIDATION-09-multi-tenant.md](./VALIDATION-09-multi-tenant.md)
- Auditoria detalhada Jornada 10: [VALIDATION-10-auditoria-lgpd.md](./VALIDATION-10-auditoria-lgpd.md)
