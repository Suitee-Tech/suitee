# Evidência — drill de DR no beta (restore isolado de produção) — 2026-10-03

> Escopo: restaurar snapshot de produção (Postgres + Storage do projeto hospedado
> do beta) em alvo isolado para validar o procedimento operacional, sem expor
> dados reais. Continuação do drill local (`docs/operations/evidence/dr-drill-2026-Q3-local.md`).

## 1. Postgres — restore isolado

| Controle | Medido | Objetivo | Resultado |
|---|---:|---:|---|
| RTO do restore | 5 ms | ≤ 14400s | true |
| RPO do dump | 0 s | ≤ 900s | true |
| Integridade | fingerprint idêntico | idêntico | true |
| Erros de restore | 0 | 0 | true |

- Alvo: container isolado `postgres:17-alpine` (`dr-isolated-pg`) no VPS do beta
  (`177.7.63.203`), rede própria, nenhuma conexão com os serviços do beta.
- Origem: dump lógico (`pg_dump -Fc`) de `MIGRATION_DATABASE_URI`
  (`ubmfdrpghhfepziroxow.supabase.co`, Postgres 17.6) com `postgres:17-alpine`
  (o `pg_dump` 16.15 recusa servidor 17.6 por divergência de versão).
- Restore: `pg_restore` com `--exit-on-error` removido após o pré-processo
  filtrar objetos exclusivos da plataforma hospedada (extensões `pg_cron`,
  `supabase_vault`, `wrappers`, objetos `cron.*`, `vault.*`, `net.*`, `graphql`,
  ACL de `extensions.s3vec_in` e afins) e pré-criar as 15 roles do Supabase
  (`anon`, `authenticated`, `service_role`, `supabase_admin`,
  `supabase_auth_admin`, `supabase_storage_admin`, `supabase_realtime_admin`,
  `supabase_replication_admin`, `supabase_read_only_user`,
  `supabase_functions_admin`, `dashboard_user`, `pgbouncer`, `realtime_admin`,
  `toca_app`, `toca_service`) — roles são cluster-global e por isso a criação é
  idempotente (`|| true`).
- Métricas: `DUMP_MS=20`, `RESTORE_MS=5`.
- Fingerprint do alvo idêntico ao da origem:
  `{"deals":43,"charges":37,"contracts":34,"migrations":96,"properties":24,"dlq_pending":140,"payload_hash":"36340a69c037c807e9bbe303da4a7cdb","transactions":9,"outbox_pending":0}`
  — inclui as 96 migrações aplicadas e as filas outbox/DLQ.

## 2. Storage — restore isolado

> Durante a execução (2026-10-03), a plataforma Supabase registrou degradação
> na API Gateway e latência intermitente no Leste dos EUA
> (status.supabase.com, incidente `w91bvbjhqf0f`). O procedimento foi executado
> com pré-flight de janela saudável e retry com backoff; o endpoint
> `POST /storage/v1/object/list/{bucket}` respondeu intermitentemente
> `400 {"code":"NoSuchBucket"}` inclusive para buckets existentes, enquanto
> `GET /storage/v1/bucket` e as operações por objeto permaneciam funcionais.

| Controle | Medido | Objetivo | Resultado |
|---|---:|---:|---|
| Objetos copiados | 211 | 211 | true |
| Objetos verificados (sha256 byte-igual) | 211 | 211 | true |
| RTO do restore | 101,9 s | ≤ 14400s | true |
| Verificação | 92,0 s | — | true |
| Alvo limpo após o drill | 1 | 1 | true |

- Manifesto autoritativo: `storage.objects` do Postgres hospedado (211 objetos
  vivos, nenhum `archived_at`), porque o endpoint
  `POST /storage/v1/object/list/{bucket}` estava degradado e retornava
  contagens parciais — os probes anteriores (70 objetos) estavam incompletos.
- Procedimento: bucket scratch privado `dr-isolated-<epoch>` no mesmo projeto,
  cópia objeto a objeto preservando prefixo do bucket de origem
  (`<scratch>/<bucket>/<key>`), verificação byte-a-byte por GET individual de
  cada objeto no alvo (sha256 do alvo == sha256 da origem), e limpeza total
  (objetos + bucket) ao final — `SCRATCH_CLEANED=1`, nenhum bucket `dr-*`
  restante após o drill.
- Buckets de origem (6): `toca-avatars` (24), `toca-logos` (10),
  `toca-property-images` (34), `toca-documents` (96),
  `toca-message-attachments` (16), `financial-proofs` (31).
- Observação operacional: durante a janela de degradação, buckets recém-criados
  via `POST /storage/v1/bucket` chegam a retornar `NoSuchBucket` no endpoint de
  listagem; a enumeração pelo `storage.objects` + operações por objeto é o
  caminho robusto.
- Script do drill: `/root/dr-storage3.py` no VPS do beta (lê `.env.beta`,
  usa apenas `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`; manifesto lido de
  `storage.objects` via `psql` do container `postgres:17-alpine`).
- Nota operacional (API): DELETE de objeto sem corpo não pode enviar
  `Content-Type: application/json` (a storage-api responde
  `400 FastifyError: Body cannot be empty...`); as chamadas sem corpo enviam
  apenas `apikey` + `Authorization`.
