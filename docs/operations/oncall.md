# On-Call Playbook — Suitee Platform

> Última atualização: 2026-05-16.
> Owner do documento: tech lead de plataforma.

## Responsabilidades

O on-call é responsável por:
1. **Triagem inicial** de alertas Grafana em < 5min.
2. **Mitigar** o impacto ao cliente usando o runbook correspondente.
3. **Comunicar** o status em `#incidents` no Slack a cada 15min (e ao cliente afetado quando necessário).
4. **Documentar** em postmortem quando os critérios abaixo se aplicarem.

## Rotação

| Sprint | On-call primário | Backup | Tech lead acionável |
|---|---|---|---|
| 2026-05-19 a 2026-05-30 | TBD | TBD | TBD |
| 2026-06-02 a 2026-06-13 | TBD | TBD | TBD |

Calendário compartilhado: `oncall@suitee.com.br` (Google Calendar). Hand-off na segunda 09:00 BRT inclui:
- Status atual de qualquer incidente em andamento.
- Tickets P1/P2 abertos.
- Drift conhecido sem fix ainda.

## Severidade & resposta

| Severidade | Resposta esperada | Exemplo |
|---|---|---|
| **P0** | Page imediato (24/7). Mitigação em < 30min. Tech lead engajado paralelamente. | RabbitMQ down, vazamento de tenant, outbox FAILED, JWT key vazada |
| **P1** | Resposta em 1h durante horário comercial; próximo dia útil fora dele. | DLQ > 10, p99 > 2× SLO, drift de signers crônico |
| **P2** | Próximo dia útil. | Métricas business com regressão, bug visual reportado por um cliente |
| **P3** | Backlog priorizado em planning. | Pedido LGPD (com SLA de 15 dias), melhorias de logs |

## Mapa de alertas → runbook

| Alerta Grafana | Runbook |
|---|---|
| `events_outbox_pending > 100 for 5m` | [outbox-stuck.md](runbooks/outbox-stuck.md) |
| `events_outbox_failed_gauge > 0` | [outbox-stuck.md](runbooks/outbox-stuck.md) (P0) |
| `events_dlq_pending > 10 for 5m` | [dlq-replay.md](runbooks/dlq-replay.md) |
| `webhook_signature_event_age_seconds_p99 > 30s` | [signer-drift-recovery.md](runbooks/signer-drift-recovery.md) |
| `signer_projection_drift_total rate(5m) > 0` por > 30min | [signer-drift-recovery.md](runbooks/signer-drift-recovery.md) |
| `rate_limit_rejected_total surge` | Verificar abuso ou cliente legítimo solicitando upgrade de plano |
| `rabbitmq_connection_lost` | [rabbitmq-down.md](runbooks/rabbitmq-down.md) (P0) |
| `postgres_locks_waiting > 5 for 2m` | [db-deadlock.md](runbooks/db-deadlock.md) |
| `auth_admin_bypass_total surge` | Investigar conta owner/admin suspeita (compromisso?) |
| Cliente reporta cross-tenant | [tenant-isolation-breach.md](runbooks/tenant-isolation-breach.md) (P0) |
| Suspeita de segredo vazado | [secret-rotation.md](runbooks/secret-rotation.md) (P0) |
| Pedido LGPD | [lgpd-deletion-request.md](runbooks/lgpd-deletion-request.md) (P3) |

## Comunicação

### Canal de incidente
1. Abrir thread em `#incidents` com formato: `[P0|P1|P2] <one-line summary>`.
2. Updates a cada 15min com: o que sabemos, o que fizemos, próximo passo, ETA.
3. Quando resolvido: `[RESOLVED]` + duração total + criar issue de postmortem.

### Comunicação ao cliente
- P0 público (todos clientes): em < 30min, post no status page (status.suitee.com.br — a criar).
- P0 específico (um tenant): contato direto do CS via canal cliente.
- P1: na próxima janela operacional do cliente.
- P2/P3: nas notas do release.

## Postmortem trigger

Obrigatório em:
- Qualquer P0.
- P1 que durou > 1h.
- Qualquer incidente com perda de dados (mesmo recuperável).
- Qualquer breach de tenant isolation, mesmo "potencial".

Template em [postmortem-template.md](postmortem-template.md). Apresentação na retro da sprint seguinte.

## Hand-off entre sprints

Checklist (5min):
1. [ ] Incidentes em andamento estão documentados em ticket.
2. [ ] Métricas em watch (dashboards específicos) compartilhadas.
3. [ ] Próximas deploys / migrations planejadas.
4. [ ] Acesso de novo on-call: SSH prod, Supabase admin, Slack `#incidents`, PagerDuty / OpsGenie.
5. [ ] On-call backup confirmado e ciente.

## O que NÃO fazer

- **Não deletar dados de produção sem peer review.** Mesmo em incident response. O segundo par de olhos previne dano permanente.
- **Não rodar migrations não-aprovadas em prod.** Mesmo "rapidinho" durante incidente.
- **Não desligar alertas para silenciar barulho.** Se um alerta está sendo ignorado, isso é incidente em si — investigar antes de mutar.
- **Não fechar incidente antes de cliente confirmar resolução.** Métrica em 200 não é "cliente parou de sofrer" — confirmar.
