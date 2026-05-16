# Runbook: deadlock / locks em Postgres

> Sintoma: latência p99 > 5s em endpoints de mutation, timeouts 504, logs de "deadlock detected" ou "could not obtain lock".
> Severidade: P0 quando taxa de 5xx > 0.5%.

## Background

Após Onda 0.1 (outbox transacional), business writes ficam em transações maiores que antes — incluem repo update + outbox insert. Combinado com RLS via `SET LOCAL`, isso aumenta tempo de lock e a chance de deadlock. Mitigações já em produção (commit `7f6b71f` no histórico): timeouts agressivos, retries com backoff exponencial, batch sync de signers em uma única transação.

## Triagem (3 min)

```sql
-- Conexões esperando lock por mais de 5s
SELECT pid,
       state,
       wait_event_type,
       wait_event,
       query_start,
       NOW() - query_start AS waiting,
       SUBSTRING(query, 1, 200) AS q
  FROM pg_stat_activity
 WHERE state != 'idle'
   AND wait_event IS NOT NULL
   AND NOW() - query_start > INTERVAL '5 seconds'
 ORDER BY query_start ASC;

-- Locks que estão segurando outros
SELECT blocked.pid AS blocked_pid,
       blocked.query AS blocked_query,
       blocking.pid AS blocking_pid,
       blocking.query AS blocking_query
  FROM pg_locks blocking_lock
  JOIN pg_locks blocked_lock
    ON blocking_lock.locktype = blocked_lock.locktype
   AND NOT blocking_lock.granted
  JOIN pg_stat_activity blocked ON blocked.pid = blocked_lock.pid
  JOIN pg_stat_activity blocking ON blocking.pid = blocking_lock.pid
 WHERE blocked_lock.granted = false
   AND blocking_lock.granted = true
 LIMIT 20;
```

Causas comuns:
1. **Migration rodando em prod sem `CONCURRENTLY`** — toda DDL pesada lockeou a tabela.
2. **Transação long-running** — bug em código que abre tx sem commit/rollback.
3. **Hot row** — tabela `events.outbox_events` ou `inapp_notifications` contendo muitas atualizações para a mesma linha.
4. **Cross-table deadlock** — Update em order conflitante (signer projection sync atualiza tanto contract quanto deal).

## Mitigação

### Cenário A: long-running tx travando tudo

```sql
-- Identificar
SELECT pid, NOW() - xact_start AS tx_age, query
  FROM pg_stat_activity
 WHERE xact_start IS NOT NULL
 ORDER BY xact_start ASC
 LIMIT 5;

-- Cancelar (não kill ainda — cancel deixa rollback limpo)
SELECT pg_cancel_backend(<pid>);

-- Se cancel não resolveu em 30s
SELECT pg_terminate_backend(<pid>);
```

### Cenário B: migration travada

Se foi você rodando migration:
```bash
# Abortar
docker exec toca-deal supabase migration repair --status reverted <migration_version>
```
Re-planejar a migration com `CONCURRENTLY` ou janela de manutenção.

### Cenário C: deadlock crônico em outbox

Causa típica: muitos serviços atualizando `events.outbox_events` ao mesmo tempo + drainer rodando. Sintoma: `events_outbox_pending` oscila mas média alta.

Mitigação: aumentar `MaxConns` no pool. Documentar em capacity-planning.

## Pós-mitigação

1. Confirmar p99 voltou ao normal em Grafana.
2. Rodar `VACUUM ANALYZE` nas tabelas afetadas se foram terminadas muitas conexões.
3. Verificar `audit.events` (Onda 4.1) para queries problemáticas se a causa não estiver óbvia.

## Postmortem

Sempre que durou > 5min com impacto ao usuário. Foco em: por que o lock contention escapou em load tests?
