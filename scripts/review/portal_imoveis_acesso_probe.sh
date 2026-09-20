set -uo pipefail
cd /Users/macbookair/toca
set -a; source .env; set +a
KONG=http://localhost:54321; GW=http://localhost:8080/api/v1
RUN=$(date +%s); EMAIL="imov-review-$RUN@example.test"
curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H 'Content-Type: application/json' \
 -d "{\"email\":\"$EMAIL\",\"password\":\"imov-review-Senha-123\",\"email_confirm\":true,\"app_metadata\":{\"account_id\":\"7f8bfca2-e9a5-446b-91b7-dc2f42104c67\",\"tenant_id\":\"26fa7bea-b0cf-4ff3-b127-247c81eecd08\",\"permission\":\"user\",\"functional_role\":\"cliente\",\"type\":\"individual\"}}" >/dev/null
TOKEN=$(curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"imov-review-Senha-123\"}" | jq -r '.access_token // ""')
[ -n "$TOKEN" ] || { echo "sem token"; exit 1; }
DEAL=6d5852e2-4cdb-477b-a455-ba0454a7418f
echo "== busca para COMPRAR (listing_type=sale) — o que o portal mostra e com que valor"
curl -sS -m 30 "$GW/client-portal/deals/$DEAL/properties?listing_type=sale&limit=10" -H "Authorization: Bearer $TOKEN" \
  | jq -c '{total: (.data|length), itens: [.data[] | {title, listing_type, price}]}'
echo
echo "== busca para ALUGAR (listing_type=rent)"
curl -sS -m 30 "$GW/client-portal/deals/$DEAL/properties?listing_type=rent&limit=10" -H "Authorization: Bearer $TOKEN" \
  | jq -c '{total: (.data|length), itens: [.data[] | {title, listing_type, price}]}'
echo
echo "== overview (imóvel recomendado do lead)"
curl -sS -m 30 "$GW/client-portal/overview" -H "Authorization: Bearer $TOKEN" \
  | jq -c '[.data[] | {lead: .name, recommended_property_id, recommended: (.recommended_property | {title, listing_type, sale_price, rent_price}), matches: (.matched_properties|length)}]'
echo
echo "== limpeza"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
 | jq -r '.users[]? | select(.email|startswith("imov-review-")) | .id' | while read -r uid; do
   curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" >/dev/null; echo "usuário $uid removido"; done
