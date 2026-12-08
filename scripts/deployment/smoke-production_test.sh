#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
smoke_script="$script_dir/smoke-production.sh"
tmp_root="$(mktemp -d)"
cleanup() { rm -rf "$tmp_root"; }
trap cleanup EXIT

fail() {
  printf 'smoke_production_test FAIL: %s\n' "$*" >&2
  exit 1
}

fake_curl="$tmp_root/fake-curl"
cat > "$fake_curl" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
out_file=""
write_out=""
url=""
method="GET"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --output) out_file="$2"; shift 2 ;;
    --write-out) write_out="$2"; shift 2 ;;
    --request) method="$2"; shift 2 ;;
    --connect-timeout|--max-time|--max-redirs|--header|--data) shift 2 ;;
    --silent|--show-error|--location) shift ;;
    *) url="$1"; shift ;;
  esac
done

case "${FAKE_MODE:-ok}:$method:$url" in
  ok:GET:*/api/v1/health)
    printf '{"success":true}' > "$out_file"
    printf '200'
    ;;
  ok:GET:*/health)
    printf '{"status":"ok"}' > "$out_file"
    printf '200'
    ;;
  ok:GET:*/ready)
    printf '{"status":"ok"}' > "$out_file"
    printf '200'
    ;;
  ok:GET:*/)
    printf '<!doctype html><html></html>' > "$out_file"
    printf '200'
    ;;
  ok:POST:*/webhooks/clicksign)
    printf '401'
    ;;
  webhook405:GET:*/api/v1/health)
    printf '{"success":true}' > "$out_file"; printf '200'
    ;;
  webhook405:GET:*/health|webhook405:GET:*/ready)
    printf '{"status":"ok"}' > "$out_file"; printf '200'
    ;;
  webhook405:GET:*/)
    printf '<!doctype html><html></html>' > "$out_file"; printf '200'
    ;;
  webhook405:POST:*/webhooks/clicksign)
    printf '405'
    ;;
  ready503:GET:*/api/v1/health)
    printf '{"success":true}' > "$out_file"; printf '200'
    ;;
  ready503:GET:*/health)
    printf '{"status":"ok"}' > "$out_file"; printf '200'
    ;;
  ready503:GET:*/ready)
    printf '{"status":"degraded"}' > "$out_file"; printf '503'
    ;;
  *)
    [[ -z "$out_file" ]] || : > "$out_file"
    printf '500'
    ;;
esac
EOF
chmod +x "$fake_curl"

# 1. Happy path passes all probes (gateway health, gateway ready, core health, frontend, clicksign 401)
if ! out="$(CURL_BIN="$fake_curl" FAKE_MODE=ok SMOKE_ATTEMPTS=1 SMOKE_DELAY_SECONDS=0 \
  SMOKE_API_URL="https://api.example.test" SMOKE_FRONTEND_URL="https://app.example.test" \
  bash "$smoke_script" 2>&1)"; then
  fail "happy path should pass: $out"
fi
grep -Fq 'gateway-ready' <<< "$out" || fail "expected gateway-ready probe output: $out"

# 2. Webhook returning 405 must fail smoke check
if out="$(CURL_BIN="$fake_curl" FAKE_MODE=webhook405 SMOKE_ATTEMPTS=1 SMOKE_DELAY_SECONDS=0 \
  SMOKE_API_URL="https://api.example.test" SMOKE_FRONTEND_URL="https://app.example.test" \
  bash "$smoke_script" 2>&1)"; then
  fail "webhook 405 should have failed smoke check"
fi

# 3. Gateway /ready returning 503 must fail smoke check
if out="$(CURL_BIN="$fake_curl" FAKE_MODE=ready503 SMOKE_ATTEMPTS=1 SMOKE_DELAY_SECONDS=0 \
  SMOKE_API_URL="https://api.example.test" SMOKE_FRONTEND_URL="https://app.example.test" \
  bash "$smoke_script" 2>&1)"; then
  fail "gateway /ready 503 should have failed smoke check"
fi

printf 'smoke_production_test: OK (3 cenarios)\n'
