# Runbook: outbox emperrado

> Métrica gatilho: `events_outbox_pending > 100` por > 5min OR `events_outbox_failed_gauge > 0`
> Severidade: P0 quando FAILED > 0 (eventos perdidos para sempre); P1 quando apenas PENDING grande.

## Sintoma

- Grafana mostra `events_outbox_pending` subindo sem voltar.
- `events_outbox_failed_gauge > 0` indica eventos que esgotaram `MaxOutboxAttempts=10` — o drainer parou de tentar e marcou FAILED.
- Notificações ao usuário (in-app, WhatsApp, email) param de chegar.
- Rentals/contracts não fluem entre serviços.

## Triagem (3 min)

```sql
-- O que está pendente, por evento e idade
SELECT event_name,
       COUNT(*) AS pending,
       MIN(created_at) AS oldest,
       MAX(attempts) AS max_attempts
  FROM events.outbox_events
 WHERE status = 'PENDING'
 GROUP BY event_name
 ORDER BY pending DESC;

-- O que falhou
SELECT id, event_name, attempts, last_error, created_at
  FROM events.outbox_events
 WHERE status = 'FAILED'
 ORDER BY created_at DESC
 LIMIT 20;
```

Em 90% dos casos é uma das três coisas:

1. **RabbitMQ down ou unreachable**
   - `docker ps | grep rabbitmq` no host de produção
   - Logs: `docker logs rabbitmq --tail 200`
   - Se down → [rabbitmq-down.md](rabbitmq-down.md)

2. **Payload bug** (FAILED com mesma `last_error` repetida)
   - Ler o `last_error`. Tipicamente: campo obrigatório vazio, tenant_id inválido, schema drift.
   - Encontrar o publisher culpado → reverter a PR ou aplicar fix-forward.

3. **Drainer pausado**
   - Acontece se o pool de DB do serviço publisher estiver esgotado — o drainer não consegue acquire conn.
   - Verificar `pg_stat_activity` por queries presas.

## Mitigação

### Cenário A: RabbitMQ recuperou, eventos PENDING acumulados
**Ação:** nenhuma. O drainer roda a cada 2s; com a fila respondendo, vai drenar sozinho. Acompanhar `events_outbox_pending` decrescendo.

### Cenário B: FAILED com payload bug específico
**Ação:** corrigir o payload + replay manualmente:

```sql
-- Após o fix-forward, ressuscitar os FAILED
UPDATE events.outbox_events
   SET status = 'PENDING',
       attempts = 0,
       last_error = NULL,
       next_attempt_at = NULL
 WHERE status = 'FAILED'
   AND event_name = '<event-com-bug>';
```

O drainer pega a próxima execução. **Não fazer DELETE de FAILED** — preserve para o postmortem.

### Cenário C: drainer não está rodando
**Ação:** restart do serviço dono do outbox afetado:

```bash
ssh prod 'docker compose restart toca-deal'
# Aguardar /ready ficar OK, depois verificar logs:
docker logs toca-deal --tail 50 | grep -i outbox
```

## Verificação pós-mitigação

```sql
SELECT status, COUNT(*) FROM events.outbox_events GROUP BY status;
```

Esperado: PENDING decrescendo até zero, FAILED constante (ou zerado se replay manual aplicado). Confirmar via `/metrics` do serviço:
```
events_outbox_pending 0
events_outbox_failed_gauge 0
```

## Escalation

- Se RabbitMQ está saudável mas drainer não drena: tech lead do serviço afetado.
- Se FAILED inclui >1 evento diferente com last_error distinto: chamar tech lead — provavelmente é um bug sistêmico (DB schema, dependência derrubada, etc.), não um payload específico.

## Postmortem trigger

Todo FAILED > 0 que durou mais de 30min vira postmortem. Mesmo que o impacto seja "só notificação atrasada" — eventos perdidos compõem dívida de consistência.
