---
type: "query"
date: "2026-07-28T18:17:00.754779+00:00"
question: "Alguns cenários ainda não respondem consistentemente à atualização do estado: toggles de aceite obrigatório da proposta e assinatura obrigatória"
contributor: "graphify"
outcome: "useful"
source_nodes: ["ProposalSettingsDrawer()", "DealsProvider()", "QueryDataSync()"]
---

# Q: Alguns cenários ainda não respondem consistentemente à atualização do estado: toggles de aceite obrigatório da proposta e assinatura obrigatória

## Answer

Expanded from original query via graph vocab: [proposal, settings, drawer, acceptance, signature, required, toggle, mutation, cache, query, deal, signer]. ProposalSettingsDrawer derived switches only from the deal prop while API and QueryDataSync invalidations could temporarily expose an older snapshot. Implemented per-item optimistic overrides for party.signature_required and signer.is_required, reconciled them with the authoritative mutation DealDTO, retained them until the cache confirms, rolled back on error, and added per-toggle loading, disabled and accessible switch feedback. Focused regression tests cover stale cache, success, rollback and cache confirmation.

## Outcome

- Signal: useful

## Source Nodes

- ProposalSettingsDrawer()
- DealsProvider()
- QueryDataSync()