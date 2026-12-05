#!/usr/bin/env bash
# Testa o rolling update do release.sh. O invariante principal é a ORDEM das
# chamadas ao Compose: a imagem nova sobe como gêmeo (<svc>-next), espera ficar
# READY e só então o container canônico é recriado — nunca existe janela sem
# backend saudável.
#
# Cobre os invariantes de prontidão e isolamento do rolling update:
#   1. falha fechada: /ready respondendo 401 ou 503 NÃO conta como pronto (antes
#      401 era aceito por causa do toca-core; corrigido o isPublicEndpoint em
#      pkg/auth, o gêmeo agora só é promovido com 200 real);
#   2. falha em um serviço não pode abortar o rolling dos demais (antes a
#      primeira falha caía no `compose up -d` da stack inteira);
#   3. o caminho rolling não pode terminar com `compose up -d` global — isso
#      recria de uma vez todos os serviços que acabaram de trocar; só
#      infraestrutura e os serviços adiados são recriados, e de forma escopada.
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

mkdir -p "$tmp_dir/work" "$tmp_dir/bin"
sha="dddddddddddddddddddddddddddddddddddddddd"
repo="graphify-labs/graphify"

# Compose "resolvido" com serviços próprios (gateway 200, toca-core 200,
# toca-authfail 401 e toca-broken 000) e dois de infraestrutura, que não passam pelo rolling.
cat > "$tmp_dir/work/docker-compose.prod.yml" <<YML
name: suitee-rolling-test
networks:
  toca-network:
    driver: bridge
services:
  gateway:
    image: ghcr.io/${repo}/toca-gateway:${sha}
    container_name: toca-gateway
    environment:
      - PORT=8080
    expose:
      - "9091"
    networks:
      toca-network: null
    restart: unless-stopped
  toca-core:
    image: ghcr.io/${repo}/toca-core:${sha}
    container_name: toca-core
    environment:
      - PORT=8082
    expose:
      - "8082"
    networks:
      toca-network: null
    restart: unless-stopped
  toca-authfail:
    image: ghcr.io/${repo}/toca-authfail:${sha}
    container_name: toca-authfail
    environment:
      - PORT=8084
    expose:
      - "8084"
    networks:
      toca-network: null
    restart: unless-stopped
  toca-broken:
    image: ghcr.io/${repo}/toca-broken:${sha}
    container_name: toca-broken
    environment:
      - PORT=8085
    expose:
      - "8085"
    networks:
      toca-network: null
    restart: unless-stopped
  traefik:
    image: traefik:v3.0
    container_name: toca-traefik
    ports:
      - "80:80"
    networks:
      toca-network: null
  redis:
    image: redis:alpine
    container_name: toca-redis
    networks:
      toca-network: null
YML

cat > "$tmp_dir/resolved.json" <<JSON
{"name":"suitee-rolling-test","services":{
 "gateway":{"image":"ghcr.io/${repo}/toca-gateway:${sha}","expose":["9091"],"environment":{"PORT":"8080"}},
 "toca-core":{"image":"ghcr.io/${repo}/toca-core:${sha}","expose":["8082"],"environment":{"PORT":"8082"}},
 "toca-authfail":{"image":"ghcr.io/${repo}/toca-authfail:${sha}","expose":["8084"],"environment":{"PORT":"8084"}},
 "toca-broken":{"image":"ghcr.io/${repo}/toca-broken:${sha}","expose":["8085"],"environment":{"PORT":"8085"}},
 "traefik":{"image":"traefik:v3.0"},
 "redis":{"image":"redis:alpine"}}}
JSON

export DOCKER_CALL_LOG="$tmp_dir/docker.log"
: > "$DOCKER_CALL_LOG"
export RESOLVED_JSON="$tmp_dir/resolved.json"
# IP fixo por serviço: o `curl` falso decide o código HTTP pelo IP sondado.
#   gateway       -> 200 (serviço Go normal)
#   toca-core     -> 200 (/ready público via pkg/auth isPublicEndpoint)
#   toca-authfail -> 401 (rejeitado em /ready: nunca promover por erro de auth)
#   toca-broken   -> 000 (nunca responde: gêmeo nunca fica pronto)
cat > "$tmp_dir/probe-codes" <<'CODES'
127.0.0.11 200
127.0.0.12 200
127.0.0.14 401
127.0.0.13 000
CODES
export PROBE_CODES="$tmp_dir/probe-codes"

docker() {
  printf '%s|%s\n' "${IMAGE_TAG:-none}" "$*" >> "$DOCKER_CALL_LOG"

  if [[ "${1:-}" == "compose" ]]; then
    case "$*" in
      *"config --format json"*) cat "$RESOLVED_JSON" ;;
      *"config --services"*) printf 'gateway\ntoca-core\ntoca-authfail\ntoca-broken\ntraefik\nredis\n' ;;
      *"config --quiet"*) : ;;
      *"ps -q"*) printf '%s\n' "$(printf '%s' "$*" | awk '{print $NF}')" ;;
      *"logs"*) : ;;
      *) : ;;
    esac
  elif [[ "${1:-}" == "inspect" ]]; then
    name="$(printf '%s' "$*" | awk '{print $NF}')"
    case "$*" in
      *"HostConfig.NetworkMode"*) printf 'bridge\n' ;;
      *"NetworkSettings.Networks"*)
        case "$name" in
          gateway*) printf '127.0.0.11\n' ;;
          toca-core*) printf '127.0.0.12\n' ;;
          toca-authfail*) printf '127.0.0.14\n' ;;
          toca-broken*) printf '127.0.0.13\n' ;;
          *) printf '127.0.0.99\n' ;;
        esac
        ;;
      *".State.Running"*) printf 'true\n' ;;
      *".State.Health"*) printf 'none\n' ;;
      *) printf 'healthy\n' ;;
    esac
  elif [[ "${1:-}" == "ps" ]]; then
    # `docker ps -a --format` lista os containers do projeto: inclui um serviço
    # que não existe mais no Compose (órfão de uma release anterior).
    case "$*" in
      *"--format"*) printf 'toca-old\told-service\n' ;;
      *) : ;; # nenhum gêmeo pendente de limpeza
    esac
  elif [[ "${1:-}" == "rm" ]]; then
    :
  fi
}
export -f docker

# `curl` falso: o release.sh sonda http://<ip>:<porta><rota> de FORA do container.
cat > "$tmp_dir/bin/curl" <<'SH'
#!/usr/bin/env bash
url=""
for arg in "$@"; do
  case "$arg" in http://*) url="$arg" ;; esac
done
ip="${url#http://}"
ip="${ip%%:*}"
code="$(awk -v ip="$ip" '$1 == ip {print $2}' "$PROBE_CODES" | head -1)"
printf '%s' "${code:-000}"
SH
chmod +x "$tmp_dir/bin/curl"
export PATH="$tmp_dir/bin:$PATH"

export COMPOSE_FILE="$tmp_dir/work/docker-compose.prod.yml"
export DEPLOY_STATE_DIR="$tmp_dir/work/.deploy"
export GITHUB_REPOSITORY="$repo"
export DEPLOY_LOCK_OWNER_FILE="$tmp_dir/deploy-lock.owner"
export DEPLOY_LOCK_OWNER_PID="$$"
export DEPLOY_HEALTH_TIMEOUT_SECONDS=30
export DEPLOY_HEALTH_INTERVAL_SECONDS=1
export DEPLOY_ROLLING_READY_TIMEOUT_SECONDS=2
printf 'pid=%s\n' "$$" > "$DEPLOY_LOCK_OWNER_FILE"
printf 'RELEASE=rolling\n' > "$tmp_dir/prod.env"

COMPOSE_ENV_FILE="$tmp_dir/prod.env" COMPOSE_ENV_SOURCE_FILE="$tmp_dir/prod.env" \
  "$script_dir/release.sh" deploy "$sha" > "$tmp_dir/release.log" 2>&1

fail() {
  printf 'release_rolling_test: %s\n' "$1" >&2
  printf -- '--- docker ---\n' >&2
  sed -n '1,80p' "$DOCKER_CALL_LOG" >&2
  printf -- '--- release ---\n' >&2
  sed -n '1,80p' "$tmp_dir/release.log" >&2
  exit 1
}

line_of() {
  grep -n -F -- "$1" "$DOCKER_CALL_LOG" | head -1 | cut -d: -f1 || true
}

assert_order() {
  local service="$1" twin_up canonical_up
  twin_up="$(line_of "-f $DEPLOY_STATE_DIR/rolling-${sha}.yml up -d --no-deps --no-build ${service}-next")"
  canonical_up="$(grep -n -E -- "-f .*rolling-${sha}\.yml up -d --no-deps --no-build ${service}$" "$DOCKER_CALL_LOG" | head -1 | cut -d: -f1 || true)"
  [[ -n "$twin_up" ]] || fail "o gêmeo ${service}-next não foi criado com a release nova"
  [[ -n "$canonical_up" ]] || fail "o container canônico $service não foi recriado"
  (( twin_up < canonical_up )) || \
    fail "o container canônico $service foi recriado ANTES do gêmeo subir (janela sem backend)"
}

# 1. Ordem gêmeo -> canônico nos serviços que trocaram.
assert_order gateway
assert_order toca-core
grep -Fq -- "rm -sf gateway-next" "$DOCKER_CALL_LOG" || fail "o gêmeo do gateway não foi removido ao fim da troca"
grep -Fq -- "rm -sf toca-core-next" "$DOCKER_CALL_LOG" || fail "o gêmeo do toca-core não foi removido ao fim da troca"

# 2. /ready respondendo 200 (incl. toca-core) promove o gêmeo; 401 NÃO promove.
grep -Fq "rolling: toca-core — gêmeo pronto" "$tmp_dir/release.log" || \
  fail "o gêmeo do toca-core não foi aceito como pronto com /ready respondendo 200"
grep -Fq "rolling: toca-authfail adiado para o caminho classico" "$tmp_dir/release.log" || \
  fail "serviço com /ready retornando 401 não deveria ser promovido via rolling"
grep -Fq "rolling: toca-authfail — troca concluída" "$tmp_dir/release.log" && \
  fail "serviço com /ready 401 foi marcado como trocado no rolling"

# 3. Falha é por serviço: toca-broken nunca fica pronto, é adiado, e os demais
#    NÃO são abandonados.
grep -Fq "rolling: toca-broken adiado para o caminho classico" "$tmp_dir/release.log" || \
  fail "serviço que não subiu não foi marcado como adiado"
grep -Fq -- "rm -sf toca-broken-next" "$DOCKER_CALL_LOG" || fail "o gêmeo do serviço adiado não foi removido"
grep -Fq "rolling: recriando sem gêmeo (janela de segundos por serviço): toca-authfail toca-broken" "$tmp_dir/release.log" || \
  fail "os serviços adiados não foram recriados de forma escopada no fim"
grep -Eq -- "\|compose .* up -d --no-deps --no-build toca-authfail toca-broken$" "$DOCKER_CALL_LOG" || \
  fail "os serviços adiados não foram recriados pelo caminho classico escopado"
grep -Fq "rolling: toca-broken — troca concluída" "$tmp_dir/release.log" && \
  fail "o serviço que nunca ficou pronto foi marcado como trocado"

# 4. Infraestrutura é reconciliada, mas de forma escopada (os serviços próprios
#    que já trocaram não podem ser recriados de novo).
grep -Eq -- "\|compose .* up -d --no-deps --no-build .*traefik" "$DOCKER_CALL_LOG" || \
  fail "a infraestrutura não foi reconciliada"
grep -Eq -- "\|compose .* up -d --no-deps --no-build .*redis" "$DOCKER_CALL_LOG" || \
  fail "nem toda a infraestrutura foi reconciliada"

# 5. Nunca um `compose up -d` da stack inteira no caminho rolling, mas o efeito
#    do `--remove-orphans` continua acontecendo: container de serviço retirado da
#    release é removido explicitamente.
grep -Fq -- "rm -sf toca-old" "$DOCKER_CALL_LOG" || \
  fail "container órfão de serviço retirado da release não foi removido"
grep -Fq "removendo container orfao de old-service" "$tmp_dir/release.log" || \
  fail "o log não registra a remoção do container órfão"
grep -Fq "up -d --remove-orphans --no-build" "$DOCKER_CALL_LOG" && \
  fail "o caminho rolling rodou a reconciliação global (recreates em massa)"
grep -Eq -- "\|compose .* up -d --no-deps --no-build$" "$DOCKER_CALL_LOG" && \
  fail "o caminho rolling rodou um `compose up -d` sem serviços (stack inteira)"

# O override do gêmeo não pode sobreviver à release nem herdar o container_name.
if grep -Fq "container_name: toca-gateway" "$DEPLOY_STATE_DIR/rolling-${sha}.yml" 2>/dev/null; then
  fail "o gêmeo manteve o container_name do serviço canônico"
fi

# 6. Pre-rolling de toca-web-migrate e skip de gêmeo no toca-ocr.
work2="$tmp_dir/work2"
mkdir -p "$work2"
cat > "$work2/docker-compose.prod.yml" <<YML
name: suitee-rolling-mig-test
networks:
  toca-network:
    driver: bridge
services:
  toca-web-migrate:
    image: ghcr.io/${repo}/toca-web-migrator:${sha}
    container_name: toca-web-migrate
    restart: "no"
    networks:
      toca-network: null
  toca-ocr:
    image: ghcr.io/${repo}/toca-ocr:${sha}
    container_name: toca-ocr
    expose:
      - "5001"
    networks:
      toca-network: null
  toca-web:
    image: ghcr.io/${repo}/toca-web:${sha}
    container_name: toca-web
    environment:
      - PORT=3000
    expose:
      - "3000"
    networks:
      toca-network: null
    restart: unless-stopped
YML
cat > "$tmp_dir/resolved2.json" <<JSON
{"name":"suitee-rolling-mig-test","services":{
 "toca-web-migrate":{"image":"ghcr.io/${repo}/toca-web-migrator:${sha}"},
 "toca-ocr":{"image":"ghcr.io/${repo}/toca-ocr:${sha}","expose":["5001"]},
 "toca-web":{"image":"ghcr.io/${repo}/toca-web:${sha}","expose":["3000"],"environment":{"PORT":"3000"}}}}
JSON
: > "$DOCKER_CALL_LOG"
printf '127.0.0.15 200\n' >> "$PROBE_CODES"
RESOLVED_JSON="$tmp_dir/resolved2.json"
docker() {
  printf '%s|%s\n' "${IMAGE_TAG:-none}" "$*" >> "$DOCKER_CALL_LOG"
  if [[ "${1:-}" == "compose" ]]; then
    case "$*" in
      *"config --format json"*) cat "$RESOLVED_JSON" ;;
      *"config --services"*) printf 'toca-web-migrate\ntoca-ocr\ntoca-web\n' ;;
      *"config --quiet"*) : ;;
      *"ps -a -q"*|*"ps -q"*) printf '%s\n' "$(printf '%s' "$*" | awk '{print $NF}')" ;;
      *) : ;;
    esac
  elif [[ "${1:-}" == "inspect" ]]; then
    name="$(printf '%s' "$*" | awk '{print $NF}')"
    case "$*" in
      *"HostConfig.NetworkMode"*) printf 'bridge\n' ;;
      *"NetworkSettings.Networks"*) printf '127.0.0.15\n' ;;
      *".State.Running"*) [[ "$name" == "toca-web-migrate" ]] && printf 'false\n' || printf 'true\n' ;;
      *".State.ExitCode"*) printf '0\n' ;;
      *".State.Health"*) printf 'none\n' ;;
      *) printf 'healthy\n' ;;
    esac
  fi
}
export -f docker
COMPOSE_FILE="$work2/docker-compose.prod.yml" \
DEPLOY_STATE_DIR="$work2/.deploy" \
  COMPOSE_ENV_FILE="$tmp_dir/prod.env" COMPOSE_ENV_SOURCE_FILE="$tmp_dir/prod.env" \
  "$script_dir/release.sh" deploy "$sha" > "$tmp_dir/release2.log" 2>&1

mig_up="$(line_of "up -d --no-deps --no-build toca-web-migrate")"
web_twin_up="$(line_of "up -d --no-deps --no-build toca-web-next")"
[[ -n "$mig_up" && -n "$web_twin_up" && "$mig_up" -lt "$web_twin_up" ]] || \
  fail "toca-web-migrate nao executou antes do rolling de toca-web"
grep -Fq "toca-ocr-next" "$DOCKER_CALL_LOG" && \
  fail "toca-ocr nao deveria subir gemeo"
grep -Fq -- "toca-ocr" "$DOCKER_CALL_LOG" || fail "toca-ocr nao foi recriado no fim do rolling"

printf 'release_rolling_test: OK\n'
