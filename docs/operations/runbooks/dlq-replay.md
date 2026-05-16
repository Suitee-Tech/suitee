# Runbook: replay de Dead-Letter Queue

> Métrica gatilho: `events_dlq_pending > 10` por > 5min
> Severidade: P1

## Sintoma

Eventos foram consumidos com erro e parados em `events.dlq_events`. Estado do downstream pode estar inconsistente (ex.: deal contratado mas rental não criado, notificação não enviada, comissão não calculada).

## Triagem (2 min)

```sql
-- Top eventos parados, por causa
SELECT event_name,
       COUNT(*) AS count,
       MIN(received_at) AS oldest
  FROM events.dlq_events
 WHERE replayed_at IS NULL
 GROUP BY event_name
 ORDER BY count DESC;

-- Detalhe das últimas 10 falhas
SELECT id, event_name, error_message, received_at
  FROM events.dlq_events
 WHERE replayed_at IS NULL
 ORDER BY received_at DESC
 LIMIT 10;
```

Causas comuns:
1. **Consumer crash transient** — replay simples resolve.
2. **Bug no handler** — replay sem fix-forward só re-coloca na DLQ.
3. **Estado pré-condição mudou** (entidade referenciada foi deletada) — replay pode falhar diferente; investigar caso a caso.

## Mitigação

### Replay individual (recomendado quando < 20 eventos)

```bash
# Cada serviço expõe seu próprio endpoint de replay no admin.
# Exige X-Internal-Key (rate limit aplicado após Onda 0.2 — 60 req/min/IP).
curl -X POST https://api.suitee.com.br/admin/events/dlq/replay/<message_id> \
     -H "X-Internal-Key: $INTERNAL_API_KEY"
```

Response esperada: `{"status":"replayed","message_id":"..."}`. Verificar `events.dlq_events.replayed_at` ficou NOT NULL.

### Replay em massa (> 20 eventos do mesmo tipo)

**ATENÇÃO**: replay massivo de eventos antigos pode disparar notificações de novo. Avaliar caso a caso — replay de `lead.assigned` antigo pode enviar WhatsApp para o broker sobre lead já trabalhado (mitigado por dedup em `comm.sent_externals` após Onda 1.1, mas só se o `event_id` for o mesmo).

```sql
-- Marca um lote para replay (apenas o flag — o consumer dedicado decide quando)
UPDATE events.dlq_events
   SET replay_requested_at = NOW()
 WHERE event_name = '<nome>'
   AND replayed_at IS NULL
   AND received_at >= NOW() - INTERVAL '24 hours';
```

E aciona o job de replay (TBD — atualmente o endpoint admin replaya 1-a-1).

## Verificação pós-mitigação

- `events_dlq_pending` no `/metrics` decrescente.
- Métricas downstream: rentals criados, notificações enviadas, etc. Comparar contra esperado.

## Quando NÃO replay

- Se o evento é mais antigo que 7 dias, considerar se ainda faz sentido. Lead atribuído há 10 dias provavelmente já foi tratado por outro caminho.
- Se o handler tem bug conhecido: replay vai falhar igual. Aguardar fix.
- Se `event_id` está duplicado em `events.processed_events`: o consumer global vai dedup; replay é seguro mas no-op.

## Escalation

- DLQ persistente sem causa óbvia → tech lead do serviço consumidor.
- DLQ crescendo > 100/h → P0, page imediato. Provavelmente um deploy quebrou o consumer.
