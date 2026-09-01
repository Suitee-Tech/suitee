---
type: "query"
date: "2026-09-01T12:10:56.078402+00:00"
question: "Erro ao gerar o contrato: POST /api/v1/contracts retorna 500"
contributor: "graphify"
outcome: "useful"
source_nodes: ["ValidateSignatories", "CreateContract", "respondContractCreateError", "DealContractMutationsContext"]
---

# Q: Erro ao gerar o contrato: POST /api/v1/contracts retorna 500

## Answer

Expanded from original query via graph vocabulary: [contract, create, generation, template, document, docx, deal, party, address, postal, handler, service]. O negócio gerava automaticamente um signatário conjuge válido, mas o domínio de contratos rejeitava esse papel e o handler convertia a validação em HTTP 500. A correção alinhou os papéis aceitos entre negócio e contrato, classificou erros de validação como HTTP 400, propagou a falha real de criação no frontend e isolou falhas posteriores de projeção para evitar tentativa duplicada após contrato já criado.

## Outcome

- Signal: useful

## Source Nodes

- ValidateSignatories
- CreateContract
- respondContractCreateError
- DealContractMutationsContext