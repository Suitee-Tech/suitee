#!/usr/bin/env bash
set -euo pipefail

umask 077

die() {
  printf '[release-lock] ERRO: %s\n' "$*" >&2
  exit 2
}

environment="${1:-}"
command_name="${2:-}"
case "$environment" in
  beta|prod) ;;
  *) die "uso: $0 <beta|prod> rollback [sha]" ;;
esac
[[ "$command_name" == rollback && $# -le 3 ]] || \
  die "uso: $0 <beta|prod> rollback [sha]"

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
environment_state_dir="${DEPLOY_ENV_STATE_DIR:-.deploy/$environment}"
[[ "$environment_state_dir" != / && "$environment_state_dir" != . && "$environment_state_dir" != .. ]] || \
  die "DEPLOY_ENV_STATE_DIR inseguro"
mkdir -p "$environment_state_dir"
deploy_lock="$environment_state_dir/deploy.lock"
if ! mkdir "$deploy_lock" 2>/dev/null; then
  die "outro deploy/rollback esta ativo ou deixou lock em $deploy_lock"
fi

cleanup_release_lock() {
  local status=$?
  trap - EXIT
  set +e
  rm -f "$deploy_lock/owner"
  rmdir "$deploy_lock" 2>/dev/null || true
  exit "$status"
}
trap cleanup_release_lock EXIT
printf 'pid=%s\noperation=manual-rollback\nenvironment=%s\n' "$$" "$environment" > "$deploy_lock/owner"

DEPLOY_ENV="$environment" \
DEPLOY_ENV_STATE_DIR="$environment_state_dir" \
DEPLOY_STATE_DIR="${DEPLOY_STATE_DIR:-$environment_state_dir/state}" \
DEPLOY_IMAGE_MODE="${DEPLOY_IMAGE_MODE:-local}" \
DEPLOY_LOCK_OWNER_FILE="$deploy_lock/owner" \
DEPLOY_LOCK_OWNER_PID="$$" \
  "$script_dir/release.sh" rollback "${3:-}"
