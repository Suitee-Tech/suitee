#!/usr/bin/env bash
set -euo pipefail

umask 077
export LC_ALL=C

log() {
  printf '[migration-gate] %s\n' "$*"
}

die() {
  printf '[migration-gate] ERRO: %s\n' "$*" >&2
  exit 1
}

usage() {
  printf 'uso: %s <preflight|apply|verify|hold-lock> <env-file> <release-tag>\n' "$0" >&2
  exit 2
}

[[ $# -eq 3 ]] || usage

command_name="$1"
env_file="$2"
release_tag="$3"

case "$command_name" in
  preflight|apply|verify|hold-lock) ;;
  *) usage ;;
esac

# Approval is deliberately captured before the env file is inspected. The env
# file is data, not shell code, and can never grant persistent approval.
approval_sha="${MIGRATION_APPROVAL_SHA-}"
unset MIGRATION_APPROVAL_SHA || true

migration_dir="${MIGRATION_DIR:-supabase/migrations}"
migration_state_root="${MIGRATION_STATE_DIR:-}"
docker_bin="${DOCKER_BIN:-docker}"
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
supabase_cli_image="suitee/supabase-cli:2.107.0"
supabase_cli_dockerfile="$script_dir/supabase-cli.Dockerfile"
supabase_cli_package_json="$script_dir/supabase-cli/package.json"
supabase_cli_package_lock="$script_dir/supabase-cli/package-lock.json"
database_security_check_sql="$script_dir/database-security-check.sql"
migration_run_id="${MIGRATION_RUN_ID:-standalone-${release_tag:0:12}-$$}"
migration_container_labels=(
  --label "com.suitee.migration-release=$release_tag"
  --label "com.suitee.migration-run=$migration_run_id"
  --label "com.suitee.migration-process=$$"
  --label "com.suitee.migration-phase=$command_name"
)
postgres_client_image="postgres:16.14-alpine3.22@sha256:786dab398303b8ce7cb76b407bb21ef2e4dfbbbd4c6abcf3d29b3130467ffdbc"

[[ "$release_tag" =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ ]] || \
  die "release tag invalida: use a SHA completa do Git (40 ou 64 hex)"
[[ "$migration_run_id" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{6,127}$ ]] || \
  die "MIGRATION_RUN_ID invalido: use entre 7 e 128 caracteres seguros"
[[ -f "$env_file" && -r "$env_file" ]] || die "env-file ausente ou ilegivel: $env_file"
[[ -d "$migration_dir" ]] || die "diretorio de migrations ausente: $migration_dir"
[[ -n "$migration_state_root" ]] || die "MIGRATION_STATE_DIR e obrigatorio"
[[ "$migration_state_root" != "/" && "$migration_state_root" != "." && "$migration_state_root" != ".." ]] || \
  die "MIGRATION_STATE_DIR inseguro: $migration_state_root"
command -v "$docker_bin" >/dev/null 2>&1 || die "DOCKER_BIN nao encontrado: $docker_bin"

migration_dir_abs="$(cd "$migration_dir" && pwd -P)"
migration_project_root="$(cd "$migration_dir_abs/.." && pwd -P)"
[[ "$migration_dir_abs" == "$migration_project_root/migrations" ]] || \
  die "MIGRATION_DIR deve apontar para o diretorio migrations de um projeto Supabase"
[[ -f "$migration_project_root/config.toml" ]] || \
  die "config.toml do projeto Supabase ausente em $migration_project_root"
[[ -f "$database_security_check_sql" && -r "$database_security_check_sql" ]] || \
  die "verificacao SQL de seguranca do banco ausente: $database_security_check_sql"

if [[ "$command_name" != "preflight" && -n "$approval_sha" && "$approval_sha" != "$release_tag" ]]; then
  die "MIGRATION_APPROVAL_SHA informado nao corresponde a release $release_tag"
fi

mkdir -p "$migration_state_root"
chmod 700 "$migration_state_root"
release_state_dir="$migration_state_root/$release_tag"
mkdir -p "$release_state_dir"
chmod 700 "$release_state_dir"

manifest_state="$release_state_dir/manifest.tsv"
database_target_state="$release_state_dir/database-target.sha256"
environment_database_target_state="$migration_state_root/database-target.sha256"
ledger_before_state="$release_state_dir/ledger-before.txt"
checksum_status_state="$release_state_dir/checksum-status.txt"
checksums_before_state="$release_state_dir/checksums-before.tsv"
pending_state="$release_state_dir/pending.txt"
preflight_state="$release_state_dir/preflight.sha256"
apply_intent_state="$release_state_dir/apply-intent.sha256"
ledger_after_state="$release_state_dir/ledger-after.txt"
checksums_after_state="$release_state_dir/checksums-after.tsv"
apply_state="$release_state_dir/apply.sha256"
verified_state="$release_state_dir/verified.sha256"
checksum_bootstrap_version="20260721190000"
db_lock_owner_file="$release_state_dir/db-lock.owner"
db_lock_release_request_file="$release_state_dir/db-lock.release-request"
db_lock_released_file="$release_state_dir/db-lock.released"

tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/suitee-migration-gate.XXXXXX")"
gate_lock=""
database_binding_lock=""
lock_container_name=""
cleanup() {
  local status=$?
  trap - EXIT
  set +e
  if [[ -n "$lock_container_name" ]]; then
    "$docker_bin" rm -f "$lock_container_name" >/dev/null 2>&1 || true
  fi
  if [[ -n "$gate_lock" ]]; then
    rm -f "$gate_lock/owner"
    rmdir "$gate_lock" 2>/dev/null || true
  fi
  if [[ -n "$database_binding_lock" ]]; then
    rmdir "$database_binding_lock" 2>/dev/null || true
  fi
  if [[ -f "$db_lock_owner_file" ]] && grep -Fxq "pid=$$" "$db_lock_owner_file"; then
    rm -f "$db_lock_owner_file"
  fi
  rm -rf "$tmp_dir"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

if [[ "$command_name" != "hold-lock" ]]; then
  gate_lock_candidate="$release_state_dir/gate.lock"
  if ! mkdir "$gate_lock_candidate" 2>/dev/null; then
    die "outra fase do gate esta ativa ou deixou lock em $gate_lock_candidate"
  fi
  gate_lock="$gate_lock_candidate"
  printf 'pid=%s\nphase=%s\nrelease=%s\n' "$$" "$command_name" "$release_tag" > "$gate_lock/owner"
fi

sha256_file() {
  local file="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$file" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$file" | awk '{print $1}'
  else
    die "nenhum utilitario SHA256 encontrado (sha256sum ou shasum)"
  fi
}

sha256_stream() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 | awk '{print $1}'
  else
    die "nenhum utilitario SHA256 encontrado (sha256sum ou shasum)"
  fi
}

atomic_copy() {
  local source_file="$1"
  local target_file="$2"
  local state_tmp
  state_tmp="$(mktemp "$release_state_dir/.state.XXXXXX")"
  cp "$source_file" "$state_tmp"
  chmod 600 "$state_tmp"
  mv -f "$state_tmp" "$target_file"
}

atomic_write_line() {
  local value="$1"
  local target_file="$2"
  local state_tmp
  state_tmp="$(mktemp "$release_state_dir/.state.XXXXXX")"
  printf '%s\n' "$value" > "$state_tmp"
  chmod 600 "$state_tmp"
  mv -f "$state_tmp" "$target_file"
}

read_database_uri() {
  local source_file="$1"
  local key="$2"
  local line value first last
  local found=0
  value=""

  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    case "$line" in
      "${key}="*)
        (( found += 1 ))
        value="${line#"${key}="}"
        ;;
      "export ${key}="*)
        (( found += 1 ))
        value="${line#"export ${key}="}"
        ;;
      *) ;;
    esac
  done < "$source_file"

  (( found == 1 )) || die "env-file deve declarar $key exatamente uma vez"
  [[ -n "$value" ]] || die "$key esta vazia"

  if (( ${#value} >= 2 )); then
    first="${value:0:1}"
    last="${value:${#value}-1:1}"
    if [[ "$first" == '"' || "$first" == "'" ]]; then
      [[ "$last" == "$first" ]] || die "aspas invalidas em $key"
      value="${value:1:${#value}-2}"
    fi
  fi

  case "$value" in
    postgres://*|postgresql://*) ;;
    *) die "$key deve ser uma URI postgres/postgresql literal" ;;
  esac
  [[ "$value" != *":6543/"* ]] || \
    die "$key nao pode usar PgBouncer transaction pooling (porta 6543)"
  [[ "$value" != *$'\n'* && "$value" != *$'\r'* ]] || \
    die "$key contem quebra de linha"

  printf '%s' "$value"
}

database_target_identity() {
  local uri="$1"
  local key="$2"
  local remainder authority path_and_query database_name query user_info database_user
  local host_and_port database_host database_port database_port_number
  local query_remaining parameter_field parameter_name parameter_name_lower

  remainder="${uri#*://}"
  [[ "$remainder" == */* ]] || die "$key deve declarar host e database"
  authority="${remainder%%/*}"
  path_and_query="${remainder#*/}"
  database_name="${path_and_query%%\?*}"
  query=""
  if [[ "$path_and_query" == *\?* ]]; then
    query="${path_and_query#*\?}"
  fi

  [[ -n "$authority" && -n "$database_name" ]] || \
    die "$key deve declarar host e database"
  [[ "$database_name" =~ ^[A-Za-z_][A-Za-z0-9_.-]{0,62}$ ]] || \
    die "database invalido em $key; percent-encoding e nomes ambiguos nao sao aceitos"
  [[ "$authority" == *@* ]] || \
    die "$key deve declarar usuario explicitamente"
  user_info="${authority%@*}"
  database_user="${user_info%%:*}"
  host_and_port="${authority##*@}"
  [[ "$database_user" =~ ^[A-Za-z_][A-Za-z0-9_.-]{0,62}$ && -n "$host_and_port" ]] || \
    die "usuario ou host invalido em $key; percent-encoding e nomes ambiguos nao sao aceitos"

  if [[ "$host_and_port" =~ ^\[([^]]+)\](:([0-9]{1,5}))?$ ]]; then
    database_host="[${BASH_REMATCH[1]}]"
    database_port="${BASH_REMATCH[3]:-5432}"
  elif [[ "$host_and_port" =~ ^([A-Za-z0-9._-]+)(:([0-9]{1,5}))?$ ]]; then
    database_host="${BASH_REMATCH[1]}"
    database_port="${BASH_REMATCH[3]:-5432}"
  else
    die "host/porta invalidos em $key"
  fi
  database_host="$(printf '%s' "$database_host" | tr '[:upper:]' '[:lower:]')"

  database_port_number=$((10#$database_port))
  (( database_port_number >= 1 && database_port_number <= 65535 )) || \
    die "porta invalida em $key"
  [[ "$database_port_number" != "6543" ]] || \
    die "$key nao pode usar PgBouncer transaction pooling (porta 6543)"
  query_remaining="$query"
  while [[ -n "$query_remaining" ]]; do
    parameter_field="${query_remaining%%&*}"
    if [[ "$query_remaining" == *'&'* ]]; then
      query_remaining="${query_remaining#*&}"
    else
      query_remaining=""
    fi
    parameter_name="${parameter_field%%=*}"
    [[ "$parameter_name" != *'%'* ]] || \
      die "nomes percent-encoded nao sao aceitos na query de $key"
    parameter_name_lower="$(printf '%s' "$parameter_name" | tr '[:upper:]' '[:lower:]')"
    case "$parameter_name_lower" in
      host|hostaddr|port|dbname|user|service|options)
        die "$key nao pode sobrescrever identidade do alvo via query string"
        ;;
      *) ;;
    esac
  done

  # A senha e propositalmente excluida: rotacao de credencial nao muda o alvo
  # write-once. Usuario, host, porta e database continuam vinculados ao estado.
  printf 'user=%s\nhost=%s\nport=%s\ndatabase=%s\n' \
    "$database_user" "$database_host" "$database_port_number" "$database_name"
}

migration_database_uri="$(read_database_uri "$env_file" MIGRATION_DATABASE_URI)"
service_database_uri="$(read_database_uri "$env_file" DATABASE_URI_SERVICE)"
migration_database_target="$(database_target_identity "$migration_database_uri" MIGRATION_DATABASE_URI)"
service_database_target="$(database_target_identity "$service_database_uri" DATABASE_URI_SERVICE)"
migration_database_user="$(sed -n 's/^user=//p' <<< "$migration_database_target")"
service_database_user="$(sed -n 's/^user=//p' <<< "$service_database_target")"
[[ "$migration_database_user" != "$service_database_user" ]] || \
  die "MIGRATION_DATABASE_URI deve usar uma role distinta de DATABASE_URI_SERVICE"
cmp -s <(sed '/^user=/d' <<< "$migration_database_target") \
  <(sed '/^user=/d' <<< "$service_database_target") || \
  die "MIGRATION_DATABASE_URI e DATABASE_URI_SERVICE devem apontar para o mesmo host, porta e database"
database_target_digest="$(printf '%s' "$migration_database_target" | sha256_stream)"
unset migration_database_target service_database_target
[[ "$database_target_digest" =~ ^[0-9a-f]{64}$ ]] || die "SHA256 invalido para o alvo de banco"

if [[ -s "$environment_database_target_state" ]]; then
  [[ "$(tr -d '\r\n[:space:]' < "$environment_database_target_state")" == "$database_target_digest" ]] || \
    die "alvo de banco diverge do binding write-once deste ambiente"
elif [[ "$command_name" != preflight ]]; then
  die "binding write-once do alvo de banco ausente; execute preflight primeiro"
fi

build_local_manifest() {
  local manifest_file="$1"
  local versions_file="$2"
  local files_file="$tmp_dir/migration-files.txt"
  local file base version digest duplicate
  local count=0

  find "$migration_dir_abs" -maxdepth 1 -type f -name '*.sql' -print | sort > "$files_file"
  printf 'release\t%s\n' "$release_tag" > "$manifest_file"
  : > "$versions_file"

  while IFS= read -r file; do
    [[ -n "$file" ]] || continue
    base="${file##*/}"
    [[ "$base" =~ ^([0-9]{14})_([A-Za-z0-9][A-Za-z0-9_-]*)\.sql$ ]] || \
      die "nome de migration invalido: $base"
    version="${BASH_REMATCH[1]}"
    digest="$(sha256_file "$file")"
    [[ "$digest" =~ ^[0-9a-f]{64}$ ]] || die "SHA256 invalido para $base"
    printf 'migration\t%s\t%s\t%s\n' "$version" "$digest" "$base" >> "$manifest_file"
    printf '%s\n' "$version" >> "$versions_file"
    (( count += 1 ))
  done < "$files_file"

  (( count > 0 )) || die "nenhuma migration SQL encontrada em $migration_dir_abs"
  sort "$versions_file" -o "$versions_file"
  duplicate="$(uniq -d "$versions_file")"
  duplicate="${duplicate%%$'\n'*}"
  [[ -z "$duplicate" ]] || die "versao local duplicada: $duplicate"
}

run_postgres_query() {
  local query_kind="$1"
  local container_command

  case "$query_kind" in
    ledger-exists)
      container_command='exec psql "$MIGRATION_DATABASE_URI" -X -v ON_ERROR_STOP=1 -Atqc "SELECT to_regclass('\''supabase_migrations.schema_migrations'\'') IS NOT NULL;"'
      ;;
    versions)
      container_command='exec psql "$MIGRATION_DATABASE_URI" -X -v ON_ERROR_STOP=1 -Atqc "SELECT version::text FROM supabase_migrations.schema_migrations ORDER BY version::text;"'
      ;;
    checksum-exists)
      container_command='exec psql "$MIGRATION_DATABASE_URI" -X -v ON_ERROR_STOP=1 -Atqc "SELECT to_regclass('\''ops.deployment_migration_checksums'\'') IS NOT NULL;"'
      ;;
    checksums)
      container_command='exec psql "$MIGRATION_DATABASE_URI" -X -v ON_ERROR_STOP=1 -Atqc "SELECT version::text || E'\''\\t'\'' || sha256 || E'\''\\t'\'' || migration_name || E'\''\\t'\'' || provenance || E'\''\\t'\'' || release_tag FROM ops.deployment_migration_checksums ORDER BY version::text;"'
      ;;
    *) die "consulta de ledger invalida: $query_kind" ;;
  esac

  MIGRATION_DATABASE_URI="$migration_database_uri" "$docker_bin" run --rm \
    "${migration_container_labels[@]}" \
    -e MIGRATION_DATABASE_URI \
    "$postgres_client_image" \
    sh -ceu "$container_command"
}

run_database_security_check() {
  local check_mode="$1"
  local require_checksum_ledger="$2"
  local check_uri expected_session_role

  case "$check_mode" in
    migration)
      check_uri="$migration_database_uri"
      expected_session_role="$migration_database_user"
      ;;
    service)
      check_uri="$service_database_uri"
      expected_session_role="$service_database_user"
      ;;
    *) die "modo invalido de verificacao das roles do banco: $check_mode" ;;
  esac
  [[ "$require_checksum_ledger" == true || "$require_checksum_ledger" == false ]] || \
    die "estado invalido do ledger na verificacao de seguranca"

  DATABASE_CHECK_URI="$check_uri" \
  EXPECTED_SESSION_ROLE="$expected_session_role" \
  EXPECTED_MIGRATION_ROLE="$migration_database_user" \
  DATABASE_CHECK_MODE="$check_mode" \
  REQUIRE_CHECKSUM_LEDGER="$require_checksum_ledger" \
    "$docker_bin" run --rm \
      "${migration_container_labels[@]}" \
      -e DATABASE_CHECK_URI \
      -e EXPECTED_SESSION_ROLE \
      -e EXPECTED_MIGRATION_ROLE \
      -e DATABASE_CHECK_MODE \
      -e REQUIRE_CHECKSUM_LEDGER \
      -v "$database_security_check_sql:/opt/suitee/database-security-check.sql:ro" \
      "$postgres_client_image" \
      sh -ceu 'exec psql "$DATABASE_CHECK_URI" -X -v ON_ERROR_STOP=1 -q \
        -v expected_session_role="$EXPECTED_SESSION_ROLE" \
        -v expected_migration_role="$EXPECTED_MIGRATION_ROLE" \
        -v check_mode="$DATABASE_CHECK_MODE" \
        -v require_checksum_ledger="$REQUIRE_CHECKSUM_LEDGER" \
        -f /opt/suitee/database-security-check.sql' >/dev/null || \
    die "invariantes de seguranca do banco falharam para a role $check_mode"
}

validate_database_security() {
  local require_checksum_ledger="$1"
  run_database_security_check migration "$require_checksum_ledger"
  run_database_security_check service "$require_checksum_ledger"
  log "roles de migration/runtime e invariantes do ledger validadas"
}

bind_environment_database_target() {
  local existing

  database_binding_lock="$migration_state_root/database-target.lock"
  if ! mkdir "$database_binding_lock" 2>/dev/null; then
    die "outra execucao esta vinculando o alvo de banco em $database_binding_lock"
  fi
  if [[ -s "$environment_database_target_state" ]]; then
    existing="$(tr -d '\r\n[:space:]' < "$environment_database_target_state")"
    rmdir "$database_binding_lock"
    database_binding_lock=""
    [[ "$existing" == "$database_target_digest" ]] || \
      die "alvo de banco diverge do binding write-once deste ambiente"
    return 0
  fi
  atomic_write_line "$database_target_digest" "$environment_database_target_state"
  rmdir "$database_binding_lock"
  database_binding_lock=""
  log "alvo de banco vinculado write-once ao estado deste ambiente"
}

do_hold_lock() {
  local timeout_seconds="${MIGRATION_DB_LOCK_TIMEOUT_SECONDS:-120}"
  local deadline logs running container_id expected_release_request actual_release_request
  local container_command

  [[ "$timeout_seconds" =~ ^[1-9][0-9]{0,3}$ ]] || \
    die "MIGRATION_DB_LOCK_TIMEOUT_SECONDS invalido"
  lock_container_name="suitee-migration-lock-${database_target_digest:0:12}-${release_tag:0:12}-$$"
  rm -f "$db_lock_release_request_file" "$db_lock_released_file"
  container_command='printf '\''%s\n'\'' '\''BEGIN;'\'' '\''SET LOCAL statement_timeout = 0;'\'' '\''SELECT pg_advisory_xact_lock(1937006964, 20260721);'\'' '\''\echo MIGRATION_DB_LOCK_ACQUIRED'\'' '\''SELECT pg_sleep(2147483647);'\'' '\''COMMIT;'\'' | exec psql "$MIGRATION_DATABASE_URI" -X -v ON_ERROR_STOP=1'

  log "aguardando advisory lock compartilhado do Postgres"
  MIGRATION_DATABASE_URI="$migration_database_uri" "$docker_bin" run -d --rm \
    --name "$lock_container_name" \
    "${migration_container_labels[@]}" \
    -e MIGRATION_DATABASE_URI \
      "$postgres_client_image" \
      sh -ceu "$container_command" >/dev/null
  container_id="$("$docker_bin" inspect --format '{{.Id}}' "$lock_container_name" 2>/dev/null || true)"
  [[ "$container_id" =~ ^[0-9a-f]{64}$ ]] || \
    die "container do advisory lock nao possui ID valido"

  deadline=$((SECONDS + timeout_seconds))
  while (( SECONDS < deadline )); do
    logs="$("$docker_bin" logs "$lock_container_name" 2>&1 || true)"
    if grep -Fq 'MIGRATION_DB_LOCK_ACQUIRED' <<< "$logs"; then
      atomic_write_line "pid=$$
container=$container_id
run=$migration_run_id
release=$release_tag" "$db_lock_owner_file"
      log "MIGRATION_DB_LOCK_ACQUIRED"
      expected_release_request="$(printf 'pid=%s\ncontainer=%s\nrun=%s\nrelease=%s' \
        "$$" "$container_id" "$migration_run_id" "$release_tag")"
      while :; do
        running="$("$docker_bin" inspect --format '{{.State.Running}}' "$container_id" 2>/dev/null || true)"
        [[ "$running" == "true" ]] || die "advisory lock do Postgres foi perdido"
        if [[ -s "$db_lock_release_request_file" ]]; then
          actual_release_request="$(cat "$db_lock_release_request_file")"
          [[ "$actual_release_request" == "$expected_release_request" ]] || \
            die "pedido de liberacao do advisory lock nao corresponde ao holder"
          "$docker_bin" rm -f "$container_id" >/dev/null
          running="$("$docker_bin" inspect --format '{{.State.Running}}' "$container_id" 2>/dev/null || true)"
          [[ "$running" != "true" ]] || die "container manteve advisory lock apos liberacao controlada"
          lock_container_name=""
          rm -f "$db_lock_owner_file"
          atomic_write_line "$expected_release_request" "$db_lock_released_file"
          log "MIGRATION_DB_LOCK_RELEASED"
          return 0
        fi
        sleep 1
      done
    fi
    running="$("$docker_bin" inspect --format '{{.State.Running}}' "$lock_container_name" 2>/dev/null || true)"
    [[ "$running" == "true" ]] || die "container do advisory lock encerrou antes de adquirir o lock"
    sleep 1
  done
  die "timeout aguardando advisory lock compartilhado do Postgres"
}

read_remote_ledger() {
  local output_file="$1"
  local exists raw raw_file version duplicate

  if ! exists="$(run_postgres_query ledger-exists)"; then
    die "falha ao consultar a existencia do ledger remoto"
  fi
  exists="$(printf '%s' "$exists" | tr -d '\r\n[:space:]')"
  [[ "$exists" == "t" ]] || die "ledger remoto supabase_migrations.schema_migrations ausente"

  if ! raw="$(run_postgres_query versions)"; then
    die "falha ao ler versoes do ledger remoto"
  fi
  raw_file="$(mktemp "$tmp_dir/ledger-raw.XXXXXX")"
  printf '%s\n' "$raw" | tr -d '\r' | sed '/^[[:space:]]*$/d' > "$raw_file"
  : > "$output_file"
  while IFS= read -r version; do
    [[ "$version" =~ ^[0-9]{14}$ ]] || die "versao remota invalida no ledger: $version"
    printf '%s\n' "$version" >> "$output_file"
  done < "$raw_file"
  sort "$output_file" -o "$output_file"
  duplicate="$(uniq -d "$output_file")"
  duplicate="${duplicate%%$'\n'*}"
  [[ -z "$duplicate" ]] || die "versao remota duplicada no ledger: $duplicate"
}

checksum_table_exists() {
  local exists
  if ! exists="$(run_postgres_query checksum-exists)"; then
    die "falha ao consultar o ledger de checksums"
  fi
  exists="$(printf '%s' "$exists" | tr -d '\r\n[:space:]')"
  case "$exists" in
    t) return 0 ;;
    f) return 1 ;;
    *) die "resposta invalida ao consultar o ledger de checksums" ;;
  esac
}

read_remote_checksums() {
  local output_file="$1"
  local raw raw_file line version digest migration_name provenance checksum_release extra duplicate
  local versions_file="$tmp_dir/checksum-versions.$RANDOM.txt"

  if ! raw="$(run_postgres_query checksums)"; then
    die "falha ao ler o ledger remoto de checksums"
  fi
  raw_file="$(mktemp "$tmp_dir/checksums-raw.XXXXXX")"
  printf '%s\n' "$raw" | tr -d '\r' | sed '/^[[:space:]]*$/d' > "$raw_file"
  : > "$output_file"
  : > "$versions_file"
  while IFS= read -r line; do
    IFS=$'\t' read -r version digest migration_name provenance checksum_release extra <<< "$line"
    [[ "$version" =~ ^[0-9]{14}$ && "$digest" =~ ^[0-9a-f]{64}$ && \
       "$migration_name" =~ ^[0-9]{14}_[A-Za-z0-9][A-Za-z0-9_-]*\.sql$ && \
       "$checksum_release" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{6,127}$ && -z "${extra:-}" ]] || \
      die "linha invalida no ledger remoto de checksums"
    case "$provenance" in
      bootstrap)
        [[ "$checksum_release" == "$checksum_bootstrap_version" ]] || \
          die "release de provenance bootstrap invalida para checksum $version"
        ;;
      gate)
        [[ "$checksum_release" =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ ]] || \
          die "release de provenance gate invalida para checksum $version"
        ;;
      *) die "provenance invalida no ledger remoto de checksums: $version" ;;
    esac
    printf '%s\t%s\t%s\t%s\t%s\n' \
      "$version" "$digest" "$migration_name" "$provenance" "$checksum_release" >> "$output_file"
    printf '%s\n' "$version" >> "$versions_file"
  done < "$raw_file"
  sort "$output_file" -o "$output_file"
  sort "$versions_file" -o "$versions_file"
  duplicate="$(uniq -d "$versions_file")"
  duplicate="${duplicate%%$'\n'*}"
  [[ -z "$duplicate" ]] || die "versao duplicada no ledger de checksums: $duplicate"
}

manifest_checksum_for_version() {
  local manifest_file="$1"
  local version="$2"
  awk -F '\t' -v wanted="$version" '$1 == "migration" && $2 == wanted { print $3 "\t" $4 }' "$manifest_file"
}

validate_checksum_subset() {
  local manifest_file="$1"
  local remote_versions="$2"
  local remote_checksums="$3"
  local line version digest migration_name provenance checksum_release extra
  local expected expected_digest expected_name

  while IFS= read -r line; do
    [[ -n "$line" ]] || continue
    IFS=$'\t' read -r version digest migration_name provenance checksum_release extra <<< "$line"
    [[ "$version" =~ ^[0-9]{14}$ && "$digest" =~ ^[0-9a-f]{64}$ && \
       "$migration_name" =~ ^[0-9]{14}_[A-Za-z0-9][A-Za-z0-9_-]*\.sql$ && \
       "$checksum_release" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{6,127}$ && -z "${extra:-}" ]] || \
      die "linha invalida ao validar checksums"
    case "$provenance" in
      bootstrap)
        [[ "$checksum_release" == "$checksum_bootstrap_version" ]] || \
          die "release de provenance bootstrap invalida para checksum $version"
        ;;
      gate)
        [[ "$checksum_release" =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ ]] || \
          die "release de provenance gate invalida ao validar checksum $version"
        ;;
      *) die "provenance invalida ao validar checksum: $version" ;;
    esac
    grep -Fxq "$version" "$remote_versions" || \
      die "checksum remoto sem versao aplicada: $version"
    expected="$(manifest_checksum_for_version "$manifest_file" "$version")"
    [[ -n "$expected" ]] || die "checksum remoto sem migration local: $version"
    IFS=$'\t' read -r expected_digest expected_name <<< "$expected"
    [[ "$digest" == "$expected_digest" ]] || \
      die "checksum da migration aplicada diverge do arquivo local: $version"
    [[ "$migration_name" == "$expected_name" ]] || \
      die "nome da migration aplicada diverge do arquivo local: $version"
  done < "$remote_checksums"
}

validate_checksum_history_preserved() {
  local baseline_checksums="$1"
  local current_checksums="$2"
  local missing_file="$tmp_dir/checksum-history-missing.$RANDOM.tsv"
  local missing_version

  comm -23 "$baseline_checksums" "$current_checksums" > "$missing_file"
  missing_version="$(cut -f1 "$missing_file" | head -n 1)"
  [[ -z "$missing_version" ]] || \
    die "registro historico de checksum mudou desde o preflight: $missing_version"
}

validate_missing_checksum_scope() {
  local remote_versions="$1"
  local current_checksums="$2"
  local allowed_versions="$3"
  local checksum_versions="$tmp_dir/checksum-scope-current.$RANDOM.txt"
  local missing_versions="$tmp_dir/checksum-scope-missing.$RANDOM.txt"
  local version

  cut -f1 "$current_checksums" | sort > "$checksum_versions"
  comm -23 "$remote_versions" "$checksum_versions" > "$missing_versions"
  while IFS= read -r version; do
    [[ -n "$version" ]] || continue
    grep -Fxq "$version" "$allowed_versions" || \
      die "migration historica sem checksum; baseline manual obrigatorio: $version"
  done < "$missing_versions"
}

validate_checksums_exact() {
  local manifest_file="$1"
  local remote_versions="$2"
  local remote_checksums="$3"
  local checksum_versions="$tmp_dir/checksum-versions-exact.$RANDOM.txt"

  validate_checksum_subset "$manifest_file" "$remote_versions" "$remote_checksums"
  cut -f1 "$remote_checksums" | sort > "$checksum_versions"
  cmp -s "$remote_versions" "$checksum_versions" || \
    die "ledger de checksums nao cobre exatamente as migrations aplicadas"
}

insert_remote_checksum() {
  local version="$1"
  local digest="$2"
  local migration_name="$3"
  local container_command

  container_command='exec psql "$MIGRATION_DATABASE_URI" -X -v ON_ERROR_STOP=1 -v version="$MIGRATION_VERSION" -v digest="$MIGRATION_SHA256" -v migration_name="$MIGRATION_NAME" -v release_tag="$MIGRATION_RELEASE_TAG" -c "INSERT INTO ops.deployment_migration_checksums (version, sha256, migration_name, provenance, release_tag) VALUES (:'\''version'\'', :'\''digest'\'', :'\''migration_name'\'', '\''gate'\'', :'\''release_tag'\'');"'
  MIGRATION_VERSION="$version" \
  MIGRATION_SHA256="$digest" \
  MIGRATION_NAME="$migration_name" \
  MIGRATION_RELEASE_TAG="$release_tag" \
  MIGRATION_DATABASE_URI="$migration_database_uri" "$docker_bin" run --rm \
    "${migration_container_labels[@]}" \
    -e MIGRATION_DATABASE_URI \
    -e MIGRATION_VERSION \
    -e MIGRATION_SHA256 \
    -e MIGRATION_NAME \
    -e MIGRATION_RELEASE_TAG \
    "$postgres_client_image" \
    sh -ceu "$container_command"
}

insert_missing_checksums() {
  local manifest_file="$1"
  local remote_versions="$2"
  local current_checksums="$3"
  local allowed_versions="$4"
  local checksum_versions="$tmp_dir/checksum-versions-current.$RANDOM.txt"
  local missing_versions="$tmp_dir/checksum-versions-missing.$RANDOM.txt"
  local version expected digest migration_name

  cut -f1 "$current_checksums" | sort > "$checksum_versions"
  comm -23 "$remote_versions" "$checksum_versions" > "$missing_versions"
  while IFS= read -r version; do
    [[ -n "$version" ]] || continue
    grep -Fxq "$version" "$allowed_versions" || \
      die "migration historica sem checksum; baseline manual obrigatorio: $version"
    expected="$(manifest_checksum_for_version "$manifest_file" "$version")"
    [[ -n "$expected" ]] || die "migration local ausente para checksum: $version"
    IFS=$'\t' read -r digest migration_name <<< "$expected"
    log "registrando checksum write-once da migration $version"
    insert_remote_checksum "$version" "$digest" "$migration_name"
  done < "$missing_versions"
}

validate_ledger_and_find_pending() {
  local local_versions="$1"
  local remote_versions="$2"
  local pending_file="$3"
  local remote_only max_remote pending_version
  local remote_only_file="$tmp_dir/remote-only.txt"

  comm -23 "$remote_versions" "$local_versions" > "$remote_only_file"
  remote_only="$(head -n 1 "$remote_only_file")"
  [[ -z "$remote_only" ]] || die "versao remota sem arquivo local: $remote_only"

  comm -23 "$local_versions" "$remote_versions" > "$pending_file"
  if [[ -s "$remote_versions" && -s "$pending_file" ]]; then
    max_remote="$(tail -n 1 "$remote_versions")"
    while IFS= read -r pending_version; do
      if [[ "$pending_version" == "$max_remote" || "$pending_version" < "$max_remote" ]]; then
        die "migration pendente $pending_version nao e forward-only; maior versao remota: $max_remote"
      fi
    done < "$pending_file"
  fi
}

validate_interrupted_apply_progress() {
  local local_versions="$1"
  local remote_versions="$2"
  local remaining_file="$3"
  local applied_file="$4"
  local baseline_missing="$tmp_dir/interrupted-baseline-missing.$RANDOM.txt"
  local expected_applied="$tmp_dir/interrupted-expected-applied.$RANDOM.txt"
  local reconstructed_pending="$tmp_dir/interrupted-reconstructed-pending.$RANDOM.txt"
  local missing_version applied_count

  validate_ledger_and_find_pending "$local_versions" "$remote_versions" "$remaining_file"
  comm -23 "$ledger_before_state" "$remote_versions" > "$baseline_missing"
  missing_version="$(head -n 1 "$baseline_missing")"
  [[ -z "$missing_version" ]] || \
    die "apply interrompido removeu versao do baseline: $missing_version"

  comm -13 "$ledger_before_state" "$remote_versions" > "$applied_file"
  applied_count="$(wc -l < "$applied_file" | tr -d '[:space:]')"
  head -n "$applied_count" "$pending_state" > "$expected_applied"
  cmp -s "$applied_file" "$expected_applied" || \
    die "apply interrompido nao avancou por um prefixo ordenado das pendencias aprovadas"

  {
    cat "$applied_file"
    cat "$remaining_file"
  } > "$reconstructed_pending"
  cmp -s "$reconstructed_pending" "$pending_state" || \
    die "apply interrompido diverge das pendencias write-once aprovadas"
}

load_interrupted_checksums() {
  local manifest_file="$1"
  local remote_versions="$2"
  local output_file="$3"
  local checksum_status

  checksum_status="$(tr -d '\r\n[:space:]' < "$checksum_status_state")"
  : > "$output_file"
  case "$checksum_status" in
    present)
      checksum_table_exists || die "apply interrompido perdeu o ledger de checksums"
      read_remote_checksums "$output_file"
      validate_checksum_subset "$manifest_file" "$remote_versions" "$output_file"
      validate_checksum_history_preserved "$checksums_before_state" "$output_file"
      validate_missing_checksum_scope "$remote_versions" "$output_file" "$pending_state"
      ;;
    bootstrap-pending)
      if checksum_table_exists; then
        grep -Fxq "$checksum_bootstrap_version" "$remote_versions" || \
          die "ledger de checksums surgiu antes da migration bootstrap"
        read_remote_checksums "$output_file"
        validate_checksum_subset "$manifest_file" "$remote_versions" "$output_file"
        validate_missing_checksum_scope "$remote_versions" "$output_file" "$pending_state"
      elif grep -Fxq "$checksum_bootstrap_version" "$remote_versions"; then
        die "migration bootstrap foi aplicada sem criar o ledger de checksums"
      fi
      ;;
    *) die "status de checksum invalido no preflight: $checksum_status" ;;
  esac
}

ensure_supabase_cli_image() {
  local installed_identity recipe_digest
  [[ -f "$supabase_cli_dockerfile" && -f "$supabase_cli_package_json" && -f "$supabase_cli_package_lock" ]] || \
    die "receita completa da Supabase CLI esta ausente"
  recipe_digest="$({
    printf '%s\t' 'Dockerfile'
    sha256_file "$supabase_cli_dockerfile"
    printf '%s\t' 'package.json'
    sha256_file "$supabase_cli_package_json"
    printf '%s\t' 'package-lock.json'
    sha256_file "$supabase_cli_package_lock"
  } | sha256_stream)"
  [[ "$recipe_digest" =~ ^[0-9a-f]{64}$ ]] || die "digest invalido da receita Supabase CLI"
  installed_identity="$("$docker_bin" image inspect --format '{{ index .Config.Labels "com.suitee.supabase-cli.version" }}|{{ index .Config.Labels "com.suitee.supabase-cli.recipe-sha256" }}' "$supabase_cli_image" 2>/dev/null || true)"
  if [[ "$installed_identity" == "2.107.0|$recipe_digest" ]]; then
    return 0
  fi

  log "construindo runtime Supabase CLI 2.107.0 por receita travada, sem acesso a segredos"
  "$docker_bin" build \
    --build-arg "RUNTIME_RECIPE_SHA256=$recipe_digest" \
    -f "$supabase_cli_dockerfile" \
    -t "$supabase_cli_image" \
    "$script_dir"
  installed_identity="$("$docker_bin" image inspect --format '{{ index .Config.Labels "com.suitee.supabase-cli.version" }}|{{ index .Config.Labels "com.suitee.supabase-cli.recipe-sha256" }}' "$supabase_cli_image")"
  [[ "$installed_identity" == "2.107.0|$recipe_digest" ]] || \
    die "runtime Supabase CLI nao possui identidade de receita esperada"
}

run_supabase() {
  local operation="$1"
  local container_command

  case "$operation" in
    dry-run)
      container_command='exec /opt/supabase-cli/node_modules/.bin/supabase db push --db-url "$MIGRATION_DATABASE_URI" --dry-run'
      ;;
    apply)
      container_command='exec /opt/supabase-cli/node_modules/.bin/supabase db push --db-url "$MIGRATION_DATABASE_URI" --yes'
      ;;
    *) die "operacao Supabase invalida: $operation" ;;
  esac

  ensure_supabase_cli_image
  MIGRATION_DATABASE_URI="$migration_database_uri" "$docker_bin" run --rm \
    "${migration_container_labels[@]}" \
    -e MIGRATION_DATABASE_URI \
    -e SUPABASE_TELEMETRY_DISABLED=1 \
    -v "$migration_project_root:/workspace/supabase:ro" \
    -w /workspace \
    --entrypoint sh \
    "$supabase_cli_image" \
    -ceu "$container_command"
}

preflight_digest() {
  {
    printf '%s\n' manifest
    cat "$manifest_state"
    printf '%s\n' database-target
    cat "$database_target_state"
    printf '%s\n' ledger-before
    cat "$ledger_before_state"
    printf '%s\n' checksum-status
    cat "$checksum_status_state"
    printf '%s\n' checksums-before
    cat "$checksums_before_state"
    printf '%s\n' pending
    cat "$pending_state"
  } | sha256_stream
}

apply_digest() {
  {
    printf '%s\n' manifest
    cat "$manifest_state"
    printf '%s\n' database-target
    cat "$database_target_state"
    printf '%s\n' ledger-after
    cat "$ledger_after_state"
    printf '%s\n' checksums-after
    cat "$checksums_after_state"
  } | sha256_stream
}

require_preflight_state() {
  local expected actual header_kind header_tag saved_database_target
  [[ -f "$manifest_state" && -s "$database_target_state" && -f "$ledger_before_state" && -s "$checksum_status_state" && -f "$checksums_before_state" && -f "$pending_state" && -s "$preflight_state" ]] || \
    die "preflight ausente para a release $release_tag"
  IFS=$'\t' read -r header_kind header_tag < "$manifest_state"
  [[ "$header_kind" == "release" && "$header_tag" == "$release_tag" ]] || \
    die "manifesto salvo nao pertence a release $release_tag"
  expected="$(tr -d '\r\n[:space:]' < "$preflight_state")"
  actual="$(preflight_digest)"
  [[ "$expected" == "$actual" ]] || die "estado de preflight corrompido ou alterado"
  saved_database_target="$(tr -d '\r\n[:space:]' < "$database_target_state")"
  [[ "$saved_database_target" == "$database_target_digest" ]] || \
    die "alvo de banco mudou desde o preflight"
}

require_apply_state() {
  local expected actual
  [[ -f "$ledger_after_state" && -f "$checksums_after_state" && -s "$apply_state" ]] || \
    die "apply ausente para a release $release_tag"
  expected="$(tr -d '\r\n[:space:]' < "$apply_state")"
  actual="$(apply_digest)"
  [[ "$expected" == "$actual" ]] || die "estado de apply corrompido ou alterado"
}

require_apply_intent() {
  local expected actual
  [[ -s "$apply_intent_state" ]] || die "apply intent ausente para reconciliar a release $release_tag"
  expected="$(tr -d '\r\n[:space:]' < "$preflight_state")"
  actual="$(tr -d '\r\n[:space:]' < "$apply_intent_state")"
  [[ "$expected" =~ ^[0-9a-f]{64}$ && "$actual" == "$expected" ]] || \
    die "apply intent corrompido ou nao corresponde ao preflight"
}

do_preflight() {
  local manifest="$tmp_dir/manifest.tsv"
  local local_versions="$tmp_dir/local-versions.txt"
  local remote_versions="$tmp_dir/ledger-before.txt"
  local remote_checksums="$tmp_dir/checksums-before.tsv"
  local pending="$tmp_dir/pending.txt"
  local resume_remaining="$tmp_dir/resume-remaining.txt"
  local resume_applied="$tmp_dir/resume-applied.txt"
  local digest pending_count checksum_status bootstrap_entry bootstrap_digest bootstrap_name
  local existing_preflight=false
  local existing_apply=false

  if [[ -s "$preflight_state" ]]; then
    existing_preflight=true
    require_preflight_state
    if [[ -s "$apply_state" ]]; then
      require_apply_state
      existing_apply=true
    fi
  else
    # A failed first run must never leave evidence de apply/verify usable.
    rm -f "$preflight_state" "$ledger_after_state" "$checksums_after_state" "$apply_state" "$verified_state"
  fi

  build_local_manifest "$manifest" "$local_versions"
  read_remote_ledger "$remote_versions"
  if checksum_table_exists; then
    validate_database_security true
  else
    validate_database_security false
  fi
  bind_environment_database_target
  validate_ledger_and_find_pending "$local_versions" "$remote_versions" "$pending"

  : > "$remote_checksums"

  if [[ "$existing_apply" == true ]]; then
    cmp -s "$manifest" "$manifest_state" || die "manifesto mudou desde o apply existente"
    cmp -s "$remote_versions" "$ledger_after_state" || die "ledger remoto mudou desde o apply existente"
    cmp -s "$local_versions" "$remote_versions" || die "apply existente nao corresponde ao manifesto local"
    checksum_table_exists || die "ledger de checksums ausente para apply existente"
    read_remote_checksums "$remote_checksums"
    validate_checksums_exact "$manifest" "$remote_versions" "$remote_checksums"
    cmp -s "$remote_checksums" "$checksums_after_state" || \
      die "ledger de checksums mudou desde o apply existente"
    log "revalidando dry-run de release ja aplicada"
    run_supabase dry-run
    if [[ -n "$approval_sha" && "$approval_sha" != "$release_tag" ]]; then
      die "MIGRATION_APPROVAL_SHA informado nao corresponde a release $release_tag"
    fi
    log "preflight reutilizado: apply write-once ja esta reconciliado"
    return 0
  fi

  if [[ -s "$apply_intent_state" ]] && ! cmp -s "$remote_versions" "$ledger_before_state"; then
    require_apply_intent
    cmp -s "$manifest" "$manifest_state" || die "manifesto mudou durante recuperacao do apply"
    validate_interrupted_apply_progress \
      "$local_versions" "$remote_versions" "$resume_remaining" "$resume_applied"
    load_interrupted_checksums "$manifest" "$remote_versions" "$remote_checksums"
    log "revalidando dry-run para retomar apply interrompido"
    run_supabase dry-run
    if [[ -n "$approval_sha" && "$approval_sha" != "$release_tag" ]]; then
      die "MIGRATION_APPROVAL_SHA informado nao corresponde a release $release_tag"
    fi
    if [[ -s "$resume_remaining" && "$approval_sha" != "$release_tag" ]]; then
      die "MIGRATION_APPROVAL_SHA deve ser exatamente $release_tag para retomar migrations pendentes"
    fi
    log "preflight write-once preservado; apply interrompido sera reconciliado"
    return 0
  fi

  if checksum_table_exists; then
    checksum_status="present"
    read_remote_checksums "$remote_checksums"
    validate_checksums_exact "$manifest" "$remote_versions" "$remote_checksums"
  else
    checksum_status="bootstrap-pending"
    grep -Fxq "$checksum_bootstrap_version" "$local_versions" || \
      die "ledger de checksums ausente e migration bootstrap local nao existe"
    grep -Fxq "$checksum_bootstrap_version" "$pending" || \
      die "ledger de checksums ausente, mas bootstrap $checksum_bootstrap_version nao esta pendente"
    bootstrap_entry="$(manifest_checksum_for_version "$manifest" "$checksum_bootstrap_version")"
    IFS=$'\t' read -r bootstrap_digest bootstrap_name <<< "$bootstrap_entry"
    [[ "$bootstrap_name" == "${checksum_bootstrap_version}_deployment_migration_checksums.sql" ]] || \
      die "migration bootstrap de checksums inesperada: ${bootstrap_name:-ausente}"
  fi

  log "executando db push --dry-run para $release_tag"
  run_supabase dry-run

  if [[ "$existing_preflight" == true ]]; then
    cmp -s "$manifest" "$manifest_state" || die "manifesto diverge do preflight write-once existente"
    cmp -s "$remote_versions" "$ledger_before_state" || die "ledger remoto diverge do preflight write-once existente"
    [[ "$(tr -d '\r\n[:space:]' < "$checksum_status_state")" == "$checksum_status" ]] || \
      die "status do ledger de checksums mudou desde o preflight"
    cmp -s "$remote_checksums" "$checksums_before_state" || \
      die "ledger de checksums diverge do preflight write-once existente"
    cmp -s "$pending" "$pending_state" || die "pendencias divergem do preflight write-once existente"
  else
    atomic_copy "$manifest" "$manifest_state"
    atomic_write_line "$database_target_digest" "$database_target_state"
    atomic_copy "$remote_versions" "$ledger_before_state"
    atomic_write_line "$checksum_status" "$checksum_status_state"
    atomic_copy "$remote_checksums" "$checksums_before_state"
    atomic_copy "$pending" "$pending_state"
    digest="$(preflight_digest)"
    atomic_write_line "$digest" "$preflight_state"
  fi

  pending_count="$(wc -l < "$pending" | tr -d '[:space:]')"
  log "preflight concluido: $pending_count migration(s) pendente(s)"

  if [[ -n "$approval_sha" && "$approval_sha" != "$release_tag" ]]; then
    die "MIGRATION_APPROVAL_SHA informado nao corresponde a release $release_tag; preflight foi persistido"
  fi
  if [[ -s "$pending" && "$approval_sha" != "$release_tag" ]]; then
    die "MIGRATION_APPROVAL_SHA deve ser exatamente $release_tag; dry-run e preflight foram persistidos"
  fi
}

do_apply() {
  local manifest="$tmp_dir/manifest.tsv"
  local local_versions="$tmp_dir/local-versions.txt"
  local remote_before="$tmp_dir/ledger-current.txt"
  local pending="$tmp_dir/pending-current.txt"
  local remote_after="$tmp_dir/ledger-after.txt"
  local pending_after="$tmp_dir/pending-after.txt"
  local checksums_before="$tmp_dir/checksums-current.tsv"
  local checksums_after="$tmp_dir/checksums-after.tsv"
  local applied_progress="$tmp_dir/applied-progress.txt"
  local checksum_status digest
  local resume_apply=false

  require_preflight_state
  build_local_manifest "$manifest" "$local_versions"
  cmp -s "$manifest" "$manifest_state" || \
    die "manifesto de migrations mudou desde o preflight"

  if [[ -s "$apply_state" ]]; then
    require_apply_state
    read_remote_ledger "$remote_before"
    cmp -s "$remote_before" "$ledger_after_state" || die "ledger remoto mudou desde o apply existente"
    cmp -s "$local_versions" "$remote_before" || die "apply existente diverge do manifesto"
    checksum_table_exists || die "ledger de checksums ausente para apply existente"
    validate_database_security true
    read_remote_checksums "$checksums_before"
    validate_checksums_exact "$manifest" "$remote_before" "$checksums_before"
    cmp -s "$checksums_before" "$checksums_after_state" || \
      die "checksums remotos mudaram desde o apply existente"
    log "revalidando dry-run de apply write-once ja concluido"
    run_supabase dry-run
    log "apply ja estava reconciliado para $release_tag"
    return 0
  fi

  # Only this invocation may publish fresh apply/verify evidence.
  rm -f "$ledger_after_state" "$checksums_after_state" "$apply_state" "$verified_state"

  read_remote_ledger "$remote_before"
  if checksum_table_exists; then
    validate_database_security true
  else
    validate_database_security false
  fi
  if cmp -s "$remote_before" "$ledger_before_state"; then
    validate_ledger_and_find_pending "$local_versions" "$remote_before" "$pending"
    cmp -s "$pending" "$pending_state" || \
      die "lista de pendencias mudou desde o preflight"
  else
    require_apply_intent
    validate_interrupted_apply_progress \
      "$local_versions" "$remote_before" "$pending" "$applied_progress"
    resume_apply=true
    log "retomando apply interrompido a partir de um prefixo reconciliado"
  fi

  checksum_status="$(tr -d '\r\n[:space:]' < "$checksum_status_state")"
  : > "$checksums_before"
  if [[ "$resume_apply" == true ]]; then
    load_interrupted_checksums "$manifest" "$remote_before" "$checksums_before"
  else
    case "$checksum_status" in
      present)
        checksum_table_exists || die "ledger de checksums desapareceu desde o preflight"
        read_remote_checksums "$checksums_before"
        cmp -s "$checksums_before" "$checksums_before_state" || \
          die "ledger de checksums mudou desde o preflight"
        validate_checksums_exact "$manifest" "$remote_before" "$checksums_before"
        ;;
      bootstrap-pending)
        if checksum_table_exists; then
          die "ledger de checksums surgiu concorrentemente desde o preflight"
        fi
        ;;
      *) die "status de checksum invalido no preflight: $checksum_status" ;;
    esac
  fi

  if [[ -s "$pending" && "$approval_sha" != "$release_tag" ]]; then
    die "MIGRATION_APPROVAL_SHA deve ser exatamente $release_tag para aplicar migrations pendentes"
  fi

  if [[ -s "$pending" ]]; then
    atomic_copy "$preflight_state" "$apply_intent_state"
  fi

  if [[ "$resume_apply" == true ]]; then
    if checksum_table_exists; then
      insert_missing_checksums "$manifest" "$remote_before" "$checksums_before" "$pending_state"
      read_remote_checksums "$checksums_before"
      validate_checksums_exact "$manifest" "$remote_before" "$checksums_before"
    fi
    log "revalidando db push --dry-run do apply interrompido"
  else
    log "revalidando db push --dry-run antes do apply"
  fi
  run_supabase dry-run
  if [[ -s "$pending" ]]; then
    log "aplicando migrations forward-only para $release_tag"
    run_supabase apply
    log "revalidando db push --dry-run depois do apply"
    run_supabase dry-run
  else
    log "ledger ja corresponde ao manifesto; db push --yes nao sera executado"
  fi

  read_remote_ledger "$remote_after"
  validate_ledger_and_find_pending "$local_versions" "$remote_after" "$pending_after"
  [[ ! -s "$pending_after" ]] || \
    die "ledger remoto diverge do manifesto depois do apply; ainda ha migrations pendentes"
  cmp -s "$local_versions" "$remote_after" || \
    die "ledger remoto diverge do manifesto depois do apply"

  checksum_table_exists || die "ledger de checksums ausente depois do apply"
  validate_database_security true
  read_remote_checksums "$checksums_after"
  validate_checksum_subset "$manifest" "$remote_after" "$checksums_after"
  insert_missing_checksums "$manifest" "$remote_after" "$checksums_after" "$pending_state"
  read_remote_checksums "$checksums_after"
  validate_checksums_exact "$manifest" "$remote_after" "$checksums_after"

  rm -f "$apply_state" "$verified_state"
  atomic_copy "$remote_after" "$ledger_after_state"
  atomic_copy "$checksums_after" "$checksums_after_state"
  digest="$(apply_digest)"
  atomic_write_line "$digest" "$apply_state"
  rm -f "$apply_intent_state"
  log "apply concluido e ledger reconciliado para $release_tag"
}

do_verify() {
  local manifest="$tmp_dir/manifest.tsv"
  local local_versions="$tmp_dir/local-versions.txt"
  local remote_before="$tmp_dir/ledger-verify-before.txt"
  local remote_after="$tmp_dir/ledger-verify-after.txt"
  local checksums_before="$tmp_dir/checksums-verify-before.tsv"
  local checksums_after="$tmp_dir/checksums-verify-after.tsv"
  local pending="$tmp_dir/pending-verify.txt"
  local digest

  require_preflight_state
  require_apply_state
  rm -f "$verified_state"
  build_local_manifest "$manifest" "$local_versions"
  cmp -s "$manifest" "$manifest_state" || \
    die "manifesto de migrations mudou desde o apply"

  read_remote_ledger "$remote_before"
  validate_ledger_and_find_pending "$local_versions" "$remote_before" "$pending"
  [[ ! -s "$pending" ]] || die "verify encontrou migrations locais ausentes no ledger remoto"
  cmp -s "$local_versions" "$remote_before" || die "ledger remoto diverge do manifesto no verify"
  cmp -s "$remote_before" "$ledger_after_state" || die "ledger remoto mudou desde o apply"
  checksum_table_exists || die "ledger de checksums ausente no verify"
  validate_database_security true
  read_remote_checksums "$checksums_before"
  validate_checksums_exact "$manifest" "$remote_before" "$checksums_before"
  cmp -s "$checksums_before" "$checksums_after_state" || \
    die "ledger de checksums mudou desde o apply"

  log "executando db push --dry-run no verify"
  run_supabase dry-run

  # Close the race between the first ledger read and the CLI dry-run.
  read_remote_ledger "$remote_after"
  validate_ledger_and_find_pending "$local_versions" "$remote_after" "$pending"
  [[ ! -s "$pending" ]] || die "verify encontrou migrations locais ausentes apos o dry-run"
  cmp -s "$local_versions" "$remote_after" || die "ledger remoto diverge do manifesto apos o dry-run"
  cmp -s "$remote_before" "$remote_after" || die "ledger remoto mudou durante o verify"
  checksum_table_exists || die "ledger de checksums desapareceu durante o verify"
  validate_database_security true
  read_remote_checksums "$checksums_after"
  validate_checksums_exact "$manifest" "$remote_after" "$checksums_after"
  cmp -s "$checksums_before" "$checksums_after" || \
    die "ledger de checksums mudou durante o verify"

  digest="$(apply_digest)"
  atomic_write_line "$digest" "$verified_state"
  log "verify concluido: manifesto e ledger reconciliados para $release_tag"
}

case "$command_name" in
  preflight) do_preflight ;;
  apply) do_apply ;;
  verify) do_verify ;;
  hold-lock) do_hold_lock ;;
esac
