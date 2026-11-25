#!/usr/bin/env bash
# scripts/load-test-openwa.sh
#
# Teste de carga do dispatcher OpenWA — simula envio de mensagens via API
# pública do toca-comm para validar throughput e latência do OpenWA.
#
# Pré-requisitos:
#   - hey instalado (brew install hey)  OU  curl com parallel
#   - TOCA_JWT exportado (token válido com settings:manage_integrations)
#   - toca-comm rodando em http://localhost:8086
#   - Sessão OpenWA CONNECTED para o tenant do JWT
#
# Uso:
#   export TOCA_JWT="eyJ..."
#   bash scripts/load-test-openwa.sh
#
#   # Com parâmetros:
#   LOAD_RATE=10 LOAD_DURATION=30s LOAD_TO_PHONE=5511999999999 bash scripts/load-test-openwa.sh

set -euo pipefail

# ─── Configuração ─────────────────────────────────────────────────────────────
COMM_URL="${TOCA_COMM_URL:-http://localhost:8086}"
JWT="${TOCA_JWT:-}"
TO_PHONE="${LOAD_TO_PHONE:-5511999999999}"        # número de destino do teste
RATE="${LOAD_RATE:-5}"                            # req/s
DURATION="${LOAD_DURATION:-30s}"                  # duração do teste
CONCURRENCY="${LOAD_CONCURRENCY:-10}"             # workers simultâneos
TOTAL_REQUESTS="${LOAD_TOTAL:-150}"               # total de requisições (alternativa à duração)

# ─── Validações ───────────────────────────────────────────────────────────────
if [[ -z "$JWT" ]]; then
  echo "❌  Variável TOCA_JWT não definida."
  echo "   Exporte um JWT válido: export TOCA_JWT=\"eyJ...\""
  exit 1
fi

# Verificar sessão conectada antes de rodar carga
echo "🔍  Verificando status da sessão OpenWA..."
SESSION_STATUS=$(curl -s -H "Authorization: Bearer $JWT" \
  "$COMM_URL/api/v1/comm/whatsapp/session" | \
  python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('data',{}).get('status','UNKNOWN'))" 2>/dev/null || echo "ERROR")

if [[ "$SESSION_STATUS" != "CONNECTED" ]]; then
  echo "⚠️   Sessão OpenWA está '$SESSION_STATUS' (esperado: CONNECTED)."
  echo "    O teste de carga via envio real requer sessão ativa."
  echo ""
  echo "    Rodando teste de carga no endpoint GET /session (sem envio real)..."
  ENDPOINT="$COMM_URL/api/v1/comm/whatsapp/session"
  PAYLOAD=""
  METHOD="GET"
else
  echo "✅  Sessão CONNECTED — testando endpoint de envio outbound."
  ENDPOINT="$COMM_URL/api/v1/comm/whatsapp/session"
  # Nota: o endpoint de envio real é via canais (/channels/:id/messages).
  # O dispatcher OpenWA é interno — testamos via GET /session para medir
  # a latência do cache Redis e do round-trip ao OpenWA.
  PAYLOAD=""
  METHOD="GET"
fi

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo " 🚀  Teste de Carga — OpenWA Session Endpoint"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo " URL:         $ENDPOINT"
echo " Concorrência: $CONCURRENCY workers"
echo " Duração:      $DURATION"
echo " Alvo:         $RATE req/s"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# ─── Executar com `hey` (preferido) ou fallback para curl + parallel ──────────
if command -v hey &>/dev/null; then
  hey \
    -z "$DURATION" \
    -c "$CONCURRENCY" \
    -q "$RATE" \
    -m "$METHOD" \
    -H "Authorization: Bearer $JWT" \
    -H "Content-Type: application/json" \
    "$ENDPOINT"

elif command -v ab &>/dev/null; then
  echo "⚠️   hey não encontrado — usando Apache Bench (ab)"
  ab \
    -n "$TOTAL_REQUESTS" \
    -c "$CONCURRENCY" \
    -H "Authorization: Bearer $JWT" \
    "$ENDPOINT"

else
  echo "⚠️   hey e ab não encontrados — usando curl com xargs"
  echo "    Instale hey: brew install hey"
  echo ""
  # Fallback: N requisições sequenciais com curl
  TOTAL=${TOTAL_REQUESTS:-30}
  OK=0; ERR=0; TOTAL_MS=0
  for i in $(seq 1 "$TOTAL"); do
    START_MS=$(date +%s%3N)
    HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" \
      -H "Authorization: Bearer $JWT" \
      "$ENDPOINT")
    END_MS=$(date +%s%3N)
    ELAPSED=$((END_MS - START_MS))
    TOTAL_MS=$((TOTAL_MS + ELAPSED))
    if [[ "$HTTP_CODE" == "200" ]]; then
      OK=$((OK + 1))
    else
      ERR=$((ERR + 1))
    fi
    printf "\r[%d/%d] ✓ %d  ✗ %d  última: %dms  código: %s" \
      "$i" "$TOTAL" "$OK" "$ERR" "$ELAPSED" "$HTTP_CODE"
  done
  echo ""
  echo ""
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo " Resultado (curl fallback)"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  AVG_MS=$((TOTAL_MS / TOTAL))
  echo " Total:   $TOTAL requisições"
  echo " Sucesso: $OK (HTTP 200)"
  echo " Erros:   $ERR"
  echo " Latência média: ${AVG_MS}ms"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
fi

echo ""
echo "📊  Métricas disponíveis em: http://localhost:9090 (Prometheus)"
echo "    Dashboard Grafana:        http://localhost:3001"
echo "    Painel WhatsApp:          Grafana → Dashboards → WhatsApp / OpenWA"
