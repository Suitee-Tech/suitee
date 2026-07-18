#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
evidence_file=${1:-}
rto_target_seconds=${DR_RTO_TARGET_SECONDS:-14400}
rpo_target_seconds=${DR_RPO_TARGET_SECONDS:-900}
drill_dir=$(mktemp -d "${TMPDIR:-/tmp}/suitee-dr-drill.XXXXXX")
source_data="$drill_dir/postgres"
socket_dir="$drill_dir/socket"
backup_file="$drill_dir/suitee.dump"
postgres_log="$drill_dir/postgres.log"
mkdir -p "$socket_dir"

cleanup() {
  if [[ -f "$source_data/postmaster.pid" ]]; then
    pg_ctl -D "$source_data" -m fast stop >/dev/null 2>&1 || true
  fi
  rm -rf "$drill_dir"
}
trap cleanup EXIT

for command in initdb pg_ctl createdb dropdb psql pg_dump pg_restore; do
  command -v "$command" >/dev/null || {
    echo "required PostgreSQL command not found: $command" >&2
    exit 2
  }
done

now_ms() {
  ruby -e 'puts((Process.clock_gettime(Process::CLOCK_MONOTONIC) * 1000).round)'
}

initdb --no-locale --encoding=UTF8 --auth=trust -D "$source_data" >/dev/null
pg_ctl -D "$source_data" -l "$postgres_log" -o "-k $socket_dir -h ''" start >/dev/null
createdb -h "$socket_dir" suitee_source
psql -X -v ON_ERROR_STOP=1 -h "$socket_dir" -d suitee_source -f "$repo_root/scripts/postgres/init.sql" >/dev/null

psql -X -v ON_ERROR_STOP=1 -h "$socket_dir" -d suitee_source >/dev/null <<'SQL'
INSERT INTO core.properties (id, tenant_id, title, price, status, type, metadata)
VALUES ('10000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'DR property', 750000, 'available', 'apartment', '{"drill":true}');
INSERT INTO deal.deals (id, tenant_id, metadata)
VALUES ('20000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{"status":"CONTRACT","drill":true}');
INSERT INTO financial.transactions (id, tenant_id, metadata)
VALUES ('30000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{"amount_cents":125000,"drill":true}');
INSERT INTO events.outbox_events (id, tenant_id, event_name, payload)
VALUES ('40000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'dr.test.pending', '{"drill":true}');
INSERT INTO events.dlq_events (message_id, dlq_name, queue_name, event_name, tenant_id, payload, reason)
VALUES ('dr-message-1', 'dr.dlq', 'dr.queue', 'dr.test.failed', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', convert_to('{"drill":true}', 'UTF8'), 'drill fixture');
SQL

fingerprint_sql=$(cat <<'SQL'
SELECT jsonb_build_object(
  'properties', (SELECT count(*) FROM core.properties),
  'deals', (SELECT count(*) FROM deal.deals),
  'transactions', (SELECT count(*) FROM financial.transactions),
  'outbox_pending', (SELECT count(*) FROM events.outbox_events WHERE status = 'PENDING'),
  'dlq_pending', (SELECT count(*) FROM events.dlq_events WHERE replayed_at IS NULL),
  'payload_hash', md5(
    (SELECT metadata::text FROM core.properties ORDER BY id LIMIT 1) ||
    (SELECT metadata::text FROM deal.deals ORDER BY id LIMIT 1) ||
    (SELECT metadata::text FROM financial.transactions ORDER BY id LIMIT 1)
  )
)::text;
SQL
)

before=$(psql -X -A -t -h "$socket_dir" -d suitee_source -c "$fingerprint_sql")
latest_epoch=$(psql -X -A -t -h "$socket_dir" -d suitee_source -c "SELECT extract(epoch FROM max(created_at))::bigint FROM events.outbox_events;")
snapshot_epoch=$(date +%s)
pg_dump -h "$socket_dir" -d suitee_source --format=custom --no-owner --file="$backup_file"
backup_sha=$(shasum -a 256 "$backup_file" | awk '{print $1}')

# The only destructive step targets the database created inside drill_dir.
dropdb -h "$socket_dir" suitee_source
recovery_started_ms=$(now_ms)
createdb -h "$socket_dir" suitee_restored
pg_restore -h "$socket_dir" -d suitee_restored --no-owner --exit-on-error "$backup_file"
after=$(psql -X -A -t -h "$socket_dir" -d suitee_restored -c "$fingerprint_sql")
recovery_finished_ms=$(now_ms)

if [[ "$before" != "$after" ]]; then
  echo "restore fingerprint mismatch" >&2
  echo "before=$before" >&2
  echo "after=$after" >&2
  exit 1
fi

rto_ms=$((recovery_finished_ms - recovery_started_ms))
rpo_seconds=$((snapshot_epoch - latest_epoch))
(( rpo_seconds < 0 )) && rpo_seconds=0
rto_ok=false
rpo_ok=false
(( rto_ms <= rto_target_seconds * 1000 )) && rto_ok=true
(( rpo_seconds <= rpo_target_seconds )) && rpo_ok=true

evidence=$(cat <<EOF
# Evidência de drill DR local — $(date -u +%Y-%m-%dT%H:%M:%SZ)

> Escopo: restore real e isolado de Postgres com o schema local do Suitee. Não contém dados nem credenciais de produção e não substitui o restore trimestral no ambiente de staging.

| Controle | Medido | Objetivo | Resultado |
|---|---:|---:|---|
| RTO do restore | ${rto_ms} ms | ≤ ${rto_target_seconds}s | ${rto_ok} |
| RPO da fixture | ${rpo_seconds}s | ≤ ${rpo_target_seconds}s | ${rpo_ok} |
| Integridade | fingerprint idêntico | idêntico | true |

- SHA-256 do backup: \`${backup_sha}\`
- Conteúdo validado: imóveis, deals, transações, outbox pendente e DLQ pendente.
- Fingerprint restaurado: \`${after}\`
- Script: \`scripts/dr/drill-local.sh\`
EOF
)

if [[ -n "$evidence_file" ]]; then
  mkdir -p "$(dirname "$evidence_file")"
  printf '%s\n' "$evidence" > "$evidence_file"
else
  printf '%s\n' "$evidence"
fi

if [[ "$rto_ok" != true || "$rpo_ok" != true ]]; then
  echo "DR objective missed" >&2
  exit 1
fi
