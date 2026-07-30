---
type: "query"
date: "2026-07-28T17:56:29.719749+00:00"
question: "dependency failed to start: container toca-rabbitmq is unhealthy"
contributor: "graphify"
outcome: "useful"
source_nodes: ["compose()", "RabbitMQEventBus", "health.go"]
---

# Q: dependency failed to start: container toca-rabbitmq is unhealthy

## Answer

Expanded from original query via vocab: [rabbitmq, rabbit, healthcheck, health, docker, compose, dependency, broker, core, crm]. The broker had no fatal failure: its cold boot took 212.248 seconds, but the Compose healthcheck had no start_period and exhausted its retries first, causing toca-core and toca-crm dependency failures. docker-compose.yml now gives RabbitMQ a 300-second start_period and a 10-second health timeout; optional empty environment variables use explicit empty defaults. A no-build Compose rerun completed 25/25, all application services became healthy, and frontend plus gateway returned HTTP 200.

## Outcome

- Signal: useful

## Source Nodes

- compose()
- RabbitMQEventBus
- health.go