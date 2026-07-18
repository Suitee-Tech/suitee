#!/usr/bin/env bash
set -euo pipefail

environment="${1:-}"
case "$environment" in
  beta|prod) ;;
  *) printf 'uso: %s <beta|prod> [tag]\n' "$0" >&2; exit 2 ;;
esac

tag="${2:-$(git rev-parse HEAD)}"
case "$environment" in
  beta) environment_prefix="BETA" ;;
  prod) environment_prefix="PROD" ;;
esac
host_var="HOSTINGER_${environment_prefix}_HOST"
user_var="HOSTINGER_${environment_prefix}_USER"
dir_var="HOSTINGER_${environment_prefix}_DIR"
host="${!host_var:-}"
remote_user="${!user_var:-root}"
remote_dir="${!dir_var:-/root/toca-$environment}"

[[ -n "$host" ]] || {
  printf 'variavel obrigatoria ausente: %s\n' "$host_var" >&2
  exit 2
}
[[ "$remote_dir" == /* && "$remote_dir" != "/" ]] || {
  printf 'diretorio remoto inseguro: %s\n' "$remote_dir" >&2
  exit 2
}

if [[ -n "$(git status --porcelain --untracked-files=no)" && "${ALLOW_DIRTY_DEPLOY:-false}" != "true" ]]; then
  printf 'worktree possui alteracoes rastreadas; commit ou use ALLOW_DIRTY_DEPLOY=true\n' >&2
  exit 2
fi

ssh_target="$remote_user@$host"
ssh "$ssh_target" "mkdir -p '$remote_dir'"
rsync -az --delete \
  --exclude '.git/' \
  --exclude '.env*' \
  --exclude '.deploy/' \
  --exclude 'graphify-out/' \
  --exclude 'node_modules/' \
  --exclude 'dist/' \
  ./ "$ssh_target:$remote_dir/"

printf '[pipeline:%s] codigo enviado; iniciando build/deploy remoto da tag %s\n' "$environment" "$tag"
ssh -t "$ssh_target" "cd '$remote_dir' && make hostinger-deploy ENVIRONMENT='$environment' IMAGE_TAG='$tag'"
