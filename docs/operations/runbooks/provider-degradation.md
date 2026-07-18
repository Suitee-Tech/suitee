# Runbook — degradação de provedor externo / OCR

## Disparo

- `SuiteeProviderCircuitOpen`
- `SuiteeSignedPDFFailures`
- `SuiteeOCRModelsNotReady`
- `SuiteeAIChainServiceDown`

## Triagem (primeiros 10 minutos)

1. Identifique `job`, `client` e `reason` no alerta; não copie tokens ou payloads para o canal de incidente.
2. Confirme se a falha é local (`up == 0`, DNS, timeout, saturação) ou do provedor consultando métricas, logs e a página pública de status do fornecedor.
3. Para OCR, confira memória/CPU e `/ready`; warming após deploy pode levar até dois minutos. Reinicie apenas se houver `model_load_failed` persistente.
4. Para Clicksign/Resend/Meta/Zenvia/DeepSeek, preserve a fila/outbox. Não faça replay enquanto o circuito estiver aberto.

## Mitigação

- Mantenha o circuit breaker aberto e use o fallback documentado pelo domínio; não desative timeout/retry.
- Se o provedor aceitar troca de endpoint/região, altere somente variável versionada e faça deploy por SHA.
- Para eventos em DLQ/outbox, aguarde o circuito fechar e siga [dlq-replay.md](./dlq-replay.md) ou [outbox-stuck.md](./outbox-stuck.md).
- Para PDF assinado, preserve a URL externa e rode o backfill de persistência depois da recuperação.

## Encerramento

Confirme circuito fechado, backlog drenando, readiness verde e ausência de novos erros por 15 minutos. Registre duração, provedor, volume afetado e fallback usado; incidente P0/P1 exige postmortem.
