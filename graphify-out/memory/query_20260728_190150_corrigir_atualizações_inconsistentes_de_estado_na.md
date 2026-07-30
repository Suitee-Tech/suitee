---
type: "fix"
date: "2026-07-28T19:01:50.805191+00:00"
question: "Corrigir atualizações inconsistentes de estado na esteira (sem cônjuge e parâmetros obrigatórios) e no detalhe de imóvel, com loadings e skeletons assíncronos"
contributor: "graphify"
outcome: "useful"
source_nodes: ["Party", "Proposal", "Property", "Skeleton()", "Esteira()", "MutationState", ".Update()"]
---

# Q: Corrigir atualizações inconsistentes de estado na esteira (sem cônjuge e parâmetros obrigatórios) e no detalhe de imóvel, com loadings e skeletons assíncronos

## Answer

Tokens expandidos: esteira, spouse, proposal, signature, required, property, update, loading, skeleton, state, mutation, refresh. Implementados overrides otimistas com rollback e proteção por deal, reconciliação canônica de imóveis em contexto e caches, hidratação segura, loading e skeletons. Validação: 476 testes, boundaries, typecheck focado, build e navegador.

## Outcome

- Signal: useful

## Source Nodes

- Party
- Proposal
- Property
- Skeleton()
- Esteira()
- MutationState
- .Update()