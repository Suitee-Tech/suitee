---
type: "audit"
date: "2026-08-02T04:00:00.000000+00:00"
question: "Auditoria de race conditions, optimistic updates sem proteção WS, anti-padrões setState e duplicação de detecção de erro em toda a codebase"
contributor: "manual"
outcome: "actionable"
source_nodes: ["FinanceContext", "CalendarContext", "LeadsContext", "LeadRoulette", "AgentsContext", "isAbortedError", "useDataChangeRefresh", "FocusModeContext", "Messages"]
---

# Q: Auditoria de race conditions e padrões problemáticos em toda a codebase

## Contexto
Após resolver as inconsistências de estado nos toggles Retomar/Pausar da roleta (replication lag, React 18 batching, anti-padrão setState dentro de setState), foi feita uma varredura completa da codebase em busca de padrões similares.

## Achados — Ordenados por Risco

### RISCO ALTO — Optimistic updates sem proteção contra reconciliação WebSocket

#### 1. FinanceContext — 5 fetches WS sem mutation guard
**Arquivo:** `toka/src/shared/context/FinanceContext.tsx`

`useDataChangeRefresh(["finance", "transactions", "charges", "transfers", "collections"], reconcileFinance)` dispara 5 funções de fetch. Nenhuma delas aguarda mutations em voo ou verifica versão/cooldown.

**Mutations afetadas:**
- `updateTransaction` (linha 417) — optimistic update via `setTransactions`
- `deleteTransaction` (linha 491) — optimistic delete via `setTransactions`
- `addTransaction` (linha 372), `addCharge` (linha 517)

**Refs existentes não utilizadas para proteção WS:**
- `mutationSequenceRef` — controle de escopo de mutação, não usado no `reconcileFinance`
- `inflightRef` — dedup de fetches, não bloqueia WS durante mutations

**Correção necessária:** Adicionar `financeMutationRef` unificado para todas as mutations financeiras. `reconcileFinance` deve aguardar este ref. `updateTransaction`/`deleteTransaction`/`addTransaction`/`addCharge` devem setar o ref. Adicionar `financeVersionRef` e `financeCooldownUntilRef`.

#### 2. CalendarContext — Zero proteção
**Arquivo:** `toka/src/shared/context/CalendarContext.tsx`

Zero `useRef` no arquivo inteiro. `updateAppointment` (linha 244) faz optimistic update sem version/mutation/cooldown guard. `useDataChangeRefresh(["calendar"], fetchAppointments)` pode sobrescrever a qualquer momento.

**Correção necessária:** Adicionar `calendarMutationRef`, `calendarVersionRef`, `calendarCooldownUntilRef`. `fetchAppointments` deve aguardar mutations.

### RISCO MÉDIO — Proteção parcial ou anti-padrões

#### 3. LeadsContext — fetchLeads sem proteção
**Arquivo:** `toka/src/shared/context/LeadsContext.tsx`

`fetchRouletteConfig` está totalmente protegido (3 camadas). Mas `fetchLeads()` (linha 166) chamado pelo mesmo `reconcileLeadData` **não** aguarda mutations de lead (`addLead`, `updateLead`, `updateLeadStatus`).

**Correção necessária:** Adicionar `leadMutationRef` para mutations de lead. `fetchLeads` deve aguardá-lo.

#### 4. LeadRoulette — setBrokerSearch dentro do updater de setOpenStage
**Arquivo:** `toka/src/shared/pages/LeadRoulette.tsx` (linhas 1564-1567)

`setBrokerSearch("")` chamado **sincronamente** dentro do updater de `setOpenStage((prev) => { ... })`. Anti-padrão que causa re-render extra.

**Correção necessária:** Mover `setBrokerSearch("")` para fora do updater, após o `setOpenStage`.

#### 5. AgentsContext — refreshBrokers não aguarda syncBrokersWithMembers
**Arquivo:** `toka/src/shared/context/AgentsContext.tsx`

`refreshBrokers` tem dedup por escopo mas não bloqueia WS durante `syncBrokersWithMembers`.

**Correção necessária:** Adicionar `agentsMutationRef` e fazê-lo ser aguardado pelo `refreshBrokers`.

#### 6. Demais contextos sem proteção (risco menor, sem optimistic updates)
- `KeysContext` — `fetchKeys` (WS, sem guard)
- `InspectionsContext` — `fetchInspections` (WS, sem guard)
- `DocumentsContext` — `fetchDocuments` (WS, sem guard)
- `ContractsContext` — `refreshContracts` (WS, sem guard)
- `PropertiesContext` — `fetchProperties` (WS, sem guard, tem `propertyMutationGenerationRef` mas não usado no fetch)
- `MaintenanceContext` — `fetchTickets` (WS, sem guard, tem `ticketMutationGenerationRef` mas não usado no fetch)

### RISCO BAIXO — Anti-padrões e duplicação

#### 7. FocusModeContext — setFocusMode no .catch() dentro do updater
**Arquivo:** `toka/src/shared/context/FocusModeContext.tsx` (linhas 41-48)

`setFocusMode(prev)` chamado dentro de `.catch(() => { ... })` que está dentro do updater de `setFocusMode((prev) => { ... })`.

#### 8. Messages — setTypingUsers no setTimeout dentro do updater
**Arquivo:** `toka/src/shared/pages/Messages.tsx` (linhas 326-336)

`setTypingUsers` chamado via `setTimeout` dentro do updater de `setTypingUsers`. Risco baixo (deferred).

#### 9. Duplicação de detecção de erro
| Arquivo | Linhas | Padrão duplicado |
|---------|--------|-----------------|
| `AIChat.tsx` | 656, 791 | `e?.name !== "AbortError"` (incompleto) |
| `Login.tsx` | 93, 407, 452 | `err?.code === 'ERR_NETWORK'` (3x) |
| `Onboarding.tsx` | 117 | `err?.code === "ERR_NETWORK"` |
| `Settings.tsx` | 57 | `error?.code === "ERR_NETWORK"` |

## Plano de Correção (Ordem de Prioridade)

1. **FinanceContext** — `financeMutationRef` + `financeVersionRef` + `financeCooldownUntilRef`
2. **CalendarContext** — `calendarMutationRef` + `calendarVersionRef` + `calendarCooldownUntilRef`
3. **LeadRoulette.tsx** — Mover `setBrokerSearch` para fora
4. **LeadsContext** — `leadMutationRef` no `fetchLeads`
5. **AgentsContext** — `agentsMutationRef` no `refreshBrokers`
6. **Demais contextos** — Mutation guards preventivos
7. **FocusModeContext + Messages** — Refatorar anti-padrões

## Padrão de Referência (LeadsContext.fetchRouletteConfig)
O `fetchRouletteConfig` implementa 3 camadas de proteção que devem ser replicadas:

1. **Mutation wait:** `await rouletteMutationRef.current` — espera qualquer mutation em voo
2. **Version guard:** `rouletteVersionRef` — se versão mudou durante o fetch, descarta resultado
3. **Cooldown:** `rouletteCooldownUntilRef` — bloqueia aplicação por 2s após mutation (replication lag)

E nas mutations (`setActiveRouletteAgents`, `setIsRouletteEnabled`):
1. **Placeholder promise** antes de qualquer mudança de estado
2. **Version bump** antes do optimistic update
3. **Set do mutation ref** após criar a promise da API
4. **Cooldown set** após sucesso da API
5. **Rollback via server fetch** em caso de falha
