#!/usr/bin/env bash
# Probe do incidente "Financeiro no portal do cliente" (403 em
# /client-portal/deals/:id/charges).
#
# Cria uma identidade descartável no Supabase local com o MESMO account_id do
# signatário locatário do negócio (é assim que o portal casa o vínculo em
# `findMyDeal`) e chama a rota pela borda, como o navegador faria.
#
#   negócio do próprio cliente  -> 200 com as cobranças
#   negócio de terceiro         -> 403 (acesso negado, como antes)
set -uo pipefail

ENV_FILE="${ENV_FILE:-/Users/macbookair/toca/.env}"
KONG="${KONG:-http://localhost:54321}"
GW="${GW:-http://localhost:8080/api/v1}"
DEAL_ID="${DEAL_ID:-6d5852e2-4cdb-477b-a455-ba0454a7418f}"
ACCOUNT_ID="${ACCOUNT_ID:-7f8bfca2-e9a5-446b-91b7-dc2f42104c67}"
TENANT_ID="${TENANT_ID:-26fa7bea-b0cf-4ff3-b127-247c81eecd08}"
FOREIGN_DEAL_ID="${FOREIGN_DEAL_ID:-00000000-0000-4000-8000-000000000000}"
PASSWORD="${PROBE_PASSWORD:-incidente-charges-Senha-123}"

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
SERVICE_KEY="${SUPABASE_SERVICE_ROLE_KEY:?service role key ausente no .env}"
ANON_KEY="${SUPABASE_ANON_KEY:?anon key ausente no .env}"

command -v jq >/dev/null || { echo "jq é necessário"; exit 2; }

RUN_TAG="$(date +%s)"
EMAIL="incidente-charges-$RUN_TAG@example.test"

echo "== identidade de probe (account $ACCOUNT_ID, tenant $TENANT_ID)"
curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" \
  -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"email_confirm\":true,
       \"app_metadata\":{\"account_id\":\"$ACCOUNT_ID\",\"tenant_id\":\"$TENANT_ID\",
       \"permission\":\"user\",\"functional_role\":\"cliente\",\"type\":\"individual\"}}" \
  | jq -r '"user_id=" + (.id // .msg)'

TOKEN=$(curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | jq -r '.access_token // ""')
[ -n "$TOKEN" ] || { echo "falha ao obter token"; exit 1; }
echo "token obtido"

echo
echo "== cobranças do próprio negócio (espera 200)"
curl -sS -m 30 -o /tmp/incidente_charges_body.json -w 'status=%{http_code}\n' \
  "$GW/client-portal/deals/$DEAL_ID/charges" -H "Authorization: Bearer $TOKEN"
jq -c '{success, message, charges: (.data | length)}' /tmp/incidente_charges_body.json

echo
echo "== negócio que não é do cliente (espera 403)"
curl -sS -m 30 -o /tmp/incidente_charges_foreign.json -w 'status=%{http_code}\n' \
  "$GW/client-portal/deals/$FOREIGN_DEAL_ID/charges" -H "Authorization: Bearer $TOKEN"
jq -c '{success, message}' /tmp/incidente_charges_foreign.json

echo
echo "== limpeza (conta descartável)"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  | jq -r '.users[]? | select(.email | startswith("incidente-charges-")) | .id' \
  | while read -r uid; do
      curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" >/dev/null
      echo "usuário $uid removido"
    done
