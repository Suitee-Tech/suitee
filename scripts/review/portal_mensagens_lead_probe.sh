#!/usr/bin/env bash
# Incidente: "corretor inicia a mensagem com o lead, o lead é convidado para o
# portal e, com acesso, não vê a mensagem enviada" (2026-09-21).
#
# Prova de runtime do conserto, com a identidade REAL do cliente do relato:
#   conta do portal  = 5b11063c-a7df-4a2e-b1fd-cfe9cdab31e6 (crm.leads.AccountID)
#   lead do cliente  = 4de1b561-919b-45b8-ad01-432859a7c57a (participante do canal)
#   canal            = "Anúncio Marcelo" (aberto pelo painel, tipo direct)
#
# O portal autentica pela CONTA; o canal nomeava o LEAD. O script monta a mesma
# credencial que o portal usa (Supabase com app_metadata.account_id) e percorre o
# que a tela percorre: lista de conversas → histórico → leitura.
set -uo pipefail
cd "$(dirname "$0")/../.."
set -a; source .env; set +a

KONG=http://localhost:54321
GW=http://localhost:8080/api/v1
ACCOUNT=5b11063c-a7df-4a2e-b1fd-cfe9cdab31e6
RUN=$(date +%s)
EMAIL="portal-lead-$RUN@example.test"

echo "== identidade do cliente do portal (conta $ACCOUNT)"
curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"portal-Probe-Senha-123\",\"email_confirm\":true,\"app_metadata\":{\"account_id\":\"$ACCOUNT\",\"tenant_id\":\"$ACCOUNT\",\"permission\":\"user\",\"functional_role\":\"cliente\",\"type\":\"cliente\"}}" >/dev/null

TOKEN=$(curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" \
  -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"portal-Probe-Senha-123\"}" | jq -r '.access_token // ""')

if [[ -z "$TOKEN" || "$TOKEN" == "null" ]]; then
  echo "FALHA: não foi possível obter o token do portal"
  exit 1
fi

echo "== A) GET /client-portal/channels (a lista da tela Mensagens)"
curl -sS -m 30 -o /tmp/portal_lead_channels.json -w 'status=%{http_code}\n' \
  "$GW/client-portal/channels" -H "Authorization: Bearer $TOKEN"
jq -c '.data[]? | {id, name, type, participants}' /tmp/portal_lead_channels.json

CHANNEL=$(jq -r '.data[0].id // ""' /tmp/portal_lead_channels.json)
if [[ -z "$CHANNEL" ]]; then
  echo "FALHA: nenhuma conversa visível para o cliente (o defeito do relato)"
  exit 1
fi

echo "== B) GET /channels/$CHANNEL/messages (o histórico da conversa)"
curl -sS -m 30 -o /tmp/portal_lead_messages.json -w 'status=%{http_code}\n' \
  "$GW/channels/$CHANNEL/messages?limit=100&offset=0" -H "Authorization: Bearer $TOKEN"
jq -c '.data.messages[]? | {sender_id, content, sent_at}' /tmp/portal_lead_messages.json

echo "== C) POST /channels/$CHANNEL/read (autorização de participante)"
curl -sS -m 30 -o /tmp/portal_lead_read.json -w 'status=%{http_code}\n' -X POST \
  "$GW/channels/$CHANNEL/read" -H "Authorization: Bearer $TOKEN"
head -c 160 /tmp/portal_lead_read.json; echo

echo "== D) estado do canal no banco (cura da identidade)"
docker exec supabase_db_toca psql -U postgres -d postgres -tA -c \
  "SELECT metadata->'participants' FROM comm.channels WHERE id='$CHANNEL';"

echo "== limpeza"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  | jq -r ".users[]? | select(.email|startswith(\"portal-lead-\")) | .id" \
  | while read -r uid; do
      curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" \
        -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" >/dev/null
      echo "removido $uid"
    done
