#!/usr/bin/env bash
# Verifica os endpoints públicos do Suitee de fora da VPS.
#
# Uso:
#   scripts/operations/check-public-endpoints.sh          # produção
#   scripts/operations/check-public-endpoints.sh --beta   # produção + beta
#
# Sai com 0 quando todos respondem 200; 1 caso contrário.
# Cada URL tem 3 tentativas (20s entre elas) para absorver deploys/restarts.
set -euo pipefail

URLS=(
  "https://app.suitee.com.br"
  "https://api.suitee.com.br/health"
)

if [ "${1:-}" = "--beta" ]; then
  URLS+=(
    "https://app-beta.suitee.com.br"
    "https://api-beta.suitee.com.br/health"
  )
fi

failed=0
for url in "${URLS[@]}"; do
  ok=0
  for attempt in 1 2 3; do
    code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 "$url" 2>/dev/null || true)"
    printf '%s tentativa=%s http=%s\n' "$url" "$attempt" "${code:-000}"
    if [ "$code" = "200" ]; then
      ok=1
      break
    fi
    sleep 20
  done
  if [ "$ok" -ne 1 ]; then
    failed=1
  fi
done

if [ "$failed" -ne 0 ]; then
  echo "FALHA: endpoint público indisponível" >&2
  exit 1
fi

echo "OK: todos os endpoints públicos responderam 200"
