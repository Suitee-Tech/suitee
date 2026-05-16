# Runbook: RabbitMQ indisponível

> Sintoma: serviços logam `connection refused`, `channel closed`, `unable to publish event`.
> Severidade: P0.

## Background

RabbitMQ está no caminho de notificação cross-service. Quando ele cai:
- **Outbox protege os publishers** — eventos vão para `events.outbox_events` (PENDING) e o drainer reenvia quando o broker voltar.
- **Consumers param** — handlers em toca-comm, toca-financial, etc. ficam sem mensagens.
- **Webhooks da Clicksign não chegam ao toca-deal** — toca-signature persiste o webhook em `signature.webhook_events` mas não consegue publicar o evento downstream.

Vital observar que o outbox NÃO protege os webhooks externos. Se RabbitMQ está down, toca-deal não vê as assinaturas em tempo real (mas vê depois via reconciliação).

## Triagem (2 min)

```bash
# Status do container
ssh prod 'docker ps --filter name=rabbitmq'

# Logs recentes
ssh prod 'docker logs rabbitmq --tail 200'

# Test connectivity from any service
ssh prod 'docker exec toca-deal nc -zv rabbitmq 5672'

# Management UI (se SSH tunnel disponível)
curl -u $RABBITMQ_USER:$RABBITMQ_PASS http://rabbitmq:15672/api/overview | jq .
```

Causas comuns:
1. **OOM kill** — Postgres + RabbitMQ na mesma VM, memória estourou.
2. **Disk full** — RabbitMQ entra em alarm e para de aceitar publishes.
3. **Container restart loop** — config inválida pós-deploy.

## Mitigação imediata

### Cenário A: container crashou, restart simples

```bash
ssh prod 'docker compose restart rabbitmq'
# Esperar /health/deep do gateway voltar OK:
curl https://api.suitee.com.br/health/deep
```

Em segundos, o drainer dos serviços começa a drenar outbox. Verificar `events_outbox_pending` decrescendo em cada `/metrics`.

### Cenário B: disco cheio

```bash
ssh prod 'docker exec rabbitmq rabbitmqctl list_queues name memory messages'
ssh prod 'df -h /var/lib/docker/volumes/rabbitmq*'
```

Limpar logs antigos / mover dados para volume com espaço. Documentar a expansão em capacity-planning.md.

### Cenário C: alarm de memória (resource_alarm)

```bash
ssh prod 'docker exec rabbitmq rabbitmqctl status' | grep alarms
```

Se há `vm_memory_high_watermark` alarm: reduzir consumo (purge filas obsoletas, aumentar swap) ou subir o watermark.

## Verificação pós-mitigação

1. Cada serviço deve mostrar `events_outbox_pending` → 0 em alguns minutos.
2. Smoke: criar um Deal de teste, verificar que toda a cadeia de eventos completa.
3. Conferir que webhook da Clicksign volta a ser entregue (test signature em ambiente staging).

## Pós-resolução

- **Eventos perdidos durante o downtime**: já estão na outbox dos publishers. NÃO há perda real.
- **Webhooks da Clicksign não entregues**: Clicksign retentou conforme política deles. Verificar `signature.webhook_events` por gaps; se houver, acionar reconcile via [signer-drift-recovery.md](signer-drift-recovery.md).
- **Notificações ao usuário durante o downtime**: in-app já em `comm.inapp_notifications`; externas (WhatsApp/SMS/Email) podem ter sido perdidas no momento exato — verificar com clientes high-touch.

## Escalation

- > 15min sem recuperação: page tech lead de SRE.
- Se OOM repetido: capacity review na próxima retro.

## Postmortem trigger

Sempre. Mesmo restart de 30 segundos vira postmortem porque RabbitMQ é dependência crítica.
