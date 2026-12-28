# Validação — Jornada 05 (Inadimplência → Régua → Negociação → Judicial)

Data da revalidação: 2026-07-17
Versão: 2.0 (revalidação por grafo, código e testes)

Documento de auditoria comparando o BDD esperado em
[05-inadimplencia-recuperacao.feature](./05-inadimplencia-recuperacao.feature) com a
implementação real do **frontend** (`toka/`), **backend Go** (`toca-financial`,
`toca-comm`), **scheduler/cronjob** da régua automática e **integrações de notificação**.

> **Nota**: aspectos já cobertos em [VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md)
> (audit, PIX webhook) não são repetidos. Esta auditoria foca nos pontos NOVOS da Jornada 05.

## Revalidação de 17/07/2026 — estado autoritativo

**Status atual: ⚠️ parcialmente executável.** Cobrança, negociação, garantia manual,
judicialização, lock distribuído e canais externos possuem implementação concreta. O
caminho com seguradora ainda não é ponta a ponta: o adapter padrão é manual e não faz
chamada de rede para uma seguradora real.

**Contagem residual do inventário abaixo:** **1 🔴** (parcial), **6 🟡** e
**1 🟢** (parcial). Foram encerradas A1, A2, A3, A4, A6, A7, A8, M2, M7;
A5 continua parcial. Lacunas parciais permanecem contadas na severidade original.

**IDs residuais:** A5 (parcial); M1, M3, M4, M5, M6 e M8; B1 (parcial).

| Capacidade revalidada | Estado em 17/07/2026 | Evidência atual |
|---|---|---|
| Garantia e rescisão na UI | ✅ | `handleGarantia` grava `GUARANTEE_ACTIVATED`; `handleRescisao` chama o serviço de término do contrato |
| WhatsApp e SMS | ✅⚠️ | Meta Cloud e Zenvia têm clients, services, webhooks e testes; o envio depende das credenciais/configuração do ambiente |
| Garantia no backend | ⚠️ | Modelo, rotas `/guarantee` e `/guarantee/status` e audit existem, mas `ManualInsurer` não integra uma API externa |
| Régua em negociação | ✅ | Collections `NEGOTIATED` são ignoradas pelo scheduler e a decisão é auditada |
| Scheduler multi-instância | ✅ | Lock distribuído foi implementado e tem cobertura de teste |
| Judicialização | ✅⚠️ | Rota `/collections/:id/judicial` persiste metadados; a UI ainda envia `LEGAL_ACTION`, enquanto o backend usa `JUDICIAL` |
| Portal de cobrança | ⚠️ | Ainda faltam texto correto para vencida, breakdown visual de juros/multa e preferências transacionais por canal |
| Resolução automática | ✅⚠️ | Pagamento resolve a collection, mas `ResolveChargePayment` não registra audit explícito da transição |
| Encerramento do imóvel | ❌ | Não foi encontrado subscriber de `contract.terminated` que devolva o imóvel ao estado operacional esperado |
| Template por tenant | ⚠️ | O backend aceita template/configuração por tenant; não foi encontrada UI administrativa para editar o conteúdo |

### Evidência executável

- `GOWORK=off go test ./internal/services ./internal/handlers ./internal/dimob ./internal/domain/collection ./internal/domain/commission ./internal/domain/reminder_rule ./internal/domain/transfer` em `toca-financial`: passou.
- `GOWORK=off go test ./internal/service ./internal/api/v1/handlers` em `toca-comm`: passou.

> As seções seguintes preservam o inventário da auditoria inicial para rastreabilidade.
> Os estados e contagens de maio de 2026 são históricos; em caso de divergência,
> prevalece esta revalidação.

## Resumo executivo histórico (18/05/2026)

| Camada | Status | Notas |
|---|---|---|
| **Collection / Inadimplência domain** | ✅ Completo | Statuses, endpoints CRUD, actions implementados |
| **Régua automática (scheduler)** | ✅ Funcional | Ticker 24h flexível (BEFORE/ON/AFTER_DUE com offset), idempotência via `RemindersSent[]` |
| **Notificações Email** | ✅ Resend integrado | Templates funcionais |
| **Notificações In-app** | ✅ Funcional | `commClient.PushInAppNotification()` |
| **Notificações WhatsApp** | ❌ Stub | `NoopExternalDispatcher` — não envia |
| **Notificações SMS** | ❌ Stub | Mesma situação do WhatsApp |
| **Cálculo de juros + multa** | ✅ Funcional | `DelinquencyService` aplica fórmulas com config por contrato |
| **Auto-resume quando paga** | ✅ Funcional | Collection vira RESOLVED automaticamente |
| **Modais de cobrança/negociação/garantia/judicial/rescisão** | ⚠️ 5 modais existem, 2 com BUG | Garantia + Rescisão setam status errado |
| **Pausar régua na negociação** | ❌ Não implementado | Régua continua disparando após NEGOTIATED |
| **Acionamento de garantia (seguradoras)** | ❌ End-to-end ausente | Status existe, mas sem modelo/integração |
| **Metadados de processo judicial** | ⚠️ Apenas status | Sem campos: número, vara, advogado, valor causa |
| **Lock distribuído no scheduler** | ❌ Risco | Multi-instância pode duplicar disparos |

**Veredito**: a régua automática **funciona em produção single-instance** com email/in-app. Os modais avançados (garantia, judicial, rescisão) têm **bugs de status no frontend** que comprometem KPIs. WhatsApp e SMS são stubs — canal crítico para cobrança não funciona.

---

## Gaps por severidade

### 🔴 ALTA — Bugs ou bloqueios de fluxo

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| A1 | **BUG**: Modal "Acionamento de Garantia" seta `status='LEGAL_ACTION'` em vez de `'GUARANTEE_ACTIVATED'` | Frontend ([Inadimplencia.tsx:88-103](toka/src/app/pages/Inadimplencia.tsx)) | Variação A | Corrigir handler para usar status correto. KPI "Garantias Acionadas" nunca incrementa hoje. |
| A2 | **BUG**: Modal "Rescisão" não chama `updateRental()` para mudar `rental.status='TERMINATED'` | Frontend ([Inadimplencia.tsx:105-120](toka/src/app/pages/Inadimplencia.tsx)) | Variação C | Adicionar `rentalService.terminate(rentalId)` no handler. Contrato fica `ACTIVE` mesmo após rescisão. |
| A3 | **WhatsApp dispatcher é Noop** — canal crítico para cobrança não envia | Backend ([toca-comm/.../external_channel_dispatcher.go](toca-comm/internal/service/external_channel_dispatcher.go)) | 1, 5 | Integrar Twilio, Z-API ou UltraMsg. Tabela `comm.sent_externals` já suporta `channel='whatsapp'`. |
| A4 | **SMS dispatcher é Noop** | Backend (toca-comm) | (régua) | Integrar Twilio/Zenvia. Mesma estrutura do WhatsApp. |
| A5 | **Acionamento de Garantia não implementado end-to-end no backend** | Backend (toca-financial) | Var. A | Adicionar:<br>- Modelo `GuaranteeActivation` com type/value/date/reason<br>- Endpoint `POST /collections/:id/guarantee`<br>- Integração com seguradoras (Seguro Fiança API) |
| A6 | **Negociação NÃO pausa a régua** automaticamente | Backend (toca-financial) | 6 | Em `reminder_rule_service.go`, pular charges cuja Collection tem `status='NEGOTIATED'`. Atualmente continua disparando notificações. |
| A7 | **Judicial sem metadados** persistidos (número processo, vara, advogado, valor causa) | Backend (toca-financial) | Var. B | Adicionar `JudicialProcess` model ou campos opcionais em Collection. Hoje só muda status, perde info crítica. |
| A8 | **Scheduler sem lock distribuído** — multi-instância duplica disparos | Backend ([reminder_rule_service.go](toca-financial/internal/service/reminder_rule_service.go)) | 1 | Implementar `pg_advisory_xact_lock(hash(date::text))` ou Redis `SETNX` antes de `EvaluateAndDispatchAll` |

### 🟡 MÉDIA — UX, compliance ou divergência

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| M1 | PortalFinance mostra "Vence em X dias" para OVERDUE (deveria ser "Vencida há X dias") | Frontend ([PortalFinance.tsx:95-97](toka/src/apps/portal/pages/PortalFinance.tsx)) | 2 | Calcular `differenceInDays` com sinal e formatar dinamicamente. |
| M2 | Régua de cobrança **não tem visualização** em RentalDetails | Frontend ([RentalDetails.tsx](toka/src/app/pages/RentalDetails.tsx)) | 1 | Adicionar aba "Lembretes" mostrando regras configuradas + histórico de disparos. |
| M3 | **Sem cálculo visual** de juros + multa no PortalFinance | Frontend (PortalFinance) | 2 | Backend já calcula (`charge.calculate_late_fees`). Frontend precisa exibir breakdown: valor original + juros + multa = total. |
| M4 | Divergência de naming: BDD usa `LEGAL_ACTION`, implementação usa `JUDICIAL` | Backend/Frontend | 3, Var. B | Decidir um padrão e alinhar. Frontend já tem ambos no `STATUS_MAP`. |
| M5 | Rescisão **não atualiza Property** para "Em Análise" | Backend (toca-deal → toca-core listener) | Var. C | Subscriber em `contract.terminated` que dispara `propertyService.UpdateStatus("Em Análise")`. |
| M6 | **Sem opt-out / preferências LGPD** por canal | Backend (toca-comm) | (régua) | Adicionar `notification_preferences` por lead (email/whatsapp/sms boolean). Admin UI em `/configuracoes`. |
| M7 | Template WhatsApp **genérico** com variáveis vs valores reais | Frontend ([Inadimplencia.tsx:192-199](toka/src/app/pages/Inadimplencia.tsx)) | 5 | Pré-preencher template com `{inquilino}` substituído por nome real, `{valor}` formatado em BRL. |
| M8 | Auto-resume collection (RESOLVED) é implícito | Backend (DelinquencyService) | 7 | Funciona, mas adicionar log/audit explícito da transição. |

### 🟢 BAIXA — Cosmético

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| B1 | Template WhatsApp poderia ser editável por tenant | Frontend (Inadimplencia) | 5 | Atualmente hardcoded. Mover para `settings:manage_notifications`. |

---

## Auditoria detalhada por etapa

### Etapa 1 — Régua de cobrança automática ✅⚠️

- **Frontend**:
  - [ReminderRuleModal.tsx:20-66](toka/src/app/components/ReminderRuleModal.tsx) implementado com BEFORE_DUE, ON_DUE, AFTER_DUE.
  - [reminderRule.service.ts](toka/src/app/services/reminderRule.service.ts) com CRUD.
- **Backend**:
  - [reminder_rule_service.go](toca-financial/internal/service/reminder_rule_service.go) scheduler com `time.NewTicker(24h)`.
  - Configurável via env `REMINDER_ENGINE_INTERVAL`.
  - First tick imediato; idempotência via `charge.RemindersSent[]`.
  - Multi-tenant safe (`EvaluateAndDispatchAll` itera por tenant).
- **Gap (A8)**: SEM lock distribuído. Em deploy multi-instância, ambas as réplicas rodam scheduler e podem duplicar disparos.
- **Gap (M2)**: Frontend não tem aba dedicada para visualizar régua + histórico.

### Etapa 2 — Cliente vê alerta no Portal ⚠️

- **Frontend**: [PortalFinance.tsx:95-97](toka/src/apps/portal/pages/PortalFinance.tsx) — Card "Próximo vencimento" exibe valor + dias.
- **Gap (M1)**: Texto "Vence em X dias" não diferencia OVERDUE (passado). BDD espera "Vencida há X dias".
- **Gap (M3)**: Sem breakdown visual de juros + multa.

### Etapa 3 — Página /inadimplencia ✅

- **Frontend**: [Inadimplencia.tsx](toka/src/app/pages/Inadimplencia.tsx) totalmente implementada (KPIs, abas, tabela, cards mobile, busca, status map).
- **Cores**: Todas alinhadas com BDD.
- **Backend**: [collection.go](toca-financial/internal/domain/collection/collection.go) com statuses corretos.
- **Gap (M4)**: BDD usa `LEGAL_ACTION` vs backend usa `JUDICIAL`. Frontend já mapeia ambos.

### Etapa 4 — Modal "Procedimento de Cobrança" ✅

- **Frontend**: [Inadimplencia.tsx:508-582](toka/src/app/pages/Inadimplencia.tsx) — 4 tipos, todos os campos, validação.
- **Backend**: `POST /collections/:id/actions` em [collection_handler.go:225-256](toca-financial/internal/api/v1/handlers/collection_handler.go) — `AddAction()` funcional. Histórico append-only.
- **Mensagens reais**: Toast "Ação registrada com sucesso!" ✓.

### Etapa 5 — Escalonamento WhatsApp ⚠️

- **Frontend**: Template copiado para clipboard + toast "Acesse a aba de Mensagens...".
- **Gap (A3)**: Backend WhatsApp é Noop. Operador copia template mas envio efetivo depende de processo manual.
- **Gap (M7, B1)**: Template hardcoded e genérico.

### Etapa 6 — Negociação de dívida ✅⚠️

- **Frontend**: [Inadimplencia.tsx:585-667](toka/src/app/pages/Inadimplencia.tsx) — todos os campos OK, validação OK, toast "Negociação registrada com sucesso!" ✓.
- **Backend**: `PUT /collections/:id` com `{status: 'NEGOTIATED', negotiated_amount, notes}` funciona.
- **Gap (A6) CRÍTICO**: Régua continua disparando após NEGOTIATED. BDD diz "régua é pausada automaticamente".

### Etapa 7 — Cliente paga acordo ✅

- **Backend**: `DelinquencyService.ResolveChargePayment()` ([delinquency_service.go:461](toca-financial/internal/service/delinquency_service.go)) muda collection para RESOLVED quando charge vira PAID.
- **Gap (M8)**: Transição é implícita, sem log/audit dedicado.

### Variação A — Acionamento de Garantia ❌

- **Frontend**: [Inadimplencia.tsx:669-727](toka/src/app/pages/Inadimplencia.tsx) — modal completo (4 tipos, campos, etc.).
- **Gap (A1) BUG CRÍTICO**: Handler seta `status='LEGAL_ACTION'` em vez de `'GUARANTEE_ACTIVATED'`. KPI "Garantias Acionadas" nunca incrementa.
- **Gap (A5) CRÍTICO**: Backend não tem implementação end-to-end:
  - Sem modelo `GuaranteeActivation`.
  - Sem endpoint dedicado.
  - Sem integração com seguradoras (Seguro Fiança API).
  - Sem campos para guardar tipo + valor + data + motivo do acionamento.

### Variação B — Processo Judicial ⚠️

- **Frontend**: [Inadimplencia.tsx:729-804](toka/src/app/pages/Inadimplencia.tsx) — modal completo com 9 campos.
- **Backend**: `PUT /collections/:id` com `status='LEGAL_ACTION'` + notes funciona.
- **Gap (A7) ALTA**: Backend **não persiste** os 9 campos do modal (número processo, vara, advogado, contato, valor causa, data audiência). Apenas muda status. Info crítica perdida.

### Variação C — Rescisão de Contrato ⚠️

- **Frontend**: [Inadimplencia.tsx:806-982](toka/src/app/pages/Inadimplencia.tsx) — modal completo com resumo, checkboxes, valores.
- **Backend**: Existe handler `NewContractTerminatedEventHandler` em [contract_lifecycle_handler.go](toca-financial/internal/service/contract_lifecycle_handler.go) que cancela charges futuras + cria fee + processa caução. Funcional.
- **Gap (A2) BUG**: Frontend não chama `rentalService.terminate(rentalId)`. Contrato fica `ACTIVE` apesar da rescisão registrada em Collection.
- **Gap (M5)**: Sem listener que atualize Property para "Em Análise".

### Variação D — Audit trail ⚠️

- **Status**: Gap conhecido (ver [VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md) A7). `audit.Record()` não chamado em handlers de Collection.

---

## Aspectos transversais auditados

### Scheduler / Cronjob ✅⚠️

- **Implementação**: Goroutine com `time.NewTicker` integrada em `toca-financial`.
- **Frequência**: 24h (configurável).
- **Multi-tenancy**: Safe — itera por tenant.
- **Idempotência**: `RemindersSent[]` + `comm.sent_externals` com `ON CONFLICT DO NOTHING`.
- **Graceful shutdown**: `Stop()` ordenado.
- **Gap (A8)**: SEM lock distribuído. Risco de duplicação em deploy multi-instância.

### Notificações ⚠️

| Canal | Status | Provider |
|---|---|---|
| Email | ✅ | Resend |
| In-app | ✅ | `commClient.PushInAppNotification` |
| WhatsApp | ❌ Stub | Nenhum — `NoopExternalDispatcher` |
| SMS | ❌ Stub | Nenhum — `NoopExternalDispatcher` |

- **Gap (A3, A4)**: WhatsApp + SMS críticos não funcionam. Tabela `comm.sent_externals` pronta para receber dados (com `channel` column).
- **Gap (M6)**: Sem `notification_preferences` por lead/tenant (LGPD).

### Cálculo de juros e multa ✅

- [delinquency_service.go](toca-financial/internal/service/delinquency_service.go) com config: `LateFeePercent` (2%), `MonthlyInterestPercent` (1%).
- Override por contrato via `dealClient.GetContract()`.
- `charge.CalculateLateFees()` aplica fórmula composta.
- Scheduler horário em `DelinquencyService.Start()`.
- Auto-cria collection se `DaysOverdue >= 5`.

---

## Plano de correção sugerido

### Sprint 1 — Bugs críticos de status (1-2 dias)

1. **A1**: Corrigir `handleGarantia()` para usar `status='GUARANTEE_ACTIVATED'`.
2. **A2**: Adicionar `rentalService.terminate(rentalId)` em `handleRescisao()`.

### Sprint 2 — WhatsApp + SMS integrações (1-2 semanas)

3. **A3**: Implementar `WhatsAppDispatcher` em toca-comm (Twilio ou Z-API ou UltraMsg).
4. **A4**: Implementar `SMSDispatcher` (Twilio).
5. **M7**: Template WhatsApp editável + valores reais.

### Sprint 3 — Garantias e Judicial end-to-end (2 semanas)

6. **A5**: Implementar modelo `GuaranteeActivation` + endpoint + integração inicial (Seguro Fiança).
7. **A7**: Adicionar metadados de `JudicialProcess` em Collection ou modelo separado.
8. **M5**: Listener para atualizar Property após `contract.terminated`.

### Sprint 4 — Régua refinements (1 semana)

9. **A6**: Pausar régua quando Collection `status='NEGOTIATED'`.
10. **A8**: Lock distribuído no scheduler (pg_advisory_lock).
11. **M2**: Aba "Lembretes" em RentalDetails com histórico.
12. **M1**: Texto correto "Vencida há X dias" no PortalFinance.
13. **M3**: Breakdown visual de juros + multa.

### Sprint 5 — Compliance e UX (1 semana)

14. **M4**: Padronizar `LEGAL_ACTION` vs `JUDICIAL`.
15. **M6**: Preferências de notificação (opt-out LGPD).
16. **M8**: Audit log explícito para auto-resolve.
17. **B1**: Template WhatsApp por tenant.

---

## Comparação cross-jornada (01, 02, 05)

| Aspecto | Jornada 01 | Jornada 02 | Jornada 05 |
|---|---|---|---|
| Fluxo automático | ~80% | ~30% | ~70% |
| Bugs frontend | 0 | 0 | 2 BUGS (A1, A2) |
| WhatsApp/SMS | (não relevante) | (não relevante) | **❌ Crítico** |
| Compliance externo | OK | NFS-e + DIMOB + Informe | (interno) |
| Lock distribuído | (não auditado) | (não auditado) | **❌ Crítico** |

---

## Próximos passos sugeridos

1. **Corrigir bugs A1 e A2 imediatamente** — fix de 1-2 horas para evitar KPIs quebrados.
2. **Priorizar integração WhatsApp** — canal central da régua de cobrança.
3. **Continuar auditoria** das 7 jornadas restantes — sugestão:
   - **Jornada 07 (Portal cliente)** — valida OTP, ClicksignWidget, autosave.
   - **Jornada 04 (Vistoria + Distrato)** — checklist, caução.
   - **Jornada 06 (Cross-canal)** — WebSocket + ticket flow (parcialmente coberto em 01).

---

## Anexos

- BDD: [05-inadimplencia-recuperacao.feature](./05-inadimplencia-recuperacao.feature)
- Auditorias anteriores: [VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md), [VALIDATION-02](./VALIDATION-02-compra-venda.md)
- Domain collection: [toca-financial/internal/domain/collection/collection.go](../../toca-financial/internal/domain/collection/collection.go)
- Scheduler: [toca-financial/internal/service/reminder_rule_service.go](../../toca-financial/internal/service/reminder_rule_service.go)
- Delinquency: [toca-financial/internal/service/delinquency_service.go](../../toca-financial/internal/service/delinquency_service.go)
- External dispatcher: [toca-comm/internal/service/external_channel_dispatcher.go](../../toca-comm/internal/service/external_channel_dispatcher.go)
- Frontend Inadimplencia: [toka/src/app/pages/Inadimplencia.tsx](../../toka/src/app/pages/Inadimplencia.tsx)
