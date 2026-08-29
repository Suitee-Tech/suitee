---
type: "query"
date: "2026-08-29T02:20:17.076761+00:00"
question: "GET localhost uploads ticket attachment returned 404"
contributor: "graphify"
outcome: "useful"
source_nodes: ["vite", "gateway (API Gateway)", "Storage", "Attachment", "Ticket"]
---

# Q: GET localhost uploads ticket attachment returned 404

## Answer

The 404 was caused by legacy /uploads/toca-documents references being passed to the operator frontend. The backend now extracts the object key and signs private toca-documents attachments; local media keeps environment-aware URL fallbacks and Vite proxies /uploads to the local gateway.

## Outcome

- Signal: useful

## Source Nodes

- vite
- gateway (API Gateway)
- Storage
- Attachment
- Ticket