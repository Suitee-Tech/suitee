# Inadimplência integrada ao financeiro — diagnóstico e plano

> **Status:** diagnóstico concluído · **Fases 0 e 1 implementadas e em validação no beta** (ver §13) · Fases 2 e 3 aguardam as decisões de produto de §11.
> **Data:** 10/10/2026 · **Escopo:** `toca-financial` (motor, domínio, rotas, persistência), `toka` (tela `/inadimplencia`), `toca-deal` e `toca-comm` (pontas da integração), permissionamento, multi-tenant e observabilidade.
> **Método:** leitura direta do código, das migrations e dos testes, cruzada com o BDD publicado (`docs/features/financeiro/inadimplencia.feature`) e com a validação de 17/07/2026 (`docs/features/e2e/VALIDATION-05-inadimplencia.md`). Toda afirmação traz `arquivo:linha`. Onde digo "não existe", procurei e não encontrei — o que procurei está indicado.
> **Limite desta análise:** o host de produção não respondeu SSH durante o levantamento, então a análise original **não** teve verificação de runtime. A validação posterior no beta (§13.4) confirmou o achado G26 em dados reais: duas cobranças `OVERDUE`, uma com 92 dias de atraso, com multa e juros zerados.

---

## 1. Sumário executivo

**O que existe e funciona.** Há um domínio de cobrança bem modelado (`toca-financial/internal/domain/collection/collection.go`): ciclo de vida forward-only com 5 estados, garantia locatícia em 3 modalidades com máquina de estados própria, processo judicial com validação de número CNJ, ações auditadas, concorrência otimista (CAS) em todas as escritas e RLS correta em `financial.collections`. Há um motor que roda de hora em hora com lock distribuído, marca cobranças vencidas, calcula multa e juros com cadeia de fallback (contrato → tenant → global) e abre/atualiza o caso de cobrança automaticamente após 5 dias. Há uma régua de lembretes configurável por tenant com 3 canais que **pausa** quando o caso entra em negociação, garantia, judicial ou é resolvido.

**O que não existe — e é o centro do pedido.** A integração é **unidirecional na prática**: o financeiro alimenta a inadimplência, mas a inadimplência quase não devolve efeito ao financeiro. Concretamente:

1. **Só o pagamento fecha o ciclo.** `ResolveChargePayment` resolve ou recalcula o caso quando a cobrança é paga (`delinquency_service.go:636-692`). Nada mais devolve efeito: cancelamento de cobrança, alteração de valor/vencimento, acordo, garantia e judicial **não tocam** a cobrança.
2. **Negociação é anotação, não acordo.** `PUT /collections/:id` grava `negotiated_amount`/`negotiated_date` como metadado (`collection_handler.go:249-259`) — **nenhuma parcela, nenhuma cobrança nova, nenhuma baixa**. O acordo não existe como entidade.
3. **Garantia não vira dinheiro.** `UpdateGuaranteeStatus(PAID)` grava status + auditoria (`collection_service.go:396-447`) e **nada mais**: a dívida continua vencida, os KPIs continuam contando e o valor recuperado não entra no financeiro. Não há adapter real de seguradora — só `ManualInsurer`, sem I/O (`insurer/insurer.go:55-71`).
4. **Judicial é estado terminal de fato, sem volta.** `SetJudicialProcess` grava metadados e escala para `JUDICIAL` (`collection_service.go:238-299`). Os desfechos previstos no domínio (`ACORDO`, `SENTENCA_PROCEDENTE`, `SENTENCA_IMPROCEDENTE`, `ARQUIVADO` — `collection.go:153-159`) **não têm caminho de retorno**: `CanTransitionTo` proíbe sair de `JUDICIAL` exceto para `RESOLVED` (`collection.go:56-57`) e o próprio código admite que reabrir exige "compensating workflow" que não existe (`delinquency_service.go:425-427`).
5. **Três eventos publicados para ninguém.** `charge.overdue` (tick do motor), `collection.created` e `rental.charge_overdue` estão órfãos: os dois primeiros têm publisher e **zero** subscribers; o terceiro tem consumidor ativo no `toca-comm` e **nenhum** publisher. Ou seja: a régua **externa** (avisar o inquilino) nunca é acionada por evento, e o motor publica a cada tick para uma fila que não existe.
6. **O motor não é auditado nem medido.** O tick e o processamento manual só escrevem `log.Printf` (`delinquency_service.go:416-506, 583-633`); não há evento de auditoria, métrica nem alerta de inadimplência (zero em `pkg/metrics/business.go` e em `docs/observability/prometheus/alerts.yml`).
7. **Permissionamento genérico demais.** Não existe nenhuma permissão `collections:*`, `delinquency:*`, `guarantees:*` ou `judicial:*`: acionar garantia, iniciar judicial, negociar dívida e disparar o motor estão todos sob `charges:write` (`router.go:729-743`). O gate de segunda assinatura (R$ 5.000) **não cobre** collections.
8. **A tela está em grande parte desconectada.** As abas Cobrança/Garantias/Judicial são botões sem `onClick` (placeholders), os modais de garantia e judicial coletam dados que **nunca são enviados**, o status enviado no fluxo judicial (`LEGAL_ACTION`) não existe no domínio (→ 409), erros de 400/409 aparecem como sucesso, e o "Resumo do Encerramento" da rescisão é dado fixo no código.

**Risco operacional imediato.** Quem abrir `/inadimplencia` em produção hoje vê uma tela que parece funcionar e não funciona: quatro KPIs calculados no cliente sobre uma lista truncada em 50, abas mortas e ações que retornam erro silencioso. Antes de qualquer expansão, é preciso tornar a tela **verdadeira** — inclusive porque as ações irreversíveis (judicial) hoje terminam em 409 sem o operador perceber.

**Decisão que preciso de você (§11).** Duas sequências são defensáveis: **(A)** fechar primeiro o ciclo financeiro (acordo, garantia, baixa, desfecho judicial) e só depois a tela; ou **(B)** consertar primeiro a tela e a régua externa (barato, efeito imediato na operação) e depois o ciclo financeiro. Recomendo **B → A**, com a Fase 1 do plano entregando valor em dias, porque a régua externa e a tela são o que a imobiliária usa todo dia — mas o ciclo financeiro é o que elimina a divergência de dados.

---

## 2. Como ler este documento

| Se você quer… | Leia |
|---|---|
| A decisão e o porquê | §1, §6 (gaps priorizados), §11 (decisões abertas) |
| O desenho do "sem gaps" | §5 (matriz bidirecional) e §7 (desenho proposto) |
| O que será feito e quando | §10 (fases, entregáveis, critérios de aceite) |
| Conferir as evidências | §3–§4 e o anexo §12 |

Convenção dos gaps: **P0** = dado errado ou ação irreversível sem retorno; **P1** = fluxo incompleto com contorno manual; **P2** = melhoria/robustez.

---

## 3. Arquitetura atual (como está hoje)

```
                        ┌──────────────────────────── toca-financial ────────────────────────────┐
                        │                                                                        │
  financial.charges ───►│  DelinquencyService.ProcessOverdueCharges()   (tick 1h, advisory lock) │
  (PENDING/            │   1. lista tenants (pool de serviço)                                    │
   PARTIALLY_PAID,      │   2. por tenant: ListPendingPastDue → MarkOverdue → CalculateLateFees   │
   due_date < hoje)     │   3. publica charge.overdue  ──► (ninguém consome)                      │
                        │   4. se ≥5 dias → ensureCollectionCase()                                │
                        │         └─ cria/atualiza financial.collections (jsonb metadata)         │
                        │            └─ publica collection.created ──► (ninguém consome)          │
                        │                                                                        │
                        │  CollectionService  ── PUT/POST /collections*  (charges:write)          │
                        │   UpdateDetails (negociação)   → grava metadado, sem efeito financeiro  │
                        │   ActivateGuarantee            → metadado + audit (ManualInsurer)       │
                        │   UpdateGuaranteeStatus(PAID)  → metadado + audit  ← sem baixa          │
                        │   SetJudicialProcess           → metadado + audit + collection.escalated│
                        │                                                                        │
                        │  ReminderRuleService (régua, tick 24h, sem lock)                        │
                        │   pausa se collection ∈ {NEGOTIATED, JUDICIAL, GUARANTEE, RESOLVED}     │
                        │   canais: email | in_app | whatsapp                                     │
                        └────────────────────────────────────────────────────────────────────────┘
                                     │                                      ▲
   charge.paid ─────────────────────►│ ResolveChargePayment (único caminho  │  collection.escalated
   (consumido por toca-financial)    │  inadimplência → financeiro)         │  (toca-deal só audita)
                                     ▼                                      │
                        financial.charges (baixa)              toca-deal / toca-comm
```

**Onde cada coisa mora:**

| Informação | Onde vive | Observação |
|---|---|---|
| Caso de cobrança | `financial.collections` (jsonb `metadata`) | RLS + policies em `20260718150531_retrofit_tenant_rls_empty_tables.sql:252-278` |
| Ações do caso | `metadata.actions` (jsonb, array) | `Action.Type` é **string livre**, sem enum (`collection.go:76-81`) |
| Garantia | `metadata.guarantee` (jsonb) | sem tabela própria (`collection.go:274-288`) |
| Processo judicial | `metadata.judicial` (jsonb) | sem tabela própria (`collection.go:184-196`) |
| Cobranças | `financial.charges` | status, multa, juros, pagamentos, lembretes enviados |
| Régua | `financial.reminder_rules` | regras por tenant, 3 canais, sem `sms` |
| Política financeira | `financial.tenant_financial_settings` | multa, juros e dia de vencimento — **não** política de inadimplência |
| Auditoria | `audit.events` | cobre escalonamento, garantia e judicial; **não** cobre criação, ações, negociação nem o motor |

---

## 4. Estado atual por fluxo

### 4.1 Detecção de atraso e encargos — ✅ funciona

- `ProcessOverdueCharges` varre tenants pelo pool de serviço e, por tenant, injeta as claims e chama `ListPendingPastDue` (`delinquency_service.go:310-334`; SQL em `charge_postgres.go:574-605`).
- `MarkOverdue` é idempotente e **preserva** `PARTIALLY_PAID` (`charge.go:747-763`); `CalculateLateFees` recalcula do zero (multa 2% + juros 1%/mês pro rata die sobre `Amount`, sem capitalização) e não roda antes do vencimento (`charge.go:557-576`).
- Taxas com fallback contrato → tenant → global, onde **zero do tenant é política explícita** e erro de lookup **aborta** a cobrança em vez de aplicar taxa errada (`delinquency_service.go:102-139`).
- Escrita com CAS por `updated_at` (`updateChargeIfCurrent` → `UpdateIfVersion`, `charge_postgres.go:135-157`): cobrança alterada concorrentemente é pulada e logada.

**Furos deste fluxo:**

- **P0 — os encargos congelam.** `ListPendingPastDue` só devolve `PENDING` e `PARTIALLY_PAID` vencidas (`charge_postgres.go:574-583`) e `CalculateLateFees` **retorna sem aplicar nada** quando o atraso é menor que 24h (`charge.go:565-568`). Sequência real: o tick pega a cobrança com ~12h de atraso, marca `OVERDUE` e grava multa/juros **zero**; no tick seguinte ela não é mais listada (já é `OVERDUE`) → **nunca mais recebe encargos pelo tick**. Só o processamento manual (`ProcessManualTrigger`, que usa `ListOverdue`) corrige — e ele não roda sozinho. Resultado: parte das cobranças vencidas fica com `total_amount = amount` indefinidamente, e o caso, o aging e a régua herdam esse valor errado.
- O limiar de abertura de caso (5 dias) e o intervalo do tick (1h) são **constantes de código**, não configuráveis por tenant nem por env (`DefaultDelinquencyConfig`, `delinquency_service.go:32-39`; `main.go:331`).
- `ProcessManualTrigger` **não passa pelo advisory lock** (o lock está apenas no tick — `delinquency_service.go:206-241` vs `:583-633`), então dois disparos simultâneos podem processar a mesma cobrança duas vezes; e a criação de caso é um `INSERT` simples, sem chave única por cobrança (`collection_postgres.go:24-32`).

### 4.2 Abertura e manutenção do caso — ✅ funciona, com lacunas de robustez

- `ensureCollectionCase` agrupa por contrato+devedor, adiciona cobranças e recalcula dívida pelo **saldo remanescente** (inclui multa/juros) e pelo **maior** atraso (`delinquency_service.go:416-511`).
- Caso `RESOLVED` é terminal: o tick não revive (`:424-428`).

**Lacunas:** (a) o caso criado pelo motor **não** preenche `SourceEventID`, então não há idempotência na criação automática (`collection.go:130-146` vs `:479`); (b) `FindByChargeID` usa `metadata->'charge_ids' ? $2` **sem índice GIN**, e `GetStats` agrupa por `metadata->>'status'` sem índice — são varreduras por tenant (`collection_postgres.go:185-207, 265-302`); (c) `GetStats` soma `total_debt` de **todos** os status, inclusive `RESOLVED` (`:265-302`), o que infla qualquer KPI que use esse número; (d) **P0 — a criação manual não valida nada**: `POST /collections` aceita `charge_ids` e `total_debt` livres, sem conferir se as cobranças existem, são do mesmo tenant, estão vencidas ou se a soma bate (`collection_handler.go:39-46,107-149` → `collection_service.go:53-59` → `collection_postgres.go:24-32`), o que permite caso com dívida inventada ou com IDs de outro tenant; (e) **P1 — o abatimento por pagamento parcial não é imediato**: por decisão fixada em teste, pagamento parcial não chama o resolver (`charge_payment_consistency_test.go:44-68`); o caso só é recalculado no tick seguinte e apenas se a cobrança continuar vencida (`delinquency_service.go:434-448`).

### 4.3 Cobrança amigável e régua — ⚠️ interna funciona, externa não existe

- A régua interna (`ReminderRuleService`) roda a cada 24h, casa regra por dia exato com offset, deduplica por `RemindersSent` e **pausa** o caso em `NEGOTIATED|JUDICIAL|GUARANTEE_ACTIVATED|RESOLVED` (`reminder_rule_service.go:274-428, 437-447`), com auditoria agregada da pausa (`:398-426`).
- Canais: e-mail, in-app e WhatsApp (`charge_service.go:1611-1690`); falhas viram `SkippedNotes` e ausência total de canal é erro.
- **A régua não tem lock distribuído** — ao contrário do tick de delinquência (`delinquency_service.go:206-241`). Em multi-pod, o dedup diário é um read-modify-write em `RemindersSent` **sem CAS**, o que pode duplicar aviso.
- O canal `sms` existe no `toca-comm` mas **não** na régua (`reminder_rule.go:28-34`).
- **Régua externa (o que o cliente vê): não dispara.** `charge.overdue` não tem consumidor; `rental.charge_overdue` tem consumidor no `toca-comm` (`event_consumer.go:1844-1878`) e **nenhum publisher** (procurei `RentalChargeOverdueEvent{` em todo o repositório: zero ocorrências). O contrato em `pkg/events/contracts/rental_events.go:41-43` afirma "published by toca-financial" — não é verdade.

### 4.4 Negociação / acordo — ❌ não existe como acordo

O que existe: um `PUT` que grava `negotiated_amount`, `negotiated_date` e `notes` e transiciona para `NEGOTIATED` (`collection_handler.go:249-259`; rota `router.go:729` com `charges:write`).

O que falta por completo:
- **parcelamento** (número de parcelas, entrada, vencimentos) e **geração de cobranças do acordo**;
- **baixa/abatimento** das cobranças originais (desconto, quitação, substituição);
- **validação de alçada** — o valor negociado pode ser qualquer um, sem segunda assinatura (o gate M11 vive em `charge_handler.go:502-530` e não alcança collections);
- **quebra de acordo** — não há como marcar inadimplência do acordo e retomar a cobrança;
- **carência** entre a negociação e a primeira parcela.

### 4.5 Garantia — ⚠️ registro completo, efeito financeiro inexistente

Existe: 3 modalidades (`SEGURO_FIANCA`, `FIADOR`, `CAUCAO`), status com terminalidade (`REQUESTED → ACCEPTED|REJECTED|PAID|CANCELLED`), protocolo/resposta da seguradora, transição única validada, auditoria (`collection_service.go:306-447`).

Não existe: adapter real de seguradora (só `ManualInsurer`, `insurer/insurer.go:55-71`); **nenhum efeito financeiro** quando o garantidor paga (`UpdateGuaranteeStatus(PAID)` não baixa cobrança, não cria recebimento, não gera lançamento); nenhum vínculo com a apólice/contrato de seguro no domínio; nenhuma provisão ou expectativa de recuperação nos KPIs.

### 4.6 Judicial — ⚠️ registro completo, sem efeitos e sem retorno

Existe: CNJ validado (regex + 20 dígitos, `collection.go:204-218`), vara, advogado com OAB, valor da causa, próxima audiência, status do processo, auditoria e evento `collection.escalated` (`collection_service.go:238-299`).

Não existe:
- **efeito sobre a cobrança**: nada suspende, congela ou reclassifica as cobranças do caso;
- **retorno por desfecho**: `ACORDO`, `SENTENCA_PROCEDENTE`, `SENTENCA_IMPROCEDENTE` e `ARQUIVADO` não têm transição de saída (`collection.go:56-59`) — o caso fica preso em `JUDICIAL` para sempre, e o único estado seguinte é `RESOLVED`;
- **custo do processo** (honorários, custas) como despesa;
- **consumo do evento**: `toca-deal` assina `collection.escalated` mas só grava auditoria, sem refletir no contrato (`collection_subscribers.go:18-41`).

### 4.7 Encerramento / rescisão — ⚠️ parcial e com dado falso na tela

O backend de rescisão é do `toca-deal` (`POST /contracts/:id/terminate`, exige `contracts:write`), e o `toca-financial` consome `contract.terminated` para o ciclo das cobranças (`cmd/toca-financial/main.go:316-319`). A tela, porém: (a) exige uma permissão que a rota dela não concede (a rota de `/inadimplencia` libera `charges:read` — quem só tem isso recebe 403 ao encerrar); (b) mostra um "Resumo do Encerramento" **fixo no código** (contadores 2/3/2/1, cobranças e R$ 1.639,78 — `Inadimplencia.tsx:825-871, 953-963`).

---

## 5. A matriz de integração bidirecional (o coração do pedido)

### 5.1 Financeiro → Inadimplência

| # | Gatilho no financeiro | Efeito esperado na inadimplência | Hoje | Gap |
|---|---|---|---|---|
| 1 | Cobrança vence (`due_date` passou) | marcar `OVERDUE`, calcular encargos | ✅ `delinquency_service.go:357-366` | — |
| 2 | Cobrança acumula 5 dias | abrir/atualizar caso | ✅ `:405-409, 416-511` | limiar não configurável (P2) |
| 3 | Cobrança **paga** (total) | resolver o caso se todas fecharam | ✅ `:636-692` | — |
| 4 | Cobrança **paga parcialmente** | recalcular dívida do caso | ✅ `:688` | — |
| 5 | Cobrança **cancelada** | remover do caso; resolver se ficou vazio | ❌ (procurei `Cancel`/`CANCELLED` em `delinquency_service.go` e `collection_service.go`: nada) | **P0** — caso fica com dívida fantasma |
| 6 | Cobrança **revertida** (`REVERSED`) | idem #5 | ❌ | **P0** |
| 7 | Cobrança **alterada** (valor/vencimento) | recalcular dívida/atraso do caso | ⚠️ só no próximo tick e só se a cobrança voltar em `ListPendingPastDue` | P1 |
| 8 | **Nova cobrança** do mesmo contrato | entrar no caso existente | ✅ no tick (`:463-476`) | dependente do tick (P2) |
| 9 | Contrato **encerrado** | tratar cobranças e caso | ⚠️ cobranças têm ciclo (`contract.terminated`), caso não | P1 |
| 10 | Cobrança **renegociada** no financeiro | refletir no caso | ❌ não existe renegociação de cobrança isolada | P2 |

### 5.2 Inadimplência → Financeiro

| # | Ação na inadimplência | Efeito esperado no financeiro | Hoje | Gap |
|---|---|---|---|---|
| 1 | Caso aberto | nenhum efeito financeiro (é consequência) | ✅ | — |
| 2 | Procedimento de cobrança registrado | registrar interação (não financeiro) | ⚠️ action some porque o POST devolve `data: null` e o front grava `null` no array | P1 |
| 3 | **Negociação fechada** | acordo com parcelas → novas cobranças + baixa/abatimento das originais | ❌ nada (`collection_handler.go:249-259`) | **P0** |
| 4 | **Garantia acionada** | expectativa de recuperação registrada (provisão/aging separado) | ❌ | P1 |
| 5 | **Garantia paga** (seguradora/fiador/caução) | **recebimento** → baixa total/parcial das cobranças + lançamento | ❌ nada (`collection_service.go:396-447`) | **P0** |
| 6 | **Garantia recusada/cancelada** | retomar régua e cobrança | ❌ | P1 |
| 7 | **Judicial iniciado** | suspender régua (✅ pausa interna) + registrar custas + reclassificar | ⚠️ pausa ok; custos e reclassificação não | P1 |
| 8 | **Desfecho judicial** (acordo/procedente/improcedente/arquivado) | acordo → parcelas; procedente → recebimento; improcedente/arquivado → **retomar** o caso | ❌ não há transição de saída de `JUDICIAL` | **P0** |
| 9 | Caso **resolvido** manualmente | registrar o que quitou (baixa? acordo? garantia?) | ⚠️ só muda status; nada no financeiro | P1 |
| 10 | **Caso reaberto** (nova cobrança vencida após resolução) | novo caso (não revive o terminal) | ⚠️ o motor não cria novo caso se o antigo existe `RESOLVED` (retorna no-op em `:424-428`) | **P0** |
| 11 | **Caução** disponível do contrato (`GET /contracts/:id/security-deposit-balance`) | acionar garantia tipo `CAUCAO` deveria debitar o saldo e gerar a dedução | ❌ o read-model existe (`security_deposit_balance.go:10-25`) mas **nada** o conecta ao acionamento de garantia (procurei `SecurityDeposit` em `collection_service.go` e `delinquency_service.go`: zero) | P1 |
| 12 | **Repasse ao proprietário** e **comissão do corretor** | política explícita: cobrança vencida retém, deduz ou nada (decisão de negócio) | ❌ nenhum vínculo — procurei `overdue`/`collection`/`delinquen` em `transfer_service.go`, `owner_transfer_handler.go`, `payout_order_service.go`, `commission_service.go`: zero | P1 |

### 5.3 Eventos (contrato de integração)

| Evento | Publisher | Subscriber | Situação |
|---|---|---|---|
| `charge.overdue` | `delinquency_service.go:385-401` (só no tick) | **nenhum** | **órfão** — publica com `Publish` (sem outbox) e falha se ninguém estiver roteado |
| `collection.created` | `delinquency_service.go:494-508` | **nenhum** | **órfão**; `EventID()` devolve `""` (`:697-699`), sem chave de dedup |
| `collection.escalated` | `collection_service.go:196-214` (`PublishReliable`) | `toca-deal` (auditoria) | funciona, mas o consumidor não muda o contrato |
| `rental.charge_overdue` | **nenhum** | `toca-comm` (`event_consumer.go:1844-1878`) | **consumer órfão** — aviso ao locatário/proprietário nunca dispara |
| `charge.paid` | cobrança | `toca-financial` (`main.go:256-259`) | funciona (fecha o ciclo) |

> Consequência prática dos órfãos: (a) a notificação externa de atraso não existe por evento; (b) o publish de `charge.overdue` com `mandatory=true` **retorna erro de não-roteável** a cada tick e é engolido em `log.Printf` (`delinquency_service.go:399-401`) — ruído e perda silenciosa.

---

## 6. Gaps priorizados

### P0 — corrigir antes de expandir (dado errado ou ação irreversível)

| ID | Gap | Impacto | Evidência |
|---|---|---|---|
| **G1** | Garantia paga não dá baixa nem gera recebimento | dívida continua vencida, aging e KPIs errados, dinheiro recuperado fora do financeiro | `collection_service.go:396-447`; nenhuma chamada a charge/pagamento no arquivo |
| **G2** | Negociação não gera acordo nem parcelas nem baixa | acordo inexistente no financeiro; cobrança original continua vencida e na régua errada | `collection_handler.go:249-259` |
| **G3** | Sem retorno de `JUDICIAL` (acordo/improcedente/arquivado) | caso preso para sempre; impossível voltar a cobrar | `collection.go:56-59`; `delinquency_service.go:425-427` |
| **G4** | Cobrança cancelada/revertida não sai do caso | dívida fantasma no caso e nos KPIs | ausência em `delinquency_service.go`/`collection_service.go` |
| **G5** | Cobrança nova após caso `RESOLVED` não abre caso novo | inadimplência recorrente invisível | `delinquency_service.go:424-428` |
| **G6** | UI envia `LEGAL_ACTION` (inexistente) e mostra sucesso em erro | operador acha que judicializou; nada foi gravado | `Inadimplencia.tsx:159` vs `collection.go:18-37`; erro engolido em `FinanceContext.tsx:900-904` |
| **G7** | Motor sem auditoria | não há rastro de quem/quando marcou atraso, recalculou encargos ou abriu caso | `delinquency_service.go:583-633` |
| **G26** | **Encargos congelam em zero**: cobrança marcada `OVERDUE` com menos de 24h de atraso nunca recebe multa/juros pelo tick | dívida subavaliada em todas as telas, KPI, aging e régua; correção só manual | `charge.go:565-568` + `charge_postgres.go:574-583` (o tick não relista `OVERDUE`) |
| **G27** | **Criação manual de caso sem validação**: `charge_ids`/`total_debt` livres | dívida inventada, caso apontando para cobrança inexistente ou de outro tenant | `collection_handler.go:39-46,107-149`; `collection_service.go:53-59` |
| **G28** | **Duplicidade sob concorrência**: `ProcessManualTrigger` sem advisory lock e `Create` sem chave única por cobrança | caso/cobrança processados duas vezes no mesmo dia | `delinquency_service.go:206-241` vs `:583-633`; `collection_postgres.go:24-32` |

### P1 — completar o fluxo

| ID | Gap | Evidência |
|---|---|---|
| G8 | `charge.overdue` e `collection.created` sem consumidor; `rental.charge_overdue` sem publisher | §5.3 |
| G9 | Permissionamento: garantia, judicial, negociação e disparo do motor sob `charges:write`; sem `collections:*` | `router.go:729-743`; `permission_catalog.go` (nenhuma entrada do domínio) |
| G10 | Gate de segunda assinatura não cobre collections | `router.go:353-354` (só `chargeHandler`/`commHandler` recebem provider) |
| G11 | Régua sem lock distribuído e dedup sem CAS | `reminder_rule_service.go:66-90, 331-334` |
| G12 | Judicial sem custos (honorários/custas) e sem provisão | `collection_service.go:238-299` |
| G13 | Sem adapter real de seguradora (só `ManualInsurer`) | `insurer/insurer.go:55-71` |
| G14 | Rescisão na tela usa permissão que a rota não dá (403) + resumo hardcoded | `Inadimplencia.tsx:135-137, 825-871`; `toca-deal/.../routes.go:330` |
| G15 | Tela: abas mortas, KPIs no cliente sobre lista truncada em 50, sem paginação, sem `can()` | `Inadimplencia.tsx:388-397, 346-376`; `FinanceContext.tsx:314` |
| G16 | Ação de cobrança retorna `data: null` → item `null` na lista do front | `collection_handler.go:322`; `FinanceContext.tsx:912-913` |
| G24 | **Repasse e comissão ignoram inadimplência**: não há política de retenção/abatimento quando o inquilino não pagou | busca por `overdue\|delinquen\|collection` em `transfer_service.go`, `owner_transfer_handler.go`, `payout_order_service.go`, `commission_service.go` = zero |
| G25 | **Caução desligada da garantia**: o saldo de caução é lido na rescisão, mas o acionamento `CAUCAO` não debita nem gera dedução | `security_deposit_balance.go:10-25`; `collection_service.go:306-390` (nenhuma referência) |
| G29 | Pagamento parcial não abate o caso na hora (por design de teste); só no tick seguinte e se a cobrança continuar vencida | `charge_payment_consistency_test.go:44-68`; `delinquency_service.go:434-448` |
| G30 | **Estorno não existe**: `ChargeService.Reverse` sem rota e sem evento; repasse/comissão de cobrança estornada não são revertidos | `charge_service.go:958-990`; `router.go:551-572`; nenhum `charge.cancelled`/`charge.reversed` nos contratos |
| G31 | Aging e stats somam `total_amount` **sem descontar** `paid_amount`; `RecoveryRate` nunca é calculado | `charge_postgres.go:682-706,740-766`; `collection_postgres.go:265-302` |
| G32 | Portal do cliente sem multa/juros discriminados e **`payment_url` nunca persistido** (PIX/boleto não funcionam) | `portal.service.ts:153-165`; `PortalFinance.tsx:140,233`; `providers/payment.go:41-47` |
| G33 | Mensagem da régua usa `total_amount` congelado com `days_overdue` ao vivo — valor e atraso podem não bater | `charge_service.go:1762-1772` |
| G34 | Reajuste/regeneração de locação só reescreve cobranças `PENDING`; parcelas já vencidas ficam no valor antigo | `rental_charge_config_service.go:217,704-706` |
| G35 | Eventos ausentes para o ciclo fechar: `charge.cancelled`, `charge.reversed`, `collection.resolved` | listagem dos `Name()` em `pkg/events/contracts/` (43 eventos) — nenhum deles existe |
| G36 | Notificação manual (`POST /charges/:id/notify`) não consulta o caso — pode avisar devedor em acordo ou em judicial | `charge_service.go:1543-1545`; pausa só existe na régua automática (`reminder_rule_service.go:437-447`) |

### P2 — robustez e visão

| ID | Gap | Evidência |
|---|---|---|
| G17 | Sem métricas/alertas de inadimplência | `pkg/metrics/business.go`; `alerts.yml` |
| G18 | Sem política de inadimplência por tenant (carência, limiar, escalonamento automático) | `DefaultDelinquencyConfig`; `tenant_financial_settings` |
| G19 | Índices ausentes (`charge_ids` GIN, `status`, `debtor_id`) | `20231026000000:326`; `20260806120000:5-7` |
| G20 | `Action.Type` string livre (sem enum) | `collection.go:76-81` |
| G21 | Canal `sms` ausente na régua | `reminder_rule.go:28-34` |
| G22 | `GetStats` soma `total_debt` de casos `RESOLVED`; `RecoveryRate` sempre 0 | `collection_postgres.go:265-302`; `charge_postgres.go:740-766` |
| G23 | `ProcessManualTrigger` não publica evento e aborta tudo em erro de taxa | `delinquency_service.go:583-633` |

---

## 7. Desenho proposto (o "sem gaps")

### 7.1 Princípio: um dono por verdade

| Dado | Dono | Quem pode escrever |
|---|---|---|
| Valor e vencimento da cobrança | `financial.charges` | financeiro (com alçada) |
| Existência e status do caso | `financial.collections` | motor + serviço de cobrança |
| Acordo (parcelas, entrada, desconto) | **novo**: `financial.collection_agreements` | serviço de cobrança, com alçada |
| Garantia (apólice, protocolo, indenização) | `financial.collections.metadata.guarantee` + **recebimento** em `financial.charges`/`transactions` | serviço de cobrança |
| Processo judicial (CNJ, vara, custas, desfecho) | `financial.collections.metadata.judicial` + **despesa** em `financial.transactions` | serviço de cobrança |
| Encargos (multa/juros) | calculados pelo motor, persistidos na cobrança | motor |

Regra de ouro: **nenhum estado de cobrança é escrito por fora do financeiro**. A inadimplência pede; o financeiro concede (via API interna ou, preferencialmente, evento + comando idempotente).

### 7.2 Máquina de estados revisada

```
charge:    PENDING ─┬─► OVERDUE ─┬─► PAID
                    │            ├─► PARTIALLY_PAID ─► PAID
                    │            ├─► CANCELLED
                    │            └─► REVERSED
                    └─► PARTIALLY_PAID
collections: ACTIVE ─┬─► NEGOTIATED ─┬─► RESOLVED (acordo cumprido)
                     │               └─► ACTIVE (acordo quebrado)      ← NOVO
                     ├─► GUARANTEE_ACTIVATED ─┬─► RESOLVED (garantia paga)
                     │                        └─► ACTIVE (garantia recusada)  ← NOVO
                     └─► JUDICIAL ─┬─► RESOLVED (procedente/acordo cumprido)
                                   ├─► ACTIVE (improcedente/arquivado)   ← NOVO
                                   └─► NEGOTIATED (acordo judicial)      ← NOVO
```

Transições novas exigem **motivo obrigatório** e geram auditoria + evento. Elas quebram a premissa "forward-only" atual — a proposta é manter `RESOLVED` terminal, mas permitir **retorno a `ACTIVE` a partir de `GUARANTEE_ACTIVATED` e `JUDICIAL`** com registro de motivo, porque a realidade jurídica tem esses desfechos.

### 7.3 Acordo como entidade (G2)

Nova tabela `financial.collection_agreements` (jsonb, tenant_id, RLS) com: `collection_id`, `total_negotiated`, `discount`, `down_payment`, `installments[]` (número, valor, vencimento, status), `status` (`DRAFT|ACTIVE|FULFILLED|BROKEN|CANCELLED`), `created_by`, `approved_by` (segunda assinatura quando o desconto passar do limiar).

Efeitos ao ativar um acordo:
1. as cobranças originais do caso são **abandonadas** (novo status `SETTLED_BY_AGREEMENT` ou cancelamento com motivo) e saem da régua e do aging;
2. **cobranças-filhas** são geradas (uma por parcela) via `ChargeService`, com `source_event_id` determinístico para idempotência;
3. o caso vai para `NEGOTIATED` com `negotiated_amount` = total do acordo;
4. quebra do acordo (parcela não paga após N dias) → caso volta a `ACTIVE`, parcelas restantes viram dívida vencida.

### 7.4 Garantia como evento financeiro (G1)

`UpdateGuaranteeStatus(PAID)` deixa de ser anotação e passa a disparar, em transação:

1. **recebimento** do valor indenizado (transação de entrada vinculada ao caso, com `guarantee_protocol`);
2. **baixa parcial/total** das cobranças do caso na ordem mais antiga primeiro (allocations por cobrança, reaproveitando `ApplyPaymentWithAllocations`, que já é idempotente por `payment_id`);
3. se sobrar saldo devedor, o caso **continua ativo** com o valor remanescente e a régua retoma; se quitar tudo, `RESOLVED`;
4. se o valor recebido exceder a dívida, o excedente vira **crédito do devedor** (não descartar);
5. `REJECTED`/`CANCELLED` → caso volta a `ACTIVE` e a régua retoma (com evento).

Pré-requisito: adapter real de seguradora (G13) com contrato, timeout e circuit breaker, no padrão de `docs/architecture/external-integration-contracts.md`; até então, um endpoint explícito "registrar indenização recebida" resolve o fluxo manual sem mentir no dado.

**Caso `CAUCAO` (G25).** O dinheiro já está com a imobiliária: o acionamento deve **debitar o saldo de caução** do contrato — hoje existe o read-model (`ComputeSecurityDepositBalance`: `held`, `deductions_pending`, `deductions_charged`, `return_due` — `security_deposit_balance.go:10-25`) consumido pela rescisão, mas nada o conecta à garantia. O desenho é: acionar `CAUCAO` gera cobrança de dedução ("Dedução caução", mesmo marcador que a rescisão já agrega), baixa as cobranças vencidas na ordem, e o `return_due` da rescisão passa a considerar essa dedução — uma única conta, dois fluxos.

**Fiador (G13 parcial).** Não há integração possível: o acionamento é uma comunicação ao fiador (carta/e-mail) com prazo legal. O sistema deve registrar o envio, o prazo e a resposta, e tratar a indenização pelo mesmo caminho do seguro (recebimento + baixa).

### 7.5 Repasse e comissão sob inadimplência (G24)

Hoje não existe vínculo: o repasse ao proprietário e a comissão do corretor são calculados e pagos **sem consultar** se a cobrança que os origina foi recebida. Isso é uma decisão de negócio, não um bug — mas precisa ser **explícita** e configurável por tenant, com três políticas possíveis:

1. **Conservadora (recomendada por padrão)**: repasse e comissão só liberam sobre valores **efetivamente recebidos**; cobrança em atraso não gera repasse (e, quando paga, o repasse é liberado retroativamente);
2. **Retenção parcial**: libera o repasse com retenção de um percentual de reserva enquanto houver caso aberto no contrato;
3. **Sem vínculo** (comportamento atual): libera integralmente, assumindo o risco.

O plano entrega a política como campo de `tenant_financial_settings` + gate nos serviços de repasse/comissão, começando pela política 1 (a que impede pagar quem não pagou) e mantendo a 3 como opção explícita para quem opera assim hoje. Isso exige evento `charge.paid` já existente (✅ é consumido) e um novo `collection.opened`/`collection.resolved` para reavaliar repasses retidos.

### 7.6 Judicial com efeitos e desfecho (G3, G12)

- Ao entrar em `JUDICIAL`: pausar régua (✅ já existe), **registrar custas/honorários** como despesa do caso (campos `costs[]`), e marcar as cobranças como "em cobrança judicial" para **excluí-las do aging comum** e mostrá-las em linha própria (evita duplicidade em relatório).
- Ao registrar desfecho:
  - `ACORDO` → cria acordo (§7.3) e vai para `NEGOTIATED`;
  - `SENTENCA_PROCEDENTE` → aguarda recebimento; ao receber, baixa como §7.4;
  - `SENTENCA_IMPROCEDENTE`/`ARQUIVADO` → caso volta a `ACTIVE`, cobranças retomam régua, com motivo auditado;
  - em todos: encerrar o processo com data e manter histórico (não apagar metadados).

### 7.7 Contrato bidirecional explícito

**Financeiro → Inadimplência** (todos por evento com outbox, consumidos pelo serviço de cobrança):
`charge.overdue` (marcação/encargos), `charge.paid` (recalcular/resolver), `charge.cancelled` (**novo** — remover do caso), `charge.reversed` (**novo**), `charge.updated` (**novo** — valor/vencimento), `contract.terminated` (encerrar casos do contrato), `charge.created` (**novo** — entrar no caso se já houver inadimplência).

**Inadimplência → Financeiro** (comandos idempotentes, preferencialmente internos + evento para auditoria/analytics):
`collection.agreement_created` → gera parcelas e abate originais; `collection.guarantee_paid` → recebimento + baixa; `collection.judicial_started` → despesa de custas; `collection.judicial_closed` → retomada ou quitação; `collection.resolved` (já existe como escalonamento) → fecha métricas.

Cada publicação passa a usar `EnqueueOutboxInTx` **dentro** da transação de negócio (o padrão que `toca-core`, `toca-crm`, `toca-deal`, `toca-ops` e `toca-signature` já usam) e cada consumidor precisa ser idempotente (chave determinística por `(entidade, evento, versão de estado)`).

### 7.8 Régua

- Adicionar lock distribuído (mesmo `TryAdvisoryLock` do motor) e trocar o dedup por **chave determinística** gravada com a notificação, evitando duplicata multi-pod;
- incluir `sms` como canal (o `toca-comm` já suporta);
- publicar `rental.charge_overdue` (ou substituí-lo por `charge.overdue` bem consumido) para acionar a régua externa;
- permitir que a régua seja **configurada por tenant**: carência, dias de escalonamento, canal por faixa de atraso (isso hoje vive só em `reminder_rules`, sem política de inadimplência).

### 7.9 Encargos: recalcular por estado, não por transição (G26)

A causa do congelamento é o motor descobrir cobranças por **transição** (`PENDING`/`PARTIALLY_PAID`, `charge_postgres.go:574-583`) quando o encargo depende do **estado** (vencida e não fechada). Correção:

1. a descoberta passa a ser "toda cobrança **não fechada** com `due_date < hoje`" (equivalente a `ListOverdue`, que já existe e inclui `OVERDUE`);
2. `CalculateLateFees` deixa de sair cedo quando o atraso é menor que 1 dia: multa é devida a partir do primeiro dia e o juros é pro rata die (hoje `daysOverdue <= 0` retorna sem gravar nada — `charge.go:565-568`);
3. o cálculo continua **idempotente por dia** (recalcula do zero a partir de `amount`, `due_date` e taxas), o que já é o comportamento atual e dispensa acumulador;
4. o valor é gravado com o mesmo CAS por `updated_at`, e a divergência entre `total_amount` e a soma das parcelas passa a ser impossível por construção.

Efeito colateral desejado: as telas, o aging, a régua e o portal passam a ver o mesmo número — hoje a régua manda `total_amount` (congelado) com `days_overdue` ao vivo (G33).

### 7.10 Estorno, cancelamento e o portal do cliente (G30, G31, G32)

- **Estorno de cobrança**: expor `POST /charges/:id/reverse` (o serviço já existe, `charge_service.go:958-990`), emitir `charge.reversed` e tratar os efeitos: sair do caso, estornar repasse/comissão liberados e reverter o lançamento contábil. Hoje o estorno é impossível pela API e o dinheiro fica onde está.
- **Cancelamento**: emitir `charge.cancelled` e remover a cobrança do caso (G4), mantendo o histórico na ação do caso.
- **Aging e recuperação líquidos**: aging e `stats` passam a usar `total_amount - paid_amount` (G31) e `RecoveryRate` é calculado de verdade (recebido ÷ vencido) — sem isso, o número que a diretoria olha está inflado.
- **Portal do cliente**: expor `late_fee` e `interest` (hoje o cliente vê só `total_amount` — `portal.service.ts:153-165`) e **persistir `payment_url`**, que nenhum backend grava (`providers/payment.go:41-47`): sem isso os botões "Pagar via PIX"/"Ver boleto" do portal não têm destino.

---

## 8. Multi-tenant e permissionamento

### 8.1 Multi-tenant e isolamento — base está correta, faltam ajustes

| Item | Estado | Ação |
|---|---|---|
| `financial.collections` com `tenant_id UUID NOT NULL` | ✅ `20231026000000:319-322` | — |
| RLS + policies | ✅ `20260718150531:252-278` | — |
| Escritas com predicado de tenant | ✅ `collection_postgres.go:30-104` | manter `make check-tenant-writes` verde |
| Índices | ⚠️ só `tenant_id` e `source_event_id` | **criar**: GIN em `metadata->'charge_ids'`, btree em `(tenant_id, metadata->>'status')` e `(tenant_id, metadata->>'debtor_id')` |
| Caso criado pelo motor | ⚠️ sem chave de idempotência | preencher `SourceEventID` com chave derivada de `(contract_id, competência)` |
| Varredura cross-tenant do motor | ✅ usa pool de serviço e injeta claims por tenant | manter o padrão; **nunca** ler charge sem tenant no contexto |

### 8.2 Permissões propostas

Hoje o domínio inteiro está sob 2 permissões genéricas. Proposta (a validar com você):

| Ação | Hoje | Proposta | DefaultRoles sugerido |
|---|---|---|---|
| Ver casos, dashboard, aging | `charges:read` | `collections:read` | admin, gestor, financeiro, auditor |
| Criar/editar caso, registrar procedimento | `charges:write` | `collections:write` | admin, financeiro, operacoes |
| **Negociar / conceder desconto** | `charges:write` (sem alçada) | `collections:negotiate` **+ `finance:approve_adjustment` acima do limiar** | negotiate: admin, financeiro |
| Acionar / atualizar garantia | `charges:write` | `collections:guarantee` | admin, financeiro |
| Iniciar / encerrar judicial | `charges:write` | `collections:judicial` | **só admin** |
| Disparar o motor por tenant | `charges:write` | `delinquency:run` | admin, financeiro |
| Notificar devedor manualmente | `charges:write` | `collections:notify` | admin, financeiro, operacoes |

Consequências obrigatórias (senão o `make check` quebra — e é bom que quebre):
1. regenerar o catálogo TS com `pkg/cmd/gen-permission-catalog` (`make check-permission-catalog`);
2. toda permissão nova precisa de ponto de aplicação em Go (`make check-permission-enforcement`);
3. atualizar `docs/features/ROLES-MATRIX.md` (hoje tem **zero** linhas de inadimplência) e `docs/features/CATALOG.md`;
4. aplicar `withPermissions` na tela e esconder ações por permissão (hoje a tela não tem nenhum `can()`);
5. estender o gate de segunda assinatura para collections (ligar `WithPermissionProvider` no `collectionHandler`).

---

## 9. UX/UI — o que a tela precisa virar

Situação atual: 998 linhas em um arquivo, abas sem comportamento, KPIs no cliente sobre lista truncada, modais que não enviam o que coletam, erros apresentados como sucesso.

Proposta mínima (não é redesign: é tornar verdadeiro):

1. **Fonte de dados**: usar `GET /delinquency/dashboard` + `/aging` + `/stats` (já existem e não são chamados) para KPIs reais; a lista de casos com paginação; a aba "Inadimplentes" deve mostrar **cobranças vencidas ainda sem caso** (hoje invisíveis até o 5º dia).
2. **Aba Cobrança**: timeline de ações do caso (o `GET /collections/:id` existe e não é usado), registro de procedimento com `user_id` (hoje o backend exige e a tela não envia → 400).
3. **Aba Garantias**: usar `POST /collections/:id/guarantee` e `PUT /:id/guarantee/status` (existem), mostrar modalidade, valor, protocolo e status; botão "registrar indenização recebida" ligado ao fluxo do §7.4.
4. **Aba Judicial**: usar `POST /collections/:id/judicial` com CNJ, vara, advogado, valor da causa e audiência (o backend valida e hoje a tela não envia); mostrar status do processo e permitir registrar o desfecho.
5. **Negociação**: formulário de acordo (parcelas, entrada, desconto) ligado ao §7.3, com aviso de alçada quando o desconto exceder o limiar.
6. **Permissões**: `can()` em cada ação; `planFeature` na rota, se inadimplência for recurso de plano.
7. **Erros**: propagar a mensagem do servidor (o padrão já foi adotado em outras telas) e nunca mostrar sucesso em 4xx.
8. **Rescisão**: substituir o resumo fixo por dados reais do contrato (`GET /contracts/:id`) e corrigir a permissão exigida.

---

## 10. Plano de execução

### Fase 0 — Verdade dos dados (1-2 dias) · sem migration

| # | Entregável | Critério de aceite |
|---|---|---|
| 0.1 | Corrigir a UI para não mentir: `LEGAL_ACTION` → `JUDICIAL` via endpoint correto, propaga erro, esconde ações sem permissão, remove resumo fixo | teste de componente + e2e que abre a tela e falha se um 4xx virar toast de sucesso |
| 0.2 | `AddAction` devolve o caso atualizado (`data` ≠ null) e a tela para de inserir `null` | teste Go do handler + teste do contexto |
| 0.3 | Auditoria do motor (`charge.overdue`, collections criadas/atualizadas, `delinquency/process`) | `audit.events` com ação por tick e teste |
| 0.4 | Ligar `charge.overdue` e `collection.created` a consumidores reais (régua externa no `toca-comm`) e publicar `rental.charge_overdue` | e2e de notificação: cobrança vencida gera in-app/e-mail; teste de contrato de evento |
| 0.5 | Painel de diagnóstico (`make`-like) que compara soma das cobranças × `total_debt` dos casos | relatório com divergências = 0 no ambiente de teste |
| **0.6** | **Corrigir o congelamento de encargos (G26)**: recalcular por *estado* (toda cobrança não fechada e vencida), não por transição — `ListOverdue` no tick ou remover o filtro de status do `ListPendingPastDue` | teste que cria cobrança vencida há 12h, roda o tick duas vezes e exige multa/juros ≠ 0 e crescentes |
| **0.7** | **Validar a criação manual (G27)**: rejeitar `charge_ids` inexistente, de outro tenant, não vencida ou com soma divergente do `total_debt` | teste de handler com cada caso inválido → 400/422 |
| **0.8** | **Serializar o processamento (G28)**: advisory lock também no `ProcessManualTrigger`; chave única por cobrança no caso | teste de concorrência (2 execuções simultâneas, 1 efeito) |

### Fase 1 — Régua confiável e visão (2-3 dias)

| # | Entregável | Critério de aceite |
|---|---|---|
| 1.1 | Lock distribuído + dedup determinístico na régua; canal `sms` | teste de concorrência (2 instâncias, 1 envio) |
| 1.2 | KPIs/aging reais na tela (dashboard/aging/stats), paginação e busca no servidor | KPIs iguais aos do endpoint; busca não altera KPI |
| 1.3 | Métricas e alertas de inadimplência (overdue total, casos por status, ticks com falha, outbox) | métrica exposta + alerta versionado em `alerts.yml` |
| 1.4 | Índices de collections (GIN/status/debtor) + `GetStats` sem `RESOLVED` + `RecoveryRate` real | plano de execução sem seq scan nos lookups; teste de stats |

### Fase 2 — Ciclo financeiro (5-8 dias) · migrations

| # | Entregável | Critério de aceite |
|---|---|---|
| 2.1 | Cobrança cancelada/revertida sai do caso; cobrança nova após `RESOLVED` abre caso novo (G4, G5) | testes de serviço por cenário + teste de integração |
| 2.2 | **Acordo** como entidade: tabela, parcelas como cobranças, abandono das originais, quebra do acordo (G2) | acordo de 3 parcelas gera 3 cobranças idempotentes; quebra devolve o caso a `ACTIVE` |
| 2.3 | **Garantia** com efeito financeiro: recebimento + baixa em ordem + crédito de excedente + retomada quando recusada (G1) | garantia paga quita as cobranças e o aging; recusada retoma régua |
| 2.4 | **Judicial** com custas e desfecho (retorno a `ACTIVE`/`NEGOTIATED`) (G3, G12) | desfecho `IMPROCEDENTE` devolve o caso a `ACTIVE` com motivo auditado |
| 2.5 | Eventos novos do §7.7 com outbox e consumidores idempotentes | teste de contrato por evento; nenhum evento órfão no inventário |
| 2.6 | Estorno/cancelamento com efeitos (G4, G30): cobrança sai do caso, repasse/comissão revertidos, lançamento contrário | estornar cobrança paga deixa o caso e o repasse consistentes |
| 2.7 | Aging, stats e `RecoveryRate` líquidos de pagamento (G31) + encargos discriminados no portal com `payment_url` (G32) | número da tela = soma das cobranças; portal com PIX/boleto funcionando |

### Fase 3 — Governança (3-4 dias)

| # | Entregável | Critério de aceite |
|---|---|---|
| 3.1 | Permissões dedicadas (§8.2) + gate de alçada em collections | matriz por perfil testada; catálogo TS regenerado; checks verdes |
| 3.2 | Política de inadimplência por tenant (carência, limiar de caso, escalonamento automático para garantia/judicial, canal por faixa) | tenant A e B com políticas distintas no mesmo teste |
| 3.3 | Adapter de seguradora real (contrato, timeout, circuito) ou endpoint explícito de indenização | contrato de integração com fake + teste de timeout/circuito |
| 3.4 | Documentação: runbook de recuperação, BDD atualizado (`inadimplencia.feature`) e matriz de permissões | `node scripts/docs/check-docs.mjs` verde |

### Ordem recomendada

`F0 → F1 → F2 → F3`. A F0 é pré-requisito porque hoje a tela esconde falhas; a F1 entrega valor operacional imediato; a F2 elimina a divergência de dados; a F3 consolida governança. **Alternativa**, se a prioridade for blindar dinheiro antes de UX: `F0 → F2 → F1 → F3`.

---

## 11. Riscos e decisões abertas

**Decisões que preciso de você:**

1. **Sequência** — `F0→F1→F2→F3` (operação primeiro) ou `F0→F2→F1→F3` (financeiro primeiro)? Recomendo a primeira.
2. **Acordo** — o desconto máximo por perfil: qual limiar? Reaproveito `FINANCIAL_ADJUSTMENT_APPROVAL_THRESHOLD_BRL` (hoje R$ 5.000) ou crio limiar próprio de negociação?
3. **Garantia** — integramos uma seguradora de verdade agora (qual?) ou entregamos o registro manual de indenização recebida e deixamos o adapter para depois?
4. **Judicial** — `IMPROCEDENTE`/`ARQUIVADO` devolve o caso a `ACTIVE` (volta a cobrar) ou encerra como perda definitiva (write-off) com motivo próprio? Isso muda o modelo de estados e os KPIs.
5. **Encargos durante o judicial** — continuam correndo (como hoje) ou congelam na citação? Juridicamente depende da tese; o sistema precisa saber a regra.
6. **Escopo de plano** — inadimplência passa a ser recurso gated por plano (`planFeature`) ou continua disponível em todos?
7. **Régua externa** — quem avisa o inquilino: a régua do financeiro (e-mail/in-app/WhatsApp) ou uma automação no `toca-comm` a partir de `charge.overdue`? Hoje há dois caminhos desenhados e nenhum ligado.

**Riscos do plano:**

- **R1 — dado divergente durante a transição**: enquanto a F2 não entra, `total_debt` pode diferir da soma das cobranças. Mitigação: painel de divergência na F0.5 e proibição de editar `total_debt` à mão (passa a ser derivado).
- **R2 — duplicidade de aviso** ao ligar a régua externa sem o lock da F1.1. Mitigação: F1.1 antes de F0.4 em produção, ou feature flag por tenant.
- **R3 — ações irreversíveis sem alçada** (judicial) enquanto a F3 não entra. Mitigação: a F0 bloqueia a ação na UI e o backend passa a exigir motivo + auditoria desde já.
- **R4 — volume**: casos com centenas de cobranças e parcelas de acordo podem pesar em jsonb. Mitigação: acordo em tabela própria (não em metadata) e índices da F1.4.

---

## 12. Anexos

### 12.1 Evidências principais (arquivo:linha)

| Assunto | Evidência |
|---|---|
| Motor (tick, limiar, encargos) | `toca-financial/internal/services/delinquency_service.go:306-413`, `:32-39` |
| Abertura/manutenção do caso | `delinquency_service.go:416-511` |
| Reconciliação por pagamento | `delinquency_service.go:636-692` |
| Garantia (acionamento e resposta) | `toca-financial/internal/services/collection_service.go:306-390`, `:396-447` |
| Judicial | `collection_service.go:238-299`; `toca-financial/internal/domain/collection/collection.go:184-218` |
| Ciclo de vida do caso | `collection.go:14-63` |
| Negociação como metadado | `toca-financial/internal/handlers/collection_handler.go:249-259` |
| Seguradora manual | `toca-financial/internal/insurer/insurer.go:55-71` |
| Régua e pausa por caso | `toca-financial/internal/services/reminder_rule_service.go:274-428`, `:437-447` |
| Eventos órfãos | `delinquency_service.go:385-401, 494-508`; `toca-comm/internal/service/event_consumer.go:1844-1878` |
| Permissões do domínio | `toca-financial/internal/handlers/router.go:724-744`; `pkg/auth/permission_catalog.go:111,117` |
| RLS de collections | `supabase/migrations/20260718150531_retrofit_tenant_rls_empty_tables.sql:252-278` |
| Índices | `supabase/migrations/20231026000000_init_jsonb_pilot.sql:326`; `20260806120000_collections_source_event_id_unique.sql:5-7` |
| Tela | `toka/src/shared/pages/Inadimplencia.tsx:385-397, 689-818, 825-871`; `toka/src/shared/context/FinanceContext.tsx:308-329, 887-937` |
| Congelamento de encargos | `toca-financial/internal/domain/charge/charge.go:557-576`; `internal/repositories/charge_postgres.go:574-583`; `internal/services/delinquency_service.go:306-413` |
| Criação manual sem validação | `internal/handlers/collection_handler.go:39-46,107-149`; `internal/services/collection_service.go:53-59` |
| Duplicidade / ausência de lock no manual | `internal/services/delinquency_service.go:206-241` vs `:583-633`; `internal/repositories/collection_postgres.go:24-32` |
| Acoplamento por pagamento | `internal/services/charge_service.go:62-64,115,281-285,1273-1330`; `internal/services/delinquency_service.go:636-692` |
| Pagamento parcial sem efeito imediato | `internal/services/charge_payment_consistency_test.go:44-68` |
| Estorno sem rota | `internal/services/charge_service.go:958-990`; `internal/handlers/router.go:551-572` |
| Aging/stats brutos | `internal/repositories/charge_postgres.go:682-706,740-766`; `internal/repositories/collection_postgres.go:265-302` |
| Portal sem encargos e sem `payment_url` | `toka/src/apps/portal/services/portal.service.ts:153-165`; `toka/src/apps/portal/pages/PortalFinance.tsx:140,233`; `internal/providers/payment.go:41-47` |
| Caução (read-model) | `internal/services/security_deposit_balance.go:10-25` |
| Repasse/comissão sem vínculo | ausência de `overdue`/`collection`/`delinq` em `transfer_service.go`, `transfer_charge_hook.go`, `payout_orchestration_service.go`, `commission_service.go` |

### 12.2 Referências

- BDD publicado: `docs/features/financeiro/inadimplencia.feature` (40 cenários: KPIs, abas, cobrança, negociação, garantia, judicial, rescisão, auditoria, permissões, erros).
- Validação anterior: `docs/features/e2e/VALIDATION-05-inadimplencia.md` (revalidado em 17/07/2026; A5 parcial, M1–M8 e B1 residuais).
- Matriz de perfis: `docs/features/ROLES-MATRIX.md` (hoje sem linhas de inadimplência).
- Contratos de integração externa: `docs/architecture/external-integration-contracts.md`.
- Regras de migration e RLS: `supabase/migrations/GUIDELINES.md`.
- Convenções de eventos: `pkg/events/contracts/` e `docs/architecture/integracao-eventos.md`.

### 12.3 Achados que valem correção imediata, independentes do plano

1. `charge.overdue` e `collection.created` publicam para nenhum consumidor — cada tick gera erro de roteamento engolido em log.
2. `rental.charge_overdue` tem consumidor e **nenhum** publisher (contrato afirma o contrário).
3. A tela envia `LEGAL_ACTION`, string que não existe no domínio → 409 apresentado como sucesso.
4. `POST /collections/:id/actions` exige `user_id` que a tela não envia → 400 apresentado como sucesso.
5. `GET /collections` sem paginação (limite 50) alimenta KPIs calculados no cliente.
6. A régua não tem lock distribuído (a delinquência tem).
7. Nenhuma permissão dedicada ao domínio; nenhuma auditoria do motor; nenhuma métrica de inadimplência.
8. Repasse ao proprietário e comissão do corretor não consultam inadimplência — hoje paga-se mesmo sem ter recebido (decisão de negócio que precisa ser explícita, §7.5).
9. O saldo de caução (lido na rescisão) não é debitado quando a garantia `CAUCAO` é acionada — a mesma conta é usada por dois fluxos que não se falam (§7.4).
10. **Encargos congelam em zero** quando a cobrança é marcada `OVERDUE` com menos de 24h de atraso: o tick nunca a relista e o atraso não gera multa/juros (§4.1, G26). É o achado de maior impacto financeiro do diagnóstico.
11. `POST /collections` aceita `charge_ids` e `total_debt` livres — caso com dívida inventada ou apontando para cobrança de outro tenant (§4.2, G27).
12. Estorno de cobrança não existe na API (`Reverse` sem rota) e nenhum repasse/comissão é revertido quando uma cobrança paga é estornada (G30).
13. O portal do cliente não mostra multa/juros e o `payment_url` nunca é persistido — "Pagar via PIX"/"Ver boleto" não têm destino (G32).

---

## 13. Execução — o que foi implementado

Registro do que saiu do papel, com o commit e o teste que sustenta cada item. **Fases 0 e 1 completas**; da Fase 2 entraram apenas os itens sem decisão de produto pendente. Fases 2 (restante) e 3 seguem bloqueadas pelas decisões de §11.

### 13.1 Fase 0 — verdade dos dados (completa)

| # | Entrega | Onde | Como foi verificado |
|---|---|---|---|
| 0.1 | Tela deixa de mentir: judicial pelo endpoint dedicado (CNJ/vara/advogado/valor/audiência), garantia por `POST /:id/guarantee`, resposta do garantidor por `PUT /:id/guarantee/status`, erro do servidor propagado (nunca sucesso em 4xx), ações escondidas sem permissão, resumo de rescisão com dados reais | `toka/src/shared/pages/Inadimplencia.tsx` (+ componentes em `toka/src/shared/components/delinquency/`) | testes de componente em `Inadimplencia.test.tsx` |
| 0.2 | `POST /collections/:id/actions` devolve o caso atualizado e deriva o autor do token (`user_id` opcional) — a tela inseria `null` na lista e o registro de procedimento devolvia 400 | `toca-financial/internal/handlers/collection_handler.go` | handler + teste de serviço |
| 0.3 | Auditoria do motor: `charge.overdue_processed`, `collection.auto_created`, `collection.charge_attached`, `delinquency.manual_run` | `toca-financial/internal/services/delinquency_service.go` | testes de serviço |
| 0.4 | Eventos ligados: `charge.overdue` ganhou consumidor no `toca-comm` (aviso ao devedor no dia do vencimento), `collection.created` saiu de pacote `internal` para `pkg/events/contracts` e passou a ter consumidor no `toca-deal`, e o financeiro passou a publicar `rental.charge_overdue` (tinha consumidor e nenhum publisher), só na transição para vencido | `pkg/events/contracts/financial_events.go`, `toca-comm/internal/service/event_consumer.go`, `toca-deal/internal/services/collection_subscribers.go` | testes de contrato + suíte dos módulos |
| 0.5 | `cmd/diag-collection-divergence` compara a dívida declarada com a soma das cobranças de cada caso, por tenant, e sai 1 quando diverge | `toca-financial/cmd/diag-collection-divergence/main.go` | rodado no beta: `casos conferidos: 0 / divergentes: 0` (beta ainda não tem casos) |
| 0.6 | **Encargos congelados corrigidos**: descoberta por estado (`ListOverdue`, inclui `OVERDUE`) e multa devida desde o primeiro dia, com juros pro rata die fracionário | `toca-financial/internal/domain/charge/charge.go`, `internal/services/delinquency_service.go` | `charge_late_fee_test.go` (5 testes; o principal falha no código anterior com `multa = 0`) + `delinquency_integration_test.go` |
| 0.7 | Criação manual de caso validada: cobrança precisa existir para o tenant, estar vencida e aberta, sem repetição, e a soma precisa bater com a dívida declarada (tolerância de 1 centavo) → 400 | `internal/services/collection_service.go`, `internal/handlers/collection_handler.go` | `collection_create_validation_test.go` (8 testes) |
| 0.8 | Processamento manual serializado pelo mesmo advisory lock do tick; criação automática de caso com chave de idempotência por (contrato, cobrança) | `internal/services/delinquency_service.go` | testes de serviço |

### 13.2 Fase 1 — régua confiável e visão (completa no backend)

| # | Entrega | Onde | Como foi verificado |
|---|---|---|---|
| 1.1 | Régua com lock distribuído (duas réplicas enviavam o mesmo aviso no mesmo dia, já que o dedup diário é read-modify-write em `RemindersSent`, sem CAS) e canal `sms` | `internal/services/reminder_rule_service.go`, `internal/domain/reminder_rule/reminder_rule.go`, `internal/services/charge_service.go` | suite do módulo; teste de canais atualizado (`sms` deixou de ser "canal desconhecido") |
| 1.2 | KPIs e aging vindos do servidor (`delinquency/dashboard|aging|stats`), paginação real, abas Cobrança/Garantias/Judicial funcionais | `toka/src/shared/hooks/useDelinquencyData.ts`, `toka/src/shared/services/delinquency.service.ts`, componentes novos | testes de componente |
| 1.3 | Métricas de inadimplência (saldo vencido e cobranças por tenant, casos por status, dívida aberta, duração/resultado do tick, disparos manuais) + 4 alertas | `pkg/metrics/business.go`, `docs/observability/prometheus/alerts.yml`, ligadas em `delinquency_service.go` | 12 testes em `pkg/metrics`; 20 alertas válidos |
| 1.4 | Aging e estatísticas com saldo **líquido** de pagamento parcial; dívida aberta sem casos `RESOLVED`; `RecoveryRate` calculado; `ActiveCollections` contando negociação/garantia/judicial; índices de leitura (GIN em `charge_ids`, status/contrato/devedor por tenant, `(tenant, status, due_date)` em charges) | `internal/repositories/charge_postgres.go`, `internal/repositories/collection_postgres.go`, `internal/services/delinquency_service.go`, `supabase/migrations/20261010120000_inadimplencia_read_indexes.sql` | `make check-rls` (102 migrations) + suíte do módulo |

### 13.3 Fase 2 — itens sem decisão de produto (parcial)

| Item | Entrega |
|---|---|
| G4 | Cancelar ou estornar cobrança reconcilia o caso: a dívida fantasma sai do KPI na hora, em vez de esperar o pagamento de outra cobrança do mesmo caso (`charge_service.go`) |
| G5 | Dívida nova depois de um caso `RESOLVED` abre **caso novo** (o caso antigo segue terminal), com chave de idempotência; o teste cobre também o residual (cobrança que já pertencia ao caso encerrado) |

**Continua pendente por depender de decisão (§11):** acordo como entidade com parcelas e baixa das originais; baixa/recebimento por garantia paga (incluindo o débito da caução); desfecho judicial com retomada (`IMPROCEDENTE`/`ARQUIVADO`); retenção de repasse/comissão por inadimplência; permissões dedicadas `collections:*`/`delinquency:run` com alçada; política de inadimplência por tenant; adapter real de seguradora.

### 13.4 Validação no beta

Achado G26 confirmado em dados reais **antes** do deploy (consulta somente leitura no banco do beta):

```
id       | status  | venc       | dias | valor  | multa | juros | total
c4e29264 | OVERDUE | 2026-07-10 |   92 |   3200 |     0 |     0 | 3200
04ef23cc | OVERDUE | 2026-10-10 |    0 | 2348.38|     0 |     0 | 2348.38
casos de cobrança: 0
```

Duas cobranças vencidas — uma delas com **92 dias de atraso** — com multa e juros zerados. É exatamente o congelamento descrito em §4.1.

**Depois do deploy** (release `c1e12296`, smoke OK em gateway, core e frontend; migration dos índices aplicada — `idx_financial_collections_charge_ids`, `..._tenant_status`, `..._tenant_contract`, `..._tenant_debtor` e `idx_financial_charges_tenant_status_due` presentes no banco do beta):

Fluxo executado pela API, como um operador faria (cobrança criada por `POST /charges` com vencimento em 30/09 e `POST /delinquency/process`):

| Verificação | Resultado |
|---|---|
| Cobrança R$ 1.500, vencida há 10 dias | `PENDING` → `OVERDUE`, multa **R$ 30,00** (2%), juros **R$ 5,36** (pro rata die), total **R$ 1.535,36** |
| Caso de cobrança | criado `ACTIVE`, dívida R$ 1.535,36, 10 dias de atraso, com chave de idempotência |
| Segunda passagem do motor | `late_fees_calculated: 2` para 2 cobranças — a que já estava `OVERDUE` **foi recalculada**, que é exatamente o que não acontecia antes (G26) |
| Caso após anexar a segunda cobrança | dívida R$ 1.964,98 (soma das duas), 2 cobranças |
| Auditoria | `charge.overdue_processed`, `collection.auto_created`, `delinquency.manual_run` gravados em `audit.events` |
| Evento de locação (`rental.charge_overdue`, que **não tinha publisher**) | 2 notificações in-app criadas pelo `toca-comm`: "Cobrança em atraso" (inquilino) e "Inquilino em atraso" (proprietário), com o valor já corrigido |
| Evento genérico (`charge.overdue`, que **não tinha consumidor**) | cobrança `UTILITY` de R$ 420 vencida gerou multa R$ 8,40 + juros R$ 1,22 e notificação "Cobrança em atraso — R$ 429,62 vencida há 8 dia(s)" pelo consumidor novo |
| Painel (`GET /delinquency/dashboard`) | `total_overdue: 2`, `total_debt_amount: 1964.98`, `active_collections: 1`, aging 0-30 com 2 cobranças somando 1.964,98 |
| `cmd/diag-collection-divergence` | `casos conferidos: 1 \| divergentes: 0` |

Duas correções da mesma rodada também foram verificadas no beta, pela API:

- **`PUT /collections/:id` não apaga mais a negociação**: negociar (R$ 1.800 + data) e em seguida transicionar para `GUARANTEE_ACTIVATED` **sem** os campos de negociação devolve o caso com `negotiated_amount: 1800` e `negotiated_date` preservados — antes, a transição zerava os dois.
- **Criação manual validada (G27)**: caso com cobrança inexistente responde `400 dados do caso de cobrança inválidos: cobrança inexistente para este tenant (1 informadas, 0 encontradas)`; com dívida divergente responde `400 ... dívida declarada (9999.00) difere da soma das cobranças (429.62)`. Antes, os dois casos criavam um caso com dívida inventada.

Os dados de validação **ficaram no beta de propósito** (cobranças `4ce1fa32`/`93ca7f7b` e caso `d7860d4c`, tenant da conta de demonstração), para inspeção na tela `/inadimplencia`. Nenhum dado de produção foi tocado.

---

## 14. Execução — Fase 2

Implementada e validada no beta (release `43a0758c`). As decisões de produto que estavam abertas em §11 foram tomadas com os defaults abaixo, todos reversíveis por configuração ou por ação explícita do operador.

### 14.1 Decisões tomadas (e por quê)

| Questão de §11 | Decisão | Motivo |
|---|---|---|
| Desconto máximo / alçada | Reusa o gate M11: acima de `FINANCIAL_ADJUSTMENT_APPROVAL_THRESHOLD_BRL` (R$ 5.000) exige `finance:approve_adjustment` | Já existia, é a mesma família de risco e falha fechado; criar um segundo limiar só para acordo duplicaria a política |
| Judicial improcedente/arquivado | Caso volta para `ACTIVE` (cobrança e régua retomam) | Devolver a dívida ao radar é o padrão conservador; escrever como perda exige decisão explícita e não foi automatizado |
| Encargos durante o judicial | Continuam correndo | Congelar depende de tese jurídica caso a caso; o comportamento atual é o que já valia |
| Quebra de acordo | Parcelas em aberto saem e a dívida volta em UMA cobrança (`original − desconto − pago`); `restore_discount` é **opt-in** | Restabelecer o valor cheio é prática comum, mas criar dívida é decisão do operador, não efeito de um clique |
| Repasse/comissão | **Não** passam a reter por inadimplência | Tem efeito externo (dinheiro de proprietário e corretor). Fica registrado como pendência de produto em §11, não como default silencioso |
| Seguradora real | Não integrada: a indenização é registrada pelo operador (valor + referência) | Integração externa é decisão de fornecedor; o fluxo financeiro (baixa, crédito, caução) está fechado e testado sem ela |
| Inadimplência por plano | Continua disponível em todos os planos | Não houve pedido de gate por plano |

### 14.2 O que entrou

| Item | Entrega |
|---|---|
| 2.2 Acordo (G2) | Tabela `financial.collection_agreements` (RLS + índice único de um acordo vigente por caso), domínio com ACTIVE → FULFILLED/BROKEN/CANCELLED, parcelas materializadas como cobranças reais, cancelamento das originais, alçada de desconto, quebra com restabelecimento da dívida, cumprimento automático quando as parcelas fecham |
| 2.3 Garantia (G1, G25) | Baixa por indenização (mais antiga primeiro), crédito do excedente persistido no caso, resolução automática quando zera, dedução de caução registrada para o acerto da rescisão, recusa/cancelamento devolvendo o caso à cobrança |
| 2.4 Judicial (G3, G12) | Retomadas na máquina de estados (JUDICIAL → ACTIVE/NEGOTIATED, GUARANTEE_ACTIVATED → ACTIVE, NEGOTIATED → ACTIVE), desfecho com efeito por status, custas lançadas como despesa do contrato |
| 2.5 Eventos | `collection.agreement_created|broken|cancelled|fulfilled`, `collection.guarantee_settled` e `collection.judicial_closed` em `pkg/events/contracts`, publicados com `PublishReliable` (outbox) e consumidos pelo `toca-deal` (trilha do contrato) |
| 2.6 Estorno (G30) | `POST /charges/:id/reverse` exposto (o serviço existia sem rota), com a cobrança saindo do caso e evento auditado. Repasse/comissão **não** são estornados automaticamente — pendência de produto (§11) |
| 2.7 Portal | Cobrança vencida mostra valor original, multa, juros, desconto e total, com os dias de atraso; a rota interna do financeiro passa a devolver `days_overdue` (era só método do domínio e o portal recalculava por conta própria) |

**Fora do escopo (registrado como pendência):** `payment_url`/PIX real no portal (nenhum backend escreve o campo — depende de provedor e decisão), retenção de repasse/comissão por inadimplência, adapter de seguradora, permissões dedicadas `collections:*` (Fase 3) e política de inadimplência por tenant (Fase 3).

### 14.3 Bugs encontrados durante a implementação e a validação

Cada um com teste que falha no código anterior:

1. **`ACCEPTED` era estado terminal da garantia** — "seguradora aceitou → seguradora pagou" respondia `acionamento terminal ACCEPTED não pode transicionar para PAID`. O aceite é meio do caminho; o teste que fixava o comportamento antigo foi atualizado.
2. **Acordo órfão em transição inválida** — o `POST /agreement` gravava acordo e parcelas antes de validar a transição do caso: um 409 deixava acordo vigente e cobranças novas num caso não negociado. Agora valida antes e, se a atualização falhar depois, compensa (cancela parcelas e encerra o acordo).
3. **Parcelas sobreviviam ao acordo encerrado** — quebra/cancelamento deixavam as parcelas abertas cobrando em paralelo (um acordo cancelado de 3× R$ 600 conviveu com um novo de R$ 1.800). Agora saem em aberto, as pagas viram histórico e a dívida volta em uma cobrança.
4. **Ordem do encerramento causava 409 e encerramento indevido** — cancelar parcela dispara a reconciliação do caso; com as parcelas ainda no caso, cancelar todas resolvia o caso como `RESOLVED` no meio da quebra e a atualização seguinte batia no CAS. A dívida restabelecida passa a entrar no caso **antes** do cancelamento.
5. **Crédito do excedente não era persistido** — a baixa relê o caso no fim e a releitura descartava o crédito ainda não gravado: a resposta dizia "crédito de R$ 200" e o caso era salvo sem ele. O fake de repositório dos testes passou a devolver cópia (como o Postgres) e a asserção confere o que ficou gravado — o teste falha no código anterior.
6. **`PUT /collections/:id` inventava estados** — aceitava `GUARANTEE_ACTIVATED` sem acionamento e `JUDICIAL` sem processo (foi assim que o beta ficou com um caso em garantia sem garantia). Agora responde 409 apontando o endpoint correto.
7. **Parcelas do acordo nasciam sem vínculo econômico** — sem `owner_id`/`property_id`/tipo da cobrança original, o pagamento não geraria repasse ao proprietário: o dinheiro entraria e não seria distribuído.

### 14.4 Validação no beta (release `43a0758c`)

Fluxos executados pela API, como um operador faria, com os números medidos:

| Fluxo | Resultado |
|---|---|
| Acordo (G2) | Caso de R$ 5.644,14 → acordo de **R$ 5.000** (desconto R$ 644,14) + entrada de R$ 500 + 3 parcelas: **4 cobranças criadas**, 2 originais canceladas, caso em `NEGOTIATED` com dívida R$ 5.000 |
| Quebra do acordo | Acordo `BROKEN`, caso volta a `ACTIVE` com **uma** cobrança de "Dívida restabelecida" de R$ 5.000 e todas as parcelas canceladas |
| Baixa por garantia (G1) | Indenização de R$ 5.200 sobre dívida de R$ 5.000: **aplicado R$ 5.000**, **crédito de R$ 200 persistido** (`credit_balance`), caso `RESOLVED` |
| Caução (G25) | Indenização de R$ 1.300 sobre dívida de R$ 1.229,12: aplicado R$ 1.229,12, **crédito R$ 70,88**, cobrança "Dedução caução — caso 6269c7b3" de R$ 1.229,12 criada e **PAID** (o acerto da rescisão passa a descontar o que foi usado) |
| Judicial (G3, G12) | Processo CNJ `1234567-89.2026.8.26.0100` registrado → desfecho `SENTENCA_IMPROCEDENTE` com 2 custas (R$ 420,50 + R$ 900,00): caso volta a `ACTIVE` com a dívida, desfecho e data gravados, e as **duas despesas lançadas** em `financial.transactions` com categoria `custas_judiciais` |
| G5 (dívida recorrente) | Cada cobrança nova após caso resolvido abriu um **caso novo** — a dívida recorrente deixou de ficar invisível |

Os dados de validação ficam no beta de propósito (tenant da conta de demonstração), incluindo o caso `97b0f5ed` (judicial, hoje `ACTIVE` com desfecho registrado) e `6269c7b3` (resolvido por caução), para inspeção em `/inadimplencia`.

---

## 15. Correção em produção: vencimento por dia civil

Reportado pelo dono do produto no uso real, depois do deploy da Fase 2: *"uma conta que vence hoje já aparece como vencida no financeiro; melhor seria considerar vencida apenas no dia posterior, e exibir 'vence hoje' / 'venceu ontem'"* — e, na sequência, *"já que está vencida, deveria aparecer ao processar a inadimplência; processar não mostra nada"*.

### 15.1 A causa

A cobrança era considerada vencida por **comparação de instantes** (`due_date < NOW()`), mas a data de vencimento é gravada como meia-noite **UTC** (`2026-10-10T00:00:00Z` = "vence em 10/10", que é o que a tela exibe) e o contêiner roda em UTC. Resultado: a cobrança do próprio dia entrava em VENCIDOS — e, no horário de Brasília, isso acontecia desde as **21h da véspera**. O mesmo defeito existia em quatro lugares (`ListOverdue`, `ListPendingPastDue`, aging, estatísticas), no KPI do painel financeiro e, no portal do cliente, numa conta própria (`differenceInCalendarDays` sobre a data em UTC).

### 15.2 A correção

A regra passou a ser de **calendário**, no fuso do tenant (`timeutil.TimezoneNameForTenant`, que já existia no projeto): a cobrança vence no dia e só conta atraso quando o dia do vencimento (em UTC, como foi gravado) é anterior ao dia de hoje no fuso do tenant. Efeitos:

- `domain/charge`: `OverdueDays(now, loc)` / `IsOverdue()` em dias civis (dia do vencimento = 0, dia seguinte = 1);
- repositórios: predicado único (`chargeDueOverdueSQL`) aplicado à descoberta do motor, ao aging e às estatísticas, com dias de atraso por diferença de datas;
- painel financeiro: o KPI **VENCIDOS** deixou de contar `status = 'OVERDUE'` sozinho — o predicado de data é a única fonte, porque o status é estado derivado e pode estar defasado;
- `GET /charges` e `GET /charges/overdue` devolvem `days_overdue` calculado no backend, para as telas não reimplementarem a conta (era assim que o rótulo divergia da regra);
- **reversão automática**: o motor desfaz a marcação quando a regra atual diz que a cobrança ainda não venceu (`RevertOverdue` → PENDING com multa e juros zerados, auditado como `charge.overdue_reverted`). Sem isso a correção não alcançaria o que já estava gravado;
- frontend: rótulo único ("Vence hoje" / "Venceu ontem" / "Venceu há N dias" / "Vence em N dias") no financeiro e no portal, e a aba **Inadimplentes** ganhou o bloco "Cobranças vencidas sem caso aberto (N)" — que é justamente o que faltava para o operador ver o efeito do processamento antes de o caso ser aberto (limiar de 5 dias).

### 15.3 Validação

No beta, com duas cobranças criadas para o efeito: a que vence **hoje** ficou `PENDING` com multa 0 e total original; a que venceu **ontem** ficou `OVERDUE` com multa de 2% e 1 dia de juros. A reversão foi exercitada marcando à mão uma cobrança do dia como `OVERDUE` com encargos: o motor devolveu para `PENDING` com multa e juros zerados (`charges_reverted: 1`).

Em **produção**, o resultado medido depois do deploy:

| Antes | Depois |
|---|---|
| Cobrança `8b9c53c2` (vence 10/10) `OVERDUE`, multa R$ 56,94 + juros R$ 0,85, total R$ 2.904,56 | `PENDING`, multa 0, juros 0, total **R$ 2.846,77** |
| 31 cobranças, 1 "vencida" no painel | 31 cobranças, **0 vencidas**, multa total 0 |

A reversão em produção foi **automática** (`audit.events: charge.overdue_reverted` às 21:39:23), sem nenhum clique. O log do motor dizia "0 overdue, 0 fees, 0 collections created" nessa execução — porque não contava reversões —, o que quase levou a um diagnóstico errado de que o tick não enxergava as cobranças; o contador entrou no log e o comando `cmd/diag-delinquency-read` (que reproduz a leitura do motor fora do serviço, com usuário, claims, fuso e contagem por recorte) ficou versionado para separar "não leu" de "leu e corrigiu".

---

### 15.4 Onde a regra antiga ainda estava escrita (corrigido depois)

A correção de §15.2 tirou a comparação de instantes do backend e das telas de
inadimplência, mas **três telas mantinham a própria conta**. O dono do produto pegou
a mais visível: na página de contrato, a lista "Próximas cobranças" mostrava a
cobrança de outubro como *"Em Atraso · Vencimento 09/10/2026"* enquanto a tabela do
plano financeiro — a mesma cobrança, na mesma página — mostrava *"Pendente ·
10/10/2026"*.

| Tela | O que fazia | Correção |
|---|---|---|
| `ContractRentalTab` ("Próximas cobranças") | `new Date(due_date).toLocaleDateString("pt-BR")` (fuso do navegador → 09/10) e `new Date(due_date) < new Date()` ("Em Atraso" no próprio dia) | data por `formatISODateBR` (dia do calendário) e rótulo por `chargeDueLabel`, na função pura `upcomingChargeRows` (testável) |
| `RentalDetails` (cobranças da locação) | mesma formatação no fuso local | `formatISODateBR` |
| `ClientContextDrawer` (financeiro do cliente) | data no fuso local + status cru ao lado | `formatISODateBR` + rótulo da régua única |

Lição registrada: a regra do dia civil precisa de **um** formatador
(`formatISODateBR`) e **um** rótulo (`chargeDueLabel`). Enquanto cada tela formata a
data por conta própria, o defeito volta por outro caminho — os testes novos
(`upcomingChargeRows.test.ts`, 5 casos, rodando também com `TZ=America/Sao_Paulo`)
falham no código anterior com as duas mensagens do defeito real: `expected
'09/10/2026' to be '10/10/2026'` e `expected 'Em Atraso' to be 'Vence hoje'`.

## 16. Pendências da Fase 2 — resolvidas

Fechamento dos itens que ficaram em aberto na entrega de §14, com o que foi validado em produção e o que continua pendente por decisão de produto.

| Pendência | O que foi feito | Validação |
|---|---|---|
| **Nome do inquilino na faixa** (mostrava UUID) | `GET /charges` e `GET /charges/overdue` devolvem `debtor_name`, resolvido no servidor pelo CRM — no máximo 20 devedores por requisição, concorrência de 4 e falha silenciosa (CRM fora do ar não derruba o financeiro; a tela cai no id) | Produção: a cobrança da Lana del Rey passou a exibir **"Lana del Rey"** em vez do UUID; beta idem |
| **Limiar de 5 dias espelhado no frontend** | O limiar virou política do tenant (`delinquency_auto_case_after_days` em `PUT /financial-settings`; 0 = padrão da plataforma) e o motor resolve por tenant com cache de 60s. O `GET /delinquency/dashboard` traz o bloco `config` com o valor efetivo, o intervalo, as taxas e a **origem** (`tenant`/`global`); a constante espelhada saiu da tela | Beta: `PUT` com 3 → dashboard responde `3 / tenant`; volta para 0 → `5 / global`. Produção: `5 / global` |
| **Botão "abrir caso" na tela** | Botão por linha com confirmação explícita, enviando `{contract_id, debtor_id, debtor_name, total_debt, days_overdue, charge_ids}` — `total_debt` é o saldo (o backend valida contra a soma) e o botão só aparece com `charges:write`, contrato, devedor e **atraso ≥ 1 dia** | Beta: `POST /collections` para cobrança já em caso aberto responde **409** com o id do caso; o payload válido cria o caso |
| **Link de pagamento (PIX/boleto) no portal** | O link passou a ser **persistido** na cobrança (URL, id externo, provedor, validade) com auditoria, e um link ainda válido é **reusado** em vez de reemitido. O portal já renderizava os botões quando `payment_url` existe — o que faltava era alguém gravar o campo | Beta (com `PAYMENT_PROVIDER=sandbox`): emissão 200 com link, provedor e id externo gravados; segunda chamada reusa o mesmo id. **Produção**: 409 e nenhum link — sandbox não é cobrável e não pode aparecer para inquilino real |
| **Limiar/config do motor por tenant** | Ver acima — deixou de ser constante de código | Beta + produção |
| **Permissões dedicadas `collections:*`** | Seis permissões novas no catálogo (`collections:read|write|negotiate|guarantee|judicial`, `delinquency:run`) e as **17 rotas** do domínio passam a aceitar a nova **ou** a antiga (`RequireAnyPermission`) — implantação aditiva: ninguém perde acesso no deploy e a imobiliária pode revogar `charges:write` de um perfil mantendo a leitura da carteira. Gate de alçada do desconto segue no M11 | `check-permission-catalog` (72 permissões), `check-permission-enforcement` (todas com consumidor) e `check-route-guards` verdes; matriz de papéis atualizada (tinha zero linhas do domínio) |
| **Retenção de repasse/comissão por inadimplência** | **Não implementada** — e o campo de política ficou com comentário explícito de que não há gate. Ver §16.1 | — |

### 16.1 O que falta, e por quê

**Retenção de repasse/comissão por inadimplência.** O repasse nasce do *pagamento* da cobrança (sem pagamento não há repasse), então "reter por inadimplência" significa decidir o que fazer quando o contrato tem caso aberto mas outra cobrança foi paga. A implementação exige três decisões que não são técnicas: (a) o que acontece com o valor retido quando o caso é resolvido — libera automático ou exige aprovação; (b) se a retenção alcança só o repasse ao proprietário ou também a comissão do corretor (que já tem gate de funding próprio); (c) se a retenção é por contrato ou por valor da dívida (reter R$ 3.000 de repasse porque há R$ 200 em atraso é desproporcional). O ponto de intervenção está mapeado (`POST /transfers/:id/approve|process` e `TransferChargeHook.EnsureMonthlyForChargePaid`), e a política já é configurável e auditável (`hold_transfers_on_delinquency`, desligada por padrão) — falta o gate, que mexe em dinheiro de terceiro e por isso não foi entregue sem essas respostas.

**Gateway de pagamento real.** O contrato (`PaymentProvider`), o adaptador de sandbox e a persistência do link estão prontos e testados; o que falta é escolher o provedor e implementar o adaptador real (e o webhook de confirmação, que dá baixa automática). Enquanto isso, a rota responde 409 e o portal esconde os botões — sem link falso.

---

## 17. Retenção de repasse por inadimplência — decisões e implementação

Fecha o último item de produto em aberto (§16.1). As três decisões foram tomadas com o dono do produto e estão implementadas com teste.

### 17.1 As decisões

**(a) Caso resolvido → liberação automática do bloqueio; o pagamento continua exigindo aprovação.**
A retenção é um **bloqueio**, não uma ordem de pagamento. Quando o caso deixa de estar aberto (quitação das cobranças pelo motor ou decisão do operador), a retenção dos repasses do contrato é liberada: o repasse volta ao fluxo normal e o pagamento segue dependendo de `finance:approve_transfer`. Motivo: impede que o dinheiro do proprietário fique preso por esquecimento, sem colocar dinheiro em movimento sem decisão humana. Existe também liberação manual (`POST /transfers/:id/release-delinquency-hold`, com motivo e auditoria) para quem decide assumir o risco.

**(b) Comissão do corretor → não entra.**
A comissão já tem gate de funding sobre caixa recebido, e a remuneração do corretor é pelo trabalho feito: bloquear por dívida do inquilino em outra cobrança pune a parte errada. A retenção alcança apenas o repasse ao proprietário.

**(c) Materialidade, não o repasse inteiro por qualquer dívida.**
A retenção só acontece quando a dívida em aberto é **material** em relação ao repasse: `dívida ≥ delinquency_hold_min_share_pct% × repasse`. O padrão é **100%** — só retém quando a dívida cobre o repasse inteiro. Reter R$ 3.000 por R$ 200 simplesmente não acontece; quem quiser ser mais conservador configura 30%, por exemplo, ciente de que aí um repasse grande pode ficar retido por dívida menor.

### 17.2 O que foi implementado

- Campos próprios no repasse (`delinquency_held_cents`, `delinquency_hold_reason`, `delinquency_case_id`, `delinquency_held_at`), **separados** de `ReservedCents` — que é a reserva para liquidação direta/abatimento e não pode passar a significar inadimplência.
- Aprovação e pagamento bloqueados enquanto a retenção estiver ativa, com **409** cuja mensagem diz o valor da dívida e o caso que a sustenta.
- Política por tenant (`hold_transfers_on_delinquency`, `delinquency_hold_min_share_pct`) e dívida aberta do contrato consultada no serviço de cobrança. **Falha de leitura não retém**: proteção não pode travar dinheiro de terceiro por erro de infraestrutura.
- Liberação automática no encerramento do caso, nos dois caminhos (motor, quando todas as cobranças fecham; e `PUT /collections/:id` para `RESOLVED`).

### 17.3 Testes

Dívida pequena não retém (R$ 200 × R$ 3.000); dívida que cobre retém com motivo, caso e data registrados; materialidade configurada a 30% retém dívida de 33%; política desligada não trava nada; repasse retido não aprova e volta a aprovar depois de liberado; e caso resolvido libera **apenas** os repasses daquele contrato — sem pagar nada (o status não muda).

### 17.4 Validação em beta (com um defeito encontrado e corrigido)

Com a política ligada no beta (`hold_transfers_on_delinquency=true`, materialidade padrão), cobrança de R$ 1.000 paga em contrato com dívida de R$ 2.880,16:

| Passo | Resultado medido |
|---|---|
| Repasse criado pelo pagamento | R$ 900,00 líquido, **R$ 900,00 retidos**, motivo "retenção por inadimplência: dívida de R$ 2880.16 em aberto no contrato" |
| Aprovar o repasse retido | **409** — "repasse retido por inadimplência do contrato: dívida de R$ 2880.16..." |
| Liberar (motivo obrigatório) | **200** — `delinquency_held_cents=0` |
| Aprovar depois de liberar | **200** — status `APPROVED` |
| Auditoria | `transfer.held_delinquency` e `transfer.delinquency_hold_released` registrados |

**O defeito que a validação pegou:** o gancho de liberação automática estava só no `UpdateStatus`, e o `PUT /collections/:id` (o caminho que a tela usa para encerrar o caso) passa pelo `UpdateDetails`. Medido: caso resolvido e a retenção continuava ativa (R$ 1.106,21 retidos) — o dinheiro do proprietário ficaria preso até alguém liberar à mão. Corrigido, com teste que cobre os dois sentidos (encerrar libera; `NEGOTIATED` não libera) e verificação de que o teste falha sem a correção. Republicado e revalidado: caso resolvido → `delinquency_held_cents=0` e motivo limpo.

Em produção a política está **desligada** (padrão): nenhum repasse é retido até a imobiliária ligar a configuração.
