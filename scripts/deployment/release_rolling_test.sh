#!/usr/bin/env bash
# Testa o rolling update do release.sh: a imagem nova sobe como gêmeo
# (<svc>-next), espera ficar READY, e só então o container canônico é recriado —
# removendo o gêmeo depois. O invariante é a ORDEM das chamadas ao Compose no
# log do docker falso: nunca existe uma janela em que o serviço fica sem
# backend saudável.
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

mkdir -p "$tmp_dir/work"
sha="dddddddddddddddddddddddddddddddddddddddd"
gateway_image="ghcr.io/graphify-labs/graphify/toca-gateway:${sha}"

# Compose "resolvido" com um serviço próprio — o suficiente para o gerador do
# gêmeo e para o probe de prontidão (expose + PORT).
cat > "$tmp_dir/work/docker-compose.prod.yml" <<YML
name: suitee-rolling-test
networks:
  toca-network:
    driver: bridge
services:
  gateway:
    image: ${gateway_image}
    container_name: toca-gateway
    environment:
      - PORT=8080
    expose:
      - "9091"
    networks:
      toca-network: null
    restart: unless-stopped
YML

cat > "$tmp_dir/resolved.json" <<JSON
{"name":"suitee-rolling-test","services":{"gateway":{"image":"${gateway_image}","expose":["9091"],"environment":{"PORT":"8080"}}}}
JSON

export DOCKER_CALL_LOG="$tmp_dir/docker.log"
: > "$DOCKER_CALL_LOG"
export RESOLVED_JSON="$tmp_dir/resolved.json"

docker() {
  printf '%s|%s\n' "${IMAGE_TAG:-none}" "$*" >> "$DOCKER_CALL_LOG"

  if [[ "${1:-}" == "compose" ]]; then
    case "$*" in
      *"config --format json"*) cat "$RESOLVED_JSON" ;;
      *"config --services"*) printf 'gateway\n' ;;
      *"config --quiet"*) : ;;
      *"ps -q"*) printf 'cid-%s\n' "$(printf '%s' "$*" | awk '{print $NF}')" ;;
      *"logs"*) : ;;
      *) : ;;
    esac
  elif [[ "${1:-}" == "exec" ]]; then
    : # probe de /ready responde OK (container pronto)
  elif [[ "${1:-}" == "inspect" ]]; then
    if [[ "$*" == *".State.Running"* ]]; then
      printf 'true\n'
    else
      printf 'healthy\n'
    fi
  elif [[ "${1:-}" == "ps" ]]; then
    : # nenhum gêmeo pendente de limpeza
  elif [[ "${1:-}" == "rm" ]]; then
    :
  fi
}
export -f docker

export COMPOSE_FILE="$tmp_dir/work/docker-compose.prod.yml"
export DEPLOY_STATE_DIR="$tmp_dir/work/.deploy"
export GITHUB_REPOSITORY="graphify-labs/graphify"
export DEPLOY_LOCK_OWNER_FILE="$tmp_dir/deploy-lock.owner"
export DEPLOY_LOCK_OWNER_PID="$$"
export DEPLOY_HEALTH_TIMEOUT_SECONDS=30
export DEPLOY_HEALTH_INTERVAL_SECONDS=1
printf 'pid=%s\n' "$$" > "$DEPLOY_LOCK_OWNER_FILE"
printf 'RELEASE=rolling\n' > "$tmp_dir/prod.env"

COMPOSE_ENV_FILE="$tmp_dir/prod.env" COMPOSE_ENV_SOURCE_FILE="$tmp_dir/prod.env" \
  "$script_dir/release.sh" deploy "$sha" >/dev/null

fail() {
  printf 'release_rolling_test: %s\n' "$1" >&2
  sed -n '1,60p' "$DOCKER_CALL_LOG" >&2
  exit 1
}

twin_up_line="$(grep -n -- "-f .*rolling-${sha}\.yml up -d --no-deps --no-build gateway-next" "$DOCKER_CALL_LOG" | head -1 | cut -d: -f1 || true)"
canonical_up_line="$(grep -n -- "-f .*rolling-${sha}\.yml up -d --no-deps --no-build gateway$" "$DOCKER_CALL_LOG" | head -1 | cut -d: -f1 || true)"

[[ -n "$twin_up_line" ]] || fail "o gêmeo gateway-next não foi criado com a release nova"
[[ -n "$canonical_up_line" ]] || fail "o container canônico gateway não foi recriado"
(( twin_up_line < canonical_up_line )) || \
  fail "o container canônico foi recriado ANTES do gêmeo subir (janela sem backend)"
grep -Fq -- "rm -sf gateway-next" "$DOCKER_CALL_LOG" || fail "o gêmeo não foi removido ao fim da troca"
grep -Fq "up -d --remove-orphans --no-build" "$DOCKER_CALL_LOG" || \
  fail "a reconciliação final do Compose não rodou"

# O override do gêmeo não pode sobreviver à release.
if grep -Fq "container_name: toca-gateway" "$DEPLOY_STATE_DIR/rolling-${sha}.yml" 2>/dev/null; then
  fail "o gêmeo manteve o container_name do serviço canônico"
fi

printf 'release_rolling_test: OK\n'
