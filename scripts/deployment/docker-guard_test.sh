#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
guard_script="$script_dir/docker-guard.sh"
tmp_root="$(mktemp -d)"
cleanup() { rm -rf "$tmp_root"; }
trap cleanup EXIT

fail() {
  printf 'docker_guard_test FAIL: %s\n' "$*" >&2
  exit 1
}

setup_env() {
  local case_dir="$tmp_root/$1"
  mkdir -p "$case_dir/bin" "$case_dir/state" "$case_dir/compose" "$case_dir/deploy"
  printf '%s\n' 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' > "$case_dir/state/current-sha"
  touch "$case_dir/compose/docker-compose.prod.yml" "$case_dir/env.prod"
  printf '%s\n' \
    "GUARD_PROJECT=suitee-test" \
    "GUARD_DIR=$case_dir" \
    "GUARD_COMPOSE=$case_dir/compose/docker-compose.prod.yml" \
    "GUARD_ENV=$case_dir/env.prod" \
    "GUARD_STATE=$case_dir/state" \
    "GUARD_TAG_SUFFIX=-prod" \
    "GUARD_SENTINELS=\"toca-gateway toca-auth\"" \
    "GUARD_LOCK_PREFIX=$case_dir/deploy" > "$case_dir/guard.conf"

  cat > "$case_dir/bin/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
printf 'docker:%s\n' "$*" >> "$FAKE_LOG"
case "${1:-}" in
  info)
    exit "${FAKE_DOCKER_INFO_EXIT:-0}"
    ;;
  ps)
    cat "${FAKE_PS_FILE}"
    exit 0
    ;;
  compose)
    printf 'compose_tag=%s\n' "${IMAGE_TAG:-}" >> "$FAKE_LOG"
    printf 'toca-gateway\ntoca-auth\n' > "${FAKE_PS_FILE}"
    exit 0
    ;;
esac
EOF
  cat > "$case_dir/bin/rc-service" <<'EOF'
#!/usr/bin/env bash
printf 'rc-service:%s\n' "$*" >> "$FAKE_LOG"
EOF
  chmod +x "$case_dir/bin/docker" "$case_dir/bin/rc-service"
  : > "$case_dir/ps.txt"
  : > "$case_dir/guard.log"
  : > "$case_dir/fake.log"
  printf '%s' "$case_dir"
}

# 1. Partial outage (gateway up, auth down) must still trigger compose recovery
c1="$(setup_env partial)"
printf 'toca-gateway\n' > "$c1/ps.txt"
FAKE_LOG="$c1/fake.log" FAKE_PS_FILE="$c1/ps.txt" \
  DOCKER_GUARD_CONF="$c1/guard.conf" DOCKER_GUARD_LOG="$c1/guard.log" \
  DOCKER_GUARD_LOCK="$c1/guard.lock" DOCKER_BIN="$c1/bin/docker" RC_SERVICE_BIN="$c1/bin/rc-service" \
  sh "$guard_script"
grep -Fq "compose_tag=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-prod" "$c1/fake.log" || \
  fail "partial sentinel outage did not run docker compose up"

# 2. Healthy sentinels do not invoke docker compose up
c2="$(setup_env healthy)"
printf 'toca-gateway\ntoca-auth\n' > "$c2/ps.txt"
FAKE_LOG="$c2/fake.log" FAKE_PS_FILE="$c2/ps.txt" \
  DOCKER_GUARD_CONF="$c2/guard.conf" DOCKER_GUARD_LOG="$c2/guard.log" \
  DOCKER_GUARD_LOCK="$c2/guard.lock" DOCKER_BIN="$c2/bin/docker" RC_SERVICE_BIN="$c2/bin/rc-service" \
  sh "$guard_script"
! grep -Fq "compose_tag=" "$c2/fake.log" || fail "healthy sentinels unexpectedly triggered compose"

# 3. Active deploy lock defers without restarting containers
c3="$(setup_env locked)"
mkdir -p "$c3/deploy/deploy.lock"
FAKE_LOG="$c3/fake.log" FAKE_PS_FILE="$c3/ps.txt" \
  DOCKER_GUARD_CONF="$c3/guard.conf" DOCKER_GUARD_LOG="$c3/guard.log" \
  DOCKER_GUARD_LOCK="$c3/guard.lock" DOCKER_BIN="$c3/bin/docker" RC_SERVICE_BIN="$c3/bin/rc-service" \
  sh "$guard_script"
! grep -Fq "docker:" "$c3/fake.log" || fail "active deploy lock did not defer docker-guard"

printf 'docker_guard_test: OK (3 cenarios)\n'
