#!/usr/bin/env bash
set -euo pipefail

mode="$(basename "$0")"
if [[ "$mode" == "docker" ]]; then
  image_state_file=.fake-image-tags.tsv
  [[ -z "${DATABASE_URI_SERVICE+x}" && -z "${MIGRATION_DATABASE_URI+x}" && -z "${PUBLIC_API_URL+x}" ]] || {
    printf '%s\n' 'docker herdou override de aplicacao' >&2
    exit 75
  }
  printf 'docker:%s\n' "$*" >> .pipeline-test.log
  if [[ "${1:-}" == image && "${2:-}" == inspect ]]; then
    image_ref="${*: -1}"
    if [[ "$image_ref" =~ ^sha256:[0-9a-f]{64}$ ]]; then
      printf '%s\n' "$image_ref"
      exit 0
    fi
    image_id="$(awk -F '\t' -v wanted="$image_ref" '$1 == wanted { value=$2 } END { print value }' "$image_state_file" 2>/dev/null || true)"
    if [[ -z "$image_id" ]]; then
      image_name="${image_ref%:*}"
      image_id="sha256:$(printf '%s' "$image_name:${FAKE_IMAGE_CONTENT_SALT:-stable}" | shasum -a 256 | awk '{print $1}')"
    fi
    printf '%s\n' "$image_id"
    exit 0
  fi
  if [[ "${1:-}" == image && "${2:-}" == tag ]]; then
    image_id="${3:?}"
    image_ref="${4:?}"
    printf '%s\t%s\n' "$image_ref" "$image_id" >> "$image_state_file"
    exit 0
  fi
  if [[ "${1:-}" == image && "${2:-}" == rm ]]; then
    exit 0
  fi
  if [[ "${1:-}" == inspect && "$*" == *"{{.State.Running}}"* ]]; then
    released_marker="$(find . -name db-lock.released -type f -print -quit 2>/dev/null || true)"
    [[ ! -e .test-lock-container-dead && -z "$released_marker" ]] && printf 'true\n' || printf 'false\n'
    exit 0
  fi
  if [[ "$*" == *"compose "*" config --services"* ]]; then
    printf '%s\n' gateway toca-auth toca-core toca-financial toca-crm toca-deal toca-comm \
      toca-ops toca-calendar toca-portal toca-signature toca-mcp toca-ocr toca-ai toka-frontend
    exit 0
  fi
  if [[ "$*" == *"compose "*" config --format json"* ]]; then
    printf '{"services":{'
    first=1
    for svc in gateway toca-auth toca-core toca-financial toca-crm toca-deal toca-comm toca-ops toca-calendar toca-portal toca-signature toca-mcp toca-ocr toca-ai toka-frontend; do
      case "$svc" in
        gateway) img=toca-gateway ;;
        toka-frontend) img=toca-frontend ;;
        *) img="$svc" ;;
      esac
      if [[ $first -eq 1 ]]; then first=0; else printf ','; fi
      printf '"%s":{"image":"ghcr.io/%s/%s:%s"}' "$svc" "${GITHUB_REPOSITORY:?}" "$img" "${IMAGE_TAG:?}"
    done
    printf '}}\n'
    exit 0
  fi
  if [[ "$*" == "ps -q "* ]]; then
    if [[ "$*" == *"label=com.suitee.migration-release="* && \
          "$*" == *"label=com.suitee.migration-run="* ]]; then
      printf '%s\n' own-migration-container
    else
      printf '%s\n' own-migration-container foreign-migration-container
    fi
  fi
  if [[ "$*" == *"config --no-interpolate"* ]]; then
    printf 'services: {}\n'
  fi
  exit 0
fi

if [[ "$mode" == "migration-gate.sh" ]]; then
  phase="${1:?}"
  env_snapshot="${2:?}"
  tag="${3:?}"
  digest="$(shasum -a 256 "$env_snapshot" | awk '{print $1}')"
  printf 'gate:%s:%s:%s\n' "$phase" "$digest" "${MIGRATION_RUN_ID:-missing}" >> .pipeline-test.log
  case "$phase" in
    preflight)
      printf '%s\n' 'ROTATED_AFTER_PREFLIGHT=1' >> .env.prod
      ;;
    hold-lock)
      lock_owner="${MIGRATION_STATE_DIR:?}/$tag/db-lock.owner"
      release_request="${MIGRATION_STATE_DIR:?}/$tag/db-lock.release-request"
      released_file="${MIGRATION_STATE_DIR:?}/$tag/db-lock.released"
      container_id="$(printf '%064d' 4)"
      mkdir -p "$(dirname "$lock_owner")"
      printf 'pid=%s\ncontainer=%s\nrun=%s\nrelease=%s\n' \
        "$$" "$container_id" "${MIGRATION_RUN_ID:?}" "$tag" > "$lock_owner"
      trap 'touch .test-lock-container-dead; rm -f "$lock_owner"; exit 0' TERM INT
      printf '%s\n' '[migration-gate] MIGRATION_DB_LOCK_ACQUIRED'
      while :; do
        if [[ -s "$release_request" ]]; then
          cmp -s "$lock_owner" "$release_request" || exit 79
          touch .test-lock-container-dead
          cp "$release_request" "$released_file"
          rm -f "$lock_owner"
          printf '%s\n' '[migration-gate] MIGRATION_DB_LOCK_RELEASED'
          exit 0
        fi
        sleep 0.1
      done
      ;;
    apply)
      evidence_dir="${MIGRATION_STATE_DIR:?}/$tag"
      mkdir -p "$evidence_dir"
      printf '%064d\n' 0 > "$evidence_dir/apply.sha256"
      ;;
    verify)
      evidence_dir="${MIGRATION_STATE_DIR:?}/$tag"
      cp "$evidence_dir/apply.sha256" "$evidence_dir/verified.sha256"
      ;;
    *) exit 90 ;;
  esac
  exit 0
fi

if [[ "$mode" == "release.sh" ]]; then
  command_name="${1:?}"
  tag="${2:-}"
  printf 'release:%s:%s\n' "$command_name" "$tag" >> .pipeline-test.log
  if [[ "$command_name" == deploy || "$command_name" == rollback ]]; then
    [[ -f "${COMPOSE_ENV_FILE:?}" && -r "$COMPOSE_ENV_FILE" ]] || exit 76
    printf 'release-env-%s-digest:%s\n' "$command_name" "$(shasum -a 256 "$COMPOSE_ENV_FILE" | awk '{print $1}')" >> .pipeline-test.log
    printf 'release-env-%s-path:%s\n' "$command_name" "$COMPOSE_ENV_FILE" >> .pipeline-test.log
  fi
  if [[ "$command_name" == deploy ]]; then
    [[ "${COMPOSE_ENV_SOURCE_FILE:?}" == /* && -f "$COMPOSE_ENV_SOURCE_FILE" && -r "$COMPOSE_ENV_SOURCE_FILE" ]] || exit 77
    [[ "$COMPOSE_ENV_FILE" != "$COMPOSE_ENV_SOURCE_FILE" ]] || exit 78
    printf 'release-env-source-path:%s\n' "$COMPOSE_ENV_SOURCE_FILE" >> .pipeline-test.log
  fi
  mkdir -p "${DEPLOY_STATE_DIR:?}"
  case "$command_name" in
    preflight-deploy)
      ;;
    deploy)
      [[ ! -e .test-deploy-fail-before-pending ]] || exit 71
      printf '%s\n' "$tag" > "$DEPLOY_STATE_DIR/pending-sha"
      if [[ -e .test-drop-lock-during-deploy ]]; then
        (trap '' TERM INT; while :; do sleep 1; done) &
        printf '%s\n' "$!" > .test-critical-grandchild-pid
        trap 'exit 143' TERM
        kill -TERM "${MIGRATION_DB_LOCK_OWNER_PID:?}"
        sleep 3
        touch .test-critical-phase-completed
      fi
      ;;
    promote)
      [[ -s "${MIGRATION_VERIFIED_FILE:?}" ]] || exit 72
      printf '%s\n' "$tag" > "$DEPLOY_STATE_DIR/promoting-sha"
      ;;
    confirm-promote)
      [[ -s "${MIGRATION_DB_LOCK_RELEASED_FILE:?}" ]] || exit 72
      rm -f "$DEPLOY_STATE_DIR/pending-sha" "$DEPLOY_STATE_DIR/promoting-sha"
      printf '%s\n' "$tag" > "$DEPLOY_STATE_DIR/current-sha"
      ;;
    rollback)
      rm -f "$DEPLOY_STATE_DIR/pending-sha" "$DEPLOY_STATE_DIR/promoting-sha"
      ;;
    *) exit 73 ;;
  esac
  exit 0
fi

if [[ "$mode" == "smoke-production.sh" ]]; then
  printf 'smoke\n' >> .pipeline-test.log
  [[ ! -e .test-smoke-fail ]] || exit 74
  exit 0
fi

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
deploy_script="$script_dir/deploy-environment.sh"
test_script="$script_dir/$(basename "${BASH_SOURCE[0]}")"
test_tmp_root="${TMPDIR:-/tmp}"
test_tmp_root="${test_tmp_root%/}"
tmp_dir="$(mktemp -d "$test_tmp_root/suitee-deploy-environment-test.XXXXXX")"
cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

tag="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
tests_run=0

fail() {
  printf 'deploy_environment_test: FALHOU: %s\n' "$*" >&2
  if [[ -n "${case_dir:-}" ]]; then
    sed -n '1,240p' "$case_dir/output.log" >&2 || true
    sed -n '1,240p' "$pipeline_log" >&2 || true
  fi
  exit 1
}

setup_case() {
  local name="$1"
  case_dir="$tmp_dir/$name"
  fake_bin="$case_dir/bin"
  pipeline_log="$case_dir/.pipeline-test.log"
  original_env="$case_dir/.env.prod"
  state_dir="$case_dir/state/prod"
  mkdir -p "$fake_bin" "$case_dir/scripts/deployment" "$case_dir/supabase/migrations" "$state_dir"
  ln -s "$test_script" "$fake_bin/docker"
  ln -s "$test_script" "$case_dir/scripts/deployment/migration-gate.sh"
  ln -s "$test_script" "$case_dir/scripts/deployment/release.sh"
  ln -s "$test_script" "$case_dir/scripts/deployment/smoke-production.sh"
  touch "$case_dir/docker-compose.prod.yml" "$case_dir/docker-compose.hostinger-build.yml"
  printf '%s\n' "$tag" > "$case_dir/.deploy-source-sha"
  printf '%s\n' \
    'PUBLIC_API_URL=https://api.example.test' \
    'PUBLIC_FRONTEND_URL=https://app.example.test' \
    'SUPABASE_PUBLIC_URL=https://project-ref.supabase.co' \
    'MIGRATION_DATABASE_URI=postgresql://migrator:migration-secret@database:5432/postgres' \
    'DATABASE_URI_SERVICE=postgresql://service:service-secret@database:5432/postgres' \
    'MALICIOUS=$(touch should-never-exist)' > "$original_env"
  chmod 600 "$original_env"
  : > "$pipeline_log"
}

write_local_image_manifest() {
  local salt="$1"
  local manifest="$state_dir/state/releases/$tag/local-images.tsv"
  local service image_name image_ref image_id
  local services=(gateway toca-auth toca-core toca-financial toca-crm toca-deal toca-comm toca-ops toca-calendar toca-portal toca-signature toca-mcp toca-ocr toca-ai toka-frontend)
  mkdir -p "$(dirname "$manifest")"
  : > "$manifest"
  for service in "${services[@]}"; do
    case "$service" in
      gateway) image_name=toca-gateway ;;
      toka-frontend) image_name=toca-frontend ;;
      *) image_name="$service" ;;
    esac
    image_ref="ghcr.io/suitee/local/$image_name:${tag}-prod"
    image_id="sha256:$(printf '%s' "ghcr.io/suitee/local/$image_name:$salt" | shasum -a 256 | awk '{print $1}')"
    printf '%s\t%s\t%s\n' "$service" "$image_ref" "$image_id" >> "$manifest"
  done
}

run_deploy() {
  local smoke_fail="${1:-false}"
  local deploy_fail="${2:-false}"
  local drop_lock="${3:-false}"
  rm -f "$case_dir/.test-smoke-fail" "$case_dir/.test-deploy-fail-before-pending" \
    "$case_dir/.test-drop-lock-during-deploy" "$case_dir/.test-critical-phase-completed" \
    "$case_dir/.test-critical-grandchild-pid"
  [[ "$smoke_fail" != true ]] || touch "$case_dir/.test-smoke-fail"
  [[ "$deploy_fail" != true ]] || touch "$case_dir/.test-deploy-fail-before-pending"
  [[ "$drop_lock" != true ]] || touch "$case_dir/.test-drop-lock-during-deploy"
  set +e
  (
    cd "$case_dir"
    PATH="$fake_bin:$PATH" \
    ENV_FILE="$original_env" \
    DEPLOY_ENV_STATE_DIR="$state_dir" \
    DEPLOY_SOURCE_SHA="$tag" \
    MIGRATION_APPROVAL_SHA="$tag" \
    DATABASE_URI_SERVICE='postgresql://override:bad@wrong:5432/postgres' \
    PUBLIC_API_URL='https://wrong.example.test' \
      "$deploy_script" prod "$tag"
  ) > "$case_dir/output.log" 2>&1
  last_status=$?
  set -e
}

assert_order() {
  local previous=0 pattern line
  for pattern in "$@"; do
    line="$(grep -n -m1 "$pattern" "$pipeline_log" | cut -d: -f1)"
    [[ -n "$line" && "$line" -gt "$previous" ]] || fail "ordem invalida para $pattern"
    previous="$line"
  done
}

test_success_uses_one_env_snapshot() {
  local gate_digest release_digest release_snapshot_path original_env_abs
  setup_case success
  run_deploy
  (( last_status == 0 )) || fail "deploy deveria passar"
  [[ ! -e "$case_dir/should-never-exist" ]] || fail ".env foi executado como shell"
  [[ "$(grep '^gate:' "$pipeline_log" | cut -d: -f3 | sort -u | wc -l | tr -d ' ')" == 1 ]] || \
    fail "fases do gate nao usaram o mesmo snapshot do env"
  gate_digest="$(grep -m1 '^gate:' "$pipeline_log" | cut -d: -f3)"
  release_digest="$(grep -m1 '^release-env-deploy-digest:' "$pipeline_log" | cut -d: -f2)"
  [[ "$release_digest" == "$gate_digest" ]] || fail "release nao recebeu o mesmo snapshot temporario do gate"
  original_env_abs="$(cd "$(dirname "$original_env")" && pwd -P)/$(basename "$original_env")"
  grep -Fqx "release-env-source-path:$original_env_abs" "$pipeline_log" || \
    fail "release nao recebeu o caminho absoluto do env administrado"
  release_snapshot_path="$(grep -m1 '^release-env-deploy-path:' "$pipeline_log" | cut -d: -f2-)"
  [[ "$release_snapshot_path" != "$original_env_abs" ]] || fail "release atual recebeu o env administrado em vez do snapshot"
  [[ ! -e "$release_snapshot_path" ]] || fail "snapshot temporario do env nao foi removido no cleanup"
  [[ "$(grep -c '^docker:compose .* build ' "$pipeline_log")" == 15 ]] || fail "build nao cobriu 15 servicos"
  [[ "$(wc -l < "$state_dir/state/releases/$tag/local-images.tsv" | tr -d ' ')" == 15 ]] || \
    fail "manifesto local nao cobriu as 15 imagens"
  grep -Fq ":${tag}-prod" "$state_dir/state/releases/$tag/local-images.tsv" || \
    fail "manifesto local nao isolou a tag por ambiente"
  assert_order 'docker:compose .* config --quiet' 'gate:preflight' 'docker:compose .* build gateway' \
    'release:preflight-deploy' 'gate:hold-lock' 'gate:apply' 'release:deploy' 'smoke' \
    'gate:verify' 'release:promote' 'release:confirm-promote'
  [[ -s "$state_dir/state/current-sha" ]] || fail "release nao foi promovida"
  (( tests_run += 1 ))
}

test_failure_before_pending_does_not_rollback() {
  setup_case fail-before-pending
  run_deploy false true
  (( last_status != 0 )) || fail "falha antes de pending deveria propagar"
  ! grep -q '^release:rollback' "$pipeline_log" || fail "rollback nao deveria rodar sem pending da propria SHA"
  (( tests_run += 1 ))
}

test_smoke_failure_rolls_back_own_pending_release() {
  local gate_digest rollback_digest
  setup_case smoke-failure
  run_deploy true false
  (( last_status != 0 )) || fail "smoke com falha deveria bloquear deploy"
  grep -q '^release:rollback' "$pipeline_log" || fail "release pendente deveria sofrer rollback"
  [[ ! -e "$state_dir/state/pending-sha" ]] || fail "rollback deveria limpar pending"
  gate_digest="$(grep -m1 '^gate:' "$pipeline_log" | cut -d: -f3)"
  rollback_digest="$(grep -m1 '^release-env-rollback-digest:' "$pipeline_log" | cut -d: -f2)"
  [[ "$rollback_digest" == "$gate_digest" ]] || \
    fail "rollback automatico nao recebeu o mesmo snapshot dotenv do gate"
  (( tests_run += 1 ))
}

test_existing_lock_is_preserved() {
  setup_case concurrent
  mkdir -p "$state_dir/deploy.lock"
  printf '%s\n' 'pid=99999' > "$state_dir/deploy.lock/owner"
  run_deploy
  (( last_status != 0 )) || fail "lock concorrente deveria bloquear deploy"
  [[ -f "$state_dir/deploy.lock/owner" ]] || fail "deploy bloqueado removeu lock alheio"
  (( tests_run += 1 ))
}

test_lock_loss_aborts_critical_phase_and_rolls_back() {
  setup_case lock-loss
  run_deploy false false true
  (( last_status != 0 )) || fail "perda do advisory lock deveria falhar o deploy"
  grep -Fq 'advisory lock perdido durante fase critica' "$case_dir/output.log" || \
    fail "watchdog nao diagnosticou perda do advisory lock"
  [[ ! -e "$case_dir/.test-critical-phase-completed" ]] || \
    fail "fase critica continuou depois de perder o advisory lock"
  if [[ -s "$case_dir/.test-critical-grandchild-pid" ]]; then
    ! kill -0 "$(<"$case_dir/.test-critical-grandchild-pid")" 2>/dev/null || \
      fail "processo neto da fase critica sobreviveu ao abort do process group"
  fi
  grep -q '^release:rollback' "$pipeline_log" || \
    fail "release pending deveria sofrer rollback depois da perda do lock"
  [[ ! -e "$state_dir/state/pending-sha" ]] || fail "rollback deveria limpar pending"
  grep -Fq 'docker:ps -q --filter label=com.suitee.migration-release=' "$pipeline_log" || \
    fail "cleanup nao filtrou a release da propria execucao"
  grep -Fq -- '--filter label=com.suitee.migration-run=' "$pipeline_log" || \
    fail "cleanup nao filtrou a identidade unica da propria execucao"
  grep -Fq 'docker:rm -f own-migration-container' "$pipeline_log" || \
    fail "cleanup nao removeu o container da propria execucao"
  ! grep -Fq 'docker:rm -f foreign-migration-container' "$pipeline_log" || \
    fail "cleanup removeu container de outra execucao com a mesma SHA"
  (( tests_run += 1 ))
}

test_permissive_environment_file_is_rejected() {
  setup_case permissive-env
  chmod 644 "$original_env"
  run_deploy
  (( last_status != 0 )) || fail "env privilegiado 0644 deveria ser rejeitado"
  grep -Fq 'nao pode ser legivel por grupo/outros' "$case_dir/output.log" || \
    fail "mode permissivo do env nao foi diagnosticado"
  [[ ! -s "$pipeline_log" ]] || fail "env permissivo deveria falhar antes do pipeline"
  (( tests_run += 1 ))
}

test_symlink_environment_file_is_rejected() {
  local real_env
  setup_case symlink-env
  real_env="$case_dir/.env.real"
  mv "$original_env" "$real_env"
  ln -s "$real_env" "$original_env"
  run_deploy
  (( last_status != 0 )) || fail "symlink de env privilegiado deveria ser rejeitado"
  grep -Fq 'arquivo de ambiente ausente ou ilegivel' "$case_dir/output.log" || \
    fail "symlink de env nao foi diagnosticado"
  [[ ! -s "$pipeline_log" ]] || fail "symlink de env deveria falhar antes do pipeline"
  (( tests_run += 1 ))
}

test_internal_supabase_public_url_is_rejected() {
  local candidate case_name rewritten_env
  while IFS='|' read -r case_name candidate; do
    setup_case "internal-supabase-$case_name"
    rewritten_env="$case_dir/.env.rewritten"
    awk -v replacement="SUPABASE_PUBLIC_URL=$candidate" '
      /^SUPABASE_PUBLIC_URL=/ {
        print replacement
        next
      }
      { print }
    ' "$original_env" > "$rewritten_env"
    mv "$rewritten_env" "$original_env"
    chmod 600 "$original_env"

    run_deploy
    (( last_status != 0 )) || fail "$candidate deveria bloquear deploy"
    grep -Fq 'SUPABASE_PUBLIC_URL' "$case_dir/output.log" || \
      fail "$candidate nao foi diagnosticada como URL publica invalida"
    [[ ! -s "$pipeline_log" ]] || fail "URL interna do Supabase deveria falhar antes do pipeline"
  done <<'EOF'
docker|https://host.docker.internal:54321
localhost-case|https://LOCALHOST.:54321
private-10|https://10.10.0.5:54321
private-172|https://172.18.0.2
unspecified|https://0.0.0.0
single-label|https://supabase:54321
invalid-port|https://project.supabase.co:abc
query|https://project.supabase.co/?debug=1
EOF
  (( tests_run += 1 ))
}

test_rebuild_divergence_preserves_write_once_image_manifest() {
  local manifest before_digest after_digest
  setup_case divergent-image-replay
  write_local_image_manifest old-content
  manifest="$state_dir/state/releases/$tag/local-images.tsv"
  before_digest="$(shasum -a 256 "$manifest" | awk '{print $1}')"

  run_deploy
  (( last_status != 0 )) || fail "rebuild divergente da mesma SHA deveria falhar"
  grep -Fq 'rebuild da mesma release produziu imagens divergentes' "$case_dir/output.log" || \
    fail "divergencia de imagem nao foi diagnosticada"
  after_digest="$(shasum -a 256 "$manifest" | awk '{print $1}')"
  [[ "$after_digest" == "$before_digest" ]] || \
    fail "rebuild divergente alterou manifesto write-once existente"
  ! grep -q '^gate:apply' "$pipeline_log" || fail "divergencia deveria falhar antes do apply"
  ! grep -q '^release:deploy' "$pipeline_log" || fail "divergencia deveria falhar antes da release"
  (( tests_run += 1 ))
}

test_success_uses_one_env_snapshot
test_failure_before_pending_does_not_rollback
test_smoke_failure_rolls_back_own_pending_release
test_existing_lock_is_preserved
test_lock_loss_aborts_critical_phase_and_rolls_back
test_rebuild_divergence_preserves_write_once_image_manifest
test_permissive_environment_file_is_rejected
test_symlink_environment_file_is_rejected
test_internal_supabase_public_url_is_rejected

printf 'deploy_environment_test: OK (%d cenarios)\n' "$tests_run"
