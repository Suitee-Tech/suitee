---
type: "implementation"
date: "2026-08-29T12:02:08.133587+00:00"
question: "Como reorganizar Financeiro e Lançamentos para melhorar hierarquia, densidade e consistência sem perder funcionalidade?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["Finance", "FinanceDashboard", "LancamentosInbox", "LancamentosKpis", "LancamentosFilters", "LancamentosTable", "useLancamentosList"]
---

# Q: Como reorganizar Financeiro e Lançamentos para melhorar hierarquia, densidade e consistência sem perder funcionalidade?

## Answer

Separar a inbox operacional em /financeiro/lancamentos da visão analítica em /financeiro; usar visão geral como entrada, agrupar pagamentos em subtabs, nomear geração por contrato explicitamente e compactar a inbox com KPIs acionáveis, filtros recolhíveis, classificação de fluxo de caixa e paginação.

## Outcome

- Signal: useful

## Source Nodes

- Finance
- FinanceDashboard
- LancamentosInbox
- LancamentosKpis
- LancamentosFilters
- LancamentosTable
- useLancamentosList