#!/usr/bin/env bash
set -euo pipefail

# Smoke seguro e somente leitura para executar depois de um deploy.
DEPLOY_ENV="${DEPLOY_ENV:-prod}"
SMOKE_API_URL="${SMOKE_API_URL:-https://api.suitee.com.br}"
SMOKE_FRONTEND_URL="${SMOKE_FRONTEND_URL:-https://app.suitee.com.br}"
SMOKE_ATTEMPTS="${SMOKE_ATTEMPTS:-12}"
SMOKE_DELAY_SECONDS="${SMOKE_DELAY_SECONDS:-10}"
SMOKE_REQUEST_TIMEOUT_SECONDS="${SMOKE_REQUEST_TIMEOUT_SECONDS:-20}"

tmp_dir="$(mktemp -d)"
cleanup() {
  local status=$?
  trap - EXIT
  set +e
  rm -rf "$tmp_dir"
  exit "$status"
}
trap cleanup EXIT

probe() {
  local name="$1"
  local url="$2"
  local body_pattern="${3:-}"
  local attempt status body_file

  body_file="$tmp_dir/${name//[^A-Za-z0-9_-]/_}.body"
  for ((attempt = 1; attempt <= SMOKE_ATTEMPTS; attempt++)); do
    status="$(curl --silent --show-error --location \
      --connect-timeout 5 \
      --max-time "$SMOKE_REQUEST_TIMEOUT_SECONDS" \
      --output "$body_file" \
      --write-out '%{http_code}' \
      "$url" || true)"

    if [[ "$status" =~ ^2[0-9][0-9]$ ]]; then
      if [[ -z "$body_pattern" ]] || grep -Eiq "$body_pattern" "$body_file"; then
        printf '[smoke] OK %-20s HTTP %s %s\n' "$name" "$status" "$url"
        return 0
      fi
      printf '[smoke] tentativa %d/%d: %s respondeu HTTP %s sem o conteudo esperado\n' \
        "$attempt" "$SMOKE_ATTEMPTS" "$name" "$status" >&2
    else
      printf '[smoke] tentativa %d/%d: %s respondeu HTTP %s\n' \
        "$attempt" "$SMOKE_ATTEMPTS" "$name" "${status:-000}" >&2
    fi

    if (( attempt < SMOKE_ATTEMPTS )); then
      sleep "$SMOKE_DELAY_SECONDS"
    fi
  done

  printf '[smoke] ERRO: %s nao ficou saudavel depois de %d tentativas\n' \
    "$name" "$SMOKE_ATTEMPTS" >&2
  return 1
}

printf '[smoke] validando endpoints publicos de %s\n' "$DEPLOY_ENV"
probe 'gateway' "${SMOKE_API_URL%/}/health" '"status"[[:space:]]*:[[:space:]]*"ok"'
probe 'core-via-gateway' "${SMOKE_API_URL%/}/api/v1/health" '"success"[[:space:]]*:[[:space:]]*true'
probe 'frontend' "${SMOKE_FRONTEND_URL%/}/" '<!doctype|<html'
printf '[smoke] release verificada com sucesso\n'
