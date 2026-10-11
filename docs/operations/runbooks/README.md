# Runbooks operacionais — Suitee Platform

Cada runbook abaixo é um script de incidente: sintoma → triagem → mitigação → escalation. Estruturados para um on-call que nunca viu o problema antes conseguir resolver em < 30min sem acordar engenheiro de plantão.

| Runbook | Sintoma típico | Severidade base |
|---|---|---|
| [deploy-rollback.md](deploy-rollback.md) | Smoke/readiness falhou ou regressão após release | P0 |
| [provider-degradation.md](provider-degradation.md) | Circuit breaker aberto, OCR não ready ou falha de PDF/provedor | P1 |
| [dlq-replay.md](dlq-replay.md) | `events_dlq_pending > 10` por > 5min | P1 |
| [outbox-stuck.md](outbox-stuck.md) | `events_outbox_pending > 100` ou `events_outbox_failed_gauge > 0` | P0 |
| [signer-drift-recovery.md](signer-drift-recovery.md) | Toast "todos signatários precisam assinar" mesmo com 2/2 assinados | P2 |
| [rabbitmq-down.md](rabbitmq-down.md) | Conexão recusada / channel closed errors | P0 |
| [db-deadlock.md](db-deadlock.md) | `pg_locks` crescendo + latência p99 > 5s | P0 |
| [tenant-isolation-breach.md](tenant-isolation-breach.md) | Cliente vê dados de outro tenant | P0 |
| [secret-rotation.md](secret-rotation.md) | Suspeita de comprometimento INTERNAL_API_KEY / JWT signing key | P0 |
| [lgpd-deletion-request.md](lgpd-deletion-request.md) | Usuário pediu apagamento de dados pessoais | P3 (legal SLA: 15 dias) |
| [supabase-auth-hardening.md](supabase-auth-hardening.md) | Endurecimento: signup público (T-02) e senhas vazadas/HIBP (P1-15) | P2 |
| [postgrest-schema-cache.md](postgrest-schema-cache.md) | `schema "pg_pgrst_no_exposed_schemas" does not exist` dominando os erros do Postgres / `/rest/v1/` em 503 | P3 |

## Princípios

1. **Mitigação antes de root-cause.** O cliente está sofrendo agora; entender o porquê pode esperar 1h.
2. **Toda intervenção manual em produção exige audit log** — registrar no canal de incidente + criar postmortem mesmo para resolução em < 5min.
3. **Escalation pyramid**: on-call → tech lead do serviço → engenheiro de plantão sênior → CTO. Cada degrau após 15min sem progresso.
4. **Postmortem culture**: blameless, foco em sistemas e processos. Template em [../postmortem-template.md](../postmortem-template.md).
