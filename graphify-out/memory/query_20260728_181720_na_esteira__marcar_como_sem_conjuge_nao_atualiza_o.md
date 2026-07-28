---
type: "query"
date: "2026-07-28T18:17:20.960801+00:00"
question: "Na esteira, marcar como sem conjuge nao atualiza o estado sem refresh; adicionar loading e impedir acoes duplicadas."
contributor: "graphify"
outcome: "useful"
source_nodes: ["PartiesPanel.tsx", "DealsProvider()"]
---

# Q: Na esteira, marcar como sem conjuge nao atualiza o estado sem refresh; adicionar loading e impedir acoes duplicadas.

## Answer

Expanded from original query via graph vocab: parties, party, spouse, deal, mutation, pending, provider, refresh, state, update. PartiesPanel awaited updateParty and then forced a redundant onRefresh, without optimistic state, pending feedback, duplicate-request protection, or rollback. The spouse declaration now updates locally immediately, reconciles from the mutation response, yields to the canonical query snapshot once it catches up, blocks duplicate actions during persistence, shows inline loading, and restores the previous state on failure. Focused component tests cover success without a second GET, rollback, and later canonical updates.

## Outcome

- Signal: useful

## Source Nodes

- PartiesPanel.tsx
- DealsProvider()