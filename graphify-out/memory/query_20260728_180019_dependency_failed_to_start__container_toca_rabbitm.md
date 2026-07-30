---
type: "query"
date: "2026-07-28T18:00:19.768984+00:00"
question: "dependency failed to start: container toca-rabbitmq is unhealthy"
contributor: "graphify"
outcome: "corrected"
correction: "The durable fix requires both a generous RabbitMQ healthcheck grace period and a stable hostname so Mnesia reuses rabbit@rabbitmq across recreations."
source_nodes: ["compose()", "RabbitMQEventBus", "health.go"]
---

# Q: dependency failed to start: container toca-rabbitmq is unhealthy

## Answer

Expanded from original query via vocab: [rabbitmq, rabbit, healthcheck, health, docker, compose, dependency, broker, core, crm]. The broker did not crash: Compose declared it unhealthy during a 212.248-second cold boot because the healthcheck had no start_period. A second persistent cause was the ephemeral container hostname, which created a new RabbitMQ Mnesia node on each recreate. docker-compose.yml now sets hostname rabbitmq, healthcheck start_period 300s, timeout 10s, and explicit empty defaults for three optional variables. The volume was preserved, no pending queues or messages existed, the full no-build Compose command exited 0, all 26 current project containers are running with no unhealthy checks, rabbit@rabbitmq pings successfully, and frontend plus gateway return HTTP 200.

## Outcome

- Signal: corrected
- Correction: The durable fix requires both a generous RabbitMQ healthcheck grace period and a stable hostname so Mnesia reuses rabbit@rabbitmq across recreations.

## Source Nodes

- compose()
- RabbitMQEventBus
- health.go