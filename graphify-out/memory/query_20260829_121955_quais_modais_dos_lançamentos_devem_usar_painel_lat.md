---
type: "implementation"
date: "2026-08-29T12:19:55.332793+00:00"
question: "Quais modais dos lançamentos devem usar painel lateral e quais devem permanecer como confirmação?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["NovoLancamentoModal", "NovaCobrancaModal", "NovaComissaoModal", "NovoRepasseModal", "NovaTransacaoModal", "TransactionEditModal", "ConfirmDialog"]
---

# Q: Quais modais dos lançamentos devem usar painel lateral e quais devem permanecer como confirmação?

## Answer

Formulários de criação e edição usam Sheet lateral; confirmações de pagamento, cancelamento, estorno e outras ações irreversíveis permanecem em diálogo de confirmação.

## Outcome

- Signal: useful

## Source Nodes

- NovoLancamentoModal
- NovaCobrancaModal
- NovaComissaoModal
- NovoRepasseModal
- NovaTransacaoModal
- TransactionEditModal
- ConfirmDialog