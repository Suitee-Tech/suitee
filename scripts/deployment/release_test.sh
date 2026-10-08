#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

mkdir -p "$tmp_dir/work"
touch "$tmp_dir/work/docker-compose.prod.yml"
mkdir -p "$tmp_dir/admin" "$tmp_dir/snapshots"

docker() {
  printf '%s|%s\n' "${IMAGE_TAG:-none}" "$*" >> "$DOCKER_CALL_LOG"

  if [[ "${1:-}" == image && "${2:-}" == inspect ]]; then
    image_ref="${*: -1}"
    if [[ "$image_ref" =~ ^sha256:[0-9a-f]{64}$ ]]; then
      printf '%s\n' "$image_ref"
    else
      awk -F '\t' -v wanted="$image_ref" '$1 == wanted { value=$2 } END { print value }' "$DOCKER_IMAGE_STATE"
    fi
  elif [[ "${1:-}" == image && "${2:-}" == tag ]]; then
    printf '%s\t%s\n' "${4:?}" "${3:?}" >> "$DOCKER_IMAGE_STATE"
  elif [[ "${1:-}" == "compose" ]]; then
    case "$*" in
      *"config --services"*) printf 'gateway\n' ;;
      *"config --format json"*) printf '{"services":{"gateway":{"image":"ghcr.io/%s/toca-gateway:%s"}}}\n' "$GITHUB_REPOSITORY" "$IMAGE_TAG" ;;
      *"ps -q gateway"*) printf 'fake-container-id\n' ;;
      *"logs"*) : ;;
      *) : ;;
    esac
  elif [[ "${1:-}" == "inspect" ]]; then
    if [[ "$*" == *"{{.Image}}"* ]]; then
      image_ref="ghcr.io/$GITHUB_REPOSITORY/toca-gateway:${IMAGE_TAG:-${ACTIVE_IMAGE_TAG:?}}"
      image_id="$(awk -F '\t' -v wanted="$image_ref" '$1 == wanted { value=$2 } END { print value }' "$DOCKER_IMAGE_STATE")"
      if [[ -z "$image_id" ]]; then
        image_id="sha256:$(printf '%s' "$image_ref" | shasum -a 256 | awk '{print $1}')"
      fi
      printf '%s\n' "$image_id"
    elif [[ "$*" == *".State.Running"* ]]; then
      printf 'true\n'
    else
      printf 'healthy\n'
    fi
  fi
}
export -f docker

export DOCKER_CALL_LOG="$tmp_dir/docker.log"
export DOCKER_IMAGE_STATE="$tmp_dir/docker-images.tsv"
: > "$DOCKER_IMAGE_STATE"
export COMPOSE_FILE="$tmp_dir/work/docker-compose.prod.yml"
export DEPLOY_STATE_DIR="$tmp_dir/work/.deploy"
export GITHUB_REPOSITORY="graphify-labs/graphify"
export MIGRATION_DB_LOCK_OWNER_FILE="$tmp_dir/migration-db-lock.owner"
export DEPLOY_LOCK_OWNER_FILE="$tmp_dir/deploy-lock.owner"
export DEPLOY_LOCK_OWNER_PID="$$"
printf 'pid=%s\n' "$$" > "$DEPLOY_LOCK_OWNER_FILE"

sha_a="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
sha_b="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
sha_c="cccccccccccccccccccccccccccccccccccccccc"
admin_dir="$(cd "$tmp_dir/admin" && pwd -P)"
snapshots_dir="$(cd "$tmp_dir/snapshots" && pwd -P)"
stable_env_a="$admin_dir/prod-a.env"
stable_env_b="$admin_dir/prod-b.env"
stable_env_c="$admin_dir/prod-c.env"
snapshot_env_a="$snapshots_dir/prod-a.env"
snapshot_env_b="$snapshots_dir/prod-b.env"
snapshot_env_c="$snapshots_dir/prod-c.env"
printf 'RELEASE=a\n' > "$stable_env_a"
printf 'RELEASE=b\n' > "$stable_env_b"
printf 'RELEASE=c\n' > "$stable_env_c"
cp "$stable_env_a" "$snapshot_env_a"
cp "$stable_env_b" "$snapshot_env_b"
cp "$stable_env_c" "$snapshot_env_c"

set_migration_evidence() {
  local sha="$1"
  local evidence_dir="$tmp_dir/migrations/$sha"
  mkdir -p "$evidence_dir"
  printf '%064d\n' 0 > "$evidence_dir/apply.sha256"
  cp "$evidence_dir/apply.sha256" "$evidence_dir/verified.sha256"
  export MIGRATION_VERIFIED_FILE="$evidence_dir/verified.sha256"
}

promote_with_controlled_lock_release() {
  local sha="$1"
  local holder_pid container_id request_file

  sleep 30 &
  holder_pid=$!
  container_id="$(printf '%064d' 4)"
  export MIGRATION_DB_LOCK_OWNER_PID="$holder_pid"
  export MIGRATION_RUN_ID="release-test-${sha:0:12}"
  export MIGRATION_DB_LOCK_RELEASED_FILE="$tmp_dir/migrations/$sha/db-lock.released"
  request_file="$tmp_dir/migrations/$sha/db-lock.release-request"
  printf 'pid=%s\ncontainer=%s\nrun=%s\nrelease=%s\n' \
    "$holder_pid" "$container_id" "$MIGRATION_RUN_ID" "$sha" > "$MIGRATION_DB_LOCK_OWNER_FILE"
  "$script_dir/release.sh" promote "$sha"
  kill "$holder_pid"
  wait "$holder_pid" 2>/dev/null || true
  rm -f "$MIGRATION_DB_LOCK_OWNER_FILE"
  printf 'pid=%s\ncontainer=%s\nrun=%s\nrelease=%s\n' \
    "$holder_pid" "$container_id" "$MIGRATION_RUN_ID" "$sha" > "$request_file"
  cp "$request_file" "$MIGRATION_DB_LOCK_RELEASED_FILE"
  "$script_dir/release.sh" confirm-promote "$sha"
}

COMPOSE_ENV_FILE="$snapshot_env_a" COMPOSE_ENV_SOURCE_FILE="$stable_env_a" \
  "$script_dir/release.sh" deploy "$sha_a"
grep -Fq "compose --env-file $snapshot_env_a " "$DOCKER_CALL_LOG" || {
  printf 'release_test: deploy atual nao usou COMPOSE_ENV_FILE\n' >&2
  sed -n '1,80p' "$DOCKER_CALL_LOG" >&2
  exit 1
}
[[ "$(<"$DEPLOY_STATE_DIR/releases/$sha_a/compose-env-file.path")" == "$stable_env_a" ]] || {
  printf 'release_test: metadata nao preservou o caminho estavel do env\n' >&2
  exit 1
}
if MIGRATION_VERIFIED_FILE= "$script_dir/release.sh" promote "$sha_a" >/dev/null 2>&1; then
  printf 'release_test: promote sem evidencia de migration deveria falhar\n' >&2
  exit 1
fi
set_migration_evidence "$sha_a"
promote_with_controlled_lock_release "$sha_a"
[[ "$(<"$DEPLOY_STATE_DIR/current-sha")" == "$sha_a" ]]

# Falha antes da promocao: rollback automatico deve usar a release verificada.
# Uma release legada sem o proprio Compose nao pode ser reconstruida a partir
# do arquivo novo nem virar alvo de rollback rotulado incorretamente.
mv "$DEPLOY_STATE_DIR/releases/$sha_a/docker-compose.prod.yml" \
  "$DEPLOY_STATE_DIR/releases/$sha_a/docker-compose.prod.yml.missing"
if COMPOSE_ENV_FILE="$snapshot_env_b" COMPOSE_ENV_SOURCE_FILE="$stable_env_b" \
  "$script_dir/release.sh" deploy "$sha_b" >/dev/null 2>&1; then
  printf 'release_test: current sem snapshot Compose deveria bloquear deploy\n' >&2
  exit 1
fi
[[ ! -e "$DEPLOY_STATE_DIR/pending-sha" ]] || {
  printf 'release_test: falha de contexto legado nao pode criar pending\n' >&2
  exit 1
}
mv "$DEPLOY_STATE_DIR/releases/$sha_a/docker-compose.prod.yml.missing" \
  "$DEPLOY_STATE_DIR/releases/$sha_a/docker-compose.prod.yml"

# Simula o primeiro rollout do protocolo novo sobre estado legado sem metadata.
rm -f "$DEPLOY_STATE_DIR/releases/$sha_a/compose-env-file.path"
COMPOSE_ENV_FILE="$snapshot_env_b" COMPOSE_ENV_SOURCE_FILE="$stable_env_b" \
  "$script_dir/release.sh" deploy "$sha_b"
[[ "$(<"$DEPLOY_STATE_DIR/releases/$sha_a/compose-env-file.path")" == "$stable_env_b" ]] || {
  printf 'release_test: deploy nao preencheu metadata legada da release atual\n' >&2
  exit 1
}
if COMPOSE_ENV_FILE="$snapshot_env_c" COMPOSE_ENV_SOURCE_FILE="$stable_env_c" \
  "$script_dir/release.sh" deploy "$sha_c" >/dev/null 2>&1; then
  printf 'release_test: deploy concorrente deveria ter falhado\n' >&2
  exit 1
fi
[[ "$(<"$DEPLOY_STATE_DIR/pending-sha")" == "$sha_b" ]]
: > "$DOCKER_CALL_LOG"
COMPOSE_ENV_FILE="$snapshot_env_b" "$script_dir/release.sh" rollback
[[ "$(<"$DEPLOY_STATE_DIR/current-sha")" == "$sha_a" ]]
[[ ! -e "$DEPLOY_STATE_DIR/pending-sha" ]]
grep -Fq "compose --env-file $snapshot_env_b " "$DOCKER_CALL_LOG" || {
  printf 'release_test: rollback automatico nao reutilizou o snapshot da execucao\n' >&2
  exit 1
}

# Depois de promover B, rollback manual sem argumento deve voltar para A.
COMPOSE_ENV_FILE="$snapshot_env_b" COMPOSE_ENV_SOURCE_FILE="$stable_env_b" \
  "$script_dir/release.sh" deploy "$sha_b"
set_migration_evidence "$sha_b"
promote_with_controlled_lock_release "$sha_b"
[[ "$(<"$DEPLOY_STATE_DIR/previous-sha")" == "$sha_a" ]]
: > "$DOCKER_CALL_LOG"
"$script_dir/release.sh" rollback
[[ "$(<"$DEPLOY_STATE_DIR/current-sha")" == "$sha_a" ]]
[[ "$(<"$DEPLOY_STATE_DIR/previous-sha")" == "$sha_b" ]]
grep -Fq "compose --env-file $stable_env_b " "$DOCKER_CALL_LOG" || {
  printf 'release_test: rollback posterior nao usou o env administrado registrado\n' >&2
  exit 1
}

# O pipeline direto da Hostinger constroi as imagens na VPS e nao pode tentar
# baixa-las de um registry indisponivel.
: > "$DOCKER_CALL_LOG"
image_id_c="sha256:$(printf '%064d' 3)"
mkdir -p "$DEPLOY_STATE_DIR/releases/$sha_c"
printf '%s\t%s\t%s\n' gateway \
  "ghcr.io/$GITHUB_REPOSITORY/toca-gateway:${sha_c}-prod" "$image_id_c" \
  > "$DEPLOY_STATE_DIR/releases/$sha_c/local-images.tsv"
DEPLOY_IMAGE_MODE=local DEPLOY_ENV=prod COMPOSE_ENV_FILE="$snapshot_env_c" COMPOSE_ENV_SOURCE_FILE="$stable_env_c" \
  "$script_dir/release.sh" preflight-deploy "$sha_c"
[[ -s "$DEPLOY_STATE_DIR/releases/$sha_a/local-images.tsv" ]] || {
  printf 'release_test: preflight nao congelou manifesto local da current legada\n' >&2
  exit 1
}
DEPLOY_IMAGE_MODE=local DEPLOY_ENV=prod COMPOSE_ENV_FILE="$snapshot_env_c" COMPOSE_ENV_SOURCE_FILE="$stable_env_c" \
  "$script_dir/release.sh" deploy "$sha_c"
if grep -q 'compose.* pull ' "$DOCKER_CALL_LOG"; then
  printf 'release_test: modo local nao deveria executar pull\n' >&2
  exit 1
fi
set_migration_evidence "$sha_c"
DEPLOY_IMAGE_MODE=local DEPLOY_ENV=prod promote_with_controlled_lock_release "$sha_c"

: > "$DOCKER_CALL_LOG"
DEPLOY_ENV_STATE_DIR="$(dirname "$DEPLOY_STATE_DIR")" DEPLOY_IMAGE_MODE=local \
  "$script_dir/release-with-lock.sh" prod rollback
grep -q "${sha_a}-prod|compose" "$DOCKER_CALL_LOG" || {
  printf 'release_test: rollback manual local nao restaurou tag isolada do ambiente\n' >&2
  exit 1
}

if DEPLOY_LOCK_OWNER_FILE= DEPLOY_LOCK_OWNER_PID= \
  "$script_dir/release.sh" rollback "$sha_c" >/dev/null 2>&1; then
  printf 'release_test: mutacao sem deploy.lock deveria falhar\n' >&2
  exit 1
fi
printf 'release_test: OK\n'

# O gate de health precisa respeitar o start_period declarado no Compose: o
# ClamAV declara 600s (baixa o banco de assinaturas) e o prazo fixo de 300s
# fazia o deploy morrer no gate e voltar a release mesmo com a aplicação no ar.
# A função é extraída do script e exercitada aqui (o teste roda o release.sh em
# subprocesso, então sourcing não serve).
parse_test_go_duration() {
  local fonte
  fonte="$(sed -n '/^parse_go_duration_seconds()/,/^}/p' "$script_dir/release.sh")"
  if [[ -z "$fonte" ]]; then
    printf 'parse_go_duration_seconds não encontrada em release.sh\n' >&2
    return 1
  fi
  # shellcheck disable=SC1090
  eval "$fonte"

  local casos=("10m0s:600" "600s:600" "30s:30" "1h30m:5400" "1m30s:90" "0s:0" "2m:120" "ms:0" ":0")
  local caso esperado obtido
  for caso in "${casos[@]}"; do
    esperado="${caso##*:}"
    obtido="$(parse_go_duration_seconds "${caso%%:*}")"
    if [[ "$obtido" != "$esperado" ]]; then
      printf 'parse_go_duration_seconds(%s) = %s, esperado %s\n' "${caso%%:*}" "$obtido" "$esperado" >&2
      return 1
    fi
  done
}

if ! parse_test_go_duration; then
  printf 'release_test: FALHA na conversão de duração\n' >&2
  exit 1
fi

# Rollback que falha no meio (ex.: gate de health do clamav) precisa limpar a
# pendência; senão o próximo deploy é recusado com "release pendente/promovendo
# existente" e o pipeline trava até limpeza manual — foi o que aconteceu em
# produção em 2026-10-08.
rollback_falho_limpa_pendencia() {
  local sha_ativa="$sha_c"
  local sha_falha='eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
  printf '%s\n' "$sha_ativa" > "$DEPLOY_STATE_DIR/current-sha"
  printf '%s\n' "$sha_ativa" > "$DEPLOY_STATE_DIR/pending-previous-sha"
  printf '%s\n' "$sha_falha" > "$DEPLOY_STATE_DIR/pending-sha"

  # alvo sem Compose próprio: o apply_release falha e o rollback não conclui
  "$script_dir/release.sh" rollback "$sha_falha" >/dev/null 2>&1 || true

  if [[ -s "$DEPLOY_STATE_DIR/pending-sha" || -s "$DEPLOY_STATE_DIR/pending-previous-sha" ]]; then
    printf 'pendência continuou gravada após rollback falho\n' >&2
    return 1
  fi
}

if ! rollback_falho_limpa_pendencia; then
  printf 'release_test: FALHA ao limpar pendência após rollback falho\n' >&2
  exit 1
fi

printf 'release_test: OK (duração do healthcheck e rollback falho)\n'
