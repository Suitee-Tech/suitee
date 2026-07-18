#!/usr/bin/env bash
set -euo pipefail

environment="${1:-}"
tag="${2:-}"
case "$environment" in
  beta|prod) ;;
  *) printf 'uso: %s <beta|prod> <tag>\n' "$0" >&2; exit 2 ;;
esac

[[ "$tag" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{6,127}$ ]] || {
  printf 'tag invalida: %s\n' "$tag" >&2
  exit 2
}

env_file="${ENV_FILE:-.env.$environment}"
[[ -f "$env_file" ]] || {
  printf 'arquivo de ambiente ausente: %s\n' "$env_file" >&2
  exit 2
}

set -a
# Arquivo administrado na VPS; precisa usar sintaxe KEY=VALUE compativel com sh.
# shellcheck disable=SC1090
. "$env_file"
set +a

export IMAGE_TAG="$tag"
export GITHUB_REPOSITORY="${GITHUB_REPOSITORY:-suitee/local}"
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-suitee-$environment}"
export DEPLOY_ENV="$environment"

compose_files=(-f docker-compose.prod.yml)
if [[ "$environment" == "beta" ]]; then
  compose_files+=(-f docker-compose.beta.yml)
fi
compose_files+=(-f docker-compose.hostinger-build.yml)

compose=(docker compose --env-file "$env_file" "${compose_files[@]}")
services=(gateway toca-auth toca-core toca-financial toca-crm toca-deal toca-comm toca-ops toca-calendar toca-portal toca-signature toca-mcp toca-ocr toca-ai toka-frontend)

printf '[deploy:%s] validando Compose\n' "$environment"
"${compose[@]}" config --quiet

printf '[deploy:%s] construindo %d imagens sequencialmente\n' "$environment" "${#services[@]}"
for service in "${services[@]}"; do
  printf '[deploy:%s] build %s\n' "$environment" "$service"
  "${compose[@]}" build "$service"
done

state_dir=".deploy/$environment"
mkdir -p "$state_dir"
merged_compose="$state_dir/docker-compose.$environment.yml"
"${compose[@]}" config --no-interpolate > "$merged_compose"

release_env=(
  COMPOSE_FILE="$merged_compose"
  COMPOSE_PROJECT_DIRECTORY="$(pwd -P)"
  COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT_NAME"
  DEPLOY_STATE_DIR="$state_dir/state"
  DEPLOY_IMAGE_MODE=local
  GITHUB_REPOSITORY="$GITHUB_REPOSITORY"
)

rollback() {
  printf '[deploy:%s] falha detectada; tentando rollback\n' "$environment" >&2
  env "${release_env[@]}" scripts/deployment/release.sh rollback || true
}
trap rollback ERR

env "${release_env[@]}" scripts/deployment/release.sh deploy "$tag"
SMOKE_API_URL="${PUBLIC_API_URL:?PUBLIC_API_URL_required}" \
SMOKE_FRONTEND_URL="${PUBLIC_FRONTEND_URL:?PUBLIC_FRONTEND_URL_required}" \
DEPLOY_ENV="$environment" scripts/deployment/smoke-production.sh
env "${release_env[@]}" scripts/deployment/release.sh promote "$tag"
trap - ERR

printf '[deploy:%s] release %s promovida\n' "$environment" "$tag"
