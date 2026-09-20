#!/usr/bin/env bash
# Probe do incidente "Servidor MCP desconectado" no painel de IA.
#
# O `toca-mcp` passou a validar o JWT do usuário com o middleware dos demais
# serviços (P0/C7), mas o stack local não lhe dava `SUPABASE_URL`: o
# `pkgAuth.InitJWKS` falhava, o grupo `/mcp/*` respondia 401 e o painel anunciava
# "Servidor MCP desconectado" sem nenhuma ferramenta.
#
# O probe cria uma identidade descartável com o MESMO account/tenant/papel do
# usuário e exercita a cadeia real: /ai/tools (via gateway) → toca-ai → MCP.
set -uo pipefail

ENV_FILE="${ENV_FILE:-/Users/macbookair/toca/.env}"
KONG="${KONG:-http://localhost:54321}"
GW="${GW:-http://localhost:8080/api/v1}"
MCP="${MCP:-http://localhost:8090}"
ACCOUNT_ID="${ACCOUNT_ID:-91e6a9e7-c1ec-494f-90b8-cfc7a01c3bbc}"
TENANT_ID="${TENANT_ID:-26fa7bea-b0cf-4ff3-b127-247c81eecd08}"
PASSWORD="${PROBE_PASSWORD:-incidente-mcp-Senha-123}"

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
SERVICE_KEY="${SUPABASE_SERVICE_ROLE_KEY:?service role key ausente no .env}"
ANON_KEY="${SUPABASE_ANON_KEY:?anon key ausente no .env}"

command -v jq >/dev/null || { echo "jq é necessário"; exit 2; }

RUN_TAG="$(date +%s)"
EMAIL="incidente-mcp-$RUN_TAG@example.test"

echo "== identidade de probe (account $ACCOUNT_ID, tenant $TENANT_ID, perfil owner)"
curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" \
  -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"email_confirm\":true,
       \"app_metadata\":{\"account_id\":\"$ACCOUNT_ID\",\"tenant_id\":\"$TENANT_ID\",
       \"permission\":\"owner\",\"functional_role\":\"admin\",\"type\":\"company\"}}" \
  | jq -r '"user_id=" + (.id // .msg)'

TOKEN=$(curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | jq -r '.access_token // ""')
[ -n "$TOKEN" ] || { echo "falha ao obter token"; exit 1; }
echo "token obtido"

echo
echo "== /mcp/sse direto no toca-mcp"
curl -sS -m 5 -o /dev/null -w 'sem token: %{http_code}\n' "$MCP/mcp/sse" || true
curl -sS -m 5 -o /tmp/mcp_sse_body.txt -w 'com token: %{http_code} (%{content_type})\n' \
  -H "Authorization: Bearer $TOKEN" -H "X-Tenant-Id: $TENANT_ID" -H "Accept: text/event-stream" \
  "$MCP/mcp/sse" || true

echo
echo "== /ai/tools pela borda (o que o painel de IA chama)"
curl -sS -m 40 -o /tmp/ai_tools_body.json -w 'status=%{http_code}\n' \
  "$GW/ai/tools" -H "Authorization: Bearer $TOKEN"
jq -c '{mcp_connected, tools: (.tools | length), mcp_endpoint, error}' /tmp/ai_tools_body.json 2>/dev/null \
  || head -c 300 /tmp/ai_tools_body.json

echo
echo "== limpeza (conta descartável)"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  | jq -r '.users[]? | select(.email | startswith("incidente-mcp-")) | .id' \
  | while read -r uid; do
      curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" >/dev/null
      echo "usuário $uid removido"
    done
