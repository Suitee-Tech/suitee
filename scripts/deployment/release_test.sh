#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

mkdir -p "$tmp_dir/work"
touch "$tmp_dir/work/docker-compose.prod.yml"

docker() {
  printf '%s|%s\n' "${IMAGE_TAG:-none}" "$*" >> "$DOCKER_CALL_LOG"

  if [[ "${1:-}" == "compose" ]]; then
    case "$*" in
      *"config --services"*) printf 'gateway\n' ;;
      *"config --images gateway"*) printf 'ghcr.io/%s/toca-gateway:%s\n' "$GITHUB_REPOSITORY" "$IMAGE_TAG" ;;
      *"ps -q gateway"*) printf 'fake-container-id\n' ;;
      *"logs"*) : ;;
      *) : ;;
    esac
  elif [[ "${1:-}" == "inspect" ]]; then
    if [[ "$*" == *".State.Running"* ]]; then
      printf 'true\n'
    else
      printf 'healthy\n'
    fi
  fi
}
export -f docker

export DOCKER_CALL_LOG="$tmp_dir/docker.log"
export COMPOSE_FILE="$tmp_dir/work/docker-compose.prod.yml"
export DEPLOY_STATE_DIR="$tmp_dir/work/.deploy"
export GITHUB_REPOSITORY="graphify-labs/graphify"

sha_a="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
sha_b="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
sha_c="cccccccccccccccccccccccccccccccccccccccc"

"$script_dir/release.sh" deploy "$sha_a"
"$script_dir/release.sh" promote "$sha_a"
[[ "$(<"$DEPLOY_STATE_DIR/current-sha")" == "$sha_a" ]]

# Falha antes da promocao: rollback automatico deve usar a release verificada.
"$script_dir/release.sh" deploy "$sha_b"
if "$script_dir/release.sh" deploy "$sha_c" >/dev/null 2>&1; then
  printf 'release_test: deploy concorrente deveria ter falhado\n' >&2
  exit 1
fi
[[ "$(<"$DEPLOY_STATE_DIR/pending-sha")" == "$sha_b" ]]
"$script_dir/release.sh" rollback
[[ "$(<"$DEPLOY_STATE_DIR/current-sha")" == "$sha_a" ]]
[[ ! -e "$DEPLOY_STATE_DIR/pending-sha" ]]

# Depois de promover B, rollback manual sem argumento deve voltar para A.
"$script_dir/release.sh" deploy "$sha_b"
"$script_dir/release.sh" promote "$sha_b"
[[ "$(<"$DEPLOY_STATE_DIR/previous-sha")" == "$sha_a" ]]
"$script_dir/release.sh" rollback
[[ "$(<"$DEPLOY_STATE_DIR/current-sha")" == "$sha_a" ]]
[[ "$(<"$DEPLOY_STATE_DIR/previous-sha")" == "$sha_b" ]]

# O pipeline direto da Hostinger constroi as imagens na VPS e nao pode tentar
# baixa-las de um registry indisponivel.
: > "$DOCKER_CALL_LOG"
DEPLOY_IMAGE_MODE=local "$script_dir/release.sh" deploy "$sha_c"
if grep -q 'compose.* pull ' "$DOCKER_CALL_LOG"; then
  printf 'release_test: modo local nao deveria executar pull\n' >&2
  exit 1
fi
DEPLOY_IMAGE_MODE=local "$script_dir/release.sh" promote "$sha_c"

grep -q "${sha_c}|compose" "$DOCKER_CALL_LOG"
printf 'release_test: OK\n'
