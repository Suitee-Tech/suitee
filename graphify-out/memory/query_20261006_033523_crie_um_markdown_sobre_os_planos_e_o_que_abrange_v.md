---
type: "query"
date: "2026-10-06T03:35:23.881197+00:00"
question: "crie um markdown sobre os planos e o que abrange valores e regras de período gráttis"
contributor: "graphify"
outcome: "useful"
source_nodes: ["Plan", "starter", "pro", "enterprise", "Subscription()", "trialDaysOf()"]
---

# Q: crie um markdown sobre os planos e o que abrange valores e regras de período gráttis

## Answer

Expanded from graph vocabulary [plan, pro, starter, enterprise, subscription, trial, feature, limit, price, monthly, discount, amount]. The platform plan catalog is toca-financial/internal/services/plan_catalog.go; user-facing subscription and trial behavior is in toka/src/shared/pages/Subscription.tsx and the service. The authored reference summarizes Starter and Pro inclusions and limits, current monthly and annual prices with the 20 percent discount, Enterprise proposal status, and the one-time 15-day trial plus preservation of remaining trial or paid time.

## Outcome

- Signal: useful

## Source Nodes

- Plan
- starter
- pro
- enterprise
- Subscription()
- trialDaysOf()