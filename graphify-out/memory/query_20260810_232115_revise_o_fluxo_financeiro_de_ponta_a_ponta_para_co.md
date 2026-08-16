---
type: "query"
date: "2026-08-10T23:21:15.019559+00:00"
question: "Revise o fluxo financeiro de ponta a ponta para consistencia total"
contributor: "graphify"
outcome: "useful"
source_nodes: ["RentalChargeConfigService", "ChargeService", "TransferService", "FinancialPreviewService", "PayoutOrchestrationService", "FinanceProvider()"]
---

# Q: Revise o fluxo financeiro de ponta a ponta para consistencia total

## Answer

Expanded from original query via graph vocab: [finance, financial, payment, billing, charge, commission, payout, transfer, rental, royalties, ledger, reconciliation]. Auditoria no codigo atual confirmou que o fluxo ainda nao pode ser certificado como consistente: a suite Go nao compila apos CreateBatch; pagamentos parciais nao sao idempotentes nem concorrentes; lote manual usa conflito SQL incompativel; cross-company pode persistir pernas parciais e liberar comissao integral; preview SALE diverge do draft; status PAID/Pago e pagamentos parciais distorcem relatorios; contratos frontend/backend divergem em payouts, transfers, rental config, datas e gateway. Nenhum arquivo de codigo foi alterado.

## Outcome

- Signal: useful

## Source Nodes

- RentalChargeConfigService
- ChargeService
- TransferService
- FinancialPreviewService
- PayoutOrchestrationService
- FinanceProvider()