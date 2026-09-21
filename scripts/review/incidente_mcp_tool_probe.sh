#!/usr/bin/env bash
# Probe do protocolo MCP no toca-mcp: handshake SSE + tools/list + tools/call.
#
# Complementa o probe do painel de IA (`incidente_mcp_desconectado_probe.sh`),
# que prova a listagem pela borda. Aqui a pergunta é outra: além de LISTAR, a
# ferramenta EXECUTA? O handshake é o mesmo que o toca-ai faz por mensagem.
#
# Uso: TOKEN/ACCOUNT_ID via env, ou o script cria a identidade descartável.
set -uo pipefail

ENV_FILE="${ENV_FILE:-/Users/macbookair/toca/.env}"
KONG="${KONG:-http://localhost:54321}"
MCP="${MCP:-http://localhost:8090}"
ACCOUNT_ID="${ACCOUNT_ID:-91e6a9e7-c1ec-494f-90b8-cfc7a01c3bbc}"
TENANT_ID="${TENANT_ID:-26fa7bea-b0cf-4ff3-b127-247c81eecd08}"
TOOL="${TOOL:-get_brokers}"
PASSWORD="${PROBE_PASSWORD:-incidente-mcp-tool-Senha-123}"

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
SERVICE_KEY="${SUPABASE_SERVICE_ROLE_KEY:?service role key ausente no .env}"
ANON_KEY="${SUPABASE_ANON_KEY:?anon key ausente no .env}"

command -v jq >/dev/null || { echo "jq é necessário"; exit 2; }

RUN_TAG="$(date +%s)"
EMAIL="incidente-mcp-tool-$RUN_TAG@example.test"
curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" \
  -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"email_confirm\":true,
       \"app_metadata\":{\"account_id\":\"$ACCOUNT_ID\",\"tenant_id\":\"$TENANT_ID\",
       \"permission\":\"owner\",\"functional_role\":\"admin\",\"type\":\"company\"}}" >/dev/null
TOKEN=$(curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | jq -r '.access_token // ""')
[ -n "$TOKEN" ] || { echo "falha ao obter token"; exit 1; }

AUTH=(-H "Authorization: Bearer $TOKEN" -H "X-Tenant-Id: $TENANT_ID" -H "Accept: text/event-stream")
SSE_LOG=/tmp/mcp_tool_sse.txt
: > "$SSE_LOG"
curl -sN -m 45 "${AUTH[@]}" "$MCP/mcp/sse" > "$SSE_LOG" 2>/dev/null &
SSE_PID=$!

for _ in $(seq 1 20); do
  SESSION=$(grep -m1 '^data: ' "$SSE_LOG" 2>/dev/null | sed 's|^data: *||' | sed 's|.*sessionId=||' | tr -d '\r')
  [ -n "${SESSION:-}" ] && break
  sleep 0.3
done
if [ -z "${SESSION:-}" ]; then
  echo "sem sessionId no stream SSE:"; head -5 "$SSE_LOG"; kill $SSE_PID 2>/dev/null; exit 1
fi
echo "sessão MCP: $SESSION"

post() {
  curl -sS -m 20 -X POST "$MCP/mcp/messages?sessionId=$SESSION" \
    -H "Authorization: Bearer $TOKEN" -H "X-Tenant-Id: $TENANT_ID" -H "Content-Type: application/json" -d "$1"
}

echo "== initialize"
post '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"probe-review","version":"1.0.0"}}}' >/dev/null
sleep 0.5
post '{"jsonrpc":"2.0","method":"notifications/initialized"}' >/dev/null

echo "== tools/list"
post '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' >/dev/null
sleep 1
TOOLS_COUNT=$(jq -Rr 'select(startswith("data: ")) | ltrimstr("data: ") | fromjson? | select(.id==2) | (.result.tools | length)' "$SSE_LOG" 2>/dev/null | tail -1)
echo "   ferramentas anunciadas: ${TOOLS_COUNT:-?}"

echo "== tools/call $TOOL"
post "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/call\",\"params\":{\"name\":\"$TOOL\",\"arguments\":{}}}" >/dev/null
sleep 2

echo "== resposta do stream (resultados JSON-RPC)"
grep '^data: ' "$SSE_LOG" | tail -3 | cut -c1-400

kill $SSE_PID 2>/dev/null

echo
echo "== limpeza"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  | jq -r '.users[]? | select(.email | startswith("incidente-mcp-tool-")) | .id' \
  | while read -r uid; do
      curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" >/dev/null
      echo "usuário $uid removido"
    done
