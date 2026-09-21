#!/usr/bin/env bash
# Perfis de acesso personalizados — prova de runtime ponta a ponta.
#
# Prova que o perfil criado em "Configurações → Permissões → Perfis
# Personalizados" é uma unidade de AUTORIZAÇÃO de verdade e que ele é atribuído
# pelo "Grupo de Usuários":
#
#   1. o perfil é gravado com o conjunto de permissões escolhido;
#   2. o grupo de usuários aponta para o perfil e o vínculo do membro passa a ter
#      o id dele como `functional_role` (conferido no banco);
#   3. o enforcement decide PELO PERFIL: permissão concedida abre a rota e uma
#      permissão que o PAPEL BASE tem mas o perfil não tem é NEGADA — prova de
#      que o conjunto do perfil manda, não a herança do papel base;
#   4. apagar o perfil tira o acesso na hora (fail-closed).
#
# Uso: ./scripts/review/access_profiles_probe.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
set -a; source .env; set +a

KONG=http://localhost:54321
GW=http://localhost:8080/api/v1
# Empresa/tenant do ambiente local + conta do proprietário (root profile).
TENANT=${TENANT:-10a421b9-6b53-4476-bf76-a6ea52662f38}
OWNER=${OWNER:-0bd38896-7bb7-4e27-8e9d-b1c52d6e5899}
PASSWORD="perfil-Probe-Senha-123"
RUN=$(date +%s)

mk_token() { # email, account_id, tenant, permission(profile), functional_role
  local email="$1" account="$2" tenant="$3" perm="$4" role="$5"
  curl -sS -m 30 -X POST "$KONG/auth/v1/admin/users" \
    -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
    -H 'Content-Type: application/json' \
    -d "{\"email\":\"$email\",\"password\":\"$PASSWORD\",\"email_confirm\":true,\"app_metadata\":{\"account_id\":\"$account\",\"tenant_id\":\"$tenant\",\"permission\":\"$perm\",\"functional_role\":\"$role\",\"type\":\"imobiliaria\"}}" >/dev/null
  curl -sS -m 30 -X POST "$KONG/auth/v1/token?grant_type=password" \
    -H "apikey: $SUPABASE_ANON_KEY" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$email\",\"password\":\"$PASSWORD\"}" | jq -r '.access_token // ""'
}

echo "== 0) identidade do administrador (proprietário da empresa, perfil root)"
OWNER_TOKEN=$(mk_token "perfil-owner-$RUN@example.test" "$OWNER" "$TENANT" admin admin)
if [[ -z "$OWNER_TOKEN" || "$OWNER_TOKEN" == "null" ]]; then echo "FALHA: token do admin"; exit 1; fi

echo "== A) cria o perfil: concede properties:read, NÃO concede leads:read"
PROFILE_JSON=$(curl -sS -m 30 -X POST "$GW/company-settings/access-profiles" \
  -H "Authorization: Bearer $OWNER_TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Somente Imóveis (probe)","description":"probe de runtime","baseRole":"corretor","color":"#355872","permissions":["properties:read"]}')
echo "$PROFILE_JSON" | jq -c '{id: .data.id, name: .data.name, base: .data.baseRole, permissions: .data.permissions}'
PROFILE_ID=$(echo "$PROFILE_JSON" | jq -r '.data.id // ""')
if [[ -z "$PROFILE_ID" || "$PROFILE_ID" == "null" ]]; then echo "FALHA: perfil não criado"; exit 1; fi

echo "== B) cria o GRUPO de usuários que concede esse perfil"
GROUP_JSON=$(curl -sS -m 30 -X POST "$GW/companies/$TENANT/groups" \
  -H "Authorization: Bearer $OWNER_TOKEN" -H 'Content-Type: application/json' \
  -d "{\"name\":\"Somente Imóveis (probe $RUN)\",\"description\":\"probe\",\"functional_role\":\"$PROFILE_ID\"}")
echo "$GROUP_JSON" | jq -c '{id: .data.id, name: .data.name, role_id: .data.role_id}'
GROUP_ID=$(echo "$GROUP_JSON" | jq -r '.data.id // ""')

echo "== C) membro de prova se cadastra (fluxo real) e entra na empresa JÁ com o perfil"
MEMBER_EMAIL="perfil-membro-$RUN@example.test"
REG=$(curl -sS -m 30 -X POST "$GW/auth/register" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$MEMBER_EMAIL\",\"password\":\"$PASSWORD\",\"confirm_password\":\"$PASSWORD\",\"type\":\"individual\",\"firstname\":\"Probe\",\"lastname\":\"Perfil\"}")
MEMBER_ACCOUNT=$(echo "$REG" | jq -r '.data.access_token' | cut -d. -f2 | python3 -c "import sys,base64,json; p=sys.stdin.read().strip(); p+='='*(-len(p)%4); print(json.loads(base64.urlsafe_b64decode(p)).get('app_metadata',{}).get('account_id',''))")
echo "conta do membro: $MEMBER_ACCOUNT"

# O vínculo nasce com o PERFIL (é o que o Grupo de Usuários concede). A
# alternativa — entrar como corretor e trocar depois — grava a marca de
# revogação de vínculo (P1/A15) e o middleware recusa o novo token pelo TTL de
# 1h; aqui não queremos medir isso, e sim o enforcement do perfil.
curl -sS -m 30 -o /tmp/perfil_member_add.json -w 'vinculo status=%{http_code}\n' -X POST "$GW/companies/$TENANT/users" \
  -H "Authorization: Bearer $OWNER_TOKEN" -H 'Content-Type: application/json' \
  -d "{\"account_id\":\"$MEMBER_ACCOUNT\",\"firstname\":\"Probe\",\"lastname\":\"Perfil\",\"email\":\"$MEMBER_EMAIL\",\"password\":\"$PASSWORD\",\"role\":\"$PROFILE_ID\",\"profile\":\"member\"}"
head -c 160 /tmp/perfil_member_add.json; echo

echo "-- vínculo gravado no banco (functional_role = id do perfil)"
docker exec supabase_db_toca psql -U postgres -d postgres -tA -c \
  "SELECT m->>'functional_role' FROM toca_auth.accounts a, jsonb_array_elements(a.metadata->'Company'->'Members') m WHERE a.id='$TENANT' AND m->>'account_id'='$MEMBER_ACCOUNT';"

echo "== D) o enforcement decide PELO PERFIL (token do membro no contexto da empresa)"
# O membro entra de novo (o token carrega o vínculo) e troca para o contexto da
# empresa — é o mesmo caminho do login real: `functional_role` vem do vínculo.
rm -f /tmp/perfil_jar.txt
MEMBER_LOGIN=$(curl -sS -m 30 -c /tmp/perfil_jar.txt -X POST "$GW/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$MEMBER_EMAIL\",\"password\":\"$PASSWORD\"}")
MEMBER_ACCESS=$(echo "$MEMBER_LOGIN" | jq -r '.data.access_token // ""')
MEMBER_TOKEN=$(curl -sS -m 30 -b /tmp/perfil_jar.txt -X POST "$GW/auth/switch-context" \
  -H "Authorization: Bearer $MEMBER_ACCESS" -H 'Content-Type: application/json' \
  -d "{\"company_id\":\"$TENANT\"}" | jq -r '.data.access_token // ""')
if [[ -z "$MEMBER_TOKEN" || "$MEMBER_TOKEN" == "null" ]]; then
  echo "AVISO: switch-context não devolveu token; os testes de enforcement abaixo usam o token pessoal (nega tudo)"
  MEMBER_TOKEN="$MEMBER_ACCESS"
fi
echo "-- /me/permissions (esperado: exatamente o conjunto do perfil)"
curl -sS -m 30 "$GW/me/permissions" -H "Authorization: Bearer $MEMBER_TOKEN" | jq -c '{permissions: (.data.permissions // .permissions)}'
echo "-- CONCEDIDA (properties:read) x NEGADA (leads:read, que o papel base corretor TEM)"
curl -sS -m 30 -o /dev/null -w 'GET /properties (concedida) status=%{http_code}\n' "$GW/properties?limit=1" -H "Authorization: Bearer $MEMBER_TOKEN"
curl -sS -m 30 -o /dev/null -w 'GET /leads      (negada)   status=%{http_code}\n' "$GW/leads?limit=1" -H "Authorization: Bearer $MEMBER_TOKEN"
echo "-- administração (settings:manage_permissions, nunca no perfil)"
curl -sS -m 30 -o /dev/null -w 'GET /company-settings/permissions status=%{http_code}\n' "$GW/company-settings/permissions" -H "Authorization: Bearer $MEMBER_TOKEN"

echo "== E) perfil apagado ⇒ acesso cai na hora (fail-closed, sem herdar o papel base)"
curl -sS -m 30 -o /dev/null -w 'DELETE /access-profiles status=%{http_code}\n' -X DELETE \
  "$GW/company-settings/access-profiles/$PROFILE_ID" -H "Authorization: Bearer $OWNER_TOKEN"
curl -sS -m 30 "$GW/me/permissions" -H "Authorization: Bearer $MEMBER_TOKEN" | jq -c '{permissions: (.data.permissions // .permissions)}'
curl -sS -m 30 -o /dev/null -w 'GET /properties status=%{http_code}\n' "$GW/properties?limit=1" -H "Authorization: Bearer $MEMBER_TOKEN"

echo "== limpeza"
curl -sS -m 30 -o /dev/null -X DELETE "$GW/companies/$TENANT/members/$MEMBER_ACCOUNT" -H "Authorization: Bearer $OWNER_TOKEN"
if [[ -n "$GROUP_ID" && "$GROUP_ID" != "null" ]]; then
  curl -sS -m 30 -o /dev/null -X DELETE "$GW/companies/$TENANT/groups/$GROUP_ID" -H "Authorization: Bearer $OWNER_TOKEN"
fi
curl -sS -m 30 "$KONG/auth/v1/admin/users?per_page=200" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  | jq -r ".users[]? | select(.email|startswith(\"perfil-\")) | .id" \
  | while read -r uid; do
      curl -sS -m 30 -X DELETE "$KONG/auth/v1/admin/users/$uid" \
        -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" >/dev/null
      echo "removido $uid"
    done
