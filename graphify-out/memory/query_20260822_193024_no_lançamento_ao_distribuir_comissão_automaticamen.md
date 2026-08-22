---
type: "query"
date: "2026-08-22T19:30:24.164125+00:00"
question: "No lançamento ao distribuir comissão automaticamente o restante da imobiliária não pode ser selecionado como parte impedindo o lançamento com a distribuição entre os corretores e o restante para a imobiliária pois o total da comissão não pode ser inferior a 100%."
contributor: "graphify"
outcome: "useful"
source_nodes: ["BatchCreatePosting", "manualPostingFingerprint", "SetBrokerParticipations"]
---

# Q: No lançamento ao distribuir comissão automaticamente o restante da imobiliária não pode ser selecionado como parte impedindo o lançamento com a distribuição entre os corretores e o restante para a imobiliária pois o total da comissão não pode ser inferior a 100%.

## Answer

Expanded from original query via graph vocab: [commission, distribution, broker, agency, share, percentage, percent, remainder, participant, recipient, deal, total]. The manual transaction batch now carries explicit commission_retention percentage and currency amount. Receipt postings validate broker shares plus agency retention at 100 percent, validate aggregate cents and deterministic largest-remainder broker allocation, fingerprint explicit retention as v2 while preserving v1 without retention, and never create an agency Commission payable.

## Outcome

- Signal: useful

## Source Nodes

- BatchCreatePosting
- manualPostingFingerprint
- SetBrokerParticipations