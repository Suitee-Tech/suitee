---
type: "query"
date: "2026-08-28T02:44:19.909225+00:00"
question: "O formulário de cadastrar um novo imóvel acaba limpando campos de valor quando carrego uma imagem de imóvel ou mudo se o imóvel está disponível para venda ou locações"
contributor: "graphify"
outcome: "useful"
source_nodes: ["PropertyModal()", "PropertyMediaSection()", "MoneyInputProps"]
---

# Q: O formulário de cadastrar um novo imóvel acaba limpando campos de valor quando carrego uma imagem de imóvel ou mudo se o imóvel está disponível para venda ou locações

## Answer

Expanded from original query via graph vocab: [property, modal, form, money, price, value, image, media, upload, available, sale, rent]. PropertyModal linked masked MoneyInput fields through register.onBlur plus watch/setValue; blur read formatted DOM text back as a string, and the next render hid it because only numbers were accepted. Upload and sale/rent toggles merely triggered blur and rerender. Replacing the three bindings with React Hook Form Controller preserves numeric values; component regression tests cover upload, availability toggles, and numeric submission.

## Outcome

- Signal: useful

## Source Nodes

- PropertyModal()
- PropertyMediaSection()
- MoneyInputProps