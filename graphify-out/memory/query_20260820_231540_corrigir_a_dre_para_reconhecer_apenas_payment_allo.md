---
type: "query"
date: "2026-08-20T23:15:40.036610+00:00"
question: "Corrigir a DRE para reconhecer apenas Payment.Allocations allocation_type=revenue, preservar fluxo de caixa bruto e fallback legado"
contributor: "graphify"
outcome: "useful"
source_nodes: ["paymentRevenueCentsSQL()", "financial_report_postgres.go"]
---

# Q: Corrigir a DRE para reconhecer apenas Payment.Allocations allocation_type=revenue, preservar fluxo de caixa bruto e fallback legado

## Answer

Expanded from original query via graph vocab: [payment, revenue, cents, allocations, receipt, cash, flow]. RevenueByType now uses paymentRevenueCentsSQL and chargeRevenueLateralSQL: a non-empty allocations array contributes only allocation_type=revenue, while missing or empty allocations fall back to the gross payment. CashFlowByDay continues using chargeReceiptLateralSQL, so inflow remains gross. Reversals counterpost only the recognized revenue portion in DRE.

## Outcome

- Signal: useful

## Source Nodes

- paymentRevenueCentsSQL()
- financial_report_postgres.go