---
type: "query"
date: "2026-08-22T20:06:17.385278+00:00"
question: "Auditar estorno pós-pagamento de ManagedBill e clawback de comissão F3.2"
contributor: "graphify"
outcome: "useful"
source_nodes: ["ManagedBillService", "PayoutOrderService", "Commission", "JournalService"]
---

# Q: Auditar estorno pós-pagamento de ManagedBill e clawback de comissão F3.2

## Answer

Expanded from original query via vocab: [managed, bill, paid, payment, reversal, reverse, commission, clawback, recovery, journal, reconciliation, transaction]. ManagedBill had no paid/reconciled reversal; safe retry semantics require an append-only payment attempt, exact journal reversal, restoration of total plus reserved owner balance, and reopening to APPROVED. Commission clawback is not yet a safe isolated slice because paid payout settlement has no canonical commission-payable to cash journal, no recovery receivable account/entity, and payout-paid commission is owned by the terminal payout lifecycle.

## Outcome

- Signal: useful

## Source Nodes

- ManagedBillService
- PayoutOrderService
- Commission
- JournalService