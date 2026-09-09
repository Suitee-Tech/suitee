# Plano: Fluxo Financeiro — Comissionamento e Repasse Automáticos + Plano de Contas (Venda e Locação), acionáveis por lançamento manual

> **Status:** revisão + plano concluídos; **Fases A, A.2, B, C e D implementadas** (backend + frontend + testes). Fase E (backlog) pendente.
> **Data:** setembro/2026.
> **Referências canônicas:** `docs/product/compendio_financeiro_imobiliarias.md` (v1.5), `docs/architecture/plans/compendio-financeiro-gap-analysis.md`, `docs/architecture/plans/financial-end-to-end-todo.md`.

## Implementação da Fase A (resumo)

Recebimento manual de **locação** agora gera comissão + repasse + journal, espelhando a venda, com taxa de administração adicional:

- **Domínio** — `AdminFeeCents` em `transaction.EconomicBreakdown` (`toca-financial/internal/domain/transaction/transaction.go`).
- **Backend** — `buildManualReceiptBreakdown`, `validateManualReceiptBreakdown`, `ensureManualReceiptBreakdown`, `isDistributedManualReceipt` e o caminho de baixa (`settleAndSync`) aceitam `flow == "rent"`; `TransactionService` resolve `AdminFeePct` via `WithManualReceiptSettings` (`toca-financial/internal/services/transaction_service.go`).
- **Settlement** — `ManualReceiptSettlementService` e `newManualReceiptJournalEntry` tratam locação (journal: `cash` D / `owner_payable` + `commission_payable` + `revenue` C, com `revenue` = taxa de administração + retenção); `TransferService.EnsureForManualRentReceipt` cria `OwnerTransfer` com `SettlementType="rent"` e `SourceTransactionID` (`toca-financial/internal/services/manual_receipt_settlement_service.go`, `transfer_service.go`).
- **Wiring** — `main.go` injeta `tenantSettingsService` no `TransactionService`.
- **Frontend** — `Finance.tsx` carrega `admin_fee_pct`, exibe o preview "Destinos do valor" para locação (taxa de administração + obrigação ao proprietário) e envia `deal_id` para recebimentos de locação (`toka/src/shared/pages/Finance.tsx`).
- **Testes** — `toca-financial/internal/services/manual_rent_receipt_test.go` (breakdown com/sem comissão, closure, journal e transferência idempotente).

**Limite deste recorte:** a comissão do recebimento manual de locação é criada como nova obrigação pagável (mesma semântica da venda). O *funding* do plano de intermediação congelado na assinatura (comissões com `FundingRequiredCents`) permanece no pipeline de cobrança (`EconomicAllocationService` + `RentalIntermediationService`), que já funciona. Unificar o recebimento manual com o funding da intermediação é o próximo refinamento (Fase A.2).

## Implementação da Fase A.2 (resumo)

O recebimento manual de locação agora **financia o plano de intermediação congelado** na assinatura (comissões + payouts com `FundingRequiredCents`), em vez de criar comissões novas:

- **Domínio** — `AllocateIntermediationFunding` (`rental_charge_config`), `Commission.RecordFunding` e `PayoutOrder.RecordFunding` aceitam `charge_id` vazio (recebimento manual tem `payment_id` como chave de idempotência; `charge_id` é proveniência).
- **Backend** — `BatchCreatePosting` rejeita distribuição manual de comissão/retention em recebimentos de locação (a corretagem é congelada na assinatura); `ManualReceiptSettlementService.fundRentIntermediation` chama `RentalIntermediationService.FundPayment` na baixa e reescreve o `EconomicBreakdown` com o valor financiado (`OwnerPayableCents` reduzido, `AgencyRetainedCents` = valor financiado).
- **Wiring** — `main.go` injeta `rentalIntermediationService` no `ManualReceiptSettlementService`.
- **Frontend** — `Finance.tsx` não distribui comissão em locação (o financiamento é automático); preview de locação mostra taxa de administração + obrigação ao proprietário com nota sobre a intermediação automática.
- **Testes** — `toca-financial/internal/services/manual_rent_intermediation_test.go` (financia plano congelado e reduz o repasse; contrato sem plano degrada para taxa de administração + proprietário).

**Modelo contábil resultante (locação, baixa do recebimento):** `cash` D / `owner_payable` C (proprietário) / `revenue` C (taxa de administração + intermediação financiada). A `commission_payable` do corretor já foi acruada na assinatura (`commission_expense` D / `commission_payable` C).

## Implementação da Fase B (resumo)

Uniformização do modelo contábil da comissão para **bruto** (DRE: receita de corretagem − comissões = margem), alinhando o recebimento manual de venda ao fluxo orientado a eventos:

- **Recebimento (venda)** — `newManualReceiptJournalEntry` agora credita `revenue` pela **comissão integral** (corretores + retenção) em vez de `commission_payable` (corretores) + `revenue` (retenção). (`toca-financial/internal/services/manual_receipt_settlement_service.go`)
- **Acrual da comissão** — `BatchCreatePosting` passa a lançar `commission_expense` D / `commission_payable` C por corretor **apenas para comissões lastreadas em recebimento** (espelha o `emitJournalForShares` da assinatura). Comissão avulsa (sem recebimento) continua em regime de caixa (`commission_expense` D / `cash` C no pagamento). (`toca-financial/internal/services/transaction_service.go`)
- **Testes** — atualizados `manual_sale_journal_test.go`, `manual_rent_receipt_test.go` e o journey Postgres (`revenue` −5.880.000 + `commission_expense` +3.528.000); novo `manual_commission_accrual_test.go` (acrua comissão lastreada; não acrua avulsa).

**Resultado (venda, baixa do recebimento):** `cash` D / `owner_payable` C (proprietário) / `revenue` C (comissão integral). Acrual: `commission_expense` D / `commission_payable` C (corretores). Pagamento: `commission_payable` D / `cash` C. DRE fica consistente entre venda e locação.

## Implementação da Fase C (resumo)

Plano de contas ganhou a **dimensão de modalidade** sem duplicar contas — o `journal.Leg` passou a carregar `Flow` (`sale` | `rent`):

- **Domínio** — `journal.Leg.Flow` (`toca-financial/internal/domain/journal/journal.go`) + interface `journal.FlowBalanceRepository`.
- **Escrita** — o recebimento manual (`newManualReceiptJournalEntry`) e a alocação de cobrança (`newAllocatedPaymentJournalEntry`) gravam `Flow` em todas as pernas (receita, proprietário, caixa…); helper `chargeFlow` mapeia `ChargeType` → `sale`/`rent` (`toca-financial/internal/services/charge_service.go`).
- **Leitura** — `journalPostgresRepository.AccountBalanceByFlow` agrega o saldo de uma conta por `leg.flow` (SQL via `LATERAL jsonb_array_elements`); `JournalService.AccountBalanceByFlow` expõe o desdobramento (`toca-financial/internal/repositories/journal_postgres.go`, `toca-financial/internal/services/journal_service.go`).
- **Testes** — `journal_flow_test.go` (mapeamento `chargeFlow`, `Flow` no recebimento manual venda/locação e na alocação de cobrança venda/locação).

**Resultado:** a receita pode ser desdobrada em **intermediação de compra/venda** versus **locação** (compêndio §29.1) sem introduzir `revenue_sale`/`revenue_rent` nem hierarquia `account_code` — a dimensão vive na perna. Consumir `AccountBalanceByFlow` num endpoint de relatório é um passo opcional seguinte.

## Implementação da Fase D (resumo)

Limpeza do fluxo canônico + vínculo ledger↔comissão da assinatura:

- **Frontend (P4)** — removida a categoria "Repasse ao proprietário" de `NovaTransacaoModal.tsx` (o repasse não é lançado à mão); removidos os componentes órfãos `NovoRepasseModal.tsx` (e teste) e o `NovoRepasseModal` de `RentalCreateModals.tsx`, com re-exportes atualizados em `app/components`.
- **Backend (P5)** — `emitLedgerForShares` agora usa **ID determinístico** para a transação `TypeComissao` e devolve o mapa broker→ledger; `persistCommissionEntities` grava `LedgerTransactionID` nas comissões da assinatura (venda e locação). Com isso a baixa (inclusive via payout) chama `settleFromCommission` e escreve o settlement `commission_payable` D / `cash` C, fechando a obrigação acruada na assinatura.
- **Uniformização do settlement** — o acrual passou a valer para **todas** as comissões manuais (inclusive avulsa) e `newManualCommissionSettlementJournalEntry` passou a **sempre** debitar `commission_payable`, eliminando o ramo cash-basis inconsistente. A comissão avulsa agora percorre acrual → settlement com o mesmo resultado de DRE.
- **Testes** — atualizados `financial_parity_test.go` (wiring + `LedgerTransactionID`) e `manual_commission_accrual_test.go`; `manual_sale_journal_test.go` ajustado ao novo settlement.

**Modelo contábil final (comissão, qualquer origem):** acrual `commission_expense` D / `commission_payable` C → pagamento `commission_payable` D / `cash` C (líquido) + `tax_withheld`/`other_payable` C.

---

## 1. Resumo do que o código já faz (atualizações recentes)

O commit `89cf6da3` *"remove manual repass creation & enforce canonical flow"* é **só de frontend** (24 arquivos `toka/src/`). Ele **não criou** o fluxo canônico — o backend já o tinha; o commit apenas **removeu a criação manual de repasse da UI** e adicionou o gate de elegibilidade. A regra canônica:

> **Repasse nunca é lançado à mão.** Ele "nasce" da baixa de uma cobrança (`source_charge_id`) **ou** do recebimento vinculado (`source_transaction_id`) e segue para **aprovação → processamento** na área de Repasses.

Referências frontend: `toka/src/shared/lib/finance/ownerTransferFlow.ts` (`hasOwnerTransferSettlementCoverage`, linhas 35–54) e `toka/src/shared/components/lancamentos/NovoLancamentoModal.tsx` (tipo `"repasse"` removido; aviso nas linhas 49–55).

---

## 2. Fluxo completo revisado (ponta a ponta)

### 2.1 Gatilho e pipeline

- `toca-deal` publica **`deal.contract.signed`** (não `contract.signed`) quando todos assinam — `toca-deal/internal/services/contract_service.go:779` (`buildContractSignedEvent` em `:1486`).
- `toca-financial` assina e roda `NewContractSignedEventHandler` (`event_handler.go:59`) → `ChainedContractHandler` em **uma transação SQL**, com ordem fixa e **fail-fast** (`chained_contract_handler.go:86-125`):

| Passo | O que faz (Venda) | O que faz (Locação) |
|---|---|---|
| 1. `ChargeIssuanceHandler` | materializa `SaleBillingPlan` + cobranças `TypeSale` (se houver draft salvo) | cria `rental_charge_config` + agregado `Rental` — **sem cobrança** (modelo manual/sem gateway) |
| 2. `OwnerTransferHandler` | **no-op** | **no-op** — repasse saiu da assinatura |
| 3. `CrossCompanyHandler` | split de parceria + royalty; reduz a base de comissão | idem |
| 4. `BrokerCommissionHandler` | ledger `TypeComissao` + journal + entidades `Commission` (sem gate) | idem, mas `Commission` com **funding-gate** |
| 5. `PayoutProvisioningStep` | `payout_order` por corretor/parceiro/royalty | idem (RENT com funding-gate) |

### 2.2 Comissionamento automático

- Plano resolvido em `commission_resolver.go:108` (`ResolveCommissionPlan`): gera `PlanHash` determinístico, divide `BrokerParticipations` (papéis captador/co_captador/visitador/atendente/fechamento), e trata `imobiliaria` como **retenção** (não vira payable) — `commission_resolver.go:148-152`.
- Lançamento contábil na assinatura: **débito `commission_expense` / crédito `commission_payable`** por corretor — `broker_commission_handler.go:364-389`.
- Diferença SALE × RENT: `persistCommissionEntities` (`broker_commission_handler.go:429-437`) usa `CreateWithRoleFromEvent` (venda, pagável de imediato) vs `CreateRentalWithRoleFromEvent` (locação, `FundingRequiredCents > 0`, só paga após caixa coletado). Gate em `commission.go:344-394` (`Approve`/`MarkPaid` rejeitam `ErrFundingIncomplete`).

### 2.3 Repasse automático (canônico, pós-pagamento)

Cadeia exata:

1. `ChargeService.MarkPaid` (baixa integral) → hook `TransferChargeHook.EnsureMonthlyForChargePaid` (`transfer_charge_hook.go:51`), aceita `Rent|Sale`.
2. `TransferService.EnsureMonthlyForChargePaid` (`transfer_service.go:446`) cria/reconcilia o `OwnerTransfer`, idempotente por `source_charge_id`, com `OwnerBalance` + `EconomicBreakdown` congelados.
3. `PENDING → APPROVED` (aprovar) → `APPROVED → PROCESSED` (processar com comprovante). No processamento, grava **débito `owner_payable` / crédito `cash`** e exige `net == OwnerBalance.AvailableCents()` — `transfer_service.go:1049-1086`.

### 2.4 Lançamentos manuais

- `POST /transactions/batch` com `Idempotency-Key`, payload `{items, commissions, commission_retention}` → `BatchCreatePosting` (`transaction_service.go:249`).
- Tipos na UI (`NovoLancamentoModal.tsx`): `charge | commission | entrada | saida` — **`repasse` foi removido**.
- Recebimento manual de **venda** (único hoje): journal `cash` D / `owner_payable`+`commission_payable`+`partner_payable`+`revenue` C (`manual_receipt_settlement_service.go:78-114`) + entidades `Commission` + `OwnerTransfer` via `EnsureForManualSaleReceipt` (`transfer_service.go:605`).

### 2.5 Plano de contas (journal)

Conjunto **fechado e achatado** em `toca-financial/internal/domain/journal/journal.go:30-48`: `cash`, `accounts_receivable`, `commission_payable`, `owner_payable`, `partner_payable`, `royalty_payable`, `tax_withheld`, `other_payable`, `withdrawal_payable`, `equity`, `revenue`, `commission_expense`, `expense`. Dupla entrada imutável, reversão espelhada, `ValidAccounts` fechado (`journal.go:51-65`).

---

## 3. Gaps identificados (priorizados)

### 🔴 P1 — Recebimento manual de **locação** não gera contabilidade nem repasse

O caminho de recebimento manual é **exclusivo de venda**:

- `buildManualReceiptBreakdown` retorna `nil` quando `flow != "sale"` (`transaction_service.go:458`).
- `ManualReceiptSettlementService.EnsureForSettledReceipt` sai cedo se `Flow != "sale"` (`manual_receipt_settlement_service.go:40-42`).
- Consequência: um lançamento manual de locação produz apenas uma `Transaction` `receita` **sem journal, sem comissão, sem repasse**. A locação só é contabilizada pelo pipeline de `charge` (alocações em `economic_allocation_service.go`).

> O `BatchCreateInput.Flow` já declara `"sale | rent"` (`transaction_service.go:182`), mas só `sale` é implementado. **Este é o principal trabalho de implementação.**

### 🔴 P2 — Inconsistência de modelo contábil da comissão (líquido × bruto)

- Comissão **automática** (assinatura): modelo **bruto** — `commission_expense` D / `commission_payable` C.
- Recebimento manual de **venda**: modelo **líquido** — credita `commission_payable` e `revenue` (retenção da imobiliária), **sem** debitar `commission_expense` (confirmado em `manual_sale_journal_test.go` e `manual_sale_financial_journey_postgres_integration_test.go:101-104`).

Os dois fluxos tratam a mesma comissão de forma contábil diferente — precisa de decisão explícita e uniformização.

### 🟡 P3 — Plano de contas sem separação venda × locação e sem hierarquia

O compêndio §29 recomenda `1.1 Compra e venda` / `1.2 Locação` e um `account_code` estável + "classe 6" de terceiros tipada. Hoje `AccountRevenue` é único — a separação existe só via `EconomicBreakdown.Flow`/`SettlementType`, não na conta. Registrado em `compendio-financeiro-gap-analysis.md:79`.

### 🟡 P4 — Resíduos de "repasse manual" na UI

- Categoria **"Repasse ao proprietário"** ainda existe em `NovaTransacaoModal.tsx:47` — cria uma `despesa` (não um `OwnerTransfer`) e vira "A apurar".
- Componentes órfãos `NovoRepasseModal.tsx` e o `NovoRepasseModal` de `RentalCreateModals.tsx` (código morto).

### 🟡 P5 — Comissões da assinatura não têm `LedgerTransactionID`

`CreateWithRoleFromEvent` grava com `LedgerTransactionID = ""` (`broker_commission_handler.go:436`), então a baixa de caixa dessas comissões **não** passa pelo journal manual (`transaction_service.go:1630-1631`) — fica delegada ao `payout_order`, sem vínculo `OwnerTransfer ↔ payout_order`.

### ⚪ P6 — Backlog de maior prazo (já mapeado)

Versionamento de plano com vigência/prioridade, alçada por valor, período fechado, clawback, conciliação bancária/gateway (decisão `FIN-E2E-35`). Ver `compendio-financeiro-gap-analysis.md:121-172`.

---

## 4. Plano de implementação

### Fase A — Habilitar recebimento manual de **locação** (fecha P1)

1. **Backend — generalizar `buildManualReceiptBreakdown`** (`transaction_service.go:440`) para `flow == "rent"`, usando a mesma aritmética de destinos que a alocação de charge (`EconomicAllocationService`): `GrossCents`, `CommissionPayableCents`, `AgencyRetainedCents` (taxa de administração + intermediação), `OwnerPayableCents = gross − commissionPool − adminFee`. Reusar a composição de `derivePaidChargeTransferComposition`/`EconomicAllocationService` para **não** duplicar a regra.
2. **Backend — `ManualReceiptSettlementService`** (`manual_receipt_settlement_service.go:39`) deixar de filtrar só `sale`: para `rent`, gerar o journal (`cash` D / `owner_payable`+`commission_payable`+`revenue` C) e criar o `OwnerTransfer` com `SettlementType="rent"` + `SourceTransactionID`.
3. **Frontend — `Finance.tsx`** já manda `flow:'rent'` para recebimento de locação; falta apenas o preview "Obrigação ao proprietário"/destinos para locação e o rótulo `modalidade: "Locação"` (que já existe em `RepassesSection.tsx`).
4. **Testes**: `manual_rent_journal_test.go` + caso no `manual_*_financial_journey_postgres_integration_test.go`, cobrindo idempotência (`SourceTransactionID`) e balanço (soma zero).

### Fase B — Uniformizar o modelo contábil da comissão (P2)

5. Decidir **bruto vs líquido** e aplicar igualmente. Recomendação: manter **bruto** — no recebimento manual debitar `commission_expense` e creditar `commission_payable` pela parte do corretor, e creditar `revenue` apenas pela **retenção da imobiliária**. Atualizar `buildManualReceiptBreakdown`/`newManualSaleReceiptJournalEntry` e os testes de referência.

### Fase C — Plano de contas por modalidade (P3)

6. Ampliar `journal.Account` com contas de receita separadas (ex.: `revenue_sale`, `revenue_rent`) **ou** adicionar dimensão `account_code`/`Flow` ao `journal.Leg` (preferível, menos invasivo) para rastrear a modalidade preservando `revenue` único. Atualizar `ValidAccounts`, `journalAccountForAllocation` (`charge_service.go:1077`) e os relatórios (DRE §30).

### Fase D — Limpeza e vínculos (P4, P5)

7. Remover a categoria "Repasse ao proprietário" de `NovaTransacaoModal.tsx` e apagar os `NovoRepasseModal` órfãos.
8. Persistir `LedgerTransactionID` nas comissões da assinatura para que a baixa de caixa gere o settlement journal (`commission_payable` D / `cash` C) no caminho manual também.

### Fase E — Backlog (P6)

9. Seguir `compendio-financeiro-gap-analysis.md` Fases 2–5 (motor de regras versionado, alçada, clawback, período fechado, conciliação/PSP/NFS-e).

---

## Fase F — Comissionamento/repasse de venda criada pelo wizard no financeiro (bug pós-Fase D)

**Sintoma:** cobrança de venda paga pelo caminho manual (plano criado no wizard,
`POST /sale-billing-plans/contracts/:id`) mostrava **R$ 0,00** de alocação em
imobiliária/corretor/repasse, a página Repasses ficava vazia e nenhuma comissão
existia — mesmo com comissionamento configurado.

**Causa raiz:** o wizard não enviava `deal_id` (nem `owner_id`/`property_id`)
para o plano → a cobrança SALE não tinha identidade econômica → nenhuma
composição (line items) era aplicada; a baixa alocava zero e o funding de
comissões rejeitava/era pulado. Agravante: o snapshot congelado de comissões
(ledger + `Commission` + `payout_order` + journal) só nascia no
`deal.contract.signed`; para contrato ainda **DRAFT** (não assinado via
esteira), o wizard era o único gatilho e nada materializava.

**Correções (committed `16a9b655`):**

1. **Wizard envia o negócio** — `BillingPlanWizard` passa `deal_id` e
   `ContractDetails` repassa `contract.deal_id`; `SaleBillingPlanHandler`
   deriva `owner_id`/`property_id`/`buyer_party_id` do deal quando ausentes.
2. **Materialização do snapshot (caminho wizard)** —
   `SalePlanMaterializationService.EnsureMaterialized` roda a MESMA
   `ChainedContractHandler` do `deal.contract.signed` (reuso da
   `NewContractSignedChain`, mesma transação, mesmos IDs determinísticos)
   sintetizando o payload a partir do deal via `DealClient`. Cross-company
   (parceria/franquia) continua propriedade do pipeline assinado.
3. **Guarda de snapshot única** — `BrokerCommissionHandler` e o payout
   provisioning consultam a existência de obrigações com o mesmo
   `plan_hash` (Commission entities / signing payouts) antes de escrever:
   wizard e assinatura não duplicam nada do mesmo plano.
4. **Baixa auto-suficiente** — `ChargeService.ensureSaleCompositionBeforePayment`
   materializa o snapshot + congela a composição econômica na cobrança na
   baixa de charge SALE sem line items (planos legados e novas crias).
5. **Reparo de charge já paga** — `markPaidIdempotent` detecta charge paga
   com pagamento(s) sem alocação e re-deriva (novo
   `EconomicAllocationService.RebuildPaymentAllocations` tolera histórico)
   + funde o pool de comissões + grava journal alocado + dispara o repasse.
6. **Hash consistente** — `ResolvePlanForDeal` auto-resolve o percentual do
   tenant ANTES do plan hash (espelhando o adapter do `contract.signed`);
   ao materializar no wizard, o mesmo auto-fill é aplicado — garantindo que
   `RuleVersionID` da composição (charge) case com o `PlanHash` das
   obrigações congeladas (Commissions/payouts).
7. **Verificação** — novo integration test Postgres
   `TestSaleWizardPaidChargeRepairPostgres` reproduz o cenário real
   (charge paga sem alocação e sem deal_id; backfill; re-reconcile) e prova a
   composição (R$ 1.128.000 owner / R$ 43.200 corretores / R$ 28.800 retenção),
   alocações fechadas, 2 Commissions PENDING + payout orders, repasse PENDING
   e journal de recebimento alocado + acruais de comissão; segundo pagamento é
   rejeitado (idempotência).
