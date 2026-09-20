set -uo pipefail
cd /Users/macbookair/toca
set -a; source .env; set +a
KONG=http://localhost:54321; GW=http://localhost:8080/api/v1
LEAD=2c649fd5-acc7-4b80-8a14-c79e34e36861
RUN=$(date +%s)

make_user() { # nome, account_id, tenant_id, role
  local email="chan-$1-$RUN@example.test"
  curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$email\",\"password\":\"chan-Probe-Senha-123\",\"email_confirm\":true,\"app_metadata\":{\"account_id\":\"$2\",\"tenant_id\":\"$3\",\"permission\":\"user\",\"functional_role\":\"cliente\",\"type\":\"cliente\"}}" >/dev/null
  curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$email\",\"password\":\"chan-Probe-Senha-123\"}" | jq -r '.access_token // ""'
}

echo "== A) identidade da DONA do lead (account 7f8bfca2…, tenant = conta local)"
TOKEN_A=$(make_user owner 7f8bfca2-e9a5-446b-91b7-dc2f42104c67 7f8bfca2-e9a5-446b-91b7-dc2f42104c67)
curl -sS -m 30 -o /tmp/chan_a.json -w 'status=%{http_code}\n' -X POST "$GW/client-portal/leads/$LEAD/channel" -H "Authorization: Bearer $TOKEN_A"
head -c 200 /tmp/chan_a.json; echo

echo "== B) identidade da dona, mas tenant = imobiliária"
TOKEN_B=$(make_user owner-agency 7f8bfca2-e9a5-446b-91b7-dc2f42104c67 26fa7bea-b0cf-4ff3-b127-247c81eecd08)
curl -sS -m 30 -o /tmp/chan_b.json -w 'status=%{http_code}\n' -X POST "$GW/client-portal/leads/$LEAD/channel" -H "Authorization: Bearer $TOKEN_B"
head -c 200 /tmp/chan_b.json; echo

echo "== C) outro cliente do tenant (marcelO: sem claim account_id)"
TOKEN_C=$(make_user outro 3fdfa9cd-1044-4cc9-acab-1ef050d1c607 3fdfa9cd-1044-4cc9-acab-1ef050d1c607)
curl -sS -m 30 -o /tmp/chan_c.json -w 'status=%{http_code}\n' -X POST "$GW/client-portal/leads/$LEAD/channel" -H "Authorization: Bearer $TOKEN_C"
head -c 200 /tmp/chan_c.json; echo

echo "== limpeza"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
 | jq -r ".users[]? | select(.email|startswith(\"chan-\")) | .id" | while read -r uid; do
   curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" >/dev/null; echo "removido $uid"; done
