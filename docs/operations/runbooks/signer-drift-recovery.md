# Runbook: deal preso no gate "Concluído"

> Sintoma: operador reporta toast "todos signatários precisam assinar" mesmo com 2/2 marcados como assinados na UI.
> Severidade: P2 (usuário afetado mas com workaround manual).

## Background

`Deal.Signers` é projeção de `signature.envelopes.signers`. Drift acontece quando um webhook da Clicksign foi perdido ou processado fora de ordem. A partir da Onda 0.1 + 1 do hardening, o caminho normal já não cai mais nessa armadilha:

- Outbox transacional garante que `signature.signer_signed` é entregue.
- Auto-heal em `MoveDealStatus` re-sincroniza ao tentar concluir.
- Cron de reconciliação (`ReconcileStaleSignerProjections`, default 6h) varre Contracts SIGNED há > 24h.

Logs estruturados (`deal_service.go:1856`) imprimem `signer_id`, `signer_email`, `status` quando o gate falha mesmo após auto-heal — esse é o ponto de partida da investigação.

## Triagem (2 min)

1. **Pegar logs do toca-deal** filtrando por `deal_id`:
   ```bash
   docker logs toca-deal --tail 1000 | grep "deal=<deal_id>"
   ```

2. **Olhar a estrutura atual:**
   ```sql
   SELECT
       d.metadata->>'signers' AS deal_signers,
       c.metadata->>'signatories' AS contract_signatories,
       (SELECT status FROM signature.envelopes
         WHERE deal_id = d.id ORDER BY created_at DESC LIMIT 1) AS envelope_status
     FROM deal.deals d
     LEFT JOIN deal.contracts c ON c.deal_id = d.id AND c.deleted_at IS NULL
    WHERE d.id = '<deal_id>';
   ```

   Confirmar: os status devem bater (todos SIGNED). Se algum signer no array do deal está PENDING enquanto o do contract está SIGNED → drift confirmado.

## Mitigação

### Quick fix (recomendado)

```bash
curl -X POST "https://api.suitee.com.br/admin/deals/<deal_id>/reconcile-signers?tenant_id=<tenant_id>" \
     -H "X-Internal-Key: $INTERNAL_API_KEY"
```

Response esperada: `{"status":"ok","deal_id":"...","tenant_id":"..."}`.

Em seguida, pedir ao operador para tentar Concluído de novo — agora deve passar.

### Se o quick fix não resolver

O drift está mais profundo: `contract.signatories` também está desatualizado em relação a `signature.envelopes.signers`. Isso indica que o webhook da Clicksign nunca chegou ou foi processado errado.

1. **Inspecionar webhook events:**
   ```sql
   SELECT id, event_name, received_at, processed_at, error_message
     FROM signature.webhook_events
    WHERE external_envelope_id = (
        SELECT external_envelope_id FROM signature.envelopes
         WHERE deal_id = '<deal_id>' ORDER BY created_at DESC LIMIT 1
    )
    ORDER BY received_at DESC;
   ```

2. **Forçar fetch do estado real** na Clicksign via admin (TBD — endpoint a criar):
   ```bash
   curl -X POST "https://api.suitee.com.br/admin/signature/envelopes/<envelope_id>/refetch" \
        -H "X-Internal-Key: $INTERNAL_API_KEY"
   ```

3. Após `signature.envelopes` ficar consistente, re-rodar o reconcile do deal.

## Prevenção

Confirme se a `signer_projection_drift_total` está sendo monitorada em Grafana. Spikes na métrica indicam que o problema está acontecendo silenciosamente para outros tenants.

## Escalation

- Após 2 tentativas de reconcile falhando: tech lead do toca-deal.
- Se `signature.webhook_events` mostra eventos faltando (Clicksign nunca entregou): escalation para SRE — provavelmente um problema com a configuração do webhook URL ou firewall.
