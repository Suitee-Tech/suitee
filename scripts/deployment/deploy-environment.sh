#!/usr/bin/env bash
set -euo pipefail

umask 077

deploy_die() {
  printf '[deploy] ERRO: %s\n' "$*" >&2
  exit 2
}

compose_service_image() {
  local json="$1" service="$2"
  printf '%s' "$json" | jq -r --arg s "$service" '.services[$s].image // empty'
}

read_env_literal() {
  local source_file="$1"
  local key="$2"
  local default_value="$3"
  local required="$4"
  local line value first last
  local found=0

  value=""
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    case "$line" in
      "${key}="*)
        (( found += 1 ))
        value="${line#*=}"
        ;;
      *) ;;
    esac
  done < "$source_file"

  (( found <= 1 )) || deploy_die "$source_file declara $key mais de uma vez"
  if (( found == 0 )) || [[ -z "$value" ]]; then
    value="$default_value"
  elif (( ${#value} >= 2 )); then
    first="${value:0:1}"
    last="${value:${#value}-1:1}"
    if [[ "$first" == '"' || "$first" == "'" ]]; then
      [[ "$last" == "$first" ]] || deploy_die "aspas invalidas em $key"
      value="${value:1:${#value}-2}"
    fi
  fi

  if [[ "$required" == true && -z "$value" ]]; then
    deploy_die "$key ausente no arquivo de ambiente"
  fi
  printf '%s' "$value"
}

safe_state_path() {
  local candidate="$1"
  [[ "$candidate" != "/" && "$candidate" != "." && "$candidate" != ".." ]] || return 1
  [[ "$candidate" =~ ^/?[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$ ]] || return 1
  [[ ! "$candidate" =~ (^|/)\.\.?(/|$) ]]
}

command -v jq >/dev/null 2>&1 || deploy_die "jq e obrigatorio para resolver as imagens do Compose"

environment="${1:-}"
tag="${2:-}"
case "$environment" in
  beta|prod) ;;
  *) printf 'uso: %s <beta|prod> <tag>\n' "$0" >&2; exit 2 ;;
esac

[[ "$tag" =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ ]] || {
  printf 'tag invalida: informe a SHA completa do Git (40 ou 64 hex): %s\n' "$tag" >&2
  exit 2
}
migration_run_id="${environment}-${tag:0:12}-$$-$RANDOM"
[[ "$migration_run_id" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{6,127}$ ]] || \
  deploy_die "identidade da execucao de migrations invalida"
local_image_tag="${tag}-${environment}"
candidate_image_tag="${local_image_tag}-candidate-$$-$RANDOM"
[[ "$local_image_tag" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{6,127}$ && \
   "$candidate_image_tag" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{6,127}$ ]] || \
  deploy_die "tag local temporaria ou final invalida"
readonly environment tag migration_run_id local_image_tag candidate_image_tag

source_sha="${DEPLOY_SOURCE_SHA:-}"
[[ "$source_sha" == "$tag" ]] || deploy_die "DEPLOY_SOURCE_SHA deve corresponder a tag da release"
[[ -f .deploy-source-sha ]] || deploy_die "atestado .deploy-source-sha ausente"
attested_sha="$(tr -d '\r\n[:space:]' < .deploy-source-sha)"
[[ "$attested_sha" == "$tag" ]] || deploy_die "snapshot remoto nao corresponde a tag da release"
readonly source_sha attested_sha

env_source_file="${ENV_FILE:-.env.$environment}"
[[ ! -L "$env_source_file" && -f "$env_source_file" && -r "$env_source_file" ]] || {
  printf 'arquivo de ambiente ausente ou ilegivel: %s\n' "$env_source_file" >&2
  exit 2
}
if env_owner_id="$(stat -f '%u' "$env_source_file" 2>/dev/null)"; then
  env_mode="$(stat -f '%Lp' "$env_source_file")"
else
  env_owner_id="$(stat -c '%u' "$env_source_file" 2>/dev/null)" || \
    deploy_die "nao foi possivel ler owner de $env_source_file"
  env_mode="$(stat -c '%a' "$env_source_file")" || \
    deploy_die "nao foi possivel ler mode de $env_source_file"
fi
[[ "$env_owner_id" == "$(id -u)" ]] || deploy_die "$env_source_file deve pertencer ao usuario efetivo"
[[ "$env_mode" =~ ^[0-7]{3,4}$ ]] || deploy_die "mode invalido em $env_source_file"
env_mode_value=$((8#$env_mode))
(( (env_mode_value & 077) == 0 )) || deploy_die "$env_source_file nao pode ser legivel por grupo/outros"
env_source_file="$(cd "$(dirname "$env_source_file")" && pwd -P)/$(basename "$env_source_file")"
readonly env_source_file

# A aprovacao vem do operador que iniciou o deploy. Preserve-a mesmo que o
# arquivo administrado na VPS contenha uma chave antiga com o mesmo nome.
operator_migration_approval_sha="${MIGRATION_APPROVAL_SHA:-}"
readonly operator_migration_approval_sha

state_dir="${DEPLOY_ENV_STATE_DIR:-.deploy/$environment}"
safe_state_path "$state_dir" || deploy_die "DEPLOY_ENV_STATE_DIR inseguro: $state_dir"
mkdir -p "$state_dir"
deploy_lock="$state_dir/deploy.lock"
readonly state_dir deploy_lock
if ! mkdir "$deploy_lock" 2>/dev/null; then
  printf '[deploy:%s] outro deploy esta ativo ou deixou lock em %s; remova-o somente apos investigar\n' "$environment" "$deploy_lock" >&2
  exit 2
fi

env_file=""
migration_lock_pid=""
migration_lock_log=""
migration_lock_owner_file="$state_dir/migrations/$tag/db-lock.owner"
migration_lock_release_request_file="$state_dir/migrations/$tag/db-lock.release-request"
migration_lock_released_file="$state_dir/migrations/$tag/db-lock.released"
migration_lock_container_id=""
candidate_image_refs=()
local_image_manifest_candidate=""
cleanup_deploy() {
  local status=$?
  trap - EXIT
  set +e
  if [[ -n "$migration_lock_pid" ]]; then
    kill "$migration_lock_pid" 2>/dev/null || true
    wait "$migration_lock_pid" 2>/dev/null || true
  fi
  if [[ -n "$migration_lock_log" ]]; then
    rm -f "$migration_lock_log"
  fi
  if [[ -n "$env_file" ]]; then
    rm -f "$env_file"
  fi
  if [[ -n "$local_image_manifest_candidate" ]]; then
    rm -f "$local_image_manifest_candidate"
  fi
  for candidate_image_ref in "${candidate_image_refs[@]-}"; do
    [[ -n "$candidate_image_ref" ]] || continue
    /usr/bin/env -i PATH="$PATH" HOME="${HOME:-/root}" TMPDIR="${TMPDIR:-/tmp}" LC_ALL=C \
      docker image rm "$candidate_image_ref" >/dev/null 2>&1 || true
  done
  rm -f "$deploy_lock/owner"
  rmdir "$deploy_lock" 2>/dev/null || true
  exit "$status"
}
trap cleanup_deploy EXIT
printf 'pid=%s\ntag=%s\nsource=%s\n' "$$" "$tag" "$(pwd -P)" > "$deploy_lock/owner"

# Todas as fases consomem o mesmo snapshot 0600; rotacao concorrente do
# arquivo administrado so passa a valer no proximo deploy.
env_file="$(mktemp "${TMPDIR:-/tmp}/suitee-deploy-env.XXXXXX")"
cp "$env_source_file" "$env_file"
chmod 600 "$env_file"
env_file="$(cd "$(dirname "$env_file")" && pwd -P)/$(basename "$env_file")"
readonly env_file

# O arquivo e tratado como dotenv literal. Nenhuma linha e executada como shell.
public_api_url="$(read_env_literal "$env_file" PUBLIC_API_URL "" true)"
public_frontend_url="$(read_env_literal "$env_file" PUBLIC_FRONTEND_URL "" true)"
supabase_public_url="$(read_env_literal "$env_file" SUPABASE_PUBLIC_URL "" false)"
if [[ -z "$supabase_public_url" ]]; then
  supabase_public_url="$(read_env_literal "$env_file" SUPABASE_URL "" true)"
fi
github_repository="$(read_env_literal "$env_file" GITHUB_REPOSITORY "${GITHUB_REPOSITORY:-suitee/local}" false)"
compose_project_name="$(read_env_literal "$env_file" COMPOSE_PROJECT_NAME "${COMPOSE_PROJECT_NAME:-suitee-$environment}" false)"

[[ "$public_api_url" =~ ^https://[A-Za-z0-9][A-Za-z0-9._:-]*(/[^[:space:]]*)?$ ]] || \
  deploy_die "PUBLIC_API_URL deve ser uma URL HTTPS literal"
[[ "$public_frontend_url" =~ ^https://[A-Za-z0-9][A-Za-z0-9._:-]*(/[^[:space:]]*)?$ ]] || \
  deploy_die "PUBLIC_FRONTEND_URL deve ser uma URL HTTPS literal"
[[ "$supabase_public_url" =~ ^https://[A-Za-z0-9][A-Za-z0-9._:-]*(/[^[:space:]]*)?$ ]] || \
  deploy_die "SUPABASE_PUBLIC_URL deve ser uma URL HTTPS publica"
[[ "$supabase_public_url" != *"?"* && "$supabase_public_url" != *"#"* ]] || \
  deploy_die "SUPABASE_PUBLIC_URL nao pode conter query string ou fragmento"

supabase_public_authority="${supabase_public_url#https://}"
supabase_public_authority="${supabase_public_authority%%/*}"
supabase_public_host="$supabase_public_authority"
supabase_public_port=""
if [[ "$supabase_public_authority" == *:* ]]; then
  supabase_public_port="${supabase_public_authority##*:}"
  supabase_public_host="${supabase_public_authority%:*}"
  [[ "$supabase_public_port" =~ ^[0-9]+$ ]] || \
    deploy_die "SUPABASE_PUBLIC_URL possui porta invalida"
  supabase_public_port_number=$((10#$supabase_public_port))
  (( supabase_public_port_number >= 1 && supabase_public_port_number <= 65535 )) || \
    deploy_die "SUPABASE_PUBLIC_URL possui porta fora do intervalo valido"
fi
supabase_public_host="$(printf '%s' "$supabase_public_host" | tr '[:upper:]' '[:lower:]')"
supabase_public_host="${supabase_public_host%.}"
[[ "$supabase_public_host" == *.* && "$supabase_public_host" != *:* ]] || \
  deploy_die "SUPABASE_PUBLIC_URL deve usar um hostname publico qualificado"
case "$supabase_public_host" in
  localhost|*.localhost|host.docker.internal|*.docker.internal|*.internal|*.local)
    deploy_die "SUPABASE_PUBLIC_URL nao pode apontar para um host local ou interno"
    ;;
esac
[[ ! "$supabase_public_host" =~ ^(0\.|10\.|127\.|169\.254\.|192\.168\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.|172\.(1[6-9]|2[0-9]|3[01])\.) ]] || \
  deploy_die "SUPABASE_PUBLIC_URL nao pode apontar para um host local ou interno"
[[ "$github_repository" =~ ^[a-z0-9_.-]+/[a-z0-9_.-]+$ ]] || \
  deploy_die "GITHUB_REPOSITORY invalido; esperado owner/repository em minusculas"
[[ "$compose_project_name" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || \
  deploy_die "COMPOSE_PROJECT_NAME invalido"
readonly public_api_url public_frontend_url supabase_public_url supabase_public_host github_repository compose_project_name

base_process_env=(
  /usr/bin/env -i
  PATH="$PATH"
  HOME="${HOME:-/root}"
  TMPDIR="${TMPDIR:-/tmp}"
  LC_ALL=C
)

compose_files=(-f docker-compose.prod.yml)
if [[ "$environment" == "beta" ]]; then
  compose_files+=(-f docker-compose.beta.yml)
fi
compose_files+=(-f docker-compose.hostinger-build.yml)

build_compose=(
  "${base_process_env[@]}"
  IMAGE_TAG="$candidate_image_tag"
  GITHUB_REPOSITORY="$github_repository"
  COMPOSE_PROJECT_NAME="$compose_project_name"
  DEPLOY_ENV="$environment"
  docker compose --env-file "$env_file" "${compose_files[@]}"
)
release_compose=(
  "${base_process_env[@]}"
  IMAGE_TAG="$local_image_tag"
  GITHUB_REPOSITORY="$github_repository"
  COMPOSE_PROJECT_NAME="$compose_project_name"
  DEPLOY_ENV="$environment"
  docker compose --env-file "$env_file" "${compose_files[@]}"
)
build_config_json="$("${build_compose[@]}" config --format json)"
release_config_json="$("${release_compose[@]}" config --format json)"
all_services=()
services=()
while IFS= read -r service; do
  [[ -n "$service" ]] || continue
  all_services+=("$service")
  candidate_service_image="$(compose_service_image "$build_config_json" "$service")"
  if [[ "$candidate_service_image" == "ghcr.io/${github_repository}/"* ]]; then
    services+=("$service")
  fi
done < <("${build_compose[@]}" config --services)
(( ${#services[@]} > 0 )) || deploy_die "Compose nao possui servicos proprios para build"
migration_gate_env=(
  "${base_process_env[@]}"
  MIGRATION_STATE_DIR="$state_dir/migrations"
  MIGRATION_DIR="supabase/migrations"
  MIGRATION_APPROVAL_SHA="$operator_migration_approval_sha"
  MIGRATION_RUN_ID="$migration_run_id"
)

printf '[deploy:%s] validando Compose\n' "$environment"
"${build_compose[@]}" config --quiet

printf '[deploy:%s] executando preflight de migrations para %s\n' "$environment" "$tag"
"${migration_gate_env[@]}" bash scripts/deployment/migration-gate.sh preflight "$env_file" "$tag"

printf '[deploy:%s] construindo %d imagens sequencialmente\n' "$environment" "${#services[@]}"
local_image_manifest="$state_dir/state/releases/$tag/local-images.tsv"
local_image_manifest_dir="$(dirname "$local_image_manifest")"
mkdir -p "$local_image_manifest_dir"
chmod 700 "$state_dir/state" "$state_dir/state/releases" "$local_image_manifest_dir"
local_image_manifest_candidate="$(mktemp "$local_image_manifest_dir/.local-images.XXXXXX")"
for service in "${services[@]}"; do
  candidate_image_ref="$(compose_service_image "$build_config_json" "$service")"
  final_image_ref="$(compose_service_image "$release_config_json" "$service")"
  [[ -n "$candidate_image_ref" && "$candidate_image_ref" != *$'\n'* && \
     -n "$final_image_ref" && "$final_image_ref" != *$'\n'* && \
     "$candidate_image_ref" == *":$candidate_image_tag" && \
     "$final_image_ref" == *":$local_image_tag" ]] || \
    deploy_die "referencia de imagem invalida para $service"
  candidate_image_refs+=("$candidate_image_ref")
  printf '[deploy:%s] build %s\n' "$environment" "$service"
  "${build_compose[@]}" build "$service"
  image_id="$("${base_process_env[@]}" docker image inspect --format '{{.Id}}' "$candidate_image_ref")"
  [[ "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || \
    deploy_die "imagem construida sem ID sha256 valido para $service"
  printf '%s\t%s\t%s\n' "$service" "$final_image_ref" "$image_id" >> "$local_image_manifest_candidate"
done

for service in "${all_services[@]}"; do
  built_service=false
  for own_service in "${services[@]}"; do
    if [[ "$service" == "$own_service" ]]; then
      built_service=true
      break
    fi
  done
  [[ "$built_service" == false ]] || continue
  final_image_ref="$(compose_service_image "$release_config_json" "$service")"
  [[ -n "$final_image_ref" && "$final_image_ref" != *$'\n'* ]] || \
    deploy_die "referencia de infraestrutura invalida para $service"
  printf '[deploy:%s] pull/freeze %s\n' "$environment" "$service"
  "${release_compose[@]}" pull "$service"
  image_id="$("${base_process_env[@]}" docker image inspect --format '{{.Id}}' "$final_image_ref")"
  [[ "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || \
    deploy_die "imagem de infraestrutura sem ID sha256 valido para $service"
  printf '%s\t%s\t%s\n' "$service" "$final_image_ref" "$image_id" >> "$local_image_manifest_candidate"
done
chmod 600 "$local_image_manifest_candidate"
duplicate_service="$(cut -f1 "$local_image_manifest_candidate" | sort | uniq -d | head -n 1)"
[[ -z "$duplicate_service" ]] || deploy_die "servico duplicado no manifesto local: $duplicate_service"
duplicate_image_ref="$(awk -F '\t' 'seen[$2] && seen[$2] != $3 { print $2; exit } { seen[$2] = $3 }' "$local_image_manifest_candidate")"
[[ -z "$duplicate_image_ref" ]] || \
  deploy_die "referencia final duplicada aponta para IDs diferentes: $duplicate_image_ref"
while IFS=$'\t' read -r service final_image_ref image_id extra; do
  [[ -n "$service" && -n "$final_image_ref" && "$image_id" =~ ^sha256:[0-9a-f]{64}$ && -z "${extra:-}" ]] || \
    deploy_die "manifesto local de imagens invalido para $tag"
  if [[ "$final_image_ref" != *"@sha256:"* ]]; then
    "${base_process_env[@]}" docker image tag "$image_id" "$final_image_ref"
  fi
  [[ "$("${base_process_env[@]}" docker image inspect --format '{{.Id}}' "$final_image_ref")" == "$image_id" ]] || \
    deploy_die "tag final nao corresponde ao digest registrado para $service"
done < "$local_image_manifest_candidate"
if [[ -f "$local_image_manifest" ]]; then
  cmp -s "$local_image_manifest_candidate" "$local_image_manifest" || \
    deploy_die "rebuild da mesma release produziu imagens divergentes; use uma nova SHA"
  rm -f "$local_image_manifest_candidate"
else
  mv "$local_image_manifest_candidate" "$local_image_manifest"
fi
for candidate_image_ref in "${candidate_image_refs[@]}"; do
  "${base_process_env[@]}" docker image rm "$candidate_image_ref" >/dev/null 2>&1 || true
done
candidate_image_refs=()

start_migration_lock() {
  local deadline
  migration_lock_log="$(mktemp "${TMPDIR:-/tmp}/suitee-migration-lock.XXXXXX")"
  "${migration_gate_env[@]}" bash scripts/deployment/migration-gate.sh hold-lock "$env_file" "$tag" > "$migration_lock_log" 2>&1 &
  migration_lock_pid=$!
  deadline=$((SECONDS + 130))
  while (( SECONDS < deadline )); do
    if grep -Fq 'MIGRATION_DB_LOCK_ACQUIRED' "$migration_lock_log" && migration_lock_is_valid; then
      return 0
    fi
    if ! kill -0 "$migration_lock_pid" 2>/dev/null; then
      sed -n '1,160p' "$migration_lock_log" >&2
      deploy_die "nao foi possivel adquirir o advisory lock de migrations"
    fi
    sleep 1
  done
  deploy_die "timeout aguardando o advisory lock de migrations"
}

assert_migration_lock() {
  if ! migration_lock_is_valid; then
    sed -n '1,160p' "$migration_lock_log" >&2
    printf '[deploy:%s] advisory lock de migrations foi perdido\n' "$environment" >&2
    return 1
  fi
}

migration_lock_is_valid() {
  local owner_line_count owner_container running
  [[ -n "$migration_lock_pid" ]] || return 1
  kill -0 "$migration_lock_pid" 2>/dev/null || return 1
  [[ -s "$migration_lock_owner_file" ]] || return 1
  owner_line_count="$(wc -l < "$migration_lock_owner_file" | tr -d ' ')"
  [[ "$owner_line_count" == 4 ]] || return 1
  grep -Fxq "pid=$migration_lock_pid" "$migration_lock_owner_file" || return 1
  grep -Fxq "run=$migration_run_id" "$migration_lock_owner_file" || return 1
  grep -Fxq "release=$tag" "$migration_lock_owner_file" || return 1
  owner_container="$(sed -n 's/^container=//p' "$migration_lock_owner_file")"
  [[ "$owner_container" =~ ^[0-9a-f]{64}$ ]] || return 1
  running="$("${base_process_env[@]}" docker inspect --format '{{.State.Running}}' "$owner_container" 2>/dev/null || true)"
  [[ "$running" == true ]] || return 1
  migration_lock_container_id="$owner_container"
}

stop_migration_phase_containers() {
  local container_ids container_id
  container_ids="$("${base_process_env[@]}" docker ps -q \
    --filter "label=com.suitee.migration-release=$tag" \
    --filter "label=com.suitee.migration-run=$migration_run_id" 2>/dev/null || true)"
  while IFS= read -r container_id; do
    [[ -n "$container_id" ]] || continue
    "${base_process_env[@]}" docker rm -f "$container_id" >/dev/null 2>&1 || true
  done <<< "$container_ids"
}

run_with_migration_lock() {
  local command_pid command_status attempt

  set -m
  "$@" &
  command_pid=$!
  set +m
  while kill -0 "$command_pid" 2>/dev/null; do
    if ! migration_lock_is_valid; then
      printf '[deploy:%s] advisory lock perdido durante fase critica; abortando PID %s\n' \
        "$environment" "$command_pid" >&2
      kill -TERM -- "-$command_pid" 2>/dev/null || true
      stop_migration_phase_containers
      for attempt in 1 2 3 4 5; do
        kill -0 -- "-$command_pid" 2>/dev/null || break
        sleep 1
      done
      if kill -0 -- "-$command_pid" 2>/dev/null; then
        kill -KILL -- "-$command_pid" 2>/dev/null || true
      fi
      wait "$command_pid" 2>/dev/null || true
      return 1
    fi
    sleep 1
  done

  if wait "$command_pid"; then
    command_status=0
  else
    command_status=$?
  fi
  (( command_status == 0 )) || return "$command_status"
  assert_migration_lock
}

release_migration_lock() {
  local request_tmp holder_pid holder_status running

  assert_migration_lock
  holder_pid="$migration_lock_pid"
  request_tmp="$(mktemp "$(dirname "$migration_lock_release_request_file")/.release-request.XXXXXX")"
  cp "$migration_lock_owner_file" "$request_tmp"
  chmod 600 "$request_tmp"
  mv "$request_tmp" "$migration_lock_release_request_file"
  if wait "$holder_pid"; then
    holder_status=0
  else
    holder_status=$?
  fi
  (( holder_status == 0 )) || deploy_die "holder falhou ao liberar o advisory lock de forma controlada"
  [[ -s "$migration_lock_released_file" ]] && \
    cmp -s "$migration_lock_release_request_file" "$migration_lock_released_file" || \
    deploy_die "ack de liberacao do advisory lock ausente ou divergente"
  [[ ! -e "$migration_lock_owner_file" ]] || deploy_die "owner do advisory lock persistiu apos liberacao"
  running="$("${base_process_env[@]}" docker inspect --format '{{.State.Running}}' "$migration_lock_container_id" 2>/dev/null || true)"
  [[ "$running" != true ]] || deploy_die "container ainda detem advisory lock apos ack"
  migration_lock_pid=""
  printf '[deploy:%s] advisory lock liberado de forma controlada\n' "$environment"
}

merged_compose="$state_dir/docker-compose.$environment.yml"
"${release_compose[@]}" config --no-interpolate > "$merged_compose"
release_base_env=(
  COMPOSE_FILE="$merged_compose"
  COMPOSE_ENV_FILE="$env_file"
  COMPOSE_ENV_SOURCE_FILE="$env_source_file"
  COMPOSE_PROJECT_DIRECTORY="$(pwd -P)"
  COMPOSE_PROJECT_NAME="$compose_project_name"
  DEPLOY_ENV="$environment"
  DEPLOY_STATE_DIR="$state_dir/state"
  DEPLOY_IMAGE_MODE=local
  GITHUB_REPOSITORY="$github_repository"
  MIGRATION_VERIFIED_FILE="$state_dir/migrations/$tag/verified.sha256"
  DEPLOY_LOCK_OWNER_FILE="$deploy_lock/owner"
  DEPLOY_LOCK_OWNER_PID="$$"
)

printf '[deploy:%s] validando release e rollback antes do apply de migrations\n' "$environment"
"${base_process_env[@]}" "${release_base_env[@]}" \
  scripts/deployment/release.sh preflight-deploy "$tag"

printf '[deploy:%s] adquirindo lock compartilhado de migrations\n' "$environment"
start_migration_lock
assert_migration_lock

release_env=(
  "${release_base_env[@]}"
  MIGRATION_DB_LOCK_OWNER_FILE="$migration_lock_owner_file"
  MIGRATION_DB_LOCK_OWNER_PID="$migration_lock_pid"
  MIGRATION_DB_LOCK_RELEASED_FILE="$migration_lock_released_file"
  MIGRATION_RUN_ID="$migration_run_id"
)

printf '[deploy:%s] aplicando migrations aprovadas para %s\n' "$environment" "$tag"
run_with_migration_lock \
  "${migration_gate_env[@]}" bash scripts/deployment/migration-gate.sh apply "$env_file" "$tag"

rollback() {
  local pending
  pending="$(tr -d '\r\n' < "$state_dir/state/pending-sha" 2>/dev/null || true)"
  if [[ "$pending" != "$tag" ]]; then
    printf '[deploy:%s] falha antes de registrar a release %s como pendente; rollback ignorado\n' "$environment" "$tag" >&2
    return 0
  fi
  printf '[deploy:%s] falha detectada; tentando rollback\n' "$environment" >&2
  "${base_process_env[@]}" "${release_env[@]}" scripts/deployment/release.sh rollback || true
}
trap rollback ERR

run_with_migration_lock \
  "${base_process_env[@]}" "${release_env[@]}" scripts/deployment/release.sh deploy "$tag"
run_with_migration_lock "${base_process_env[@]}" \
  SMOKE_API_URL="$public_api_url" \
  SMOKE_FRONTEND_URL="$public_frontend_url" \
  DEPLOY_ENV="$environment" scripts/deployment/smoke-production.sh
printf '[deploy:%s] verificando ledger de migrations para %s\n' "$environment" "$tag"
run_with_migration_lock \
  "${migration_gate_env[@]}" bash scripts/deployment/migration-gate.sh verify "$env_file" "$tag"
run_with_migration_lock \
  "${base_process_env[@]}" "${release_env[@]}" scripts/deployment/release.sh promote "$tag"
release_migration_lock
"${base_process_env[@]}" "${release_env[@]}" scripts/deployment/release.sh confirm-promote "$tag"
trap - ERR

printf '[deploy:%s] release %s promovida\n' "$environment" "$tag"
