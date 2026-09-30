#!/usr/bin/env bash
set -euo pipefail

umask 077

# Gerencia releases imutaveis do Compose na VPS.
#
# Uso:
#   GITHUB_REPOSITORY=org/repo ./scripts/deployment/release.sh deploy <sha>
#   DEPLOY_IMAGE_MODE=local ... # imagens ja construidas na propria VPS
#   GITHUB_REPOSITORY=org/repo ./scripts/deployment/release.sh preflight-deploy <sha>
#   GITHUB_REPOSITORY=org/repo ./scripts/deployment/release.sh promote <sha>
#   GITHUB_REPOSITORY=org/repo ./scripts/deployment/release.sh confirm-promote <sha>
#   GITHUB_REPOSITORY=org/repo ./scripts/deployment/release.sh rollback [sha]
#   ./scripts/deployment/release.sh status

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
COMPOSE_ENV_FILE="${COMPOSE_ENV_FILE:-}"
COMPOSE_ENV_SOURCE_FILE="${COMPOSE_ENV_SOURCE_FILE:-}"
COMPOSE_PROJECT_DIRECTORY="${COMPOSE_PROJECT_DIRECTORY:-$(pwd -P)}"
DEPLOY_STATE_DIR="${DEPLOY_STATE_DIR:-.deploy}"
DEPLOY_HEALTH_TIMEOUT_SECONDS="${DEPLOY_HEALTH_TIMEOUT_SECONDS:-300}"
DEPLOY_HEALTH_INTERVAL_SECONDS="${DEPLOY_HEALTH_INTERVAL_SECONDS:-5}"
# Rolling update: em vez de parar o container antigo para subir o novo (janela
# sem backend = API e frontend indisponíveis durante o deploy), sobe um gêmeo
# `<svc>-next` com a imagem nova, espera ficar READY e só então recria o
# canônico — com os dois no load balancer do Traefik não existe instante sem
# backend saudável. `false` restaura o comportamento antigo.
DEPLOY_ROLLING_UPDATE="${DEPLOY_ROLLING_UPDATE:-true}"
DEPLOY_ROLLING_READY_TIMEOUT_SECONDS="${DEPLOY_ROLLING_READY_TIMEOUT_SECONDS:-120}"
DEPLOY_IMAGE_MODE="${DEPLOY_IMAGE_MODE:-registry}"
DEPLOY_ENV="${DEPLOY_ENV:-}"
MIGRATION_VERIFIED_FILE="${MIGRATION_VERIFIED_FILE:-}"
MIGRATION_DB_LOCK_OWNER_FILE="${MIGRATION_DB_LOCK_OWNER_FILE:-}"
MIGRATION_DB_LOCK_OWNER_PID="${MIGRATION_DB_LOCK_OWNER_PID:-}"
MIGRATION_DB_LOCK_RELEASED_FILE="${MIGRATION_DB_LOCK_RELEASED_FILE:-}"
MIGRATION_RUN_ID="${MIGRATION_RUN_ID:-}"
DEPLOY_LOCK_OWNER_FILE="${DEPLOY_LOCK_OWNER_FILE:-}"
DEPLOY_LOCK_OWNER_PID="${DEPLOY_LOCK_OWNER_PID:-}"

# Diretório deste script: o gerador do override de rolling e os demais helpers
# vivem ao lado dele (publicados junto no snapshot da release).
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
# JSON do Compose resolvido (sem o override de rolling) — preenchido por
# apply_release_rolling e reutilizado pelos probes de prontidão.
ROLLING_CONFIG_JSON=""
# Nome do projeto Compose (usado para limpar gêmeos de uma execução anterior).
ROLLING_PROJECT_NAME=""

CURRENT_FILE="$DEPLOY_STATE_DIR/current-sha"
PREVIOUS_FILE="$DEPLOY_STATE_DIR/previous-sha"
PENDING_FILE="$DEPLOY_STATE_DIR/pending-sha"
PENDING_PREVIOUS_FILE="$DEPLOY_STATE_DIR/pending-previous-sha"
PROMOTING_FILE="$DEPLOY_STATE_DIR/promoting-sha"

log() {
  printf '[release] %s\n' "$*"
}

die() {
  printf '[release] ERRO: %s\n' "$*" >&2
  exit 1
}

validate_tag() {
  local tag="${1:-}"
  [[ "$tag" =~ ^([0-9a-f]{40}|[0-9a-f]{64})$ ]] || \
    die "tag de release invalida: use a SHA completa do Git (40 ou 64 hex)"
}

validate_repository() {
  local repository="${1:-}"
  [[ "$repository" =~ ^[a-z0-9_.-]+/[a-z0-9_.-]+$ ]] || \
    die "GITHUB_REPOSITORY invalido; esperado owner/repository em minusculas"
}

absolute_readable_file() {
  local candidate="${1:-}"
  local label="$2"
  local directory file_name

  [[ -n "$candidate" ]] || die "$label e obrigatorio"
  [[ "$candidate" != *$'\n'* && "$candidate" != *$'\r'* ]] || \
    die "$label contem quebra de linha"
  if [[ "$candidate" != /* ]]; then
    candidate="$(pwd -P)/$candidate"
  fi
  [[ -f "$candidate" && -r "$candidate" ]] || \
    die "$label ausente ou ilegivel: $candidate"
  directory="$(cd "$(dirname "$candidate")" && pwd -P)"
  file_name="$(basename "$candidate")"
  candidate="$directory/$file_name"
  [[ -f "$candidate" && -r "$candidate" ]] || \
    die "$label ausente ou ilegivel: $candidate"
  printf '%s' "$candidate"
}

require_migration_evidence() {
  local tag="$1"
  local verified_release digest apply_file

  [[ -n "$MIGRATION_VERIFIED_FILE" && -s "$MIGRATION_VERIFIED_FILE" ]] || \
    die "promocao exige MIGRATION_VERIFIED_FILE produzido pelo gate de migrations"
  verified_release="$(basename "$(dirname "$MIGRATION_VERIFIED_FILE")")"
  [[ "$verified_release" == "$tag" ]] || \
    die "evidencia de migration pertence a $verified_release, nao a $tag"
  digest="$(tr -d '\r\n[:space:]' < "$MIGRATION_VERIFIED_FILE")"
  [[ "$digest" =~ ^[0-9a-f]{64}$ ]] || die "verified.sha256 de migrations invalido"
  apply_file="$(dirname "$MIGRATION_VERIFIED_FILE")/apply.sha256"
  [[ -s "$apply_file" ]] || die "apply.sha256 de migrations ausente"
  cmp -s "$MIGRATION_VERIFIED_FILE" "$apply_file" || \
    die "verified.sha256 nao corresponde ao apply de migrations"
}

require_live_migration_lock() {
  [[ "$MIGRATION_DB_LOCK_OWNER_PID" =~ ^[1-9][0-9]*$ ]] || \
    die "promocao exige PID valido do advisory lock de migrations"
  [[ -s "$MIGRATION_DB_LOCK_OWNER_FILE" ]] || \
    die "promocao exige owner do advisory lock de migrations"
  grep -Fxq "pid=$MIGRATION_DB_LOCK_OWNER_PID" "$MIGRATION_DB_LOCK_OWNER_FILE" || \
    die "owner do advisory lock nao corresponde ao processo esperado"
  kill -0 "$MIGRATION_DB_LOCK_OWNER_PID" 2>/dev/null || \
    die "processo do advisory lock nao esta ativo"
}

require_deploy_lock() {
  [[ "$DEPLOY_LOCK_OWNER_PID" =~ ^[1-9][0-9]*$ ]] || \
    die "operacao mutavel exige DEPLOY_LOCK_OWNER_PID"
  [[ -s "$DEPLOY_LOCK_OWNER_FILE" ]] || \
    die "operacao mutavel exige owner do deploy.lock"
  grep -Fxq "pid=$DEPLOY_LOCK_OWNER_PID" "$DEPLOY_LOCK_OWNER_FILE" || \
    die "owner do deploy.lock nao corresponde ao processo esperado"
  kill -0 "$DEPLOY_LOCK_OWNER_PID" 2>/dev/null || \
    die "processo dono do deploy.lock nao esta ativo"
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
  rm -f "$PENDING_FILE" "$PENDING_PREVIOUS_FILE" "$PROMOTING_FILE"
}

compose() {
  IMAGE_TAG="$ACTIVE_IMAGE_TAG" \
    GITHUB_REPOSITORY="$GITHUB_REPOSITORY" \
    docker compose --env-file "$ACTIVE_COMPOSE_ENV_FILE" \
      --project-directory "$COMPOSE_PROJECT_DIRECTORY" \
      -f "$ACTIVE_COMPOSE_FILE" "$@"
}

compose_image() {
  local service="$1"
  compose config --format json | jq -r --arg s "$service" '.services[$s].image // empty'
}

# ── Rolling update (zero downtime) ──────────────────────────────────────────
#
# Por que existe: `docker compose up -d` recria cada serviço PARANDO o container
# antigo antes de subir o novo. Nessa janela (boot do binário, migrations de
# runtime, conexão ao banco) o serviço não responde — o gateway e o frontend
# ficam indisponíveis para o usuário e qualquer serviço interno devolve erro
# quando o gateway o chama. O deploy passa a trocar cada serviço em duas fases:
#
#   1. sobe `<svc>-next` (override gerado de rolling-compose.py) com a imagem
#      nova, mesmas labels de Traefik e alias de rede do serviço original —
#      o Traefik coloca os DOIS no mesmo load balancer e o DNS interno resolve
#      ambos;
#   2. espera o gêmeo ficar READY (/ready, ou o healthcheck do container);
#   3. recria o container canônico (o gêmeo segue atendendo);
#   4. espera o canônico ficar READY e remove o gêmeo.
#
# Em nenhum instante existe zero backends saudáveis. Se qualquer passo falhar
# (ou o Compose resolvido não permitir o override), o chamador cai no caminho
# antigo — a degradação é "deploy como antes", nunca um deploy quebrado.

rolling_update_enabled() {
  case "${DEPLOY_ROLLING_UPDATE}" in
    false|0|no|off) return 1 ;;
    *) return 0 ;;
  esac
}

rolling_override_file() {
  printf '%s/rolling-%s.yml' "$DEPLOY_STATE_DIR" "$ACTIVE_IMAGE_TAG"
}

compose_rolling() {
  IMAGE_TAG="$ACTIVE_IMAGE_TAG" \
    GITHUB_REPOSITORY="$GITHUB_REPOSITORY" \
    docker compose --env-file "$ACTIVE_COMPOSE_ENV_FILE" \
      --project-directory "$COMPOSE_PROJECT_DIRECTORY" \
      -f "$ACTIVE_COMPOSE_FILE" \
      -f "$(rolling_override_file)" "$@"
}

# project_services lista os serviços cujo image é do próprio repositório
# (infraestrutura como rabbitmq/redis/traefik fica de fora do rolling).
project_services() {
  local service image
  while IFS= read -r service; do
    [[ -n "$service" ]] || continue
    image="$(compose_image "$service")"
    if [[ "$image" == "ghcr.io/${GITHUB_REPOSITORY}/"* ]]; then
      printf '%s\n' "$service"
    fi
  done < <(compose config --services)
}

# rolling_order imprime os serviços próprios com as BORDAS (gateway e frontend)
# por último: quando elas trocam, o resto da stack já está na release nova.
rolling_order() {
  local service
  local -a edges=() internal=()
  while IFS= read -r service; do
    case "$service" in
      gateway|toka-frontend) edges+=("$service") ;;
      *) internal+=("$service") ;;
    esac
  done < <(project_services)
  printf '%s\n' "${internal[@]:-}" 2>/dev/null | grep -v '^$' || true
  printf '%s\n' "${edges[@]:-}" 2>/dev/null | grep -v '^$' || true
}

# rolling_probe_ports devolve as portas candidatas para o probe de READY:
# `expose` do serviço mais o PORT declarado no ambiente (o gateway expõe 9091
# para métricas e escuta a API em 8080, declarado em PORT).
rolling_probe_ports() {
  local service="$1" json="$2"
  jq -r --arg s "$service" '
    ([ (.services[$s].expose // [])[] | tostring ]
     + [ ((.services[$s].environment // {}) | to_entries[]
          | select(.key == "PORT") | (.value | tostring)) ])
    | map(select(. != "" and . != "null")) | unique | .[]
  ' <<< "$json"
}

# rolling_service_has_healthcheck cobre serviços sem porta publicada cuja
# prontidão é dada pelo próprio healthcheck do container (nginx do frontend).
rolling_service_has_healthcheck() {
  local service="$1" json="$2"
  [[ "$(jq -r --arg s "$service" '.services[$s].healthcheck // empty | if . == null then "" else "yes" end' <<< "$json")" == "yes" ]]
}

# container_ready aceita o container como pronto quando o /ready responde
# (serviços Go) ou quando o healthcheck do próprio container está healthy
# (nginx do frontend, que não tem /ready).
container_ready() {
  local cid="$1" ports="$2" port path health
  [[ -n "$cid" ]] || return 1
  for port in $ports; do
    for path in /ready /; do
      if docker exec "$cid" wget -q --spider -T 3 "http://127.0.0.1:${port}${path}" >/dev/null 2>&1; then
        return 0
      fi
    done
  done
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null || true)"
  [[ "$health" == "healthy" ]]
}

wait_rolling_ready() {
  local service="$1" ports="$2"
  local deadline=$((SECONDS + DEPLOY_ROLLING_READY_TIMEOUT_SECONDS))
  local cid
  while (( SECONDS < deadline )); do
    cid="$(compose_rolling ps -q "$service" 2>/dev/null || true)"
    if container_ready "$cid" "$ports"; then
      return 0
    fi
    sleep 1
  done
  return 1
}

cleanup_rolling_twins() {
  local stale
  [[ -n "$ROLLING_PROJECT_NAME" ]] || return 0
  stale="$(docker ps -aq \
    --filter "label=com.docker.compose.project=${ROLLING_PROJECT_NAME}" \
    --filter "name=-next" 2>/dev/null || true)"
  [[ -n "$stale" ]] || return 0
  # shellcheck disable=SC2086
  docker rm -f $stale >/dev/null 2>&1 || true
  log "containers de rolling anteriores removidos"
}

# rolling_replace_service troca UM serviço pela imagem da release sem janela
# sem backend. Retorna 0 em sucesso e != 0 quando o rolling não é aplicável
# (o chamador decide degradar para o caminho antigo).
rolling_replace_service() {
  local service="$1" twin="${1}-next" ports
  local override
  override="$(rolling_override_file)"

  if ! python3 "$SCRIPT_DIR/rolling-compose.py" "$ACTIVE_COMPOSE_FILE" "$service" > "$override" 2>/dev/null; then
    log "rolling indisponivel para $service (override nao gerado)"
    return 3
  fi
  if ! compose_rolling config --quiet >/dev/null 2>&1; then
    log "rolling indisponivel para $service (Compose com override invalido)"
    return 3
  fi
  ports="$(rolling_probe_ports "$service" "$ROLLING_CONFIG_JSON")"
  if [[ -z "$ports" ]] && ! rolling_service_has_healthcheck "$service" "$ROLLING_CONFIG_JSON"; then
    log "rolling indisponivel para $service (sem porta e sem healthcheck para o probe)"
    return 3
  fi

  log "rolling: $service — subindo gêmeo $twin com a imagem da release"
  if ! compose_rolling up -d --no-deps --no-build "$twin"; then
    return 1
  fi
  if ! wait_rolling_ready "$twin" "$ports"; then
    log "rolling: gêmeo de $service nao ficou pronto; removendo e mantendo o container atual"
    compose_rolling rm -sf "$twin" >/dev/null 2>&1 || true
    return 1
  fi

  log "rolling: $service — gêmeo pronto; recriando o container canônico"
  if ! compose_rolling up -d --no-deps --no-build "$service"; then
    return 1
  fi
  if ! wait_rolling_ready "$service" "$ports"; then
    log "rolling: container canônico de $service nao ficou pronto"
    return 1
  fi

  compose_rolling rm -sf "$twin" >/dev/null 2>&1 || true
  log "rolling: $service — troca concluída sem janela sem backend"
  return 0
}

# apply_release_rolling percorre os serviços próprios. Qualquer falha devolve
# != 0 para o chamador aplicar o caminho antigo (compose up -d), que também
# limpa gêmeos remanescentes via --remove-orphans.
apply_release_rolling() {
  local service
  ROLLING_CONFIG_JSON="$(compose config --format json)" || return 1
  ROLLING_PROJECT_NAME="$(jq -r '.name // empty' <<< "$ROLLING_CONFIG_JSON")"
  cleanup_rolling_twins
  while IFS= read -r service; do
    [[ -n "$service" ]] || continue
    if ! rolling_replace_service "$service"; then
      return 1
    fi
  done < <(rolling_order)
  return 0
}

command -v jq >/dev/null 2>&1 || die "jq e obrigatorio para resolver as imagens do Compose"

release_local_image_manifest() {
  local tag="$1"
  printf '%s/releases/%s/local-images.tsv' "$DEPLOY_STATE_DIR" "$tag"
}

release_compose_file() {
  local tag="$1"
  printf '%s/releases/%s/docker-compose.prod.yml' "$DEPLOY_STATE_DIR" "$tag"
}

release_compose_env_metadata_file() {
  local tag="$1"
  printf '%s/releases/%s/compose-env-file.path' "$DEPLOY_STATE_DIR" "$tag"
}

snapshot_compose() {
  local tag="$1"
  local snapshot snapshot_tmp

  snapshot="$(release_compose_file "$tag")"
  mkdir -p "$(dirname "$snapshot")"
  chmod 700 "$DEPLOY_STATE_DIR/releases" "$(dirname "$snapshot")"
  if [[ -f "$snapshot" ]]; then
    cmp -s "$COMPOSE_FILE" "$snapshot" || \
      die "snapshot de Compose write-once diverge para a release $tag"
    log "Compose write-once da release ja existia em $snapshot"
    return 0
  fi
  snapshot_tmp="$(mktemp "$(dirname "$snapshot")/.compose.XXXXXX")"
  cp "$COMPOSE_FILE" "$snapshot_tmp"
  chmod 600 "$snapshot_tmp"
  mv -f "$snapshot_tmp" "$snapshot"
  log "Compose da release preservado em $snapshot"
}

snapshot_compose_env_path() {
  local tag="$1"
  local stable_env_file="$2"
  local metadata_file

  [[ "$stable_env_file" == /* ]] || \
    die "caminho estavel do env deve ser absoluto: $stable_env_file"
  metadata_file="$(release_compose_env_metadata_file "$tag")"
  if [[ -s "$metadata_file" ]]; then
    [[ "$(read_state "$metadata_file")" == "$stable_env_file" ]] || \
      die "metadata write-once do env diverge para a release $tag"
    log "Referencia write-once do env ja existia em $metadata_file"
    return 0
  fi
  write_state "$metadata_file" "$stable_env_file"
  log "Referencia do env administrado preservada em $metadata_file"
}

release_compose_env_file() {
  local tag="$1"
  local metadata_file saved_path

  metadata_file="$(release_compose_env_metadata_file "$tag")"
  [[ -s "$metadata_file" ]] || \
    die "metadata do env ausente para a release $tag: $metadata_file"
  saved_path="$(read_state "$metadata_file")"
  [[ "$saved_path" == /* ]] || \
    die "metadata do env da release $tag nao contem caminho absoluto"
  absolute_readable_file "$saved_path" "env administrado da release $tag"
}

activate_release_context() {
  local tag="$1"
  local compose_env_file="$2"

  ACTIVE_TAG="$tag"
  if [[ "$DEPLOY_IMAGE_MODE" == local ]]; then
    [[ "$DEPLOY_ENV" == beta || "$DEPLOY_ENV" == prod ]] || \
      die "modo local exige DEPLOY_ENV beta ou prod"
    ACTIVE_IMAGE_TAG="${tag}-${DEPLOY_ENV}"
  else
    ACTIVE_IMAGE_TAG="$tag"
  fi
  ACTIVE_COMPOSE_FILE="$(release_compose_file "$tag")"
  [[ -f "$ACTIVE_COMPOSE_FILE" ]] || \
    die "snapshot de Compose ausente para a release $tag: $ACTIVE_COMPOSE_FILE"
  ACTIVE_COMPOSE_ENV_FILE="$(absolute_readable_file "$compose_env_file" "COMPOSE_ENV_FILE da release $tag")"
  export ACTIVE_TAG ACTIVE_IMAGE_TAG ACTIVE_COMPOSE_FILE ACTIVE_COMPOSE_ENV_FILE
}

bootstrap_current_local_image_manifest() {
  local tag="$1"
  local stable_env_file="$2"
  local manifest manifest_tmp service image cid running health image_id extra duplicate count

  manifest="$(release_local_image_manifest "$tag")"
  [[ ! -e "$manifest" ]] || die "manifesto local legado invalido para $tag: $manifest"
  activate_release_context "$tag" "$stable_env_file"
  compose config --quiet
  manifest_tmp="$(mktemp "$(dirname "$manifest")/.local-images-bootstrap.XXXXXX")"
  count=0
  while IFS= read -r service; do
    [[ -n "$service" ]] || continue
    image="$(compose_image "$service")"
    if [[ "$image" == "ghcr.io/${GITHUB_REPOSITORY}/"* ]]; then
      [[ "$image" == *":${ACTIVE_IMAGE_TAG}" ]] || \
        die "imagem legada de $service nao pode ser isolada como ${ACTIVE_IMAGE_TAG}"
    fi
    cid="$(compose ps -q "$service" 2>/dev/null || true)"
    [[ -n "$cid" && "$cid" != *$'\n'* ]] || \
      die "bootstrap legado exige exatamente um container para $service"
    running="$(docker inspect --format '{{.State.Running}}' "$cid" 2>/dev/null || true)"
    health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null || true)"
    [[ "$running" == true && ( "$health" == healthy || "$health" == none ) ]] || \
      die "bootstrap legado exige $service running/healthy"
    image_id="$(docker inspect --format '{{.Image}}' "$cid" 2>/dev/null || true)"
    [[ "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || \
      die "container legado de $service nao possui image ID valido"
    [[ "$(docker image inspect --format '{{.Id}}' "$image_id" 2>/dev/null || true)" == "$image_id" ]] || \
      die "image ID legado de $service nao esta disponivel localmente"
    printf '%s\t%s\t%s\n' "$service" "$image" "$image_id" >> "$manifest_tmp"
    (( count += 1 ))
  done < <(compose config --services)
  (( count > 0 )) || die "nenhuma imagem encontrada para bootstrap legado"
  duplicate="$(cut -f1 "$manifest_tmp" | sort | uniq -d | head -n 1)"
  [[ -z "$duplicate" ]] || die "servico duplicado no bootstrap local: $duplicate"
  duplicate="$(awk -F '\t' 'seen[$2] && seen[$2] != $3 { print $2; exit } { seen[$2] = $3 }' "$manifest_tmp")"
  [[ -z "$duplicate" ]] || \
    die "referencia duplicada aponta para IDs diferentes no bootstrap: $duplicate"
  while IFS=$'\t' read -r service image image_id extra; do
    [[ -z "${extra:-}" ]] || die "linha invalida no bootstrap local"
    if [[ "$image" != *"@sha256:"* ]]; then
      docker image tag "$image_id" "$image"
    fi
    [[ "$(docker image inspect --format '{{.Id}}' "$image")" == "$image_id" ]] || \
      die "nao foi possivel congelar a imagem legada de $service"
  done < "$manifest_tmp"
  chmod 600 "$manifest_tmp"
  mv "$manifest_tmp" "$manifest"
  log "manifesto local legado congelado a partir de $count containers running/healthy"
}

backfill_current_release_context() {
  local tag="$1"
  local stable_env_file="$2"
  local snapshot metadata_file

  snapshot="$(release_compose_file "$tag")"
  metadata_file="$(release_compose_env_metadata_file "$tag")"
  [[ -f "$snapshot" ]] || \
    die "release atual $tag nao possui snapshot Compose proprio; rollback seguro indisponivel"
  if [[ ! -s "$metadata_file" ]]; then
    snapshot_compose_env_path "$tag" "$stable_env_file"
    log "metadata legada do env preenchida para a release atual $tag"
  else
    release_compose_env_file "$tag" >/dev/null
  fi
  if [[ "$DEPLOY_IMAGE_MODE" == local && ! -s "$(release_local_image_manifest "$tag")" ]]; then
    bootstrap_current_local_image_manifest "$tag" "$stable_env_file"
  fi
}

prepare_local_release_images() {
  local manifest service image image_id extra inspected_id expected_image duplicate count expected_count
  manifest="$(release_local_image_manifest "$ACTIVE_TAG")"
  [[ "$DEPLOY_ENV" == beta || "$DEPLOY_ENV" == prod ]] || \
    die "modo local exige DEPLOY_ENV beta ou prod"
  [[ -s "$manifest" ]] || \
    die "manifesto local de imagens ausente para $ACTIVE_TAG: $manifest"

  duplicate="$(cut -f1 "$manifest" | sort | uniq -d | head -n 1)"
  [[ -z "$duplicate" ]] || die "servico duplicado no manifesto local: $duplicate"
  duplicate="$(awk -F '\t' 'seen[$2] && seen[$2] != $3 { print $2; exit } { seen[$2] = $3 }' "$manifest")"
  [[ -z "$duplicate" ]] || \
    die "referencia duplicada aponta para IDs diferentes no manifesto: $duplicate"
  count=0
  while IFS=$'\t' read -r service image image_id extra; do
    [[ "$service" =~ ^[a-z0-9][a-z0-9_-]*$ && -n "$image" && "$image" != *$'\n'* && \
       "$image_id" =~ ^sha256:[0-9a-f]{64}$ && -z "${extra:-}" ]] || \
      die "linha invalida no manifesto local de imagens da release $ACTIVE_TAG"
    if [[ "$image" == "ghcr.io/${GITHUB_REPOSITORY}/"* ]]; then
      [[ "$image" == *":${ACTIVE_IMAGE_TAG}" ]] || \
        die "imagem propria de $service nao usa a tag isolada ${ACTIVE_IMAGE_TAG}"
    fi
    inspected_id="$(docker image inspect --format '{{.Id}}' "$image_id" 2>/dev/null || true)"
    [[ "$inspected_id" == "$image_id" ]] || \
      die "imagem local $image_id de $service nao esta disponivel para rollback/deploy"
    if [[ "$image" != *"@sha256:"* ]]; then
      docker image tag "$image_id" "$image"
    fi
    [[ "$(docker image inspect --format '{{.Id}}' "$image")" == "$image_id" ]] || \
      die "nao foi possivel restaurar a tag local registrada de $service"
    (( count += 1 ))
  done < "$manifest"

  expected_count=0
  while IFS= read -r service; do
    [[ -n "$service" ]] || continue
    expected_image="$(compose_image "$service")"
    if [[ "$expected_image" == "ghcr.io/${GITHUB_REPOSITORY}/"* ]]; then
      [[ "$expected_image" == *":${ACTIVE_IMAGE_TAG}" ]] || \
        die "servico $service nao usa a tag local isolada ${ACTIVE_IMAGE_TAG}: $expected_image"
    fi
    image="$(awk -F '\t' -v wanted="$service" '$1 == wanted { print $2 }' "$manifest")"
    [[ "$image" == "$expected_image" ]] || \
      die "manifesto local nao cobre a imagem exata de $service"
    (( expected_count += 1 ))
  done < <(compose config --services)
  (( count > 0 && count == expected_count )) || \
    die "manifesto local nao cobre exatamente todos os servicos do Compose"
  log "manifesto local validado: $count imagens por digest para $ACTIVE_TAG"
}

verify_running_release_images() {
  local manifest service image image_id extra cid running_image_id

  [[ "$DEPLOY_IMAGE_MODE" == local ]] || return 0
  manifest="$(release_local_image_manifest "$ACTIVE_TAG")"
  while IFS=$'\t' read -r service image image_id extra; do
    [[ -z "${extra:-}" ]] || die "linha invalida no manifesto local durante verificacao da stack"
    cid="$(compose ps -q "$service" 2>/dev/null || true)"
    [[ -n "$cid" && "$cid" != *$'\n'* ]] || \
      die "stack ativa nao possui exatamente um container para $service"
    running_image_id="$(docker inspect --format '{{.Image}}' "$cid" 2>/dev/null || true)"
    [[ "$running_image_id" == "$image_id" ]] || \
      die "container ativo de $service usa $running_image_id, esperado $image_id"
  done < "$manifest"
  log "containers ativos correspondem aos image IDs do manifesto"
}

pull_release_images() {
  local service image
  local -a release_services=()

  while IFS= read -r service; do
    [[ -n "$service" ]] || continue
    image="$(compose_image "$service")"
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
      prepare_local_release_images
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
  local compose_env_file="$2"
  local release_started_at
  local recent_logs
  validate_tag "$tag"
  validate_repository "${GITHUB_REPOSITORY:-}"
  [[ -f "$COMPOSE_FILE" ]] || die "compose nao encontrado: $COMPOSE_FILE"
  activate_release_context "$tag" "$compose_env_file"
  release_started_at="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"

  log "validando Compose para a tag $tag ($ACTIVE_COMPOSE_FILE)"
  compose config --quiet

  prepare_release_images

  log "aplicando release $tag"
  if rolling_update_enabled && apply_release_rolling; then
    log "rolling update concluido: cada servico trocou com o gemeo ja atendendo"
  else
    log "rolling indisponivel nesta stack; aplicando pela reconciliacao do Compose"
  fi
  # Reconciliação final (idempotente): o rolling já deixou cada serviço canônico
  # na release nova, então este passo não recria nada — ele garante que o estado
  # final é exatamente o do arquivo do Compose e remove gêmeos remanescentes
  # (--remove-orphans) de uma execução interrompida.
  compose up -d --remove-orphans --no-build
  wait_for_stack
  verify_running_release_images

  if ! recent_logs="$(compose logs --since "$release_started_at" 2>&1)"; then
    dump_diagnostics
    die "nao foi possivel ler os logs da release"
  fi
  if grep -Eiq '(^|[^[:alpha:]])(panic|fatal)([^[:alpha:]]|$)' <<< "$recent_logs"; then
    dump_diagnostics
    die "padrao panic/fatal detectado nos logs da release"
  fi
}

preflight_deploy_release() {
  local target="$1"
  local current existing_pending existing_promoting current_env_file stable_env_file

  validate_tag "$target"
  validate_repository "${GITHUB_REPOSITORY:-}"
  [[ -f "$COMPOSE_FILE" ]] || die "compose nao encontrado: $COMPOSE_FILE"
  current_env_file="$(absolute_readable_file "$COMPOSE_ENV_FILE" "COMPOSE_ENV_FILE")"
  stable_env_file="$(absolute_readable_file "$COMPOSE_ENV_SOURCE_FILE" "COMPOSE_ENV_SOURCE_FILE")"
  existing_pending="$(read_state "$PENDING_FILE")"
  existing_promoting="$(read_state "$PROMOTING_FILE")"
  [[ -z "$existing_pending" && -z "$existing_promoting" ]] || \
    die "release pendente/promovendo existente; conclua ou reverta antes de novo deploy"

  current="$(read_state "$CURRENT_FILE")"
  if [[ -n "$current" ]]; then
    validate_tag "$current"
    backfill_current_release_context "$current" "$stable_env_file"
    activate_release_context "$current" "$stable_env_file"
    compose config --quiet
    prepare_release_images
    log "rollback da release atual $current validado antes de migrations"
  fi

  snapshot_compose "$target"
  snapshot_compose_env_path "$target" "$stable_env_file"
  activate_release_context "$target" "$current_env_file"
  compose config --quiet
  prepare_release_images
  log "contexto da release $target validado antes de migrations"
}

deploy_release() {
  local target="$1"
  local current existing_pending existing_promoting current_env_file stable_env_file

  validate_tag "$target"
  [[ -f "$COMPOSE_FILE" ]] || die "compose nao encontrado: $COMPOSE_FILE"
  current_env_file="$(absolute_readable_file "$COMPOSE_ENV_FILE" "COMPOSE_ENV_FILE")"
  stable_env_file="$(absolute_readable_file "$COMPOSE_ENV_SOURCE_FILE" "COMPOSE_ENV_SOURCE_FILE")"
  existing_pending="$(read_state "$PENDING_FILE")"
  existing_promoting="$(read_state "$PROMOTING_FILE")"
  [[ -z "$existing_pending" && -z "$existing_promoting" ]] || \
    die "release pendente/promovendo existente; conclua ou reverta antes de iniciar outro deploy"
  current="$(read_state "$CURRENT_FILE")"
  if [[ -n "$current" ]]; then
    validate_tag "$current"
    backfill_current_release_context "$current" "$stable_env_file"
  fi
  snapshot_compose "$target"
  snapshot_compose_env_path "$target" "$stable_env_file"
  if [[ -n "$current" ]]; then
    write_state "$PENDING_PREVIOUS_FILE" "$current"
    log "ultima release verificada: $current"
  else
    rm -f "$PENDING_PREVIOUS_FILE"
    log "primeiro deploy gerenciado; rollback automatico exigira uma release previamente promovida"
  fi

  write_state "$PENDING_FILE" "$target"
  apply_release "$target" "$current_env_file"
  log "release $target aplicada e pendente de smoke/promocao"
}

promote_release() {
  local target="$1"
  local pending promoting

  validate_tag "$target"
  require_migration_evidence "$target"
  require_live_migration_lock
  pending="$(read_state "$PENDING_FILE")"
  [[ "$pending" == "$target" ]] || \
    die "release pendente '${pending:-nenhuma}' nao corresponde a $target"

  promoting="$(read_state "$PROMOTING_FILE")"
  [[ -z "$promoting" || "$promoting" == "$target" ]] || \
    die "outra release ja esta em promocao: $promoting"
  write_state "$PROMOTING_FILE" "$target"
  log "release $target preparada para promocao; aguardando liberacao controlada do advisory lock"
}

confirm_promote_release() {
  local target="$1"
  local pending promoting previous current released_release released_container request_file

  validate_tag "$target"
  require_migration_evidence "$target"
  [[ "$MIGRATION_RUN_ID" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{6,127}$ ]] || \
    die "confirmacao exige MIGRATION_RUN_ID valido"
  [[ "$MIGRATION_DB_LOCK_OWNER_PID" =~ ^[1-9][0-9]*$ ]] || \
    die "confirmacao exige PID do holder liberado"
  [[ -s "$MIGRATION_DB_LOCK_RELEASED_FILE" ]] || \
    die "confirmacao exige ack de liberacao controlada do advisory lock"
  released_release="$(basename "$(dirname "$MIGRATION_DB_LOCK_RELEASED_FILE")")"
  [[ "$released_release" == "$target" ]] || \
    die "ack do advisory lock pertence a $released_release, nao a $target"
  grep -Fxq "pid=$MIGRATION_DB_LOCK_OWNER_PID" "$MIGRATION_DB_LOCK_RELEASED_FILE" || \
    die "ack do advisory lock possui PID inesperado"
  grep -Fxq "run=$MIGRATION_RUN_ID" "$MIGRATION_DB_LOCK_RELEASED_FILE" || \
    die "ack do advisory lock pertence a outra execucao"
  grep -Fxq "release=$target" "$MIGRATION_DB_LOCK_RELEASED_FILE" || \
    die "ack do advisory lock pertence a outra release"
  released_container="$(sed -n 's/^container=//p' "$MIGRATION_DB_LOCK_RELEASED_FILE")"
  [[ "$released_container" =~ ^[0-9a-f]{64}$ && \
     "$(wc -l < "$MIGRATION_DB_LOCK_RELEASED_FILE" | tr -d ' ')" == 4 ]] || \
    die "ack do advisory lock possui formato invalido"
  request_file="$(dirname "$MIGRATION_DB_LOCK_RELEASED_FILE")/db-lock.release-request"
  [[ -s "$request_file" ]] && cmp -s "$request_file" "$MIGRATION_DB_LOCK_RELEASED_FILE" || \
    die "ack do advisory lock nao corresponde ao pedido de liberacao"
  [[ ! -e "$MIGRATION_DB_LOCK_OWNER_FILE" ]] || \
    die "owner do advisory lock ainda existe apos o ack"
  ! kill -0 "$MIGRATION_DB_LOCK_OWNER_PID" 2>/dev/null || \
    die "holder do advisory lock ainda esta ativo apos o ack"

  pending="$(read_state "$PENDING_FILE")"
  promoting="$(read_state "$PROMOTING_FILE")"
  [[ "$pending" == "$target" && "$promoting" == "$target" ]] || \
    die "estado pending/promoting nao corresponde a $target"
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
  local target old_current target_env_file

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
  if [[ -n "$COMPOSE_ENV_FILE" ]]; then
    # O rollback automatico pertence ao mesmo deploy e deve consumir exatamente
    # o snapshot dotenv 0600 usado por preflight/apply/readiness/smoke.
    target_env_file="$(absolute_readable_file "$COMPOSE_ENV_FILE" "COMPOSE_ENV_FILE do rollback")"
  else
    # Um rollback operacional posterior relê o caminho administrado registrado
    # para receber credenciais rotacionadas sem persistir segredos no estado.
    target_env_file="$(release_compose_env_file "$target")"
  fi

  log "iniciando rollback para $target"
  apply_release "$target" "$target_env_file"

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
  printf 'promoting=%s\n' "$(read_state "$PROMOTING_FILE")"
}

main() {
  local command="${1:-}"
  case "$command" in
    deploy)
      [[ $# -eq 2 ]] || die "uso: $0 deploy <sha>"
      require_deploy_lock
      deploy_release "$2"
      ;;
    preflight-deploy)
      [[ $# -eq 2 ]] || die "uso: $0 preflight-deploy <sha>"
      require_deploy_lock
      preflight_deploy_release "$2"
      ;;
    promote)
      [[ $# -eq 2 ]] || die "uso: $0 promote <sha>"
      require_deploy_lock
      promote_release "$2"
      ;;
    confirm-promote)
      [[ $# -eq 2 ]] || die "uso: $0 confirm-promote <sha>"
      require_deploy_lock
      confirm_promote_release "$2"
      ;;
    rollback)
      [[ $# -le 2 ]] || die "uso: $0 rollback [sha]"
      require_deploy_lock
      rollback_release "${2:-}"
      ;;
    status)
      [[ $# -eq 1 ]] || die "uso: $0 status"
      show_status
      ;;
    *)
      die "comando invalido; use preflight-deploy, deploy, promote, confirm-promote, rollback ou status"
      ;;
  esac
}

main "$@"
