---
type: "query"
date: "2026-08-29T10:59:10.449678+00:00"
question: "Imagem não carrega na plataforma de chamados. Arquivo indisponível em http://localhost:3000/chamados"
contributor: "graphify"
outcome: "useful"
source_nodes: ["TicketService", "Storage", "gateway (API Gateway)", "Chamados.tsx", "Attachment"]
---

# Q: Imagem não carrega na plataforma de chamados. Arquivo indisponível em http://localhost:3000/chamados

## Answer

Expanded from original query via vocab: [ticket, attachment, storage, signed, private, operator, comment, image, media, response, uploads, gateway]. A reprodução mostrou que toca-ops estava sem STORAGE_PROVIDER e caía no storage local. docker-compose.yml passou a definir STORAGE_PROVIDER=supabase para toca-ops; o container foi recriado e a imagem carregou por URL assinada do Supabase, 1024x1536, sem erros.

## Outcome

- Signal: useful

## Source Nodes

- TicketService
- Storage
- gateway (API Gateway)
- Chamados.tsx
- Attachment