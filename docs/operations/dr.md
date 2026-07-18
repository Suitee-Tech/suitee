# Disaster Recovery — Suitee Platform

> Status: controle local automatizado; restore de staging ainda requer ambiente/credenciais de DR provisionados.
> Última revisão: 17/07/2026. O workflow trimestral `.github/workflows/dr-drill.yml` executa o controle isolado e retém a evidência por 365 dias.

Evidência local mais recente: [`evidence/dr-drill-2026-Q3-local.md`](./evidence/dr-drill-2026-Q3-local.md) — RTO 186 ms, RPO 0 s e fingerprint restaurado integralmente.

## Objetivos

| Métrica | Compromisso | Como medimos |
|---|---|---|
| **RTO** (recovery time objective) | 4 horas | Tempo do incidente declarado até o sistema voltar a aceitar tráfego em outro ambiente. Cronometrado no drill trimestral. |
| **RPO** (recovery point objective) | 15 minutos | Maior janela de dados que pode ser perdida. Garantido pelo WAL streaming do Supabase + outbox transacional. |
| **Drill cadence** | Trimestral | Restore real em staging, checklist abaixo. Resultado documentado em `docs/operations/dr-drill-YYYY-Q.md`. |

## Estratégia de backup

### 1. Postgres (Supabase Postgres)
- Point-in-time recovery (PITR) ligado em produção, retenção de 7 dias inclusos no plano Supabase Pro.
- Snapshot diário S3 retido por 30 dias — feito por job cron Hostinger documentado em `.github/workflows/db-snapshot.yml` (a criar).
- Cópia mensal off-site (S3 região alternativa) retida por 12 meses para compliance fiscal.

### 2. Storage (Supabase Storage / MinIO local)
- Buckets configurados com versioning. Lifecycle policy: arquivos não-acessados > 90 dias movidos para cold tier.
- Snapshot diário do bucket `toca-documents` (contratos assinados) para outra região.

### 3. Outbox + DLQ
- `events.outbox_events` e `events.dlq_events` carregam o "Source of Truth" de eventos publicados. Backups incluem essas tabelas obrigatoriamente.
- Replay tool: `pkg/events/dlq_consumer.go` já tem endpoint admin `/admin/events/dlq/replay/:message_id` (X-Internal-Key, com rate limit + audit log após Onda 0.2).

## Cenários cobertos

1. **Banco Postgres corrompido / drop acidental** → PITR Supabase para timestamp imediatamente anterior. RTO esperado < 1h.
2. **Bucket de storage perdido** → restore do snapshot off-site. RTO < 2h (limite: tempo de transferência).
3. **Região Hostinger indisponível** → standby quente em região alternativa via CDN failover. RTO < 4h.
4. **Comprometimento de credenciais** → revogação imediata (Supabase keys, JWT signing key, INTERNAL_API_KEY) + rotação documentada em `secrets-management.md`. Sessões ativas invalidadas via `family_id` rotation.
5. **Bug crítico em release** → rollback de imagem Docker (Hostinger compose). Migrations reversas onde existirem.

## Checklist de drill trimestral

Tempo total esperado: ~2h. Operador conduzindo registra timestamp de cada etapa.

Antes do restore de staging, execute `scripts/dr/drill-local.sh` para validar ferramentas, schema, integridade e medição de RPO/RTO sem tocar em dados externos. Esse controle também roda automaticamente em janeiro, abril, julho e outubro; ele não substitui os passos abaixo.

1. [ ] **T+0:00 — Snapshot fresh** dos volumes Postgres + Supabase Storage da produção.
2. [ ] **T+0:15 — Restore em staging** a partir do snapshot. Validar:
   - Última transação Postgres < 15min antes do snapshot (RPO).
   - Schema migrations no estado correto (rodar `supabase migration status`).
3. [ ] **T+0:45 — Replay** das `events.outbox_events` com status PENDING + DLQ se necessário.
4. [ ] **T+1:00 — Smoke tests** E2E (`make test-e2e` apontando para staging restaurado).
5. [ ] **T+1:30 — Validação de business invariants**:
   - Counts dos principais agregados (deals, rentals, contracts) batem com produção +/- 1% (margem para dados criados no intervalo).
   - Cron de reconciliação executa sem encontrar drift.
6. [ ] **T+2:00 — Document** o drill em `docs/operations/dr-drill-YYYY-Q.md` incluindo:
   - Tempo cronometrado vs RTO.
   - Janela de RPO efetiva.
   - Qualquer surpresa, no que melhorar.
7. [ ] **T+2:30 — Cleanup** do ambiente staging.

## Pontos críticos a NÃO esquecer no drill

- Confirmar que `INTERNAL_API_KEY` e `JWT signing key` foram rotacionadas ANTES de testar replay de eventos — replay de evento antigo com chave nova testa o fluxo de rotação.
- Validar que GDPR anonymization (pkg/gdpr) preserva referências fiscais mesmo após restore — uma anonimização "perdida" no backup é um incidente LGPD.
- Audit log (`audit.events`) deve estar particionado e legível para os últimos 12 meses — se uma partição não restaurou, escalate ao DBA.

## O que ainda falta

- Automação completa via Terraform da infra de staging para o drill.
- Documento de runbook por cenário (cobertura parcial em `runbooks/`).
- Definição de quem é o on-call rotativo (calendário em `oncall.md`).
