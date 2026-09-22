#!/usr/bin/env bash
# Incidente de 2026-09-21 — PERFIL DE ACESSO personalizado não enxergava o
# tenant ("o novo administrador não vê leads de corretores que deveria ver assim
# como gestor").
#
# O perfil (`cr_…`) concede as mesmas permissões do papel base, mas o id não
# casa com nenhum papel do catálogo — e a visibilidade (carteira x tenant) usava
# o papel. Agora o token do contexto da empresa leva o PAPEL BASE do perfil
# (`base_role`), resolvido da matriz do tenant na emissão.
#
# O probe faz o caminho REAL: cria o perfil baseado em gestor, atribui a um
# membro, entra (login + switch-context) e compara a visibilidade com o papel do
# catálogo.
set -uo pipefail
cd "$(dirname "$0")/../.."
set -a; source .env; set +a

KONG=http://localhost:54321
GW=http://localhost:8080/api/v1
TENANT=${TENANT:-10a421b9-6b53-4476-bf76-a6ea52662f38}
OWNER=${OWNER:-0bd38896-7bb7-4e27-8e9d-b1c52d6e5899}
PASSWORD="perfil-Probe-Senha-123"
RUN=$(date +%s)
EMAIL="perfilbase-$RUN@example.test"

curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"perfilbase-owner-$RUN@example.test\",\"password\":\"$PASSWORD\",\"email_confirm\":true,\"app_metadata\":{\"account_id\":\"$OWNER\",\"tenant_id\":\"$TENANT\",\"permission\":\"owner\",\"functional_role\":\"admin\",\"type\":\"imobiliaria\"}}" >/dev/null

OWNER_TOKEN=$(curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" \
  -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' \
  -d "{\"email\":\"perfilbase-owner-$RUN@example.test\",\"password\":\"$PASSWORD\"}" | jq -r '.access_token')

echo "== 1) admin cria o perfil personalizado baseado em gestor"
PROFILE=$(curl -sS -m 30 -X POST "$GW/company-settings/access-profiles" \
  -H "Authorization: Bearer $OWNER_TOKEN" -H 'Content-Type: application/json' \
  -d "{\"name\":\"Gestor Comercial (probe $RUN)\",\"baseRole\":\"gestor\"}")
echo "$PROFILE" | jq -c '{id: .data.id, base: .data.baseRole, perms: (.data.permissions | length)}'
PID=$(echo "$PROFILE" | jq -r '.data.id // ""')
if [[ -z "$PID" || "$PID" == "null" ]]; then echo "FALHA: perfil não criado"; exit 1; fi

echo "== 2) membro se cadastra e entra na empresa JÁ com o perfil"
REG=$(curl -sS -m 30 -X POST "$GW/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"confirm_password\":\"$PASSWORD\",\"type\":\"individual\",\"firstname\":\"Perfil\",\"lastname\":\"Base\"}")
ACC=$(echo "$REG" | jq -r '.data.access_token' | cut -d. -f2 | python3 -c "import sys,base64,json;p=sys.stdin.read().strip();p+='='*(-len(p)%4);print(json.loads(base64.urlsafe_b64decode(p)).get('app_metadata',{}).get('account_id',''))")
curl -sS -m 30 -o /dev/null -w 'add member status=%{http_code}\n' -X POST "$GW/companies/$TENANT/users" \
  -H "Authorization: Bearer $OWNER_TOKEN" -H 'Content-Type: application/json' \
  -d "{\"account_id\":\"$ACC\",\"firstname\":\"Perfil\",\"lastname\":\"Base\",\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"role\":\"$PID\",\"profile\":\"member\"}"

echo "== 3) login + switch-context (o token leva functional_role e base_role)"
rm -f /tmp/perfilbase_jar.txt
ACCESS=$(curl -sS -m 30 -c /tmp/perfilbase_jar.txt -X POST "$GW/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | jq -r '.data.access_token // ""')
TOKEN=$(curl -sS -m 30 -b /tmp/perfilbase_jar.txt -X POST "$GW/auth/switch-context" \
  -H "Authorization: Bearer $ACCESS" -H 'Content-Type: application/json' \
  -d "{\"company_id\":\"$TENANT\"}" | jq -r '.data.access_token // ""')
echo "$TOKEN" | cut -d. -f2 | python3 -c "
import sys,base64,json
p=sys.stdin.read().strip(); p+='='*(-len(p)%4)
c=json.loads(base64.urlsafe_b64decode(p))
m=c.get('app_metadata',{})
print('claims -> functional_role=%s base_role=%s permission=%s' % (m.get('functional_role'), m.get('base_role'), m.get('permission')))
print('scope do token (base_role reconhecido?):', 'tenant' if (m.get('base_role') in ('admin','gestor','operacoes','manager','owner')) or (m.get('permission') in ('admin','owner')) else 'carteira')
"

echo "== 4) o que o perfil personalizado enxerga agora"
for path in "leads?limit=100&offset=0" "deals?limit=100"; do
  code=$(curl -sS -m 30 -o /tmp/pb.json -w '%{http_code}' "$GW/$path" -H "Authorization: Bearer $TOKEN")
  n=$(jq -r '.data | if type == "array" then length else 0 end' /tmp/pb.json 2>/dev/null)
  echo "GET /$path -> status=$code itens=$n"
done
echo "-- permissões efetivas (as do perfil)"
curl -sS -m 30 "$GW/me/permissions" -H "Authorization: Bearer $TOKEN" | jq -c '{perms: ((.data.permissions // .permissions) | length), role: (.data.functional_role // .functional_role)}'

echo "== limpeza"
curl -sS -m 30 -o /dev/null -X DELETE "$GW/companies/$TENANT/members/$ACC" -H "Authorization: Bearer $OWNER_TOKEN"
curl -sS -m 30 -o /dev/null -X DELETE "$GW/company-settings/access-profiles/$PID" -H "Authorization: Bearer $OWNER_TOKEN"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  | jq -r ".users[]? | select(.email|startswith(\"perfilbase-\")) | .id" \
  | while read -r uid; do
      curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" \
        -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" >/dev/null
      echo "removido $uid"
    done
