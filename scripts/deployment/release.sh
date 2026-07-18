#!/usr/bin/env bash
set -euo pipefail

# Gerencia releases imutaveis do Compose na VPS.
#
# Uso:
#   GITHUB_REPOSITORY=org/repo ./scripts/deployment/release.sh deploy <sha>
#   DEPLOY_IMAGE_MODE=local ... # imagens ja construidas na propria VPS
#   GITHUB_REPOSITORY=org/repo ./scripts/deployment/release.sh promote <sha>
#   GITHUB_REPOSITORY=org/repo ./scripts/deployment/release.sh rollback [sha]
#   ./scripts/deployment/release.sh status

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
COMPOSE_PROJECT_DIRECTORY="${COMPOSE_PROJECT_DIRECTORY:-$(pwd -P)}"
DEPLOY_STATE_DIR="${DEPLOY_STATE_DIR:-.deploy}"
DEPLOY_HEALTH_TIMEOUT_SECONDS="${DEPLOY_HEALTH_TIMEOUT_SECONDS:-300}"
DEPLOY_HEALTH_INTERVAL_SECONDS="${DEPLOY_HEALTH_INTERVAL_SECONDS:-5}"
DEPLOY_IMAGE_MODE="${DEPLOY_IMAGE_MODE:-registry}"

CURRENT_FILE="$DEPLOY_STATE_DIR/current-sha"
PREVIOUS_FILE="$DEPLOY_STATE_DIR/previous-sha"
PENDING_FILE="$DEPLOY_STATE_DIR/pending-sha"
PENDING_PREVIOUS_FILE="$DEPLOY_STATE_DIR/pending-previous-sha"

log() {
  printf '[release] %s\n' "$*"
}

die() {
  printf '[release] ERRO: %s\n' "$*" >&2
  exit 1
}

validate_tag() {
  local tag="${1:-}"
  [[ "$tag" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{6,127}$ ]] || \
    die "tag de imagem invalida: use uma SHA ou Docker tag entre 7 e 128 caracteres"
}

validate_repository() {
  local repository="${1:-}"
  [[ "$repository" =~ ^[a-z0-9_.-]+/[a-z0-9_.-]+$ ]] || \
    die "GITHUB_REPOSITORY invalido; esperado owner/repository em minusculas"
}

read_state() {
  local file="$1"
  if [[ -s "$file" ]]; then
    tr -d '\r\n' < "$file"
  fi
}

write_state() {
  local file="$1"
  local value="$2"
  local tmp

  mkdir -p "$DEPLOY_STATE_DIR"
  chmod 700 "$DEPLOY_STATE_DIR"
  tmp="$(mktemp "$DEPLOY_STATE_DIR/.state.XXXXXX")"
  printf '%s\n' "$value" > "$tmp"
  chmod 600 "$tmp"
  mv -f "$tmp" "$file"
}

clear_pending() {
  rm -f "$PENDING_FILE" "$PENDING_PREVIOUS_FILE"
}

compose() {
  IMAGE_TAG="$ACTIVE_TAG" \
    GITHUB_REPOSITORY="$GITHUB_REPOSITORY" \
    docker compose --project-directory "$COMPOSE_PROJECT_DIRECTORY" \
      -f "$ACTIVE_COMPOSE_FILE" "$@"
}

release_compose_file() {
  local tag="$1"
  printf '%s/releases/%s/docker-compose.prod.yml' "$DEPLOY_STATE_DIR" "$tag"
}

snapshot_compose() {
  local tag="$1"
  local snapshot

  snapshot="$(release_compose_file "$tag")"
  mkdir -p "$(dirname "$snapshot")"
  chmod 700 "$DEPLOY_STATE_DIR/releases" "$(dirname "$snapshot")"
  cp "$COMPOSE_FILE" "$snapshot"
  chmod 600 "$snapshot"
  log "Compose da release preservado em $snapshot"
}

pull_release_images() {
  local service image
  local -a release_services=()

  while IFS= read -r service; do
    [[ -n "$service" ]] || continue
    image="$(compose config --images "$service")"
    if [[ "$image" == "ghcr.io/${GITHUB_REPOSITORY}/"* ]]; then
      [[ "$image" == *":${ACTIVE_TAG}" ]] || \
        die "servico $service nao usa a tag imutavel ${ACTIVE_TAG}: $image"
      release_services+=("$service")
    fi
  done < <(compose config --services)

  (( ${#release_services[@]} > 0 )) || \
    die "nenhum servico proprio encontrado no Compose"
  log "baixando ${#release_services[@]} imagens proprias; imagens de infraestrutura permanecem fixas"
  compose pull "${release_services[@]}"
}

prepare_release_images() {
  case "$DEPLOY_IMAGE_MODE" in
    registry)
      pull_release_images
      ;;
    local)
      log "modo local: usando imagens construidas nesta VPS para a tag $ACTIVE_TAG"
      ;;
    *)
      die "DEPLOY_IMAGE_MODE invalido: use registry ou local"
      ;;
  esac
}

dump_diagnostics() {
  log "estado dos containers"
  compose ps || true
  log "ultimas 200 linhas de log"
  compose logs --tail=200 || true
}

wait_for_stack() {
  local deadline=$((SECONDS + DEPLOY_HEALTH_TIMEOUT_SECONDS))
  local service cid running health
  local all_ready

  while (( SECONDS < deadline )); do
    all_ready=true

    while IFS= read -r service; do
      [[ -n "$service" ]] || continue
      cid="$(compose ps -q "$service" 2>/dev/null || true)"
      if [[ -z "$cid" ]]; then
        log "$service ainda nao possui container"
        all_ready=false
        continue
      fi

      running="$(docker inspect --format '{{.State.Running}}' "$cid" 2>/dev/null || true)"
      health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null || true)"

      if [[ "$running" != "true" ]]; then
        log "$service ainda nao esta em execucao"
        all_ready=false
      elif [[ "$health" == "starting" ]]; then
        log "$service aguarda healthcheck"
        all_ready=false
      elif [[ "$health" == "unhealthy" ]]; then
        log "$service reportou unhealthy"
        all_ready=false
      elif [[ "$health" != "healthy" && "$health" != "none" ]]; then
        log "$service retornou estado de health inesperado: ${health:-desconhecido}"
        all_ready=false
      fi
    done < <(compose config --services)

    if [[ "$all_ready" == "true" ]]; then
      log "todos os servicos estao running/healthy"
      return 0
    fi

    sleep "$DEPLOY_HEALTH_INTERVAL_SECONDS"
  done

  dump_diagnostics
  die "stack nao ficou pronta em ${DEPLOY_HEALTH_TIMEOUT_SECONDS}s"
}

apply_release() {
  local tag="$1"
  local snapshot
  local release_started_at
  local recent_logs
  ACTIVE_TAG="$tag"
  export ACTIVE_TAG

  validate_tag "$tag"
  validate_repository "${GITHUB_REPOSITORY:-}"
  [[ -f "$COMPOSE_FILE" ]] || die "compose nao encontrado: $COMPOSE_FILE"

  snapshot="$(release_compose_file "$tag")"
  if [[ -f "$snapshot" ]]; then
    ACTIVE_COMPOSE_FILE="$snapshot"
  else
    ACTIVE_COMPOSE_FILE="$COMPOSE_FILE"
    log "snapshot de Compose ausente para $tag; usando $COMPOSE_FILE"
  fi
  export ACTIVE_COMPOSE_FILE
  release_started_at="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"

  log "validando Compose para a tag $tag ($ACTIVE_COMPOSE_FILE)"
  compose config --quiet

  prepare_release_images

  log "aplicando release $tag"
  compose up -d --remove-orphans
  wait_for_stack

  if ! recent_logs="$(compose logs --since "$release_started_at" 2>&1)"; then
    dump_diagnostics
    die "nao foi possivel ler os logs da release"
  fi
  if grep -Eiq '(^|[^[:alpha:]])(panic|fatal)([^[:alpha:]]|$)' <<< "$recent_logs"; then
    dump_diagnostics
    die "padrao panic/fatal detectado nos logs da release"
  fi
}

deploy_release() {
  local target="$1"
  local current existing_pending

  validate_tag "$target"
  [[ -f "$COMPOSE_FILE" ]] || die "compose nao encontrado: $COMPOSE_FILE"
  existing_pending="$(read_state "$PENDING_FILE")"
  [[ -z "$existing_pending" ]] || \
    die "release pendente $existing_pending; promova ou reverta antes de iniciar outro deploy"
  snapshot_compose "$target"
  current="$(read_state "$CURRENT_FILE")"
  if [[ -n "$current" ]]; then
    validate_tag "$current"
    write_state "$PENDING_PREVIOUS_FILE" "$current"
    log "ultima release verificada: $current"
  else
    rm -f "$PENDING_PREVIOUS_FILE"
    log "primeiro deploy gerenciado; rollback automatico exigira uma release previamente promovida"
  fi

  write_state "$PENDING_FILE" "$target"
  apply_release "$target"
  log "release $target aplicada e pendente de smoke/promocao"
}

promote_release() {
  local target="$1"
  local pending previous current

  validate_tag "$target"
  pending="$(read_state "$PENDING_FILE")"
  [[ "$pending" == "$target" ]] || \
    die "release pendente '${pending:-nenhuma}' nao corresponde a $target"

  previous="$(read_state "$PENDING_PREVIOUS_FILE")"
  current="$(read_state "$CURRENT_FILE")"
  if [[ -z "$previous" && -n "$current" && "$current" != "$target" ]]; then
    previous="$current"
  fi
  if [[ -n "$previous" && "$previous" != "$target" ]]; then
    validate_tag "$previous"
    write_state "$PREVIOUS_FILE" "$previous"
  fi

  write_state "$CURRENT_FILE" "$target"
  clear_pending
  log "release $target promovida como ultima imagem conhecida e saudavel"

  # Remove somente camadas dangling antigas. Tags por SHA permanecem disponiveis
  # localmente e no GHCR para rollback.
  docker image prune -f --filter 'until=168h' >/dev/null || true
}

rollback_release() {
  local explicit_target="${1:-}"
  local target old_current

  if [[ -n "$explicit_target" ]]; then
    target="$explicit_target"
  else
    target="$(read_state "$PENDING_PREVIOUS_FILE")"
    if [[ -z "$target" ]]; then
      target="$(read_state "$PREVIOUS_FILE")"
    fi
  fi

  [[ -n "$target" ]] || \
    die "nenhuma SHA anterior conhecida; informe explicitamente: release.sh rollback <sha>"
  validate_tag "$target"
  old_current="$(read_state "$CURRENT_FILE")"

  log "iniciando rollback para $target"
  apply_release "$target"

  if [[ -n "$old_current" && "$old_current" != "$target" ]]; then
    validate_tag "$old_current"
    write_state "$PREVIOUS_FILE" "$old_current"
  fi
  write_state "$CURRENT_FILE" "$target"
  clear_pending
  log "rollback concluido; release ativa e conhecida como saudavel: $target"
}

show_status() {
  printf 'current=%s\n' "$(read_state "$CURRENT_FILE")"
  printf 'previous=%s\n' "$(read_state "$PREVIOUS_FILE")"
  printf 'pending=%s\n' "$(read_state "$PENDING_FILE")"
  printf 'pending_previous=%s\n' "$(read_state "$PENDING_PREVIOUS_FILE")"
}

main() {
  local command="${1:-}"
  case "$command" in
    deploy)
      [[ $# -eq 2 ]] || die "uso: $0 deploy <sha>"
      deploy_release "$2"
      ;;
    promote)
      [[ $# -eq 2 ]] || die "uso: $0 promote <sha>"
      promote_release "$2"
      ;;
    rollback)
      [[ $# -le 2 ]] || die "uso: $0 rollback [sha]"
      rollback_release "${2:-}"
      ;;
    status)
      [[ $# -eq 1 ]] || die "uso: $0 status"
      show_status
      ;;
    *)
      die "comando invalido; use deploy, promote, rollback ou status"
      ;;
  esac
}

main "$@"
