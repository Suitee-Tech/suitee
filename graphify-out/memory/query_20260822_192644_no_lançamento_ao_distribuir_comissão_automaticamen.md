---
type: "query"
date: "2026-08-22T19:26:44.147016+00:00"
question: "No lançamento ao distribuir comissão automaticamente o restante da imobiliária não pode ser selecionado como parte impedindo o lançamento com a distribuição entre os corretores e o restante para a imobiliária pois o total da comissão não pode ser inferior a 100%."
contributor: "graphify"
outcome: "useful"
source_nodes: ["Finance()", "commissionRules.ts"]
---

# Q: No lançamento ao distribuir comissão automaticamente o restante da imobiliária não pode ser selecionado como parte impedindo o lançamento com a distribuição entre os corretores e o restante para a imobiliária pois o total da comissão não pode ser inferior a 100%.

## Answer

Expanded via graph vocabulary: [nova, comissao, commission, corretor, broker, imobili, agency, split, percent, remainder, remaining, rule]. The blocking flow was Finance(), not NovaComissaoModal: broker percentages may now total below 100, the exact agency remainder is persisted as commission_retention, retained/imobiliaria preview rows are never selectable or payable, and broker cents are allocated only from their partial pool.

## Outcome

- Signal: useful

## Source Nodes

- Finance()
- commissionRules.ts