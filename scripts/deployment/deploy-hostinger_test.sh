#!/usr/bin/env bash
set -euo pipefail

fake_log() {
  printf '%s\n' "$1" >> "${FAKE_EVENT_LOG:?FAKE_EVENT_LOG_required}"
}

fake_git_main() {
  local command_name="${1:-}"
  shift || true

  case "$command_name" in
    rev-parse)
      fake_log 'git:rev-parse'
      [[ "${FAKE_GIT_REV_PARSE_FAIL:-false}" != true ]] || return 71
      printf '%s\n' "${FAKE_HEAD_SHA:?FAKE_HEAD_SHA_required}"
      ;;
    status)
      fake_log 'git:status'
      [[ "${FAKE_GIT_STATUS_FAIL:-false}" != true ]] || return 72
      printf '%s' "${FAKE_GIT_STATUS_OUTPUT:-}"
      ;;
    archive)
      fake_log 'git:archive'
      [[ "$*" == "--format=tar ${FAKE_HEAD_SHA:?FAKE_HEAD_SHA_required}" ]] || {
        printf 'fake git: archive inesperado: %s\n' "$*" >&2
        return 73
      }
      printf 'ARCHIVE:%s\n' "$FAKE_HEAD_SHA"
      ;;
    *)
      printf 'fake git: comando inesperado: %s %s\n' "$command_name" "$*" >&2
      return 74
      ;;
  esac
}

fake_tar_main() {
  local destination=""
  local payload

  fake_log 'tar:extract'
  while (( $# > 0 )); do
    if [[ "$1" == -C ]]; then
      shift
      destination="${1:-}"
    fi
    shift || true
  done
  [[ -n "$destination" ]] || {
    printf 'fake tar: destino -C ausente\n' >&2
    return 75
  }
  payload="$(cat)"
  [[ "$payload" == "ARCHIVE:${FAKE_HEAD_SHA:?FAKE_HEAD_SHA_required}" ]] || {
    printf 'fake tar: payload nao veio de git archive\n' >&2
    return 76
  }
  mkdir -p "$destination"
  printf '%s\n' "$payload" > "$destination/from-git-archive.txt"
  if [[ "${FAKE_ARCHIVE_MARKER_SYMLINK:-false}" == true ]]; then
    ln -s "${FAKE_ARCHIVE_SYMLINK_TARGET:?}" "$destination/.deploy-source-sha"
  fi
}

fake_rsync_main() {
  local previous=""
  local current=""
  local argument source_dir remote_path target_dir

  fake_log 'rsync'
  for argument in "$@"; do
    previous="$current"
    current="$argument"
  done
  source_dir="${previous%/}"
  remote_path="${current#*:}"
  remote_path="${remote_path%/}"
  target_dir="${FAKE_REMOTE_ROOT:?FAKE_REMOTE_ROOT_required}$remote_path"

  [[ -f "$source_dir/from-git-archive.txt" ]] || {
    printf 'fake rsync: fonte nao veio do snapshot Git\n' >&2
    return 77
  }
  grep -Fqx "ARCHIVE:${FAKE_HEAD_SHA:?FAKE_HEAD_SHA_required}" \
    "$source_dir/from-git-archive.txt" || return 77
  grep -Fqx "$FAKE_HEAD_SHA" "$source_dir/.deploy-source-sha" || return 77

  mkdir -p "$target_dir"
  cp -R "$source_dir/." "$target_dir/"
  printf '%s\n' "$remote_path" > "${FAKE_LAST_INCOMING_FILE:?FAKE_LAST_INCOMING_FILE_required}"
}

mode_of() {
  local path="$1"
  if stat -c '%a' "$path" >/dev/null 2>&1; then
    stat -c '%a' "$path"
  else
    stat -f '%Lp' "$path"
  fi
}

fake_ssh_main() {
  local argument command_text=""
  local lock_dir incoming_path incoming_dir source_dir remote_script required_option entry

  for argument in "$@"; do
    command_text="$argument"
  done

  lock_dir="${FAKE_REMOTE_ROOT:?FAKE_REMOTE_ROOT_required}${FAKE_REMOTE_DIR:?FAKE_REMOTE_DIR_required}/.deploy/beta/pipeline.lock"
  source_dir="$FAKE_REMOTE_ROOT$FAKE_REMOTE_DIR/.deploy/sources/${FAKE_HEAD_SHA:?FAKE_HEAD_SHA_required}"

  if [[ "$command_text" == *rmdir*'/pipeline.lock'* && "$command_text" != *'if ! mkdir '* ]]; then
    fake_log 'ssh:unlock'
    rm -f "$lock_dir/owner"
    rmdir "$lock_dir" 2>/dev/null || true
    return 0
  fi

  if [[ "$command_text" == *'if ! mkdir '*'/pipeline.lock'* ]]; then
    fake_log 'ssh:lock'
    mkdir -p "${lock_dir%/*}"
    mkdir "$lock_dir" || return 2
    printf 'tag=%s\n' "$FAKE_HEAD_SHA" > "$lock_dir/owner"
    return 0
  fi

  if [[ "$command_text" == *'bash -s -- '*'.deploy/incoming/'*'.deploy/sources/'* ]]; then
    fake_log 'ssh:publish'
    remote_script="$(cat)"
    for required_option in \
      '--recursive' \
      '--links' \
      '--perms' \
      '--checksum' \
      '--checksum-choice=sha256' \
      '--dry-run' \
      '--itemize-changes' \
      '--delete'; do
      grep -Fq -- "$required_option" <<< "$remote_script" || {
        printf 'fake ssh: comparacao remota omitiu %s\n' "$required_option" >&2
        return 78
      }
    done
    grep -Fq 'mkdir "$source_lock"' <<< "$remote_script" || {
      printf 'fake ssh: publicacao nao adquire lock global da source\n' >&2
      return 78
    }
    grep -Fq 'rmdir "$source_lock"' <<< "$remote_script" || {
      printf 'fake ssh: publicacao nao libera lock global da source\n' >&2
      return 78
    }
    if grep -Fq -- '--copy-links' <<< "$remote_script"; then
      printf 'fake ssh: comparacao remota nao pode seguir symlinks\n' >&2
      return 78
    fi

    incoming_path="$(cat "${FAKE_LAST_INCOMING_FILE:?FAKE_LAST_INCOMING_FILE_required}")"
    incoming_dir="$FAKE_REMOTE_ROOT$incoming_path"
    grep -Fqx "$FAKE_HEAD_SHA" "$incoming_dir/.deploy-source-sha" || return 78

    mkdir -p "${source_dir%/*}"
    if [[ -e "$source_dir" ]]; then
      grep -Fqx "$FAKE_HEAD_SHA" "$source_dir/.deploy-source-sha" || return 78
      while IFS= read -r -d '' entry; do
        chmod a-w "$entry"
      done < <(find "$incoming_dir" \( -type d -o -type f \) -print0)
      if ! diff -qr "$incoming_dir" "$source_dir" >/dev/null 2>&1 || \
         [[ "$(mode_of "$incoming_dir")" != "$(mode_of "$source_dir")" ]] || \
         [[ "$(mode_of "$incoming_dir/from-git-archive.txt")" != "$(mode_of "$source_dir/from-git-archive.txt")" ]] || \
         [[ "$(mode_of "$incoming_dir/.deploy-source-sha")" != "$(mode_of "$source_dir/.deploy-source-sha")" ]]; then
        while IFS= read -r -d '' entry; do
          chmod u+w "$entry"
        done < <(find "$incoming_dir" -type d -print0)
        printf '[pipeline] source existente diverge do snapshot da mesma SHA; publicacao recusada\n' >&2
        return 78
      fi
      while IFS= read -r -d '' entry; do
        chmod u+w "$entry"
      done < <(find "$incoming_dir" -type d -print0)
      rm -rf "$incoming_dir"
    else
      mv "$incoming_dir" "$source_dir"
      while IFS= read -r -d '' entry; do
        chmod a-w "$entry"
      done < <(find "$source_dir" \( -type d -o -type f \) -print0)
    fi
    return 0
  fi

  if [[ "$command_text" == *'make hostinger-deploy'* ]]; then
    fake_log 'ssh:deploy'
    [[ -f "$source_dir/.deploy-source-sha" ]] || return 79
    [[ "${FAKE_DEPLOY_FAIL:-false}" != true ]] || return 80
    return 0
  fi

  if [[ "$command_text" == *'mkdir -p '*'.deploy/incoming/'* ]]; then
    fake_log 'ssh:prepare'
    return 0
  fi

  if [[ "$command_text" == *'rm -rf '*'.deploy/incoming/'* ]]; then
    fake_log 'ssh:cleanup-incoming'
    if [[ -s "${FAKE_LAST_INCOMING_FILE:?FAKE_LAST_INCOMING_FILE_required}" ]]; then
      incoming_path="$(cat "$FAKE_LAST_INCOMING_FILE")"
      if [[ -d "$FAKE_REMOTE_ROOT$incoming_path" && ! -L "$FAKE_REMOTE_ROOT$incoming_path" ]]; then
        while IFS= read -r -d '' entry; do
          chmod u+w "$entry"
        done < <(find "$FAKE_REMOTE_ROOT$incoming_path" -type d -print0)
      fi
      rm -rf "$FAKE_REMOTE_ROOT$incoming_path"
    fi
    return 0
  fi

  printf 'fake ssh: comando inesperado: %s\n' "$command_text" >&2
  return 81
}

case "$(basename "$0")" in
  git) fake_git_main "$@"; exit $? ;;
  tar) fake_tar_main "$@"; exit $? ;;
  rsync) fake_rsync_main "$@"; exit $? ;;
  ssh) fake_ssh_main "$@"; exit $? ;;
esac

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
subject="$script_dir/deploy-hostinger.sh"
test_script="$script_dir/$(basename "${BASH_SOURCE[0]}")"
tmp_root="$(mktemp -d "${TMPDIR:-/tmp}/suitee-deploy-hostinger-test.XXXXXX")"
original_path="$PATH"
head_sha="0123456789abcdef0123456789abcdef01234567"
tests_run=0
last_status=0
last_output=""

cleanup() {
  if [[ -d "$tmp_root" ]]; then
    find "$tmp_root" -type d -exec chmod u+w {} + 2>/dev/null || true
  fi
  rm -rf "$tmp_root"
}
trap cleanup EXIT

fake_bin="$tmp_root/bin"
mkdir -p "$fake_bin"
ln -s "$test_script" "$fake_bin/git"
ln -s "$test_script" "$fake_bin/tar"
ln -s "$test_script" "$fake_bin/rsync"
ln -s "$test_script" "$fake_bin/ssh"

fail() {
  printf 'deploy_hostinger_test: FALHOU: %s\n' "$*" >&2
  if [[ -n "$last_output" && -f "$last_output" ]]; then
    printf '%s\n' '--- output ---' >&2
    sed -n '1,200p' "$last_output" >&2
  fi
  exit 1
}

setup_case() {
  local name="$1"
  case_dir="$tmp_root/$name"
  event_log="$case_dir/events.log"
  remote_root="$case_dir/remote"
  local_tmp="$case_dir/tmp"
  last_incoming_file="$case_dir/last-incoming.txt"
  last_output="$case_dir/output.log"
  mkdir -p "$remote_root" "$local_tmp"
  : > "$event_log"
  : > "$last_incoming_file"
}

run_subject() {
  local host="$1"
  local remote_user="$2"
  local remote_dir="$3"
  local status_fail="$4"
  local deploy_fail="$5"
  local prod_host="${6:-}"

  set +e
  (
    export PATH="$fake_bin:$original_path"
    export TMPDIR="$local_tmp"
    export FAKE_EVENT_LOG="$event_log"
    export FAKE_HEAD_SHA="$head_sha"
    export FAKE_REMOTE_ROOT="$remote_root"
    export FAKE_REMOTE_DIR="$remote_dir"
    export FAKE_LAST_INCOMING_FILE="$last_incoming_file"
    export FAKE_GIT_STATUS_FAIL="$status_fail"
    export FAKE_DEPLOY_FAIL="$deploy_fail"
    export FAKE_ARCHIVE_MARKER_SYMLINK="${archive_marker_symlink:-false}"
    export FAKE_ARCHIVE_SYMLINK_TARGET="${archive_symlink_target:-$case_dir/outside-marker}"
    export HOSTINGER_BETA_HOST="$host"
    export HOSTINGER_BETA_USER="$remote_user"
    export HOSTINGER_BETA_DIR="$remote_dir"
    if [[ -n "$prod_host" ]]; then
      export HOSTINGER_PROD_HOST="$prod_host"
    else
      unset HOSTINGER_PROD_HOST
    fi
    unset MIGRATION_APPROVAL_SHA
    "$subject" beta "$head_sha"
  ) > "$last_output" 2>&1
  last_status=$?
  set -e
}

test_reserved_snapshot_marker_symlink_is_rejected() {
  setup_case marker-symlink
  archive_marker_symlink=true
  archive_symlink_target="$case_dir/outside-marker"
  printf '%s\n' untouched > "$archive_symlink_target"
  run_subject host.example.com deploy /srv/toca false false
  archive_marker_symlink=false
  (( last_status != 0 )) || fail "marker symlink do archive deveria ser rejeitado"
  grep -Fq 'path reservado' "$last_output" || fail "marker reservado nao foi diagnosticado"
  grep -Fxq untouched "$archive_symlink_target" || fail "marker symlink sobrescreveu alvo externo"
  assert_no_network
  (( tests_run += 1 ))
}

assert_no_network() {
  if grep -Eq '^(ssh:|rsync$)' "$event_log"; then
    fail "validacao deveria falhar antes de ssh/rsync"
  fi
}

event_line() {
  awk -v wanted="$1" '$0 == wanted { print NR; exit }' "$event_log"
}

inode_of() {
  local path="$1"
  if stat -c '%i' "$path" >/dev/null 2>&1; then
    stat -c '%i' "$path"
  else
    stat -f '%i' "$path"
  fi
}

test_snapshot_and_lock_order() {
  local archive_line lock_line rsync_line source_dir
  setup_case snapshot-lock
  run_subject host.example.com deploy /srv/toca false false
  (( last_status == 0 )) || fail "deploy fake deveria passar (status $last_status)"

  archive_line="$(event_line 'git:archive')"
  lock_line="$(event_line 'ssh:lock')"
  rsync_line="$(event_line 'rsync')"
  [[ -n "$archive_line" && -n "$lock_line" && -n "$rsync_line" ]] || \
    fail "eventos de archive, lock e rsync sao obrigatorios"
  (( archive_line < rsync_line )) || fail "git archive deve produzir o snapshot antes do rsync"
  (( lock_line < rsync_line )) || fail "lock remoto deve ser adquirido antes do rsync"

  source_dir="$remote_root/srv/toca/.deploy/sources/$head_sha"
  grep -Fqx "ARCHIVE:$head_sha" "$source_dir/from-git-archive.txt" || \
    fail "fonte publicada nao veio de git archive"
  grep -Fqx "$head_sha" "$source_dir/.deploy-source-sha" || \
    fail "fonte publicada nao esta vinculada ao HEAD"
  [[ ! -e "$remote_root/srv/toca/.deploy/beta/pipeline.lock" ]] || \
    fail "cleanup deveria liberar o lock"
  if compgen -G "$local_tmp/suitee-deploy-snapshot.*" >/dev/null; then
    fail "cleanup deveria remover o snapshot local"
  fi
  (( tests_run += 1 ))
}

test_malformed_remote_values_fail_before_network() {
  setup_case invalid-host
  run_subject 'bad host' deploy /srv/toca false false
  (( last_status != 0 )) || fail "host malformado deveria falhar"
  assert_no_network

  setup_case invalid-user
  run_subject host.example.com '-root' /srv/toca false false
  (( last_status != 0 )) || fail "usuario malformado deveria falhar"
  assert_no_network

  setup_case invalid-path
  run_subject host.example.com deploy "/srv/toca'bad" false false
  (( last_status != 0 )) || fail "path malformado deveria falhar"
  assert_no_network

  setup_case same-environment-host
  run_subject host.example.com deploy /srv/toca false false 'HOST.EXAMPLE.COM.'
  (( last_status != 0 )) || fail "beta e producao no mesmo host deveriam falhar"
  grep -Fq 'devem apontar para hosts distintos' "$last_output" || \
    fail "hosts beta/producao iguais nao foram diagnosticados"
  assert_no_network
  (( tests_run += 1 ))
}

test_git_status_failure_is_closed() {
  setup_case git-status-failure
  run_subject host.example.com deploy /srv/toca true false
  (( last_status != 0 )) || fail "falha de git status deveria fechar o pipeline"
  grep -Fq 'nao foi possivel verificar o estado do worktree' "$last_output" || \
    fail "falha de git status nao foi diagnosticada"
  assert_no_network
  if grep -Fq 'git:archive' "$event_log"; then
    fail "snapshot nao deve ser criado se git status falhar"
  fi
  (( tests_run += 1 ))
}

test_cleanup_preserves_published_source() {
  local source_dir
  setup_case cleanup-source
  run_subject host.example.com deploy /srv/toca false true
  (( last_status != 0 )) || fail "falha simulada do deploy deveria propagar"

  source_dir="$remote_root/srv/toca/.deploy/sources/$head_sha"
  grep -Fqx "$head_sha" "$source_dir/.deploy-source-sha" || \
    fail "cleanup removeu a fonte ja publicada"
  grep -Fqx "ARCHIVE:$head_sha" "$source_dir/from-git-archive.txt" || \
    fail "cleanup alterou a fonte publicada"
  [[ ! -e "$remote_root/srv/toca/.deploy/beta/pipeline.lock" ]] || \
    fail "cleanup de falha deveria liberar o lock"
  [[ -n "$(event_line 'ssh:publish')" && -n "$(event_line 'ssh:unlock')" ]] || \
    fail "publicacao e unlock deveriam ocorrer no cenario de falha tardia"
  (( tests_run += 1 ))
}

test_valid_replay_preserves_existing_source() {
  local source_dir source_inode incoming_path
  setup_case valid-replay
  run_subject host.example.com deploy /srv/toca false false
  (( last_status == 0 )) || fail "primeira publicacao deveria passar"

  source_dir="$remote_root/srv/toca/.deploy/sources/$head_sha"
  source_inode="$(inode_of "$source_dir")"
  : > "$event_log"

  run_subject host.example.com deploy /srv/toca false false
  (( last_status == 0 )) || fail "replay identico deveria passar (status $last_status)"
  [[ "$(inode_of "$source_dir")" == "$source_inode" ]] || \
    fail "replay identico substituiu a source write-once"
  grep -Fqx "ARCHIVE:$head_sha" "$source_dir/from-git-archive.txt" || \
    fail "replay alterou o conteudo da source publicada"
  incoming_path="$(cat "$last_incoming_file")"
  [[ ! -e "$remote_root$incoming_path" ]] || fail "replay deveria descartar somente o incoming"
  [[ -n "$(event_line 'ssh:publish')" && -n "$(event_line 'ssh:deploy')" ]] || \
    fail "replay valido deveria comparar e executar deploy"
  (( tests_run += 1 ))
}

test_corrupted_existing_source_is_rejected_with_valid_marker() {
  local source_dir source_inode incoming_path
  setup_case corrupted-source
  run_subject host.example.com deploy /srv/toca false false
  (( last_status == 0 )) || fail "primeira publicacao deveria passar"

  source_dir="$remote_root/srv/toca/.deploy/sources/$head_sha"
  source_inode="$(inode_of "$source_dir")"
  chmod u+w "$source_dir/from-git-archive.txt"
  printf '%s\n' 'CORROMPIDO' > "$source_dir/from-git-archive.txt"
  chmod a-w "$source_dir/from-git-archive.txt"
  grep -Fqx "$head_sha" "$source_dir/.deploy-source-sha" || \
    fail "precondicao: marcador deveria permanecer valido"
  : > "$event_log"

  run_subject host.example.com deploy /srv/toca false false
  (( last_status != 0 )) || fail "source corrompida com marcador valido deveria ser recusada"
  grep -Fq 'source existente diverge do snapshot da mesma SHA' "$last_output" || \
    fail "divergencia integral nao foi diagnosticada"
  [[ "$(inode_of "$source_dir")" == "$source_inode" ]] || \
    fail "falha de integridade substituiu a source existente"
  grep -Fqx 'CORROMPIDO' "$source_dir/from-git-archive.txt" || \
    fail "pipeline deveria preservar a source corrompida para investigacao"
  grep -Fqx "$head_sha" "$source_dir/.deploy-source-sha" || \
    fail "pipeline alterou o marcador existente"
  if grep -Fq 'ssh:deploy' "$event_log"; then
    fail "deploy nao pode iniciar depois de divergencia da source"
  fi
  incoming_path="$(cat "$last_incoming_file")"
  [[ ! -e "$remote_root$incoming_path" ]] || fail "cleanup deveria remover o incoming divergente"
  [[ ! -e "$remote_root/srv/toca/.deploy/beta/pipeline.lock" ]] || \
    fail "cleanup deveria liberar o pipeline lock apos divergencia"
  (( tests_run += 1 ))
}

test_snapshot_and_lock_order
test_malformed_remote_values_fail_before_network
test_git_status_failure_is_closed
test_cleanup_preserves_published_source
test_valid_replay_preserves_existing_source
test_corrupted_existing_source_is_rejected_with_valid_marker
test_reserved_snapshot_marker_symlink_is_rejected

printf 'deploy_hostinger_test: OK (%d cenarios)\n' "$tests_run"
