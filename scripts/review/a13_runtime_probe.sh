#!/usr/bin/env bash
# Probe de runtime do fechamento A13 (comissão avulsa) no stack local.
#
# Cria três identidades descartáveis no Supabase local com o MESMO tenant de
# probe e papel funcional `financeiro` (que NÃO tem dispensa de autoridade
# financeira), obtém token de verdade pelo grant de senha e exercita o ciclo
# completo pela borda HTTP:
#
#   A cria a comissão        -> A não aprova (409)
#   B aprova                 -> B não paga (409); retry de B aprova (200)
#   C paga                   -> 200
#
# O profile é `user` (não-root) de propósito: assim a decisão de permissão passa
# pelo catálogo do tenant e não pelo bypass de owner/admin.
set -uo pipefail

ENV_FILE="${ENV_FILE:-/Users/macbookair/toca/.env}"
KONG="${KONG:-http://localhost:54321}"
GW="${GW:-http://localhost:8080/api/v1}"
TENANT="${TENANT:-11111111-2222-4333-8444-555555555555}"
PASSWORD="${PROBE_PASSWORD:-a13-probe-Senha-123}"
FINANCIAL_DSN="${FINANCIAL_DSN:-postgres://postgres:postgres@localhost:54322/postgres}"

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
SERVICE_KEY="${SUPABASE_SERVICE_ROLE_KEY:?service role key ausente no .env}"
ANON_KEY="${SUPABASE_ANON_KEY:?anon key ausente no .env}"

command -v jq >/dev/null || { echo "jq é necessário"; exit 2; }

create_user() {
  local email="$1" account_id="$2"
  curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" \
    -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"$email\",\"password\":\"$PASSWORD\",\"email_confirm\":true,
         \"app_metadata\":{\"account_id\":\"$account_id\",\"tenant_id\":\"$TENANT\",
         \"permission\":\"user\",\"functional_role\":\"financeiro\",\"type\":\"company\"}}" \
    | jq -r '.id // .msg // "erro"'
}

token_for() {
  local email="$1"
  curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" \
    -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
    -d "{\"email\":\"$email\",\"password\":\"$PASSWORD\"}" | jq -r '.access_token // ""'
}

call() {
  local method="$1" path="$2" token="$3" body="${4:-}"
  local args=(-sS -m 30 -o /tmp/a13_probe_body.json -w '%{http_code}' -X "$method" "$GW$path"
    -H "Authorization: Bearer $token" -H "Content-Type: application/json")
  [ -n "$body" ] && args+=(-d "$body")
  local code
  code=$(curl "${args[@]}")
  echo "[$method $path] $code $(head -c 300 /tmp/a13_probe_body.json)"
}

# E-mails únicos por execução: recriar o mesmo e-mail depois de removê-lo faz o
# GoTrue demorar a responder o grant de senha (a execução anterior expirava aqui).
RUN_TAG="$(date +%s)"
echo "== identidades de probe (tenant $TENANT, tag $RUN_TAG)"
create_user "a13-probe-$RUN_TAG-a@example.test" "aaaaaaaa-0000-4000-8000-00000000000a" >/dev/null
create_user "a13-probe-$RUN_TAG-b@example.test" "bbbbbbbb-0000-4000-8000-00000000000b" >/dev/null
create_user "a13-probe-$RUN_TAG-c@example.test" "cccccccc-0000-4000-8000-00000000000c" >/dev/null
TOKEN_A=$(token_for "a13-probe-$RUN_TAG-a@example.test")
TOKEN_B=$(token_for "a13-probe-$RUN_TAG-b@example.test")
TOKEN_C=$(token_for "a13-probe-$RUN_TAG-c@example.test")
[ -n "$TOKEN_A" ] && [ -n "$TOKEN_B" ] && [ -n "$TOKEN_C" ] || { echo "falha ao obter tokens"; exit 1; }
echo "tokens obtidos (A, B, C)"

echo
echo "== A cria a comissão avulsa"
call POST "/commissions" "$TOKEN_A" \
  "{\"deal_id\":\"$(uuidgen | tr 'A-Z' 'a-z')\",\"broker_id\":\"$(uuidgen | tr 'A-Z' 'a-z')\",\"amount\":1234.56,\"role\":\"captador\",\"percentage\":100}"
COMMISSION_ID=$(jq -r '.data.id // ""' /tmp/a13_probe_body.json)
[ -n "$COMMISSION_ID" ] || { echo "comissão não criada"; exit 1; }
echo "commission_id=$COMMISSION_ID (requested_by deve estar gravado)"

echo
echo "== A tenta aprovar a própria comissão (espera 409)"
call POST "/commissions/$COMMISSION_ID/approve" "$TOKEN_A"

echo
echo "== B aprova (espera 200)"
call POST "/commissions/$COMMISSION_ID/approve" "$TOKEN_B"

echo
echo "== retry de B aprova (espera 200 idempotente, sem conflito falso)"
call POST "/commissions/$COMMISSION_ID/approve" "$TOKEN_B"

echo
echo "== B tenta pagar o que aprovou (espera 409)"
call POST "/commissions/$COMMISSION_ID/pay" "$TOKEN_B" '{"proof_url":"https://files.example/a13-probe.pdf"}'

echo
echo "== C conclui o pagamento (espera 200)"
call POST "/commissions/$COMMISSION_ID/pay" "$TOKEN_C" '{"proof_url":"https://files.example/a13-probe.pdf"}'

echo
echo "== estado final no banco"
docker exec supabase_db_toca psql -U postgres -d postgres -tAc \
  "SELECT metadata->>'status', metadata->>'requested_by', metadata->>'approved_by' FROM financial.commissions WHERE id = '$COMMISSION_ID'" \
  | sed 's/^/status|requested_by|approved_by = /'

echo
echo "== limpeza (a linha de probe e as contas descartáveis)"
docker exec supabase_db_toca psql -U postgres -d postgres -tAc \
  "DELETE FROM financial.commissions WHERE id = '$COMMISSION_ID' AND tenant_id = '$TENANT'"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  | jq -r '.users[]? | select(.email | startswith("a13-probe-")) | .id' \
  | while read -r uid; do
      curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" >/dev/null
      echo "usuário $uid removido"
    done
