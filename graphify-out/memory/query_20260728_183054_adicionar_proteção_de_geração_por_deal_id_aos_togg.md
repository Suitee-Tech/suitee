---
type: "query"
date: "2026-07-28T18:30:54.862113+00:00"
question: "Adicionar proteção de geração por deal.id aos toggles do ProposalSettingsDrawer"
contributor: "graphify"
outcome: "useful"
source_nodes: ["ProposalSettingsDrawer()", "useRequestScopeGuard()"]
---

# Q: Adicionar proteção de geração por deal.id aos toggles do ProposalSettingsDrawer

## Answer

Expanded from original query via graph vocab: [request, scope, guard, deal, drawer, proposal, toggle, generation, promise, pending]. Reused useRequestScopeGuard(deal.id), capturing isCurrent before each party/signer mutation. Late success, error, override, saving-state and toast writes are discarded after the drawer changes to another deal; the deal-id reset effect initializes the new scope cleanly. A regression test starts both toggles on the old deal, switches to a new deal, then resolves one request and rejects the other, confirming no stale state, toast or error notification leaks.

## Outcome

- Signal: useful

## Source Nodes

- ProposalSettingsDrawer()
- useRequestScopeGuard()