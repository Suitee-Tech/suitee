set -uo pipefail
cd /Users/macbookair/toca
set -a; source .env; set +a
KONG=http://localhost:54321; GW=http://localhost:8080/api/v1
RUN=$(date +%s); EMAIL="rl-probe-$RUN@example.test"
curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"rl-probe-Senha-123\",\"email_confirm\":true,\"app_metadata\":{\"account_id\":\"91e6a9e7-c1ec-494f-90b8-cfc7a01c3bbc\",\"tenant_id\":\"26fa7bea-b0cf-4ff3-b127-247c81eecd08\",\"permission\":\"owner\",\"functional_role\":\"admin\",\"type\":\"company\"}}" >/dev/null
TOKEN=$(curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"rl-probe-Senha-123\"}" | jq -r '.access_token // ""')
[ -n "$TOKEN" ] || { echo "sem token"; exit 1; }
echo "== rajada de leitura barata (o que o painel faz ao abrir): 40 x /ai/tools + 20 x /ai/conversations"
codes=""
for i in $(seq 1 40); do codes="$codes $(curl -sS -m 20 -o /dev/null -w '%{http_code}' "$GW/ai/tools" -H "Authorization: Bearer $TOKEN")"; done
for i in $(seq 1 20); do codes="$codes $(curl -sS -m 20 -o /dev/null -w '%{http_code}' "$GW/ai/conversations?limit=1" -H "Authorization: Bearer $TOKEN")"; done
echo "   429 na rajada: $(echo $codes | tr ' ' '\n' | grep -c 429) de 60"
echo "   amostra: $(echo $codes | tr ' ' '\n' | sort | uniq -c | tr '\n' ' ')"
echo
echo "== 3 conversas seguidas com ferramenta (o cenário do usuário)"
for n in 1 2 3; do
  out=/tmp/rl_chat_$n.txt
  curl -sS -N -m 180 -o "$out" -w "   conversa $n: http=%{http_code} tempo=%{time_total}s\n" -X POST "$GW/ai/chat" \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
    -d "{\"message\":\"Liste os corretores da imobiliária (tentativa $n).\"}" || echo "   conversa $n: curl interrompeu"
  echo "      done=$(grep -c '^event: done' $out) deltas=$(grep -c 'message_delta' $out) erro=$(grep -c '^event: error' $out)"
done
echo
echo "== limpeza"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
 | jq -r '.users[]? | select(.email|startswith("rl-probe-")) | .id' | while read -r uid; do
   curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" >/dev/null; echo "   usuário $uid removido"; done
