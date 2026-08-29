---
type: "query"
date: "2026-08-29T02:04:50.922210+00:00"
question: "GET http://localhost:3000/uploads/... returned 404 for ticket attachment"
contributor: "graphify"
outcome: "useful"
source_nodes: ["vite", "gateway (API Gateway)", "Storage"]
---

# Q: GET http://localhost:3000/uploads/... returned 404 for ticket attachment

## Answer

Expanded from original query via vocab: [uploads, proxy, gateway, vite, localhost, media, storage, response, failure]. The local Vite server lacked an /uploads proxy; the gateway exposes /uploads/* and toca-comm serves that path. Added Vite -> gateway forwarding while beta and production continue using their Nginx route.

## Outcome

- Signal: useful

## Source Nodes

- vite
- gateway (API Gateway)
- Storage