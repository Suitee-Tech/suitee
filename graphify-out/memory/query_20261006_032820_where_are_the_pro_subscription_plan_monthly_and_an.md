---
type: "query"
date: "2026-10-06T03:28:20.452276+00:00"
question: "Where are the Pro subscription plan monthly and annual prices defined, and how are they used in checkout and billing?"
contributor: "graphify"
outcome: "useful"
source_nodes: ["plan_catalog.go", "platform_subscription_service.go"]
---

# Q: Where are the Pro subscription plan monthly and annual prices defined, and how are they used in checkout and billing?

## Answer

Expanded from original query via graph vocabulary: [plan, pro, monthly, subscription, amount, billing, checkout, catalog, platform]. The canonical monthly Pro amount is defined in toca-financial/internal/services/plan_catalog.go by PlatformPlans. The current amount is 98700 cents; annual price is calculated as monthly amount times 12 times 80 percent, resulting in 947520 cents. scripts/billing/prepare-abacate-beta.py provisions the matching provider catalog. Previous Pro amounts remain recognized for delayed provider events while new checkouts use the current catalog.

## Outcome

- Signal: useful

## Source Nodes

- plan_catalog.go
- platform_subscription_service.go