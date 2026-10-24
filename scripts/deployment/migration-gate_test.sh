#!/usr/bin/env bash
set -euo pipefail

runtime_recipe_digest() {
  local runtime_dir
  runtime_dir="${FAKE_RUNTIME_DIR:?FAKE_RUNTIME_DIR_required}"
  {
    printf '%s\t' 'Dockerfile'
    shasum -a 256 "$runtime_dir/supabase-cli.Dockerfile" | awk '{print $1}'
    printf '%s\t' 'package.json'
    shasum -a 256 "$runtime_dir/supabase-cli/package.json" | awk '{print $1}'
    printf '%s\t' 'package-lock.json'
    shasum -a 256 "$runtime_dir/supabase-cli/package-lock.json" | awk '{print $1}'
  } | shasum -a 256 | awk '{print $1}'
}

fake_docker_main() {
  local all_args=" $* "

  : "${FAKE_DOCKER_LOG:?FAKE_DOCKER_LOG_required}"
  : "${FAKE_LEDGER_FILE:?FAKE_LEDGER_FILE_required}"
  [[ "$all_args" != *" --env-file "* ]] || {
    printf 'fake docker: env-file completo nao pode entrar no container\n' >&2
    return 89
  }
  [[ "$all_args" != *"postgresql://"* && "$all_args" != *"postgres://"* ]] || {
    printf 'fake docker: URI do banco vazou nos argumentos\n' >&2
    return 89
  }
  if [[ "${1:-}" == run ]]; then
    [[ "$all_args" == *" --label com.suitee.migration-release="* && \
       "$all_args" == *" --label com.suitee.migration-run="* && \
       "$all_args" == *" --label com.suitee.migration-process="* && \
       "$all_args" == *" --label com.suitee.migration-phase="* ]] || {
      printf 'fake docker: labels de isolamento da execucao estao incompletos\n' >&2
      return 89
    }
  fi

  case "${1:-}" in
    image)
      [[ "${2:-}" == inspect ]] || return 99
      if [[ "$(cat "$FAKE_CLI_IMAGE_IDENTITY_FILE")" == current ]]; then
        printf '2.110.0|%s\n' "$(runtime_recipe_digest)"
      fi
      return 0
      ;;
    build)
      grep -Fq 'node:24.22.1-bookworm-slim@sha256:55fb5f5a527ea2c5c4a95f963e48ef90aa38c7b346054fdc8ee9957a2b55d205' \
        "$FAKE_RUNTIME_DIR/supabase-cli.Dockerfile" || return 90
      grep -Fq 'npm ci --omit=dev --ignore-scripts' \
        "$FAKE_RUNTIME_DIR/supabase-cli.Dockerfile" || return 90
      grep -Fq 'sha512-63QKsdLSVOFKTqABIAeOpg12daBZb9WYqc1NeMNimDP+gFGY8YsIh7VOJawUENXhIWWRlWNprHCOmafCc3LD7Q==' \
        "$FAKE_RUNTIME_DIR/supabase-cli/package-lock.json" || return 90
      [[ "$all_args" == *" --build-arg RUNTIME_RECIPE_SHA256=$(runtime_recipe_digest) "* ]] || return 90
      printf '%s\n' current > "$FAKE_CLI_IMAGE_IDENTITY_FILE"
      printf 'supabase:image-build\n' >> "$FAKE_DOCKER_LOG"
      return 0
      ;;
    logs)
      [[ "$(cat "$FAKE_LOCK_RUNNING_FILE")" == true ]] && printf '%s\n' 'MIGRATION_DB_LOCK_ACQUIRED'
      return 0
      ;;
    inspect)
      if [[ "$all_args" == *" {{.Id}} "* ]]; then
        printf '%064d\n' 4
      else
        cat "$FAKE_LOCK_RUNNING_FILE"
      fi
      return 0
      ;;
    rm)
      printf '%s\n' false > "$FAKE_LOCK_RUNNING_FILE"
      printf 'postgres:lock-remove\n' >> "$FAKE_DOCKER_LOG"
      return 0
      ;;
  esac

  if [[ "$all_args" == *" postgres:16.14-alpine3.22@sha256:786dab398303b8ce7cb76b407bb21ef2e4dfbbbd4c6abcf3d29b3130467ffdbc "* ]]; then
    if [[ "$all_args" == *"/opt/suitee/database-security-check.sql"* ]]; then
      printf 'postgres:security-%s\n' "${DATABASE_CHECK_MODE:?}" >> "$FAKE_DOCKER_LOG"
      [[ "${FAKE_SECURITY_CHECK_FAIL:-false}" != true ]] || return 94
      return 0
    fi
    if [[ "$all_args" == *" run -d "* && "$all_args" == *"pg_advisory_xact_lock"* ]]; then
      [[ "$all_args" == *"SET LOCAL statement_timeout = 0;"* ]] || {
        printf 'fake docker: advisory lock nao desativou statement_timeout\n' >&2
        return 90
      }
      printf '%s\n' true > "$FAKE_LOCK_RUNNING_FILE"
      printf 'postgres:lock-start\n' >> "$FAKE_DOCKER_LOG"
      printf '%s\n' fake-lock-container
      return 0
    fi
    if [[ "$all_args" == *"to_regclass"* ]]; then
      printf 'postgres:exists\n' >> "$FAKE_DOCKER_LOG"
      if [[ "$all_args" == *"ops.deployment_migration_checksums"* ]]; then
        if [[ "$(cat "$FAKE_CHECKSUM_EXISTS_FILE")" == "true" ]]; then
          printf 't\n'
        else
          printf 'f\n'
        fi
      elif [[ "${FAKE_LEDGER_EXISTS:-true}" == "true" ]]; then
        printf 't\n'
      else
        printf 'f\n'
      fi
      return 0
    fi
    if [[ "$all_args" == *"version::text"* && "$all_args" != *"ops.deployment_migration_checksums"* ]]; then
      printf 'postgres:versions\n' >> "$FAKE_DOCKER_LOG"
      [[ -f "$FAKE_LEDGER_FILE" ]] && cat "$FAKE_LEDGER_FILE"
      return 0
    fi
    if [[ "$all_args" == *"ops.deployment_migration_checksums"* && "$all_args" == *"sha256"* && "$all_args" != *"INSERT INTO"* ]]; then
      printf 'postgres:checksums\n' >> "$FAKE_DOCKER_LOG"
      [[ -f "$FAKE_CHECKSUM_FILE" ]] && cat "$FAKE_CHECKSUM_FILE"
      return 0
    fi
    if [[ "$all_args" == *"INSERT INTO ops.deployment_migration_checksums"* ]]; then
      printf 'postgres:checksum-insert\n' >> "$FAKE_DOCKER_LOG"
      printf '%s\t%s\t%s\tgate\t%s\n' \
        "$MIGRATION_VERSION" "$MIGRATION_SHA256" "$MIGRATION_NAME" "$MIGRATION_RELEASE_TAG" >> "$FAKE_CHECKSUM_FILE"
      sort "$FAKE_CHECKSUM_FILE" -o "$FAKE_CHECKSUM_FILE"
      return 0
    fi
  fi

  if [[ "$all_args" == *" suitee/supabase-cli:2.110.0 "* ]]; then
    [[ "$all_args" != *"npx"* && "$all_args" == *"/opt/supabase-cli/node_modules/.bin/supabase"* ]] || {
      printf 'fake docker: runtime Supabase CLI nao esta preconstruido/pinado\n' >&2
      return 90
    }
    [[ "$all_args" == *":/workspace/supabase:ro"* ]] || {
      printf 'fake docker: projeto Supabase completo nao foi montado read-only\n' >&2
      return 90
    }
    if [[ "$all_args" == *"--dry-run"* ]]; then
      printf 'supabase:dry-run\n' >> "$FAKE_DOCKER_LOG"
      [[ "${FAKE_DRY_RUN_FAIL:-false}" != "true" ]] || return 91
      printf 'Finished supabase db push --dry-run.\n'
      return 0
    fi
    if [[ "$all_args" == *"--yes"* ]]; then
      printf 'supabase:apply\n' >> "$FAKE_DOCKER_LOG"
      [[ "${FAKE_APPLY_FAIL:-false}" != "true" ]] || return 92
      if [[ -n "${FAKE_APPLY_RESULT_FILE:-}" ]]; then
        cp "$FAKE_APPLY_RESULT_FILE" "$FAKE_LEDGER_FILE"
      fi
      if [[ "${FAKE_CRASH_AFTER_APPLY:-false}" == true ]]; then
        printf '%s\n' 'simulated crash after db push' >&2
        return 93
      fi
      if [[ "$(cat "$FAKE_CHECKSUM_EXISTS_FILE")" == "false" ]] && \
         grep -Fxq '20260721190000' "$FAKE_APPLY_RESULT_FILE"; then
        printf '%s\n' true > "$FAKE_CHECKSUM_EXISTS_FILE"
        : > "$FAKE_CHECKSUM_FILE"
        while IFS= read -r version; do
          [[ "$version" != '20260721190000' ]] || continue
          file="$(find "$MIGRATION_DIR" -maxdepth 1 -type f -name "${version}_*.sql" -print | head -n 1)"
          [[ -n "$file" ]] || continue
          digest="$(shasum -a 256 "$file" | awk '{print $1}')"
          printf '%s\t%s\t%s\tbootstrap\t20260721190000\n' \
            "$version" "$digest" "${file##*/}" >> "$FAKE_CHECKSUM_FILE"
        done < "$FAKE_APPLY_RESULT_FILE"
      fi
      printf 'Finished supabase db push --yes.\n'
      return 0
    fi
  fi

  printf 'fake docker: chamada inesperada: %s\n' "$*" >&2
  return 99
}

if [[ "$(basename "$0")" == "migration-gate-fake-docker" ]]; then
  fake_docker_main "$@"
  exit $?
fi

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
gate="$script_dir/migration-gate.sh"
test_script="$script_dir/$(basename "${BASH_SOURCE[0]}")"
tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/suitee-migration-gate-test.XXXXXX")"
cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

fake_docker="$tmp_dir/migration-gate-fake-docker"
ln -s "$test_script" "$fake_docker"

tag="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
run_counter=0
last_status=0
last_output=""
tests_run=0

fail() {
  printf 'migration_gate_test: FALHOU: %s\n' "$*" >&2
  if [[ -n "$last_output" && -f "$last_output" ]]; then
    printf '%s\n' '--- output ---' >&2
    sed -n '1,240p' "$last_output" >&2
  fi
  exit 1
}

setup_case() {
  local name="$1"
  case_dir="$tmp_dir/$name"
  migration_dir="$case_dir/migrations"
  state_dir="$case_dir/state"
  env_file="$case_dir/.env.test"
  ledger_file="$case_dir/remote-ledger.txt"
  apply_result_file="$case_dir/apply-result.txt"
  checksum_file="$case_dir/remote-checksums.tsv"
  checksum_exists_file="$case_dir/checksum-exists.txt"
  lock_running_file="$case_dir/lock-running.txt"
  cli_image_identity_file="$case_dir/cli-image-identity.txt"
  docker_log="$case_dir/docker.log"

  mkdir -p "$migration_dir" "$state_dir"
  printf '%s\n' 'project_id = "migration-gate-test"' > "$case_dir/config.toml"
  printf '%s\n' \
    'MIGRATION_DATABASE_URI=postgresql://migrator:migration-secret@database:5432/postgres?sslmode=require' \
    'DATABASE_URI_SERVICE=postgresql://service:service-secret@database:5432/postgres?sslmode=require' > "$env_file"
  : > "$ledger_file"
  : > "$apply_result_file"
  : > "$checksum_file"
  printf '%s\n' true > "$checksum_exists_file"
  printf '%s\n' false > "$lock_running_file"
  printf '%s\n' current > "$cli_image_identity_file"
  : > "$docker_log"

  export FAKE_DOCKER_LOG="$docker_log"
  export FAKE_LEDGER_FILE="$ledger_file"
  export FAKE_LEDGER_EXISTS=true
  export FAKE_APPLY_RESULT_FILE="$apply_result_file"
  export FAKE_CHECKSUM_FILE="$checksum_file"
  export FAKE_CHECKSUM_EXISTS_FILE="$checksum_exists_file"
  export FAKE_LOCK_RUNNING_FILE="$lock_running_file"
  export FAKE_CLI_IMAGE_IDENTITY_FILE="$cli_image_identity_file"
  export FAKE_RUNTIME_DIR="$script_dir"
  export FAKE_DRY_RUN_FAIL=false
  export FAKE_APPLY_FAIL=false
  export FAKE_CRASH_AFTER_APPLY=false
  export FAKE_SECURITY_CHECK_FAIL=false
}

add_migration() {
  local version="$1"
  local name="$2"
  local body="${3:-SELECT 1;}"
  printf '%s\n' "$body" > "$migration_dir/${version}_${name}.sql"
}

write_versions() {
  local target="$1"
  local version file digest migration_name
  shift
  : > "$target"
  while (( $# > 0 )); do
    printf '%s\n' "$1" >> "$target"
    shift
  done

  if [[ "$target" == "$ledger_file" ]]; then
    : > "$checksum_file"
    while IFS= read -r version; do
      file="$(find "$migration_dir" -maxdepth 1 -type f -name "${version}_*.sql" -print | head -n 1)"
      [[ -n "$file" ]] || continue
      digest="$(shasum -a 256 "$file" | awk '{print $1}')"
      migration_name="${file##*/}"
      printf '%s\t%s\t%s\tgate\tbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n' \
        "$version" "$digest" "$migration_name" >> "$checksum_file"
    done < "$ledger_file"
    sort "$checksum_file" -o "$checksum_file"
  fi
}

run_gate() {
  local phase="$1"
  local approval="$2"
  (( run_counter += 1 ))
  last_output="$case_dir/run-${run_counter}-${phase}.log"

  set +e
  (
    export MIGRATION_DIR="$migration_dir"
    export MIGRATION_STATE_DIR="$state_dir"
    export DOCKER_BIN="$fake_docker"
    if [[ "$approval" == "__unset__" ]]; then
      unset MIGRATION_APPROVAL_SHA
    else
      export MIGRATION_APPROVAL_SHA="$approval"
    fi
    "$gate" "$phase" "$env_file" "$tag"
  ) > "$last_output" 2>&1
  last_status=$?
  set -e
}

expect_success() {
  local phase="$1"
  local approval="${2:-__unset__}"
  run_gate "$phase" "$approval"
  (( last_status == 0 )) || fail "$phase deveria passar (status $last_status)"
}

expect_failure() {
  local phase="$1"
  local approval="$2"
  local expected="$3"
  run_gate "$phase" "$approval"
  (( last_status != 0 )) || fail "$phase deveria falhar"
  grep -Fq "$expected" "$last_output" || fail "$phase nao reportou: $expected"
}

assert_no_apply() {
  if grep -q '^supabase:apply$' "$docker_log"; then
    fail "db push --yes nao deveria ter sido executado"
  fi
}

assert_apply_sequence() {
  local expected="$case_dir/expected-supabase-sequence.txt"
  local actual="$case_dir/actual-supabase-sequence.txt"
  printf '%s\n' 'supabase:dry-run' 'supabase:apply' 'supabase:dry-run' > "$expected"
  grep '^supabase:' "$docker_log" > "$actual" || true
  cmp -s "$expected" "$actual" || fail "ordem esperada era dry-run -> apply -> dry-run"
}

test_noop_ledger() {
  setup_case noop
  add_migration 20260101000000 create_base 'CREATE TABLE base (id bigint);'
  write_versions "$ledger_file" 20260101000000
  write_versions "$apply_result_file" 20260101000000

  expect_success preflight
  : > "$docker_log"
  expect_success apply
  expect_success verify
  assert_no_apply

  local release_state="$state_dir/$tag"
  [[ -s "$release_state/manifest.tsv" ]] || fail "manifest.tsv nao foi persistido"
  grep -Eq '^[0-9a-f]{64}$' "$release_state/database-target.sha256" || \
    fail "database-target.sha256 nao foi persistido"
  if grep -Fq 'postgresql://' "$release_state/database-target.sha256"; then
    fail "database-target.sha256 nao pode conter a URI"
  fi
  [[ -s "$release_state/preflight.sha256" ]] || fail "preflight.sha256 nao foi persistido"
  [[ -s "$release_state/apply.sha256" ]] || fail "apply.sha256 nao foi persistido"
  [[ -s "$release_state/verified.sha256" ]] || fail "verified.sha256 nao foi persistido"
  grep -Eq $'^migration\t20260101000000\t[0-9a-f]{64}\t20260101000000_create_base.sql$' \
    "$release_state/manifest.tsv" || fail "manifesto nao vincula nome e SHA256"
  (( tests_run += 1 ))
}

test_missing_approval() {
  setup_case missing-approval
  add_migration 20260101000000 create_base
  add_migration 20260201000000 add_feature
  write_versions "$ledger_file" 20260101000000
  write_versions "$apply_result_file" 20260101000000 20260201000000

  # A persistent value in the env file must never grant approval.
  printf '%s\n' "MIGRATION_APPROVAL_SHA=$tag" >> "$env_file"
  : > "$docker_log"
  expect_failure preflight __unset__ 'dry-run e preflight foram persistidos'
  grep -q '^supabase:dry-run$' "$docker_log" || fail "preflight sem aprovacao deve executar dry-run"
  [[ -s "$state_dir/$tag/preflight.sha256" ]] || fail "preflight sem aprovacao deve persistir evidencia"

  expect_success preflight "$tag"
  : > "$docker_log"
  expect_failure apply __unset__ 'MIGRATION_APPROVAL_SHA deve ser exatamente'
  assert_no_apply
  (( tests_run += 1 ))
}

test_apply_order() {
  setup_case apply-order
  add_migration 20260101000000 create_base
  add_migration 20260201000000 add_feature
  write_versions "$ledger_file" 20260101000000
  write_versions "$apply_result_file" 20260101000000 20260201000000

  expect_success preflight "$tag"
  : > "$docker_log"
  expect_success apply "$tag"
  assert_apply_sequence
  cmp -s "$ledger_file" "$apply_result_file" || fail "fake apply nao atualizou o ledger"
  [[ -s "$state_dir/$tag/ledger-after.txt" ]] || fail "ledger-after.txt nao foi persistido"
  (( tests_run += 1 ))
}

test_remote_only_version() {
  setup_case remote-only
  add_migration 20260101000000 create_base
  write_versions "$ledger_file" 20260101000000 20260301000000

  expect_failure preflight __unset__ 'versao remota sem arquivo local: 20260301000000'
  assert_no_apply
  (( tests_run += 1 ))
}

test_retroactive_pending_version() {
  setup_case retroactive
  add_migration 20260101000000 late_old_change
  add_migration 20260201000000 current_remote
  write_versions "$ledger_file" 20260201000000

  expect_failure preflight __unset__ 'nao e forward-only'
  assert_no_apply
  (( tests_run += 1 ))
}

test_post_push_divergence() {
  setup_case post-push-divergence
  add_migration 20260101000000 create_base
  add_migration 20260201000000 add_feature
  write_versions "$ledger_file" 20260101000000
  # Simulate a successful CLI exit that failed to record the pending version.
  write_versions "$apply_result_file" 20260101000000

  expect_success preflight "$tag"
  : > "$docker_log"
  expect_failure apply "$tag" 'ledger remoto diverge do manifesto depois do apply'
  assert_apply_sequence
  [[ ! -e "$state_dir/$tag/apply.sha256" ]] || fail "apply divergente nao pode produzir evidencia"
  (( tests_run += 1 ))
}

test_manifest_changed_after_preflight() {
  setup_case manifest-changed
  add_migration 20260101000000 create_base
  add_migration 20260201000000 add_feature 'ALTER TABLE base ADD COLUMN feature text;'
  write_versions "$ledger_file" 20260101000000
  write_versions "$apply_result_file" 20260101000000 20260201000000

  expect_success preflight "$tag"
  printf '%s\n' 'ALTER TABLE base ADD COLUMN changed_after_review boolean;' > \
    "$migration_dir/20260201000000_add_feature.sql"
  : > "$docker_log"
  expect_failure apply "$tag" 'manifesto de migrations mudou desde o preflight'
  assert_no_apply
  (( tests_run += 1 ))
}

test_wrong_approval_rejected() {
  setup_case wrong-approval
  add_migration 20260101000000 create_base
  write_versions "$ledger_file" 20260101000000

  wrong_tag="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  expect_failure preflight "$wrong_tag" 'MIGRATION_APPROVAL_SHA informado nao corresponde'
  grep -q '^supabase:dry-run$' "$docker_log" || fail "preflight com aprovacao errada deve registrar dry-run"
  [[ -s "$state_dir/$tag/preflight.sha256" ]] || fail "preflight com aprovacao errada deve persistir evidencia"
  assert_no_apply
  (( tests_run += 1 ))
}

test_missing_remote_ledger() {
  setup_case missing-ledger
  add_migration 20260101000000 create_base
  export FAKE_LEDGER_EXISTS=false

  expect_failure preflight __unset__ 'ledger remoto supabase_migrations.schema_migrations ausente'
  assert_no_apply
  (( tests_run += 1 ))
}

test_duplicate_local_version() {
  setup_case duplicate-local
  add_migration 20260101000000 create_base
  add_migration 20260101000000 duplicate_version

  expect_failure preflight __unset__ 'versao local duplicada: 20260101000000'
  assert_no_apply
  (( tests_run += 1 ))
}

test_duplicate_remote_version() {
  setup_case duplicate-remote
  add_migration 20260101000000 create_base
  write_versions "$ledger_file" 20260101000000 20260101000000

  expect_failure preflight __unset__ 'versao remota duplicada no ledger: 20260101000000'
  assert_no_apply
  (( tests_run += 1 ))
}

test_database_target_changed_after_preflight() {
  setup_case database-target-changed
  add_migration 20260101000000 create_base
  add_migration 20260201000000 add_feature
  write_versions "$ledger_file" 20260101000000
  write_versions "$apply_result_file" 20260101000000 20260201000000

  expect_success preflight "$tag"
  printf '%s\n' \
    'MIGRATION_DATABASE_URI=postgresql://migrator:migration-secret@other-database:5432/postgres?sslmode=require' \
    'DATABASE_URI_SERVICE=postgresql://service:service-secret@other-database:5432/postgres?sslmode=require' > "$env_file"
  : > "$docker_log"
  expect_failure apply "$tag" 'binding write-once deste ambiente'
  [[ ! -s "$docker_log" ]] || fail "mudanca de alvo deve falhar antes de consultar Docker/Postgres"
  [[ ! -e "$state_dir/$tag/apply.sha256" ]] || fail "alvo alterado nao pode produzir evidencia de apply"
  (( tests_run += 1 ))
}

test_database_password_rotation_preserves_target() {
  setup_case database-password-rotation
  add_migration 20260101000000 create_base
  add_migration 20260201000000 add_feature
  write_versions "$ledger_file" 20260101000000
  write_versions "$apply_result_file" 20260101000000 20260201000000

  expect_success preflight "$tag"
  printf '%s\n' \
    'MIGRATION_DATABASE_URI=postgresql://migrator:new-migration-secret@database:5432/postgres?sslmode=require' \
    'DATABASE_URI_SERVICE=postgresql://service:service-secret@database:5432/postgres?sslmode=require' > "$env_file"
  : > "$docker_log"
  expect_success apply "$tag"
  assert_apply_sequence
  (( tests_run += 1 ))
}

test_verify_blocks_post_apply_drift() {
  setup_case verify-drift
  add_migration 20260101000000 create_base
  add_migration 20260201000000 add_feature
  write_versions "$ledger_file" 20260101000000
  write_versions "$apply_result_file" 20260101000000 20260201000000

  expect_success preflight "$tag"
  expect_success apply "$tag"
  write_versions "$ledger_file" 20260101000000
  : > "$docker_log"
  expect_failure verify __unset__ 'verify encontrou migrations locais ausentes no ledger remoto'
  [[ ! -e "$state_dir/$tag/verified.sha256" ]] || fail "verify com drift nao pode produzir evidencia"
  assert_no_apply
  (( tests_run += 1 ))
}

test_checksum_mismatch_before_preflight() {
  setup_case checksum-mismatch
  add_migration 20260101000000 create_base 'CREATE TABLE base (id bigint);'
  write_versions "$ledger_file" 20260101000000
  printf '%s\n' 'CREATE TABLE base (id text);' > "$migration_dir/20260101000000_create_base.sql"

  expect_failure preflight __unset__ 'checksum da migration aplicada diverge do arquivo local: 20260101000000'
  assert_no_apply
  (( tests_run += 1 ))
}

test_checksum_name_mismatch_before_preflight() {
  local rewritten="$tmp_dir/checksum-name-rewritten.tsv"
  setup_case checksum-name-mismatch
  add_migration 20260101000000 create_base
  write_versions "$ledger_file" 20260101000000
  awk -F '\t' 'BEGIN { OFS = "\t" } { $3 = "20260101000000_wrong_name.sql"; print }' \
    "$checksum_file" > "$rewritten"
  mv "$rewritten" "$checksum_file"

  expect_failure preflight __unset__ 'nome da migration aplicada diverge do arquivo local: 20260101000000'
  assert_no_apply
  (( tests_run += 1 ))
}

test_missing_historical_checksum() {
  setup_case missing-checksum
  add_migration 20260101000000 create_base
  write_versions "$ledger_file" 20260101000000
  : > "$checksum_file"

  expect_failure preflight __unset__ 'ledger de checksums nao cobre exatamente as migrations aplicadas'
  assert_no_apply
  (( tests_run += 1 ))
}

test_gate_lock_blocks_concurrent_phase() {
  setup_case concurrent-gate
  add_migration 20260101000000 create_base
  write_versions "$ledger_file" 20260101000000
  mkdir -p "$state_dir/$tag/gate.lock"
  printf '%s\n' 'pid=99999' > "$state_dir/$tag/gate.lock/owner"

  expect_failure preflight __unset__ 'outra fase do gate esta ativa ou deixou lock'
  [[ -f "$state_dir/$tag/gate.lock/owner" ]] || fail "gate concorrente nao pode remover lock alheio"
  (( tests_run += 1 ))
}

test_checksum_bootstrap_is_applied_and_completed() {
  setup_case checksum-bootstrap
  add_migration 20260101000000 create_base
  add_migration 20260721190000 deployment_migration_checksums
  write_versions "$ledger_file" 20260101000000
  write_versions "$apply_result_file" 20260101000000 20260721190000
  : > "$checksum_file"
  printf '%s\n' false > "$checksum_exists_file"

  expect_success preflight "$tag"
  expect_success apply "$tag"
  expect_success verify
  grep -Eq $'^20260101000000\t[0-9a-f]{64}\t20260101000000_create_base.sql\tbootstrap\t20260721190000$' \
    "$checksum_file" || fail "bootstrap nao semeou checksum historico com provenance"
  grep -Eq $'^20260721190000\t[0-9a-f]{64}\t20260721190000_deployment_migration_checksums.sql\tgate\t[a-f0-9]{40}$' \
    "$checksum_file" || fail "gate nao registrou checksum do bootstrap com provenance"
  (( tests_run += 1 ))
}

test_hold_lock_lifecycle() {
  local lock_output lock_pid acquired=false released=false attempt release_dir
  setup_case hold-lock
  add_migration 20260101000000 create_base
  write_versions "$ledger_file" 20260101000000
  expect_success preflight
  : > "$docker_log"
  lock_output="$case_dir/hold-lock.log"

  (
    export MIGRATION_DIR="$migration_dir"
    export MIGRATION_STATE_DIR="$state_dir"
    export DOCKER_BIN="$fake_docker"
    exec "$gate" hold-lock "$env_file" "$tag"
  ) > "$lock_output" 2>&1 &
  lock_pid=$!
  for attempt in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
    if grep -Fq 'MIGRATION_DB_LOCK_ACQUIRED' "$lock_output"; then
      acquired=true
      break
    fi
    kill -0 "$lock_pid" 2>/dev/null || break
    sleep 0.1
  done
  if [[ "$acquired" != true ]]; then
    kill "$lock_pid" 2>/dev/null || true
    wait "$lock_pid" 2>/dev/null || true
    last_output="$lock_output"
    fail "hold-lock nao adquiriu advisory lock"
  fi
  release_dir="$state_dir/$tag"
  cp "$release_dir/db-lock.owner" "$release_dir/db-lock.release-request"
  for attempt in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
    if [[ -s "$release_dir/db-lock.released" ]]; then
      released=true
      break
    fi
    kill -0 "$lock_pid" 2>/dev/null || break
    sleep 0.1
  done
  [[ "$released" == true ]] || {
    kill "$lock_pid" 2>/dev/null || true
    wait "$lock_pid" 2>/dev/null || true
    fail "hold-lock nao confirmou liberacao controlada"
  }
  wait "$lock_pid"
  cmp -s "$release_dir/db-lock.release-request" "$release_dir/db-lock.released" || \
    fail "ack de liberacao nao corresponde ao holder"
  grep -q '^postgres:lock-start$' "$docker_log" || fail "container de lock nao iniciou"
  grep -q '^postgres:lock-remove$' "$docker_log" || fail "container de lock nao foi removido"
  [[ ! -e "$state_dir/$tag/db-lock.owner" ]] || fail "owner do advisory lock nao foi limpo"
  (( tests_run += 1 ))
}

test_connection_options_override_is_rejected() {
  setup_case connection-options
  add_migration 20260101000000 create_base
  printf '%s\n' \
    'MIGRATION_DATABASE_URI=postgresql://migrator:migration-secret@database:5432/postgres?sslmode=require&OpTiOnS=-c%20role%3Dservice' \
    'DATABASE_URI_SERVICE=postgresql://service:service-secret@database:5432/postgres?sslmode=require' > "$env_file"

  expect_failure preflight __unset__ 'nao pode sobrescrever identidade do alvo via query string'
  [[ ! -s "$docker_log" ]] || fail "options deve falhar antes de Docker/Postgres"
  (( tests_run += 1 ))
}

test_environment_database_target_is_write_once_across_releases() {
  local original_tag="$tag"
  setup_case environment-target-binding
  add_migration 20260101000000 create_base
  write_versions "$ledger_file" 20260101000000
  expect_success preflight
  [[ -s "$state_dir/database-target.sha256" ]] || fail "preflight nao vinculou alvo global do ambiente"

  tag="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  printf '%s\n' \
    'MIGRATION_DATABASE_URI=postgresql://migrator:migration-secret@other-database:5432/postgres?sslmode=require' \
    'DATABASE_URI_SERVICE=postgresql://service:service-secret@other-database:5432/postgres?sslmode=require' > "$env_file"
  expect_failure preflight __unset__ 'binding write-once deste ambiente'
  tag="$original_tag"
  (( tests_run += 1 ))
}

test_database_security_invariants_are_enforced() {
  setup_case database-security-invariants
  add_migration 20260101000000 create_base
  write_versions "$ledger_file" 20260101000000
  export FAKE_SECURITY_CHECK_FAIL=true

  expect_failure preflight __unset__ 'invariantes de seguranca do banco falharam'
  grep -Fq 'postgres:security-migration' "$docker_log" || \
    fail "preflight nao executou verificacao real da role de migration"
  (( tests_run += 1 ))
}

test_transaction_pooling_uri_is_rejected() {
  setup_case transaction-pooling
  add_migration 20260101000000 create_base
  printf '%s\n' \
    'MIGRATION_DATABASE_URI=postgresql://migrator:migration-secret@database:6543/postgres' \
    'DATABASE_URI_SERVICE=postgresql://service:service-secret@database:5432/postgres' > "$env_file"

  expect_failure preflight __unset__ 'nao pode usar PgBouncer transaction pooling'
  [[ ! -s "$docker_log" ]] || fail "URI 6543 deve falhar antes de Docker/Postgres"
  (( tests_run += 1 ))
}

test_percent_encoded_target_override_is_rejected() {
  setup_case percent-encoded-target
  add_migration 20260101000000 create_base
  printf '%s\n' \
    'MIGRATION_DATABASE_URI=postgresql://migrator:migration-secret@database:5432/postgres?sslmode=require&ho%73t=other.invalid' \
    'DATABASE_URI_SERVICE=postgresql://service:service-secret@database:5432/postgres?sslmode=require' > "$env_file"

  expect_failure preflight __unset__ 'nomes percent-encoded nao sao aceitos'
  [[ ! -s "$docker_log" ]] || fail "override percent-encoded deve falhar antes de Docker/Postgres"
  (( tests_run += 1 ))
}

test_migration_role_must_be_distinct_from_runtime_role() {
  setup_case shared-database-role
  add_migration 20260101000000 create_base
  printf '%s\n' \
    'MIGRATION_DATABASE_URI=postgresql://service:migration-secret@database:5432/postgres?sslmode=require' \
    'DATABASE_URI_SERVICE=postgresql://service:service-secret@database:5432/postgres?sslmode=require' > "$env_file"

  expect_failure preflight __unset__ 'deve usar uma role distinta de DATABASE_URI_SERVICE'
  [[ ! -s "$docker_log" ]] || fail "role compartilhada deve falhar antes de Docker/Postgres"
  (( tests_run += 1 ))
}

test_percent_encoded_role_cannot_bypass_separation() {
  setup_case percent-encoded-role
  add_migration 20260101000000 create_base
  printf '%s\n' \
    'MIGRATION_DATABASE_URI=postgresql://ser%76ice:migration-secret@database:5432/postgres?sslmode=require' \
    'DATABASE_URI_SERVICE=postgresql://service:service-secret@database:5432/postgres?sslmode=require' > "$env_file"

  expect_failure preflight __unset__ 'percent-encoding e nomes ambiguos nao sao aceitos'
  [[ ! -s "$docker_log" ]] || fail "role percent-encoded deve falhar antes de Docker/Postgres"
  (( tests_run += 1 ))
}

test_migration_and_runtime_database_scope_must_match() {
  setup_case divergent-database-scope
  add_migration 20260101000000 create_base
  printf '%s\n' \
    'MIGRATION_DATABASE_URI=postgresql://migrator:migration-secret@other-database:5432/postgres?sslmode=require' \
    'DATABASE_URI_SERVICE=postgresql://service:service-secret@database:5432/postgres?sslmode=require' > "$env_file"

  expect_failure preflight __unset__ 'devem apontar para o mesmo host, porta e database'
  [[ ! -s "$docker_log" ]] || fail "alvos divergentes devem falhar antes de Docker/Postgres"
  (( tests_run += 1 ))
}

test_release_tag_must_be_full_git_sha() {
  local valid_tag="$tag"
  setup_case invalid-release-tag
  add_migration 20260101000000 create_base
  tag='release-not-a-sha'
  expect_failure preflight __unset__ 'use a SHA completa do Git'
  tag="$valid_tag"
  [[ ! -s "$docker_log" ]] || fail "tag invalida deve falhar antes de Docker/Postgres"
  (( tests_run += 1 ))
}

test_checksum_bootstrap_has_append_only_guardrails() {
  local migration_file="$script_dir/../../supabase/migrations/20260721190000_deployment_migration_checksums.sql"
  local baseline_file="$tmp_dir/bootstrap-baseline.tsv"
  local bootstrap_version="20260721190000"
  local file version name digest expected observed
  [[ -f "$migration_file" ]] || fail "migration bootstrap de checksums ausente"
  ! grep -Fq 'CREATE TABLE IF NOT EXISTS ops.deployment_migration_checksums' "$migration_file" || \
    fail "bootstrap nao pode adotar tabela preexistente"
  grep -Fq 'deployment_migration_checksums_append_only' "$migration_file" || \
    fail "bootstrap nao cria trigger append-only"
  grep -Fq 'BEFORE UPDATE OR DELETE OR TRUNCATE' "$migration_file" || \
    fail "trigger nao cobre todas as mutacoes destrutivas"
  grep -Fq 'FROM PUBLIC, anon, authenticated, service_role' "$migration_file" || \
    fail "runtime service_role nao foi revogada do ledger"
  grep -Fq "provenance = 'gate' AND release_tag ~ '^([0-9a-f]{40}|[0-9a-f]{64})$'" "$migration_file" || \
    fail "bootstrap nao vincula provenance gate a SHA completa"
  sed -n \
    "s/^[[:space:]]*('\([0-9][0-9]*\)', '\([0-9a-f][0-9a-f]*\)', '\([^']*\)', 'bootstrap', '20260721190000').*/\1\t\2\t\3/p" \
    "$migration_file" > "$baseline_file"
  [[ "$(wc -l < "$baseline_file" | tr -d ' ')" == 57 ]] || \
    fail "bootstrap deve conter exatamente 57 checksums historicos"
  while IFS= read -r file; do
    [[ "${file##*/}" != '20260721190000_deployment_migration_checksums.sql' ]] || continue
    name="${file##*/}"
    version="${name%%_*}"
    [[ "$version" < "$bootstrap_version" ]] || continue
    digest="$(shasum -a 256 "$file" | awk '{print $1}')"
    expected="${version}"$'\t'"${digest}"$'\t'"${name}"
    observed="$(awk -F '\t' -v wanted="$version" '$1 == wanted { print $0 }' "$baseline_file")"
    [[ "$observed" == "$expected" ]] || fail "checksum bootstrap diverge de $name"
  done < <(find "$script_dir/../../supabase/migrations" -maxdepth 1 -type f -name '*.sql' -print | sort)
  (( tests_run += 1 ))
}

test_stale_cli_runtime_is_rebuilt_from_locked_recipe() {
  setup_case stale-cli-runtime
  add_migration 20260101000000 create_base
  write_versions "$ledger_file" 20260101000000
  printf '%s\n' stale > "$cli_image_identity_file"

  expect_success preflight
  grep -Fxq 'supabase:image-build' "$docker_log" || \
    fail "runtime CLI stale nao foi reconstruido pela receita travada"
  [[ "$(cat "$cli_image_identity_file")" == current ]] || \
    fail "runtime CLI reconstruido nao recebeu identidade da receita"
  (( tests_run += 1 ))
}

test_interrupted_apply_is_resumed_idempotently() {
  setup_case interrupted-apply
  add_migration 20260101000000 create_base
  add_migration 20260201000000 add_feature
  write_versions "$ledger_file" 20260101000000
  write_versions "$apply_result_file" 20260101000000 20260201000000

  expect_success preflight "$tag"
  export FAKE_CRASH_AFTER_APPLY=true
  expect_failure apply "$tag" 'simulated crash after db push'
  [[ -s "$state_dir/$tag/apply-intent.sha256" ]] || fail "apply interrompido deveria preservar intent"
  [[ ! -e "$state_dir/$tag/apply.sha256" ]] || fail "apply interrompido nao pode produzir evidencia final"

  export FAKE_CRASH_AFTER_APPLY=false
  expect_success preflight "$tag"
  : > "$docker_log"
  expect_success apply "$tag"
  assert_no_apply
  expect_success verify
  [[ -s "$state_dir/$tag/apply.sha256" ]] || fail "resume nao produziu apply.sha256"
  [[ ! -e "$state_dir/$tag/apply-intent.sha256" ]] || fail "resume nao limpou apply intent"

  : > "$docker_log"
  expect_success preflight
  expect_success apply
  assert_no_apply
  (( tests_run += 1 ))
}

test_partially_applied_batch_is_resumed_in_order() {
  local partial_result
  setup_case partial-apply
  partial_result="$case_dir/partial-apply-result.txt"
  add_migration 20260101000000 create_base
  add_migration 20260201000000 add_feature
  add_migration 20260301000000 add_second_feature
  write_versions "$ledger_file" 20260101000000
  write_versions "$partial_result" 20260101000000 20260201000000
  write_versions "$apply_result_file" 20260101000000 20260201000000 20260301000000

  expect_success preflight "$tag"
  export FAKE_APPLY_RESULT_FILE="$partial_result"
  export FAKE_CRASH_AFTER_APPLY=true
  expect_failure apply "$tag" 'simulated crash after db push'
  cmp -s "$ledger_file" "$partial_result" || fail "fake nao simulou prefixo parcial aplicado"
  [[ -s "$state_dir/$tag/apply-intent.sha256" ]] || fail "apply parcial deveria preservar intent"

  export FAKE_APPLY_RESULT_FILE="$apply_result_file"
  export FAKE_CRASH_AFTER_APPLY=false
  expect_success preflight "$tag"
  : > "$docker_log"
  expect_success apply "$tag"
  assert_apply_sequence
  cmp -s "$ledger_file" "$apply_result_file" || fail "resume nao aplicou o restante do lote"
  expect_success verify
  grep -Fq $'20260201000000\t' "$checksum_file" || fail "resume nao registrou checksum do prefixo"
  grep -Fq $'20260301000000\t' "$checksum_file" || fail "resume nao registrou checksum restante"
  (( tests_run += 1 ))
}

test_noop_ledger
test_missing_approval
test_apply_order
test_remote_only_version
test_retroactive_pending_version
test_post_push_divergence
test_manifest_changed_after_preflight
test_wrong_approval_rejected
test_missing_remote_ledger
test_duplicate_local_version
test_duplicate_remote_version
test_database_target_changed_after_preflight
test_database_password_rotation_preserves_target
test_verify_blocks_post_apply_drift
test_checksum_mismatch_before_preflight
test_checksum_name_mismatch_before_preflight
test_missing_historical_checksum
test_gate_lock_blocks_concurrent_phase
test_checksum_bootstrap_is_applied_and_completed
test_hold_lock_lifecycle
test_transaction_pooling_uri_is_rejected
test_percent_encoded_target_override_is_rejected
test_connection_options_override_is_rejected
test_migration_role_must_be_distinct_from_runtime_role
test_percent_encoded_role_cannot_bypass_separation
test_migration_and_runtime_database_scope_must_match
test_release_tag_must_be_full_git_sha
test_environment_database_target_is_write_once_across_releases
test_database_security_invariants_are_enforced
test_checksum_bootstrap_has_append_only_guardrails
test_stale_cli_runtime_is_rebuilt_from_locked_recipe
test_interrupted_apply_is_resumed_idempotently
test_partially_applied_batch_is_resumed_in_order

printf 'migration_gate_test: OK (%d cenarios)\n' "$tests_run"
