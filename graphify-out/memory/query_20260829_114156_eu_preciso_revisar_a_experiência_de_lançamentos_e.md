---
type: "query"
date: "2026-08-29T11:41:56.497560+00:00"
question: "Eu preciso revisar a experiência de Lançamentos e financeiro para melhor UX, organização visual e consistencia da UX. Melhor hierarquia, densidade de informação e melhor proposta para as funcionalidades sem perder funcionalidade"
contributor: "graphify"
outcome: "useful"
source_nodes: ["Finance()", "LancamentosInbox.tsx", "FinanceDashboard", "LancamentosTable.tsx", "PayoutOrderTable"]
---

# Q: Eu preciso revisar a experiência de Lançamentos e financeiro para melhor UX, organização visual e consistencia da UX. Melhor hierarquia, densidade de informação e melhor proposta para as funcionalidades sem perder funcionalidade

## Answer

Expanded from original query via vocab: [finance, financeiro, lancamentos, transaction, charge, payment, payout, transfer, commission, journal, statement, reconciliation]. A auditoria da interface e do código encontrou duas experiências diferentes chamadas Lançamentos, duplicidade de payouts, dashboard pronto fora da navegação principal, KPIs com semântica insuficiente, excesso de controles antes da tabela, IDs e datas técnicas expostos e filtros sem escala. A proposta é usar FinanceDashboard como visão geral, manter LancamentosInbox como razão operacional única, agrupar recebimentos e obrigações por jornada, transformar divergências em fila acionável, padronizar PageHeader, SummaryBar, FilterToolbar, DataTable e DetailDrawer, preservar rotas legadas via redirects e manter todas as ações atuais.

## Outcome

- Signal: useful

## Source Nodes

- Finance()
- LancamentosInbox.tsx
- FinanceDashboard
- LancamentosTable.tsx
- PayoutOrderTable