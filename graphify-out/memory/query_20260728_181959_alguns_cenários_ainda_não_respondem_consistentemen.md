---
type: "query"
date: "2026-07-28T18:19:59.752562+00:00"
question: "Alguns cenários ainda não respondem consistentemente à atualização com o estado; na página de detalhes de imóvel ao atualizar o valor o estado não atualiza sem refresh. Considere loadings e skeletons."
contributor: "graphify"
outcome: "useful"
source_nodes: ["PropertiesContextValue", "Properties()", "Skeleton()"]
---

# Q: Alguns cenários ainda não respondem consistentemente à atualização com o estado; na página de detalhes de imóvel ao atualizar o valor o estado não atualiza sem refresh. Considere loadings e skeletons.

## Answer

Expanded from original query via vocab: [property, properties, details, modal, update, mutation, invalidate, refresh, context, loading, skeleton, value]. O fluxo usava PropertiesContextValue, mas PropertyDetails podia priorizar um fallback hidratado em cache sobre uma lista parcial mais recente, e updateProperty ignorava o DTO retornado pelo PUT. A correção reconcilia a resposta canônica no contexto, propertyQueryKey, propertyFallbackQueryKey e caches de listas; mescla escalares recentes sem perder coleções hidratadas; PropertyModal usa isSubmitting; PropertyDetails exibe skeletons assíncronos.

## Outcome

- Signal: useful

## Source Nodes

- PropertiesContextValue
- Properties()
- Skeleton()