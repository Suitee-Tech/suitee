#!/usr/bin/env bash
set -euo pipefail

# Canonical local/build interface for Suitee. Keep this script compatible with
# macOS' Bash 3.2: indexed arrays are used, but associative arrays/mapfile are
# intentionally avoided.

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
repo_dir="$(cd "$script_dir/.." && pwd -P)"
cd "$repo_dir"

die() {
  printf '[stack] ERRO: %s\n' "$*" >&2
  exit 2
}

note() {
  printf '[stack:%s] %s\n' "$environment" "$*"
}

usage() {
  cat <<'USAGE'
Uso: scripts/stack.sh <comando>

Comandos de ambiente:
  doctor         valida ferramentas e configuração do ambiente
  config         valida o Compose real sem imprimir segredos
  build          constrói imagens próprias sequencialmente
  up             sobe local/test com --no-build --wait
  down           encerra local/test sem remover volumes
  status|ps      mostra o estado dos containers local/test
  logs           acompanha logs local/test (FOLLOW=0 desativa -f)
  restart        reinicia local/test; SERVICE limita o serviço
  reset          remove stack e volumes local/test; requer CONFIRM=reset
  deploy         publica beta/prod pelo wrapper seguro da Hostinger

Checks e testes:
  check-compose  valida estruturalmente local/test/beta/prod sem segredos reais
  check-shell    executa bash -n em todos os scripts shell
  test-go        executa testes do módulo informado em MODULE
  test-backend   executa testes de todos os módulos Go
  lint-go        executa golangci-lint no módulo informado em MODULE

Variáveis:
  ENVIRONMENT=local|test|beta|prod  (ENV é aceito como alias)
  ENV_FILE=<arquivo>                sobrescreve o dotenv padrão
  SERVICE=<serviço>                 limita build/up/status/logs/restart
  IMAGE_TAG=<sha completa>          padrão: HEAD para beta/prod
  WAIT_TIMEOUT=<segundos>           padrão: 420
  TAIL=<linhas|all>                 padrão: 200
  FOLLOW=0                          não acompanha logs continuamente
  SUPABASE_LOCAL=0                  não exige Supabase CLI no doctor local
  PARALLEL_BUILD=0                  desativa build em lote paralelo (padrão: 1)
  COMPOSE_PARALLEL_LIMIT=<n>        concorrência do Docker Compose build (auto: 2 se RAM < 8GiB, senão 4)
USAGE
}

command_name="${1:-help}"
environment="${ENVIRONMENT:-${ENV:-local}}"
service="${SERVICE:-}"
image_tag="${IMAGE_TAG:-}"
env_file="${ENV_FILE:-}"
wait_timeout="${WAIT_TIMEOUT:-420}"
tail_lines="${TAIL:-200}"
follow_logs="${FOLLOW:-1}"
confirm_reset="${CONFIRM:-}"
supabase_local="${SUPABASE_LOCAL:-1}"
parallel_build="${PARALLEL_BUILD:-1}"
compose_parallel_limit_explicit="${COMPOSE_PARALLEL_LIMIT:-}"
compose_parallel_limit="${COMPOSE_PARALLEL_LIMIT:-4}"
if [[ -z "${COMPOSE_PARALLEL_LIMIT:-}" ]]; then
  unset COMPOSE_PARALLEL_LIMIT
fi

case "$environment" in
  local|test|beta|prod) ;;
  *) die "ENVIRONMENT deve ser local, test, beta ou prod: $environment" ;;
esac

compose_files=()
compose_args=()

configure_environment() {
  compose_files=()
  compose_args=()

  case "$environment" in
    local)
      if [[ -z "$env_file" ]]; then
        env_file=".env"
      fi
      compose_files=(docker-compose.yml)
      compose_args=(-f docker-compose.yml --profile frontend --profile openwa --profile documenso)
      ;;
    test)
      if [[ -z "$env_file" ]]; then
        if [[ -f .env.test ]]; then
          env_file=".env.test"
        else
          env_file=".env.test.example"
        fi
      fi
      compose_files=(
        docker-compose.yml
        docker-compose.test.yml
      )
      compose_args=(
        -f docker-compose.yml
        -f docker-compose.test.yml
        --profile frontend
        --profile openwa
      )
      ;;
    beta)
      if [[ -z "$env_file" ]]; then
        env_file=".env.beta"
      fi
      compose_files=(
        docker-compose.prod.yml
        docker-compose.beta.yml
        docker-compose.hostinger-build.yml
      )
      compose_args=(
        -f docker-compose.prod.yml
        -f docker-compose.beta.yml
        -f docker-compose.hostinger-build.yml
        --profile openwa
      )
      ;;
    prod)
      if [[ -z "$env_file" ]]; then
        env_file=".env.prod"
      fi
      compose_files=(
        docker-compose.prod.yml
        docker-compose.hostinger-build.yml
      )
      compose_args=(
        -f docker-compose.prod.yml
        -f docker-compose.hostinger-build.yml
        --profile openwa
      )
      ;;
  esac
}

configure_environment

# O dotenv de beta/prod contém segredos. O Compose o lê diretamente; para o
# destino SSH não expomos o arquivo inteiro no shell. Carregamos somente as
# variáveis HOSTINGER_* necessárias ao pipeline, e apenas se ainda não vieram
# do ambiente (precedência para CI/operador).
load_hostinger_env() {
  [[ -f "$env_file" && -r "$env_file" ]] || return 0
  local line key value
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ "$line" =~ ^[[:space:]]*# ]] && continue
    line="${line#export[[:space:]]}"
    key="${line%%=*}"
    [[ "$key" == "$line" ]] && continue
    case "$key" in
      HOSTINGER_BETA_HOST|HOSTINGER_BETA_USER|HOSTINGER_BETA_DIR|HOSTINGER_PROD_HOST|HOSTINGER_PROD_USER|HOSTINGER_PROD_DIR) ;;
      *) continue ;;
    esac
    [[ -n "${!key:-}" ]] && continue
    value="${line#*=}"
    value="${value%$'\r'}"
    value="${value#\"}"; value="${value%\"}"
    value="${value#\'}"; value="${value%\'}"
    export "$key=$value"
  done < "$env_file"
}

load_hostinger_env

require_command() {
  command -v "$1" >/dev/null 2>&1 || die "comando obrigatório ausente: $1"
}

require_file() {
  if [[ ! -f "$1" || ! -r "$1" ]]; then
    if [[ "$environment" == "local" && "$1" == ".env" ]]; then
      die "arquivo ausente ou ilegível: $1 (crie a partir do exemplo: cp .env.example .env)"
    fi
    die "arquivo ausente ou ilegível: $1"
  fi
}

require_docker_daemon() {
  require_command docker
  docker info >/dev/null 2>&1 || die "Docker daemon não está acessível (abra o Docker Desktop)"
}

report_version() {
  local tool="$1"
  local actual="$2"
  local expected="$3"

  if [[ "$actual" == "$expected" ]]; then
    printf '[doctor] %s=%s\n' "$tool" "$actual"
  else
    printf '[doctor] AVISO: %s=%s; versão de referência=%s\n' \
      "$tool" "$actual" "$expected" >&2
  fi
}

require_local_runtime() {
  case "$environment" in
    local|test) ;;
    *) die "$command_name só pode operar containers em ENVIRONMENT=local ou test" ;;
  esac
}

resolve_image_tag() {
  if [[ -z "$image_tag" ]]; then
    require_command git
    image_tag="$(git rev-parse --verify 'HEAD^{commit}')"
  fi
  case "$image_tag" in
    *[!0-9a-f]*|'') die "IMAGE_TAG deve ser uma SHA Git completa" ;;
  esac
  case "${#image_tag}" in
    40|64) ;;
    *) die "IMAGE_TAG deve ter 40 ou 64 caracteres hexadecimais" ;;
  esac
}

run_compose() {
  IMAGE_TAG="$image_tag" docker compose \
    --env-file "$env_file" \
    "${compose_args[@]}" \
    "$@"
}

validate_compose() {
  require_command docker
  require_file "$env_file"
  case "$environment" in
    beta|prod) resolve_image_tag ;;
  esac
  run_compose config --quiet
}

service_exists() {
  local wanted="$1"
  local candidate
  while IFS= read -r candidate; do
    if [[ "$candidate" == "$wanted" ]]; then
      return 0
    fi
  done < <(run_compose config --services)
  return 1
}

validate_optional_service() {
  if [[ -n "$service" ]]; then
    service_exists "$service" || die "serviço não existe no ambiente $environment: $service"
  fi
}

is_local_owned_service() {
  case "$1" in
    gateway|toka-frontend|toca-*|documenso) return 0 ;;
    *) return 1 ;;
  esac
}

tune_parallel_build_limit() {
  case "$compose_parallel_limit" in
    *[!0-9]*|''|0) die "COMPOSE_PARALLEL_LIMIT deve ser um inteiro positivo: $compose_parallel_limit" ;;
  esac

  if [[ -n "$compose_parallel_limit_explicit" ]]; then
    return 0
  fi

  local mem_total
  mem_total="$(docker info --format '{{.MemTotal}}' 2>/dev/null || true)"
  if [[ "$mem_total" =~ ^[0-9]+$ ]] && (( mem_total > 0 && mem_total < 8589934592 )); then
    compose_parallel_limit=2
    note "Docker VM com < 8 GiB de RAM; ajustando COMPOSE_PARALLEL_LIMIT=2 para evitar OOM no build"
  fi
}

build_with_dependencies_sequentially() {
  local wanted="$1"
  local build_plan
  local build_target
  local build_count=0
  local build_targets=()

  build_plan="$(run_compose build --print --with-dependencies "$wanted")" ||
    die "não foi possível resolver dependências de build para $wanted"
  while IFS= read -r build_target; do
    [[ -n "$build_target" ]] || continue
    build_targets[${#build_targets[@]}]="$build_target"
  done < <(
    printf '%s\n' "$build_plan" |
      sed -n '/^  "target": {$/,/^  }$/s/^    "\([^"]*\)": {$/\1/p'
  )

  build_count="${#build_targets[@]}"
  (( build_count > 0 )) ||
    die "nenhuma imagem própria foi resolvida para $wanted"

  if [[ "$parallel_build" == "1" ]]; then
    tune_parallel_build_limit
    note "build em lote ($build_count alvo(s), limite paralelo=${compose_parallel_limit}): ${build_targets[*]}"
    COMPOSE_PARALLEL_LIMIT="$compose_parallel_limit" run_compose build "${build_targets[@]}"
    return
  fi

  local idx=0
  for build_target in "${build_targets[@]}"; do
    idx=$((idx + 1))
    note "build sequencial ($idx/$build_count): $build_target"
    run_compose build "$build_target"
  done
}

build_images() {
  local candidate
  local candidate_image
  local build_targets=()
  local batch_targets=()
  local has_ocr=false

  require_docker_daemon
  validate_compose
  validate_optional_service

  if [[ -n "$service" ]]; then
    case "$environment" in
      local|test)
        if ! is_local_owned_service "$service"; then
          note "baixando imagem externa de $service"
          run_compose pull "$service"
          return
        fi
        ;;
      beta|prod)
        candidate_image="$(run_compose config --images "$service")"
        case "$candidate_image" in
          ghcr.io/*) ;;
          *) die "serviço não possui imagem de release própria: $service" ;;
        esac
        ;;
    esac

    note "build de $service e das dependências próprias"
    build_with_dependencies_sequentially "$service"
    note "build direcionado concluído"
    return
  fi

  while IFS= read -r candidate; do
    [[ -n "$candidate" ]] || continue

    case "$environment" in
      local|test)
        is_local_owned_service "$candidate" || continue
        ;;
      beta|prod)
        candidate_image="$(run_compose config --images "$candidate")"
        case "$candidate_image" in
          ghcr.io/*) ;;
          *) continue ;;
        esac
        ;;
    esac

    build_targets[${#build_targets[@]}]="$candidate"
  done < <(run_compose config --services)

  local total="${#build_targets[@]}"
  (( total > 0 )) || die "nenhum serviço próprio selecionado para build"

  if [[ "$parallel_build" == "1" ]]; then
    tune_parallel_build_limit
    for candidate in "${build_targets[@]}"; do
      if [[ "$candidate" == "toca-ocr" && "$total" -gt 1 ]]; then
        has_ocr=true
      else
        batch_targets[${#batch_targets[@]}]="$candidate"
      fi
    done

    if (( ${#batch_targets[@]} > 0 )); then
      note "construindo ${#batch_targets[@]} imagem(ns) própria(s) em lote (limite paralelo=${compose_parallel_limit})..."
      COMPOSE_PARALLEL_LIMIT="$compose_parallel_limit" run_compose build "${batch_targets[@]}"
    fi
    if [[ "$has_ocr" == true ]]; then
      # toca-ocr emula linux/amd64 em Apple Silicon e carrega modelos PyTorch/Docling;
      # construir separado evita disputar RAM com next build / vite build / Go.
      note "construindo toca-ocr isoladamente para evitar picos de memória..."
      run_compose build toca-ocr
    fi
  else
    local idx=0
    for candidate in "${build_targets[@]}"; do
      idx=$((idx + 1))
      note "build sequencial ($idx/$total): $candidate"
      run_compose build "$candidate"
    done
  fi
  note "$total imagem(ns) própria(s) construída(s)"
}

check_local_supabase_reachability() {
  [[ "$environment" == "local" && "$supabase_local" == "0" ]] || return 0
  if [[ -n "$service" ]]; then
    case "$service" in
      redis|rabbitmq|jaeger|minio|minio-init|imgproxy|prometheus|loki|promtail|grafana|clamav|gotenberg|toca-ocr|toka-frontend|openwa)
        return 0
        ;;
    esac
  fi

  command -v python3 >/dev/null 2>&1 || return 0

  python3 - "$env_file" <<'PY' || die "Supabase local inacessível com SUPABASE_LOCAL=0; execute 'make supabase-local-start' ou 'supabase start' antes de 'make up'"
import os
import re
import socket
import sys

env_path = sys.argv[1]
values = {}
with open(env_path, "r", encoding="utf-8", errors="replace") as f:
    for raw in f:
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in ("'", '"'):
            v = v[1:-1]
        values[k] = v

def expand(val: str) -> str:
    return re.sub(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}", lambda m: values.get(m.group(1), ""), val)

checks = []
for key, label in (
    ("SUPABASE_URL", "Supabase API"),
    ("DATABASE_URI", "Supabase Postgres"),
    ("DOCUMENSO_DATABASE_URL", "Supabase Postgres (Documenso)"),
):
    val = expand(values.get(key, ""))
    if not val:
        continue
    m = re.search(r"(?:host\.docker\.internal|localhost|127\.0\.0\.1):(\d+)", val)
    if m:
        port = int(m.group(1))
        if port in (54321, 54322):
            checks.append((port, label))

seen = set()
for port, label in checks:
    if port in seen:
        continue
    seen.add(port)
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=2):
            pass
    except OSError as exc:
        print(f"[stack:local] ERRO: {label} não está respondendo em 127.0.0.1:{port} ({exc}).", file=sys.stderr)
        sys.exit(1)
PY
}

inspect_compose_readiness() {
  local ps_json
  if [[ -n "$service" ]]; then
    ps_json="$(run_compose ps --all --format json "$service" 2>/dev/null || true)"
  else
    ps_json="$(run_compose ps --all --format json 2>/dev/null || true)"
  fi

  python3 - "$ps_json" <<'PY'
import json
import sys

raw = sys.argv[1].strip()
if not raw:
    print("EMPTY")
    sys.exit(0)

if raw.startswith("["):
    containers = json.loads(raw)
else:
    containers = []
    for line in raw.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            containers.append(json.loads(line))
        except Exception:
            continue

failed = []
pending = []
for c in containers:
    svc = c.get("Service") or c.get("Name") or "unknown"
    state = (c.get("State") or "").lower()
    health = (c.get("Health") or "").lower()
    exit_code = c.get("ExitCode", -1)

    if state == "exited" and exit_code == 0:
        continue
    if state in ("exited", "dead", "restarting", "paused") or health == "unhealthy":
        detail = health if health == "unhealthy" else f"{state}({exit_code})"
        failed.append(f"{svc}:{detail}")
        continue
    if state == "created" or (state == "running" and health == "starting"):
        detail = "created" if state == "created" else "starting"
        pending.append(f"{svc}:{detail}")
        continue
    if state == "running" and health in ("", "healthy"):
        continue
    pending.append(f"{svc}:{state or 'unknown'}")

if failed:
    print("FAILED " + " ".join(failed))
elif pending:
    print("PENDING " + " ".join(pending))
else:
    print("READY")
PY
}

print_service_logs_on_failure() {
  local items="$1"
  local tail_n="${2:-60}"
  local item svc
  for item in $items; do
    svc="${item%%:*}"
    [[ -n "$svc" ]] || continue
    printf '[stack:%s] --- logs recentes de %s ---\n' "$environment" "$svc" >&2
    run_compose logs --no-color --tail="$tail_n" "$svc" >&2 || true
  done
}

up_stack() {
  require_local_runtime
  case "$wait_timeout" in
    *[!0-9]*|'') die "WAIT_TIMEOUT deve ser um inteiro positivo" ;;
  esac
  (( wait_timeout > 0 )) || die "WAIT_TIMEOUT deve ser maior que zero"

  require_docker_daemon
  validate_compose
  validate_optional_service
  check_local_supabase_reachability

  note "subindo containers e aguardando readiness por até ${wait_timeout}s"
  local up_exit=0
  if [[ -n "$service" ]]; then
    run_compose up --detach --no-build "$service" || up_exit=$?
  else
    run_compose up --detach --no-build || up_exit=$?
  fi

  local status_line status_kind status_items
  if [[ "$up_exit" -ne 0 ]]; then
    status_line="$(inspect_compose_readiness)"
    status_kind="${status_line%% *}"
    status_items="${status_line#* }"
    printf '[stack:%s] ❌ docker compose up falhou (exit %d)\n' "$environment" "$up_exit" >&2
    run_compose ps --all >&2 || true
    if [[ "$status_kind" == "FAILED" || "$status_kind" == "PENDING" ]]; then
      print_service_logs_on_failure "$status_items" 60
    fi
    exit "$up_exit"
  fi

  local deadline=$((SECONDS + wait_timeout))
  local last_report=""
  local last_report_ts=0
  while :; do
    status_line="$(inspect_compose_readiness)"
    status_kind="${status_line%% *}"
    status_items=""
    if [[ "$status_line" == *" "* ]]; then
      status_items="${status_line#* }"
    fi

    case "$status_kind" in
      READY)
        note "todos os containers estão saudáveis (one-shots exit 0 tolerados)"
        run_compose ps --all
        return 0
        ;;
      FAILED)
        printf '[stack:%s] ❌ Falha em container(s): %s\n' "$environment" "$status_items" >&2
        run_compose ps --all >&2 || true
        print_service_logs_on_failure "$status_items" 60
        exit 1
        ;;
      PENDING)
        if (( SECONDS >= deadline )); then
          printf '[stack:%s] ❌ Timeout após %ss aguardando readiness de: %s\n' \
            "$environment" "$wait_timeout" "$status_items" >&2
          run_compose ps --all >&2 || true
          print_service_logs_on_failure "$status_items" 40
          exit 1
        fi
        if [[ "$status_items" != "$last_report" ]] || (( SECONDS - last_report_ts >= 15 )); then
          note "aguardando readiness: $status_items"
          last_report="$status_items"
          last_report_ts=$SECONDS
        fi
        sleep 2
        ;;
      EMPTY)
        if (( SECONDS >= deadline )); then
          die "nenhum container encontrado após up"
        fi
        sleep 1
        ;;
      *)
        die "estado inesperado ao inspecionar readiness: $status_line"
        ;;
    esac
  done
}

down_stack() {
  require_local_runtime
  validate_compose
  [[ -z "$service" ]] || die "SERVICE não se aplica a down; use restart ou docker compose stop"
  note "encerrando containers sem remover volumes"
  run_compose down --remove-orphans
}

show_status() {
  require_local_runtime
  validate_compose
  validate_optional_service
  if [[ -n "$service" ]]; then
    run_compose ps "$service"
  else
    run_compose ps
  fi
}

show_logs() {
  require_local_runtime
  validate_compose
  validate_optional_service
  case "$tail_lines" in
    all) ;;
    *[!0-9]*|'') die "TAIL deve ser um inteiro não negativo ou all" ;;
  esac

  if [[ "$follow_logs" == "0" || "$follow_logs" == "false" ]]; then
    if [[ -n "$service" ]]; then
      run_compose logs --tail "$tail_lines" "$service"
    else
      run_compose logs --tail "$tail_lines"
    fi
  else
    if [[ -n "$service" ]]; then
      run_compose logs --follow --tail "$tail_lines" "$service"
    else
      run_compose logs --follow --tail "$tail_lines"
    fi
  fi
}

restart_stack() {
  require_local_runtime
  validate_compose
  validate_optional_service
  if [[ -n "$service" ]]; then
    note "reiniciando $service"
    run_compose restart "$service"
  else
    note "reiniciando todos os serviços"
    run_compose restart
  fi
}

reset_stack() {
  require_local_runtime
  [[ "$confirm_reset" == "reset" ]] || {
    die "reset remove volumes; confirme explicitamente com CONFIRM=reset"
  }
  validate_compose
  [[ -z "$service" ]] || die "SERVICE não se aplica a reset"
  note "removendo containers, órfãos e volumes"
  run_compose down --volumes --remove-orphans
}

deploy_environment() {
  case "$environment" in
    beta|prod) ;;
    *) die "deploy só é permitido para ENVIRONMENT=beta ou prod" ;;
  esac
  [[ -z "$service" ]] || die "SERVICE não se aplica a deploy"
  resolve_image_tag
  note "delegando ao pipeline Hostinger seguro a SHA $image_tag"
  exec ./scripts/deployment/deploy-hostinger.sh "$environment" "$image_tag"
}

doctor() {
  local host_var
  local host_value
  local has_deploy_target=false
  local has_build_env=false
  local actual_version

  require_command bash
  require_command docker
  require_command git
  require_command make
  docker compose version >/dev/null
  docker info >/dev/null 2>&1 || die "Docker daemon não está acessível"

  if [[ "$environment" == "local" && "$supabase_local" != "0" ]]; then
    require_command supabase
    require_file supabase/config.toml
  fi

  printf '[doctor] ambiente=%s\n' "$environment"
  printf '[doctor] env_file=%s\n' "$env_file"
  printf '[doctor] %s\n' "$(docker compose version)"
  printf '[doctor] %s\n' "$(git --version)"

  if command -v go >/dev/null 2>&1; then
    actual_version="$(go env GOVERSION)"
    report_version go "$actual_version" "go1.25.2"
  fi
  if command -v node >/dev/null 2>&1; then
    actual_version="$(node --version)"
    report_version node "$actual_version" "v24.22.1"
  fi
  if command -v pnpm >/dev/null 2>&1; then
    actual_version="$(pnpm --version)"
    report_version pnpm "$actual_version" "10.15.0"
  fi
  if [[ "$environment" == "local" && "$supabase_local" != "0" ]]; then
    mkdir -p "$repo_dir/.supabase-home"
    actual_version="$(HOME="$repo_dir/.supabase-home" SUPABASE_DISABLE_TELEMETRY=1 supabase --version)"
    report_version supabase "$actual_version" "2.107.0"
  fi

  if [[ -f "$env_file" ]]; then
    validate_compose
    has_build_env=true
    printf '[doctor] Compose válido para build/config\n'
    if grep -Eq '^[A-Za-z_][A-Za-z0-9_]*=.*\.\.\.' "$env_file"; then
      printf '[doctor] AVISO: %s ainda contém valores com reticências/placeholders\n' "$env_file" >&2
    fi
  elif [[ "$environment" == "local" || "$environment" == "test" ]]; then
    die "arquivo de ambiente obrigatório ausente: $env_file"
  else
    printf '[doctor] AVISO: %s ausente; build local desse ambiente não está pronto\n' "$env_file" >&2
  fi

  case "$environment" in
    beta) host_var="HOSTINGER_BETA_HOST" ;;
    prod) host_var="HOSTINGER_PROD_HOST" ;;
    *) host_var="" ;;
  esac
  if [[ -n "$host_var" ]]; then
    host_value="${!host_var:-}"
    if [[ -n "$host_value" ]]; then
      require_command ssh
      require_command rsync
      has_deploy_target=true
      printf '[doctor] destino remoto configurado em %s\n' "$host_var"
    else
      printf '[doctor] AVISO: %s não está definido; deploy não está pronto\n' "$host_var" >&2
    fi
    if [[ "$has_build_env" != true && "$has_deploy_target" != true ]]; then
      die "nem build local nem deploy remoto estão configurados para $environment"
    fi
  fi

  printf '[doctor] OK\n'
}

active_temp_env=""
active_temp_vars=""

cleanup_temporary_files() {
  if [[ -n "$active_temp_env" ]]; then
    rm -f "$active_temp_env"
  fi
  if [[ -n "$active_temp_vars" ]]; then
    rm -f "$active_temp_vars"
  fi
}

trap cleanup_temporary_files EXIT
trap 'cleanup_temporary_files; exit 130' HUP INT TERM

synthetic_value() {
  case "$1" in
    IMAGE_TAG) printf '%s' '0000000000000000000000000000000000000000' ;;
    GITHUB_REPOSITORY) printf '%s' 'suitee/local' ;;
    COMPOSE_PROJECT_NAME) printf '%s' "suitee-check-$environment" ;;
    DATABASE_URI|SUPABASE_DB_URL)
      printf '%s' 'postgresql://tenant:check@db.example.test:5432/postgres?sslmode=require'
      ;;
    DATABASE_URI_SERVICE)
      printf '%s' 'postgresql://service:check@db.example.test:5432/postgres?sslmode=require'
      ;;
    MIGRATION_DATABASE_URI)
      printf '%s' 'postgresql://migration:check@db.example.test:5432/postgres?sslmode=require'
      ;;
    OCR_CPU_LIMIT) printf '%s' '1.0' ;;
    OCR_MEMORY_LIMIT) printf '%s' '1g' ;;
    # Limite de memória do clamd (container): o Compose valida o formato do
    # valor, então o placeholder sintético também precisa ser um tamanho.
    CLAMAV_MEMORY_LIMIT) printf '%s' '1g' ;;
    *URL|*_URL|*URI|*_URI)
      printf '%s' 'https://service.example.test'
      ;;
    *PORT|*_PORT) printf '%s' '19000' ;;
    *) printf '%s' 'check-value' ;;
  esac
}

create_synthetic_env() {
  local compose_file
  local variable_name

  active_temp_env="$(mktemp "${TMPDIR:-/tmp}/suitee-compose-check.XXXXXX")"
  active_temp_vars="${active_temp_env}.vars"
  : > "$active_temp_vars"

  for compose_file in "${compose_files[@]}"; do
    require_file "$compose_file"
    grep -Eho '\$\{[A-Za-z_][A-Za-z0-9_]*' "$compose_file" 2>/dev/null || true
  done | sed 's/^${//' | LC_ALL=C sort -u > "$active_temp_vars"

  : > "$active_temp_env"
  while IFS= read -r variable_name; do
    [[ -n "$variable_name" ]] || continue
    printf '%s=%s\n' "$variable_name" "$(synthetic_value "$variable_name")" \
      >> "$active_temp_env"
  done < "$active_temp_vars"
}

check_compose_structure() {
  local checked_environment
  local unpinned_image

  # P1-16: imagem de infraestrutura (não-ghcr) precisa de digest — tags
  # flutuantes (latest, minor) mudam de bits entre ambientes. As imagens
  # ghcr.io/... são buildadas pela release com o próprio freeze de digest.
  while IFS= read -r unpinned_image; do
    [[ -n "$unpinned_image" ]] || continue
    die "imagem de infraestrutura sem digest (P1-16): $unpinned_image"
  done < <(grep -hE '^\s+image:\s+' \
    docker-compose*.yml 2>/dev/null \
    | sed -E 's/^\s*image:\s*//' \
    | grep -vE 'ghcr\.io/\$\{GITHUB_REPOSITORY\}/|@sha256:' || true)

  require_command docker
  local checked_envs=(local test)
  if [[ -f docker-compose.prod.yml && -f docker-compose.beta.yml && -f docker-compose.hostinger-build.yml ]]; then
    checked_envs+=(beta prod)
  else
    note "docker-compose.prod.yml/beta ausente no checkout — validando apenas local e test"
  fi
  for checked_environment in "${checked_envs[@]}"; do
    environment="$checked_environment"
    env_file=""
    image_tag="0000000000000000000000000000000000000000"
    configure_environment
    create_synthetic_env
    env_file="$active_temp_env"
    note "validando estrutura Compose"
    GITHUB_REPOSITORY=suitee/local run_compose config --quiet
    rm -f "$active_temp_env" "$active_temp_vars"
    active_temp_env=""
    active_temp_vars=""
  done
  printf '[stack] Compose válido em %s (imagens de infra com digest)\n' "${checked_envs[*]}"
}

check_shell_syntax() {
  local shell_script
  local script_count=0

  while IFS= read -r shell_script; do
    [[ -n "$shell_script" ]] || continue
    bash -n "$shell_script"
    script_count=$((script_count + 1))
  done < <({
    find scripts docker toca-ocr/scripts -type f -name '*.sh' 2>/dev/null
    [[ -f toka/docker-entrypoint.sh ]] && printf '%s\n' "toka/docker-entrypoint.sh"
  } | LC_ALL=C sort)

  (( script_count > 0 )) || die "nenhum script shell encontrado"
  printf '[stack] sintaxe válida em %d script(s) shell\n' "$script_count"
}

go_modules="pkg toca-auth toca-core toca-crm toca-deal toca-comm toca-financial toca-signature toca-ops toca-calendar toca-portal toca-sites toca-mcp toca-ai gateway"

validate_go_module() {
  local requested="$1"
  local candidate
  for candidate in $go_modules; do
    if [[ "$candidate" == "$requested" ]]; then
      return 0
    fi
  done
  die "MODULE inválido ou ausente: ${requested:-<vazio>}"
}

test_go_module() {
  local requested="${MODULE:-}"
  validate_go_module "$requested"
  require_command go
  printf '[test-go] %s\n' "$requested"
  (cd "$requested" && GOWORK=off go test -coverprofile=cover.out -covermode=atomic ./...)
}

test_all_backends() {
  local candidate
  require_command go
  for candidate in $go_modules; do
    printf '[test-backend] %s\n' "$candidate"
    (cd "$candidate" && GOWORK=off go test -coverprofile=cover.out -covermode=atomic ./...)
  done
}

lint_go_module() {
  local requested="${MODULE:-}"
  validate_go_module "$requested"
  require_command golangci-lint
  printf '[lint-go] %s\n' "$requested"
  (cd "$requested" && GOWORK=off golangci-lint run ./... --timeout="${GOLANGCI_TIMEOUT:-5m}")
}

case "$command_name" in
  help|-h|--help) usage ;;
  doctor) doctor ;;
  config) validate_compose; note "Compose válido" ;;
  build) build_images ;;
  up) up_stack ;;
  down) down_stack ;;
  status|ps) show_status ;;
  logs) show_logs ;;
  restart) restart_stack ;;
  reset) reset_stack ;;
  deploy) deploy_environment ;;
  check-compose) check_compose_structure ;;
  check-shell) check_shell_syntax ;;
  test-go) test_go_module ;;
  test-backend) test_all_backends ;;
  lint-go) lint_go_module ;;
  *) usage >&2; die "comando desconhecido: $command_name" ;;
esac
