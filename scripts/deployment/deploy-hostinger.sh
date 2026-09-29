#!/usr/bin/env bash
set -euo pipefail

umask 077

die() {
  printf '[pipeline] ERRO: %s\n' "$*" >&2
  exit 2
}

environment="${1:-}"
case "$environment" in
  beta|prod) ;;
  *) printf 'uso: %s <beta|prod> [tag]\n' "$0" >&2; exit 2 ;;
esac

if ! head_sha="$(git rev-parse --verify 'HEAD^{commit}')"; then
  die "nao foi possivel resolver o commit HEAD"
fi
tag="${2:-$head_sha}"
case "$environment" in
  beta)
    environment_prefix="BETA"
    default_remote_dir="/root/toca-beta"
    ;;
  prod)
    environment_prefix="PROD"
    default_remote_dir="/root/toca"
    ;;
esac
host_var="HOSTINGER_${environment_prefix}_HOST"
user_var="HOSTINGER_${environment_prefix}_USER"
dir_var="HOSTINGER_${environment_prefix}_DIR"
host="${!host_var:-}"
remote_user="${!user_var:-root}"
remote_dir="${!dir_var:-$default_remote_dir}"

beta_host="${HOSTINGER_BETA_HOST:-}"
prod_host="${HOSTINGER_PROD_HOST:-}"
if [[ -n "$beta_host" && -n "$prod_host" ]]; then
  normalized_beta_host="$(printf '%s' "$beta_host" | tr '[:upper:]' '[:lower:]')"
  normalized_prod_host="$(printf '%s' "$prod_host" | tr '[:upper:]' '[:lower:]')"
  normalized_beta_host="${normalized_beta_host%.}"
  normalized_prod_host="${normalized_prod_host%.}"
  [[ "$normalized_beta_host" != "$normalized_prod_host" ]] || \
    die "HOSTINGER_BETA_HOST e HOSTINGER_PROD_HOST devem apontar para hosts distintos"
fi

[[ -n "$host" ]] || {
  printf 'variavel obrigatoria ausente: %s\n' "$host_var" >&2
  exit 2
}
[[ "$host" =~ ^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$ ]] || die "host remoto invalido"
[[ "$remote_user" =~ ^[A-Za-z_][A-Za-z0-9._-]{0,31}$ ]] || die "usuario remoto invalido"
[[ "$remote_dir" =~ ^(/[A-Za-z0-9._-]+)+$ && ! "$remote_dir" =~ /\.\.?(/|$) ]] || {
  printf 'diretorio remoto inseguro: %s\n' "$remote_dir" >&2
  exit 2
}

[[ "$tag" == "$head_sha" ]] || {
  printf 'tag de deploy deve ser exatamente o HEAD atual: esperado %s, recebido %s\n' "$head_sha" "$tag" >&2
  exit 2
}

if ! worktree_status="$(git status --porcelain --untracked-files=all)"; then
  die "nao foi possivel verificar o estado do worktree"
fi
if [[ -n "$worktree_status" ]]; then
  printf 'worktree possui alteracoes rastreadas ou arquivos novos; commit antes do deploy\n' >&2
  exit 2
fi

migration_approval_sha="${MIGRATION_APPROVAL_SHA:-}"
if [[ -n "$migration_approval_sha" && "$migration_approval_sha" != "$head_sha" ]]; then
  printf 'MIGRATION_APPROVAL_SHA deve estar vazio ou ser exatamente o HEAD/tag %s\n' "$head_sha" >&2
  exit 2
fi

ssh_target="$remote_user@$host"
snapshot_dir="$(mktemp -d "${TMPDIR:-/tmp}/suitee-deploy-snapshot.XXXXXX")"
deployment_nonce="$(date -u '+%Y%m%dT%H%M%SZ')-$$-$RANDOM"
remote_state_dir="$remote_dir/.deploy/$environment"
pipeline_lock="$remote_state_dir/pipeline.lock"
remote_incoming="$remote_dir/.deploy/incoming/$environment/$tag-$deployment_nonce"
remote_source_dir="$remote_dir/.deploy/sources/$tag"
remote_source_lock="$remote_dir/.deploy/source-locks/$tag.lock"
remote_lock_acquired=false
remote_incoming_created=false

cleanup() {
  local status=$?
  trap - EXIT
  set +e
  rm -rf "$snapshot_dir"
  if [[ "$remote_incoming_created" == true ]]; then
    ssh "$ssh_target" "if [ -d '$remote_incoming' ] && [ ! -L '$remote_incoming' ]; then find '$remote_incoming' -type d -exec chmod u+w {} +; fi; rm -rf '$remote_incoming'" >/dev/null 2>&1 || true
  fi
  if [[ "$remote_lock_acquired" == true ]]; then
    ssh "$ssh_target" "rm -f '$pipeline_lock/owner'; rmdir '$pipeline_lock'" >/dev/null 2>&1 || true
  fi
  exit "$status"
}
trap cleanup EXIT

# O snapshot vem do objeto Git, nunca do worktree que pode mudar durante o envio.
git archive --format=tar "$head_sha" | tar -xf - -C "$snapshot_dir"
if [[ -e "$snapshot_dir/.deploy-source-sha" || -L "$snapshot_dir/.deploy-source-sha" ]]; then
  die ".deploy-source-sha e um path reservado e nao pode existir no snapshot Git"
fi
if ! (set -o noclobber; printf '%s\n' "$head_sha" > "$snapshot_dir/.deploy-source-sha"); then
  die "nao foi possivel criar atestado exclusivo do snapshot"
fi
[[ -f "$snapshot_dir/.deploy-source-sha" && ! -L "$snapshot_dir/.deploy-source-sha" ]] || \
  die "atestado do snapshot nao e arquivo regular"

if ! ssh "$ssh_target" "set -eu; mkdir -p '$remote_state_dir'; if ! mkdir '$pipeline_lock'; then echo 'outro pipeline esta ativo ou deixou lock em $pipeline_lock' >&2; exit 2; fi; if ! printf 'tag=%s\\nsource=%s\\n' '$tag' '$remote_source_dir' > '$pipeline_lock/owner'; then rmdir '$pipeline_lock' 2>/dev/null || true; exit 2; fi"; then
  die "nao foi possivel adquirir o lock remoto do pipeline"
fi
remote_lock_acquired=true

ssh "$ssh_target" "set -eu; mkdir -p '$remote_dir/.deploy/incoming/$environment' '$remote_dir/.deploy/sources' '$remote_dir/.deploy/source-locks'; mkdir '$remote_incoming'"
remote_incoming_created=true
rsync -az --delete \
  "$snapshot_dir/" "$ssh_target:$remote_incoming/"

# Publicacao atomica e write-once por SHA. Antes de aceitar um replay, compare
# integralmente a arvore recem-extraida com a fonte ja publicada. O rsync local
# ao host compara paths, tipos, modes e checksum xxh128; --links preserva o
# objeto symlink e nunca segue seu alvo.
ssh "$ssh_target" "bash -s -- '$remote_incoming' '$remote_source_dir' '$tag' '$remote_source_lock'" <<'REMOTE_PUBLISH'
set -euo pipefail
export LC_ALL=C

incoming_dir="$1"
source_dir="$2"
expected_tag="$3"
source_lock="$4"
source_lock_acquired=false

publish_cleanup() {
  local status=$?
  trap - EXIT
  set +e
  if [[ "$source_lock_acquired" == true ]]; then
    rm -f "$source_lock/owner"
    rmdir "$source_lock" 2>/dev/null || true
  fi
  exit "$status"
}
trap publish_cleanup EXIT

if ! mkdir "$source_lock" 2>/dev/null; then
  printf '[pipeline] outra publicacao da source %s esta ativa ou deixou lock em %s\n' \
    "$expected_tag" "$source_lock" >&2
  exit 2
fi
source_lock_acquired=true
printf 'pid=%s\ntag=%s\nincoming=%s\n' "$$" "$expected_tag" "$incoming_dir" > "$source_lock/owner"

[[ -d "$incoming_dir" && ! -L "$incoming_dir" ]] || {
  printf '[pipeline] snapshot incoming ausente ou inseguro: %s\n' "$incoming_dir" >&2
  exit 2
}
[[ -f "$incoming_dir/.deploy-source-sha" && ! -L "$incoming_dir/.deploy-source-sha" ]] || {
  printf '[pipeline] atestado incoming ausente ou nao regular\n' >&2
  exit 2
}
[[ "$(cat "$incoming_dir/.deploy-source-sha")" == "$expected_tag" ]] || {
  printf '[pipeline] atestado incoming diverge da tag %s\n' "$expected_tag" >&2
  exit 2
}

normalize_read_only() {
  local tree="$1" entry
  # O find nao recebe -L e, portanto, nao percorre symlinks. Normalizar somente
  # arquivos regulares/diretorios nao toca nos alvos dos links.
  #
  # write-once = sem escrita (a-w), MAS com leitura preservada (a+rX). O umask
  # 077 do topo faz o `git archive`/rsync criar os arquivos como 0600; um
  # `chmod a-w` puro os deixaria 0400 (ilegível para processos não-root), o que
  # quebrava os assets estáticos do frontend servidos pelo worker `nginx`
  # (403 em env.js/site.webmanifest/favicon). a+rX devolve leitura/execução sem
  # reintroduzir escrita.
  while IFS= read -r -d '' entry; do
    chmod a-w,a+rX "$entry"
  done < <(find "$tree" \( -type d -o -type f \) -print0)
}

make_removable() {
  local tree="$1" entry
  while IFS= read -r -d '' entry; do
    chmod u+w "$entry"
  done < <(find "$tree" -type d -print0)
}

if [[ -e "$source_dir" || -L "$source_dir" ]]; then
  [[ -d "$source_dir" && ! -L "$source_dir" ]] || {
    printf '[pipeline] source existente nao e diretorio regular: %s\n' "$source_dir" >&2
    exit 2
  }
  [[ -f "$source_dir/.deploy-source-sha" && ! -L "$source_dir/.deploy-source-sha" ]] || {
    printf '[pipeline] atestado da source existente ausente ou nao regular\n' >&2
    exit 2
  }
  [[ "$(cat "$source_dir/.deploy-source-sha")" == "$expected_tag" ]] || {
    printf '[pipeline] atestado da source existente diverge da tag %s\n' "$expected_tag" >&2
    exit 2
  }

  normalize_read_only "$incoming_dir"
  comparison=""
  if ! comparison="$(rsync \
      --recursive \
      --links \
      --perms \
      --checksum \
      --checksum-choice=xxh128 \
      --dry-run \
      --itemize-changes \
      --delete \
      --out-format='%i %n%L' \
      -- "$incoming_dir/" "$source_dir/")"; then
    make_removable "$incoming_dir"
    printf '[pipeline] nao foi possivel verificar a source write-once existente\n' >&2
    exit 2
  fi
  if [[ -n "$comparison" ]]; then
    make_removable "$incoming_dir"
    printf '[pipeline] source existente diverge do snapshot da mesma SHA; publicacao recusada\n' >&2
    printf '%s\n' "$comparison" >&2
    exit 2
  fi

  make_removable "$incoming_dir"
  rm -rf "$incoming_dir"
else
  mv "$incoming_dir" "$source_dir"
  normalize_read_only "$source_dir"
fi
REMOTE_PUBLISH
remote_incoming_created=false

printf '[pipeline:%s] codigo enviado; iniciando build/deploy remoto da tag %s\n' "$environment" "$tag"
ssh -t "$ssh_target" "cd '$remote_source_dir' && ENV_FILE='$remote_dir/.env.$environment' DEPLOY_ENV_STATE_DIR='$remote_state_dir' DEPLOY_SOURCE_SHA='$tag' MIGRATION_APPROVAL_SHA='$migration_approval_sha' make hostinger-deploy ENVIRONMENT='$environment' IMAGE_TAG='$tag'"
