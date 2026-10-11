# Runbook: endurecimento do Auth Supabase (signup público + senhas vazadas)

> Itens: **T-02** (desligar signup público) e **P1-15** (confirmar proteção contra senhas vazadas / HIBP).
> Severidade: P2 (endurecimento preventivo — não é resposta a incidente).
> Dono: engenheiro de plantão com acesso de owner no projeto Supabase.

## Por que isso é seguro (decisão registrada)

O cadastro de usuários da Suitee **não usa o endpoint público de signup do
Supabase**: `toca-auth` cria usuários via **API admin** (`Register`,
convites, fluxos OTP — ver `toca-auth/internal/service/registration_service.go`).
Desligar o signup público:

- não quebra registro, convite nem recuperação de senha;
- elimina a porta de criação de usuários órfãos direto no provedor (fora da
  esteira de convites/tenants);
- transforma o endpoint público em fonte explícita de 403 (fail-closed).

O `supabase/config.toml` (ambiente local) já está com `enable_signup = false`
nas seções `[auth]` e `[auth.email]`. **Este runbook aplica a mesma decisão ao
projeto hospedado** (beta e produção), que o config.toml não alcança.

## T-02 — desligar signup público no projeto hospedado

### Via Dashboard

1. Supabase Dashboard → projeto → **Authentication → Providers → Email**.
2. Desmarcar **"Allow new users to sign up"**.
3. Manter **"Confirm email"** ligado (confirmação de e-mail não é signup).
4. Salvar.

### Via Management API (auditável)

> No projeto atual (`ubmfdrpghhfepziroxow`, 2026-10-03) o GoTrue **não expõe**
> `GET /auth/v1/config` (404). Use a **Management API de plataforma**:

```bash
# 1. Verificar o estado atual (personal access token do Supabase)
curl -s "https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_REF/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" | jq '{disable_signup, password_hibp_enabled}'

# 2. Desligar signup público (idempotente)
curl -s -X PATCH "https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_REF/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"disable_signup": true}' | jq '{disable_signup}'
```

> A chave de service role é segredo: use-a em shell local com env var, nunca
> em commit nem em ticket. Rotação: ver [secret-rotation.md](secret-rotation.md).

### Verificação (deve falhar)

```bash
# Signup direto no provedor DEVE responder 422 "signup_disabled"
# (este projeto responde 422 com error_code=signup_disabled; em outros
#  ambientes pode vir 403 "Signups not allowed" — ambos são fail-closed)
curl -s -w "\nHTTP:%{http_code}\n" "$SUPABASE_URL/auth/v1/signup" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Content-Type: application/json" \
  -d '{"email":"probe-signup@example.com","password":"x"}'
# Esperado: 422 signup_disabled (senha fraca garante que o probe NÃO cria usuário)
```

### Verificação de não-regressão (deve continuar funcionando)

- Criar um convite na esteira (toca-auth admin API) e completar o cadastro →
  usuário criado normalmente.
- Fluxo "esqueci minha senha" continua operando.

## P1-15 — proteção contra senhas vazadas (HIBP)

> **Estado em 11/10/2026: ainda PENDENTE.** O export dos lints do projeto de produção
> (`Supabase Performance Security Lints`) traz exatamente esta ocorrência —
> `auth_leaked_password_protection`, nível WARN, facing EXTERNAL —, que é a confirmação
> do advisor de que a flag está desligada. Os outros 10 lints do mesmo export
> (`function_search_path_mutable`, todos na `financial`) foram resolvidos na migração
> `20261011120000_fix_function_search_path.sql` e passaram a ser invariante de build em
> `scripts/check-function-search-path`.

O advisor de segurança recomenda habilitar a checagem de senhas vazadas
(Have I Been Pwned) no Auth. A flag **não é exposta pelo MCP** — confirmar por
Dashboard ou Management API e guardar evidência.

### Via Dashboard

1. **Authentication → Providers → Email**.
2. Em **Password settings**, habilitar **"Detect leaked passwords"**
   (usa a API pública da HIBP; nenhuma senha em texto sai do Supabase — só o
   prefixo do hash).
3. Salvar.

### Via Management API

> O GoTrue deste projeto não expõe `GET /auth/v1/config` (404) — use a
> Management API de plataforma (personal access token):

```bash
# 1. Conferir o estado atual
curl -s "https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_REF/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" | jq '{password_hibp_enabled}'

# 2. Habilitar (idempotente)
curl -s -X PATCH "https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_REF/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"password_hibp_enabled": true}' | jq '{password_hibp_enabled}'
```

### Verificação (deve rejeitar)

```bash
# Senha "Password123!" consta na HIBP; o change de senha deve rejeitar com
# "Password found in common list" / "requires a stronger password".
```

> Com signup desligado (T-02), o signup público retorna 422/403 antes da
> validação de senha — valide a HIBP pela tela de troca de senha de um usuário
> de teste (nunca de um usuário real) ou pela Dashboard.

### Evidência operacional

1. Capturar tela do Dashboard (Authentication → Providers) com as duas flags.
2. Salvar o resultado do probe de signup e o JSON da Management API
   (mascarando segredos) em `docs/operations/evidence/supabase-auth-<env>-<data>.md`.
3. Registrar no canal de incidente/segurança: "T-02/P1-15 aplicados em <env>,
   evidência em <caminho>".

## Desfazer (rollback)

- **Reabilitar signup**: Dashboard checkbox ou Management API
  `PATCH .../config/auth {"disable_signup": false}`.
- **Desligar HIBP**: Dashboard ou Management API
  `PATCH .../config/auth {"password_hibp_enabled": false}`.

Ambas as reversões são idempotentes e não afetam usuários existentes.
