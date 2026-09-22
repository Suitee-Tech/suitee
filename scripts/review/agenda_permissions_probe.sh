#!/usr/bin/env bash
# Incidente da agenda (2026-09-21): "Erro ao atualizar agendamento" com 403 em
# `/api/v1/appointments` (listar, detalhe e salvar) para um CORRETOR.
#
# Prova de runtime com a identidade real do relato (conta 618cab16-…, papel
# corretor, empresa 10a421b9-…): os três passos que a tela faz — lista, detalhe e
# o PUT do drawer de edição.
#
# O defeito era de CONFIGURAÇÃO: o bloco do `toca-calendar` no compose não tinha
# `CORE_SERVICE_URL`, então o provider de permissões falhava antes de sair do
# processo e o middleware negava. Com a variável, os três passos passam.
set -uo pipefail
cd "$(dirname "$0")/../.."
set -a; source .env; set +a

KONG=http://localhost:54321
GW=http://localhost:8080/api/v1
TENANT=${TENANT:-10a421b9-6b53-4476-bf76-a6ea52662f38}
ACCOUNT=${ACCOUNT:-618cab16-22f1-467e-ab00-1848bdc83165}
EMAIL="agenda-probe-$(date +%s)@example.test"
PASSWORD="perfil-Probe-Senha-123"

echo "== 0) o container do toca-calendar recebe o endereço do core?"
docker exec toca-toca-calendar-1 env | grep -c '^CORE_SERVICE_URL=' | sed 's/^/CORE_SERVICE_URL presentes: /'

echo "== 1) identidade do corretor (papel corretor, não-root)"
curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"email_confirm\":true,\"app_metadata\":{\"account_id\":\"$ACCOUNT\",\"tenant_id\":\"$TENANT\",\"permission\":\"user\",\"functional_role\":\"corretor\",\"type\":\"imobiliaria\"}}" >/dev/null
TOKEN=$(curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" \
  -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | jq -r '.access_token // ""')
if [[ -z "$TOKEN" || "$TOKEN" == "null" ]]; then echo "FALHA: token"; exit 1; fi

echo "== 2) a tela: lista, detalhe e o PUT do drawer de edição"
curl -sS -m 30 -o /tmp/agenda_probe_list.json -w 'GET  /appointments        status=%{http_code}\n' \
  "$GW/appointments?limit=100&offset=0" -H "Authorization: Bearer $TOKEN"
ID=$(jq -r '.data[0].id // ""' /tmp/agenda_probe_list.json)
if [[ -z "$ID" ]]; then echo "FALHA: agenda vazia para o corretor"; exit 1; fi

curl -sS -m 30 -o /dev/null -w 'GET  /appointments/:id    status=%{http_code}\n' \
  "$GW/appointments/$ID" -H "Authorization: Bearer $TOKEN"

jq -c '.data[0] | {title, date, start_time, end_time, type, status, broker_id, client_id, property_id, deal_id, notes}' \
  /tmp/agenda_probe_list.json > /tmp/agenda_probe_put.json
curl -sS -m 30 -o /dev/null -w 'PUT  /appointments/:id    status=%{http_code}\n' -X PUT \
  "$GW/appointments/$ID" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d @/tmp/agenda_probe_put.json

echo "== 3) negações registradas pelo serviço desde a correção (0 = nenhuma)"
docker logs toca-toca-calendar-1 --since 15m 2>&1 | grep -c "authz.provider_failed\|authz.denied" | sed 's/^/negações: /'

echo "== limpeza"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  | jq -r ".users[]? | select(.email|startswith(\"agenda-probe-\")) | .id" \
  | while read -r uid; do
      curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" \
        -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" >/dev/null
      echo "removido $uid"
    done
