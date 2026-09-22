#!/usr/bin/env bash
# Incidente de 2026-09-21 — trocar o perfil de acesso travava o login do próprio
# usuário (loop em /login).
#
# Prova de runtime das duas metades da regra, com um membro real da empresa:
#
#   1. A15 preservado: token emitido ANTES da troca é RECUSADO (a sessão antiga
#      não sobrevive à mudança de papel/perfil);
#   2. correção: token emitido DEPOIS da troca é ACEITO — antes, a marca do Redis
#      bloqueava qualquer token por até 1 h, e o front ficava em refresh → 401 →
#      reload → refresh, sempre no "Carregando...".
set -uo pipefail
cd "$(dirname "$0")/../.."
set -a; source .env; set +a

KONG=http://localhost:54321
GW=http://localhost:8080/api/v1
TENANT=${TENANT:-10a421b9-6b53-4476-bf76-a6ea52662f38}
OWNER=${OWNER:-0bd38896-7bb7-4e27-8e9d-b1c52d6e5899}
PASSWORD="perfil-Probe-Senha-123"
RUN=$(date +%s)
EMAIL="acesso-$RUN@example.test"

mk_token() { # email, account_id, tenant, permission, functional_role
  curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" \
    -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
    -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"$PASSWORD\",\"email_confirm\":true,\"app_metadata\":{\"account_id\":\"$2\",\"tenant_id\":\"$3\",\"permission\":\"$4\",\"functional_role\":\"$5\",\"type\":\"imobiliaria\"}}" >/dev/null
  curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" \
    -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"$PASSWORD\"}" | jq -r '.access_token // ""'
}

context_token() { # email -> token no contexto da empresa
  rm -f /tmp/acesso_jar.txt
  local access
  access=$(curl -sS -m 30 -c /tmp/acesso_jar.txt -X POST "$GW/auth/login" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"$PASSWORD\"}" | jq -r '.data.access_token // ""')
  curl -sS -m 30 -b /tmp/acesso_jar.txt -X POST "$GW/auth/switch-context" \
    -H "Authorization: Bearer $access" -H 'Content-Type: application/json' \
    -d "{\"company_id\":\"$TENANT\"}" | jq -r '.data.access_token // ""'
}

OWNER_TOKEN=$(mk_token "acesso-owner-$RUN@example.test" "$OWNER" "$TENANT" owner admin)
echo "== 1) membro entra na empresa como corretor"
REG=$(curl -sS -m 30 -X POST "$GW/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"confirm_password\":\"$PASSWORD\",\"type\":\"individual\",\"firstname\":\"Acesso\",\"lastname\":\"Probe\"}")
ACCOUNT=$(echo "$REG" | jq -r '.data.access_token' | cut -d. -f2 | python3 -c "import sys,base64,json;p=sys.stdin.read().strip();p+='='*(-len(p)%4);print(json.loads(base64.urlsafe_b64decode(p)).get('app_metadata',{}).get('account_id',''))")
curl -sS -m 30 -o /dev/null -w 'add member status=%{http_code}\n' -X POST "$GW/companies/$TENANT/users" \
  -H "Authorization: Bearer $OWNER_TOKEN" -H 'Content-Type: application/json' \
  -d "{\"account_id\":\"$ACCOUNT\",\"firstname\":\"Acesso\",\"lastname\":\"Probe\",\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\",\"role\":\"corretor\",\"profile\":\"member\"}"

TOKEN_OLD=$(context_token "$EMAIL")
echo "== 2) token ANTES da troca (contexto da empresa)"
curl -sS -m 30 -o /dev/null -w 'me/permissions status=%{http_code}\n' "$GW/me/permissions" -H "Authorization: Bearer $TOKEN_OLD"

echo "== 3) o admin troca o perfil de acesso (corretor -> gestor)"
curl -sS -m 30 -o /dev/null -w 'PATCH member status=%{http_code}\n' -X PATCH \
  "$GW/companies/$TENANT/members/$ACCOUNT" -H "Authorization: Bearer $OWNER_TOKEN" \
  -H 'Content-Type: application/json' -d '{"functional_role":"gestor"}'

echo "== 4) A15 preservado: token ANTIGO é recusado"
curl -sS -m 30 -o /tmp/acesso_old.json -w 'me/permissions (antigo) status=%{http_code}\n' \
  "$GW/me/permissions" -H "Authorization: Bearer $TOKEN_OLD"
head -c 140 /tmp/acesso_old.json; echo

echo "== 5) CORREÇÃO: login NOVO entra normalmente (o loop vinha daqui)"
TOKEN_NEW=$(context_token "$EMAIL")
curl -sS -m 30 -o /tmp/acesso_new.json -w 'me/permissions (novo) status=%{http_code}\n' \
  "$GW/me/permissions" -H "Authorization: Bearer $TOKEN_NEW"
jq -c '{role: (.data.functional_role // .functional_role)}' /tmp/acesso_new.json
curl -sS -m 30 -o /dev/null -w 'GET /leads (rota com permissão) status=%{http_code}\n' \
  "$GW/leads?limit=1" -H "Authorization: Bearer $TOKEN_NEW"

echo "== limpeza"
curl -sS -m 30 -o /dev/null -X DELETE "$GW/companies/$TENANT/members/$ACCOUNT" -H "Authorization: Bearer $OWNER_TOKEN"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  | jq -r ".users[]? | select(.email|startswith(\"acesso-\")) | .id" \
  | while read -r uid; do
      curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" \
        -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" >/dev/null
      echo "removido $uid"
    done
