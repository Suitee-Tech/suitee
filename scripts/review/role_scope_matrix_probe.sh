#!/usr/bin/env bash
# Incidente de 2026-09-21 — visibilidade por papel divergia entre serviços.
#
# "Operações não está vendo nada" e "gestor e administrador atribuído depois não
# tem acesso a leads e esteiras criadas anteriormente à mudança": o `toca-deal`
# recortava por PERFIL (`admin/owner/manager`) enquanto o CRM olhava PERFIL **e**
# PAPEL FUNCIONAL. Atribuir um Grupo de Usuários grava o papel e deixa o perfil
# como `member` — então gestor/operações promovidos depois caíam na própria
# carteira.
#
# Este probe monta a matriz papel × recurso com tokens de PERFIL `member` (que é
# como um membro comum chega, mesmo com papel elevado atribuído pelo grupo) e
# mostra o que cada um enxerga.
#
# Uso: ./scripts/review/role_scope_matrix_probe.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
set -a; source .env; set +a

KONG=http://localhost:54321
GW=http://localhost:8080/api/v1
TENANT=${TENANT:-10a421b9-6b53-4476-bf76-a6ea52662f38}
PASSWORD="perfil-Probe-Senha-123"
RUN=$(date +%s)

mk() { # email, functional_role
  local email="$1" role="$2"
  curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" \
    -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
    -H 'Content-Type: application/json' \
    -d "{\"email\":\"$email\",\"password\":\"$PASSWORD\",\"email_confirm\":true,\"app_metadata\":{\"account_id\":\"$(uuidgen | tr 'A-Z' 'a-z')\",\"tenant_id\":\"$TENANT\",\"permission\":\"member\",\"functional_role\":\"$role\",\"type\":\"imobiliaria\"}}" >/dev/null
  curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" \
    -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$email\",\"password\":\"$PASSWORD\"}" | jq -r '.access_token // ""'
}

count() { # url, token -> "status/total"
  local code n
  code=$(curl -sS -m 30 -o /tmp/scope.json -w '%{http_code}' "$1" -H "Authorization: Bearer $2")
  n=$(jq -r '(.data // []) | if type == "array" then length else (.deals // .items // [] | length) end' /tmp/scope.json 2>/dev/null)
  echo "$code/$n"
}

printf '%-12s %-14s %-12s %-12s %-14s\n' "PAPEL" "leads" "deals" "contracts" "appointments"
for role in admin gestor operacoes corretor auditor; do
  T=$(mk "scope-$role-$RUN@example.test" "$role")
  leads=$(count "$GW/leads?limit=100&scope=tenant&search=ma" "$T")
  deals=$(count "$GW/deals?limit=100" "$T")
  contracts=$(count "$GW/contracts?limit=100" "$T")
  appts=$(count "$GW/appointments?limit=100&offset=0" "$T")
  printf '%-12s %-14s %-12s %-12s %-14s\n' "$role" "$leads" "$deals" "$contracts" "$appts"
done
echo
echo "formato: HTTP/total de itens | todos com PERFIL=member (papel vindo do Grupo de Usuários)"

echo "== limpeza"
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  | jq -r ".users[]? | select(.email|startswith(\"scope-\")) | .id" \
  | while read -r uid; do
      curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" \
        -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" >/dev/null
      echo "removido $uid"
    done
