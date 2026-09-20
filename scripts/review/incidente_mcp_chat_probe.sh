#!/usr/bin/env bash
# Probe do chat do assistente com uso de FERRAMENTA (MCP).
#
# Reproduz o caminho que o navegador faz — POST /ai/chat (SSE) pela borda — com
# um pedido que obriga o modelo a chamar uma ferramenta do sistema, e mostra o
# desfecho do stream: chegou `done`? veio `error`? a conexão caiu no meio?
#
# Uso: MESSAGE="liste os corretores" bash scripts/review/incidente_mcp_chat_probe.sh
set -uo pipefail

ENV_FILE="${ENV_FILE:-/Users/macbookair/toca/.env}"
KONG="${KONG:-http://localhost:54321}"
GW="${GW:-http://localhost:8080/api/v1}"
ACCOUNT_ID="${ACCOUNT_ID:-91e6a9e7-c1ec-494f-90b8-cfc7a01c3bbc}"
TENANT_ID="${TENANT_ID:-26fa7bea-b0cf-4ff3-b127-247c81eecd08}"
PASSWORD="${PROBE_PASSWORD:-incidente-mcp-chat-Senha-123}"
MESSAGE="${MESSAGE:-Liste os corretores da imobiliária.}"
TIMEOUT="${TIMEOUT:-180}"

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
SERVICE_KEY="${SUPABASE_SERVICE_ROLE_KEY:?service role key ausente no .env}"
ANON_KEY="${SUPABASE_ANON_KEY:?anon key ausente no .env}"

command -v jq >/dev/null || { echo "jq é necessário"; exit 2; }

RUN_TAG="$(date +%s)"
EMAIL="incidente-mcp-chat-$RUN_TAG@example.test"
curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" \
  -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"email_confirm\":true,
       \"app_metadata\":{\"account_id\":\"$ACCOUNT_ID\",\"tenant_id\":\"$TENANT_ID\",
       \"permission\":\"owner\",\"functional_role\":\"admin\",\"type\":\"company\"}}" >/dev/null
TOKEN=$(curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | jq -r '.access_token // ""')
[ -n "$TOKEN" ] || { echo "falha ao obter token"; exit 1; }

OUT=/tmp/incidente_mcp_chat_sse.txt
: > "$OUT"
echo "== POST /ai/chat (mensagem: $MESSAGE)"
INICIO=$(date +%s)
# O stream passa por um carimbo de tempo por linha: o MAIOR intervalo entre
# eventos é o que revela um trecho lento (inferência longa, ferramenta travada)
# e o que um proxy com idle timeout cortaria.
curl -sS -N -m "$TIMEOUT" -w '\nhttp=%{http_code} tempo=%{time_total}s bytes=%{size_download}\n' \
  -X POST "$GW/ai/chat" \
  -H "Authorization: Bearer $TOKEN" -H "X-Tenant-Id: $TENANT_ID" -H 'Content-Type: application/json' \
  -H 'Accept: text/event-stream' \
  -d "$(jq -nc --arg m "$MESSAGE" '{message:$m}')" 2>/dev/null | python3 -u -c '
import sys, time, pathlib
out = pathlib.Path(sys.argv[1]).open("w")
inicio = time.time(); anterior = inicio; maior = 0.0; maior_em = 0.0; n = 0
for linha in sys.stdin:
    agora = time.time(); n += 1
    if agora - anterior > maior:
        maior, maior_em = agora - anterior, agora - inicio
    anterior = agora
    out.write(linha)
out.close()
print(f"[stream] linhas={n} duracao={anterior - inicio:.1f}s maior_intervalo={maior:.1f}s (em t={maior_em:.1f}s)", file=sys.stderr)
' "$OUT" || echo "curl terminou com erro (timeout ou conexão cortada)"
FIM=$(date +%s)
echo "duração total: $((FIM - INICIO))s"

echo
echo "== eventos recebidos (nome + resumo)"
grep -E "^event: |^data: " "$OUT" | paste - - 2>/dev/null | sed 's/^event: //' | cut -c1-160 | head -40

echo
echo "== desfecho"
if grep -q "^event: done" "$OUT"; then
  echo "done: SIM (stream concluiu)"
else
  echo "done: NÃO (stream encerrou sem conclusão)"
fi
grep -q "^event: error" "$OUT" && { echo "error: SIM"; grep -A1 "^event: error" "$OUT" | tail -1 | cut -c1-300; } || echo "error: não"
echo "message_start: $(grep -c 'mcp_connected' "$OUT")"
echo "tool_start:    $(grep -c 'tool_start\|tool_call' "$OUT")"
echo "deltas:        $(grep -c 'message_delta' "$OUT")"

echo
echo "== limpeza"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  | jq -r '.users[]? | select(.email | startswith("incidente-mcp-chat-")) | .id' \
  | while read -r uid; do
      curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" >/dev/null
      echo "usuário $uid removido"
    done
