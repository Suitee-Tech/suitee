set -uo pipefail
cd /Users/macbookair/toca
set -a; source .env; set +a
KONG=http://localhost:54321; GW=http://localhost:8080/api/v1
RUN=$(date +%s); EMAIL="reg-imoveis-$RUN@example.test"
curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H 'Content-Type: application/json' \
 -d "{\"email\":\"$EMAIL\",\"password\":\"reg-imoveis-Senha-123\",\"email_confirm\":true,\"app_metadata\":{\"account_id\":\"7f8bfca2-e9a5-446b-91b7-dc2f42104c67\",\"tenant_id\":\"26fa7bea-b0cf-4ff3-b127-247c81eecd08\",\"permission\":\"user\",\"functional_role\":\"cliente\",\"type\":\"individual\"}}" >/dev/null
TOKEN=$(curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"reg-imoveis-Senha-123\"}" | jq -r '.access_token // ""')
[ -n "$TOKEN" ] || { echo "sem token"; exit 1; }
echo "== vitrine do cliente sem negócio (GET /client-portal/properties?listing_type=sale)"
curl -sS -m 30 -o /tmp/reg_vitrine.json -w 'status=%{http_code}\n' "$GW/client-portal/properties?listing_type=sale&limit=10" -H "Authorization: Bearer $TOKEN"
jq -c '{mensagem: .message, quantidade: (.data|length)}' /tmp/reg_vitrine.json 2>/dev/null || head -c 200 /tmp/reg_vitrine.json
echo
echo "== overview do lead (role + recomendação viva)"
curl -sS -m 30 "$GW/client-portal/overview" -H "Authorization: Bearer $TOKEN" | jq -c '[.data[] | {lead: .name, role, recommended_property_id, recomendado: (.recommended_property | {title, listing_type, sale_price, rent_price})}]'
echo
echo "== busca DEAL-scoped continua no toca-deal"
curl -sS -m 30 -o /tmp/reg_dealsearch.json -w 'status=%{http_code}\n' "$GW/client-portal/deals/6d5852e2-4cdb-477b-a455-ba0454a7418f/properties?listing_type=sale" -H "Authorization: Bearer $TOKEN"
jq -c '{mensagem: .message, quantidade: (.data|length)}' /tmp/reg_dealsearch.json 2>/dev/null || head -c 200 /tmp/reg_dealsearch.json
echo
echo "== limpeza"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
 | jq -r '.users[]? | select(.email|startswith("reg-imoveis-")) | .id' | while read -r uid; do
   curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" >/dev/null; echo "usuário $uid removido"; done
