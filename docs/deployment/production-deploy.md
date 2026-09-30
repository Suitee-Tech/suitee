# Deploy de Produção — Suitee (guia consolidado)

Guia único, passo a passo, para subir a Suitee em **produção**: Supabase (banco/auth/storage gerenciados) → VPS Hostinger (Docker + Traefik) → pipeline de deploy direto.

> Este documento consolida `hostinger.md` (arquitetura/pipeline), `hostinger-provisioning.md` (runbook de provisionamento), `operations/runbooks/deploy-rollback.md` (rollback) e `secrets-management.md` (segredos) num fluxo linear. Para detalhes de arquitetura, consulte `hostinger.md`; para rollback completo, `operations/runbooks/deploy-rollback.md`.

---

## 0. Pré-requisitos (máquina do operador)

- `git`, `ssh`, `rsync` (xxh128), `jq`.
- Chave SSH pessoal (`~/.ssh/id_ed25519`) — a mesma que o pipeline usa.
- Árvore git **limpa** (o pipeline recusa alterações não commitadas).
- Acesso ao painel do domínio (DNS) e ao hPanel da Hostinger.

> Beta e produção usam **VPSs e projetos Supabase separados**. Nunca aponte `HOSTINGER_BETA_HOST` e `HOSTINGER_PROD_HOST` para o mesmo host.

---

## 1. Supabase — projeto de produção

Crie um projeto **novo e separado do beta** (outro `project-ref`, outra senha, outra região).

### 1.1 Criar o projeto

1. Supabase Dashboard → **New project**.
2. Anote o `project-ref` (ex.: `abcdefghijklmnop`) e a **senha do banco** (role `postgres`).
3. Guarde a senha no cofre — ela será a `MIGRATION_DATABASE_URI`.

### 1.2 Criar as roles de runtime (SQL editor)

As roles `toca_app`/`toca_service` **não estão nas migrations** (carregam senha de login). Execute no **SQL editor**, em ordem, antes do primeiro deploy:

```sql
-- 1. Role de APLICAÇÃO (tenant-scoped, SEM BYPASSRLS — o backstop de RLS depende disso).
CREATE ROLE toca_app LOGIN PASSWORD '<senha-forte-app>';

-- 2. Role de SERVIÇO (cross-tenant/outbox/DLQ/convites, COM BYPASSRLS).
CREATE ROLE toca_service LOGIN BYPASSRLS PASSWORD '<senha-forte-service>';

-- 3. Membership em authenticated — SEM isto as políticas RLS (FOR ALL TO authenticated)
--    não se aplicam a toca_app e ele vira deny-by-default em toda tabela com RLS.
GRANT authenticated TO toca_app;
```

> ⚠️ A `GRANT authenticated TO toca_app` também é reproduzida pela migration
> `20260929010000_grant_authenticated_to_toca_app.sql` (idempotente). Mas crie as
> **roles** e os **grants de tabela** aqui: a migration só faz o `GRANT`, não cria role.

### 1.3 Grants de DML nas tabelas

As tabelas/RLS/storage são criados pelas **migrations** (via pipeline). Mas os **grants de runtime** para `toca_app`/`toca_service` precisam existir **antes** do primeiro deploy (senão os serviços não leem/escrevem nada):

```sql
-- Repita para TODOS os schemas de domínio:
--   ai, audit, calendar, comm, core, crm, deal, events, exports,
--   financial, ops, portal, signature, toca_auth
GRANT USAGE ON SCHEMA toca_auth TO toca_app, toca_service;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA toca_auth TO toca_app, toca_service;
```

> Para **tabelas futuras** criadas por migrations posteriores, configure também:
> `ALTER DEFAULT PRIVILEGES ... GRANT ... TO toca_app, toca_service;` (por schema).
> Atenção: **não** aplique `ALTER DEFAULT PRIVILEGES` ao schema `ops` — ela já vazou
> `toca_app`/`toca_service` no ledger de checksums uma vez (correção #8 do runbook).

### 1.4 Auth — chaves do projeto

Supabase Dashboard → **Settings → API**:
- `SUPABASE_URL` = `https://<project-ref>.supabase.co`
- `SUPABASE_ANON_KEY` (chave pública, vai pro navegador)
- `SUPABASE_SERVICE_ROLE_KEY` (chave de serviço, usada pelo `toca-auth` para SignUp/UpdateAppMetadata)

### 1.5 Storage — buckets e RLS (automático)

Os buckets (`toca-avatars`, `toca-logos`, `toca-property-images`, `toca-documents`,
`toca-message-attachments`) e suas políticas RLS são criados pela migration
`20260421120000_finalize_jsonb_rls.sql`. **Não precisa criar à mão** — eles nascem no
primeiro `db push` do gate.

### 1.6 Migrations

Não rode `supabase db push` à mão em produção. As migrations são aplicadas pelo
**gate do pipeline** (forward-only, com ledger de checksums e approval por SHA). Veja §4.

---

## 2. Hostinger — VPS

### 2.1 Criar a VPS

- hPanel → **VPS** com **Alpine Linux 3.22.x** (plano KVM, ≥ 4 GB RAM).
- Na aba **SSH Keys**, autorize `~/.ssh/id_ed25519.pub`.
- Anote IP e hostname.

### 2.2 DNS (painel do domínio)

Crie registros **A** para o IP da VPS com **proxy Cloudflare desativado** (nuvem cinza — senão o Traefik não emite o certificado Let's Encrypt):

| Nome | Destino |
|---|---|
| `app` | `<IP-VPS>` |
| `api` | `<IP-VPS>` |
| `grafana` | `<IP-VPS>` |

### 2.3 Bootstrap da VPS (SSH como root)

```bash
ssh root@<IP> 'sh -s' <<'EOF'
set -eu
apk update
apk add bash curl vim htop git make rsync docker docker-cli-compose postgresql-client openssl jq
rc-update add docker boot
service docker start
mkdir -p /root/toca
EOF
```

### 2.4 Habilitar IPv6 no Docker (obrigatório)

A conexão **direta** do Supabase (`db.<ref>.supabase.co`) é IPv6-only; sem IPv6 os
containers não alcançam o host direto (o gate de migrations roda psql dentro de containers).

```bash
ssh root@<IP> 'bash -s' <<'EOF'
set -eu
mkdir -p /etc/docker
cat > /etc/docker/daemon.json <<'JSON'
{ "ipv6": true, "fixed-cidr-v6": "fd00:172:17::/80", "ip6tables": true }
JSON
sysctl -w net.ipv6.conf.all.forwarding=1
printf 'net.ipv6.conf.all.forwarding = 1\n' > /etc/sysctl.d/99-docker-ipv6.conf
service docker restart
EOF
```

Validar que um container alcança o host direto:

```bash
ssh root@<IP> 'docker run --rm postgres:16-alpine sh -ceu \
  "exec psql \"postgresql://postgres:<senha>@db.<ref>.supabase.co:5432/postgres?sslmode=require\" -X -Atqc \"SELECT 1\""'
```

### 2.5 Firewall

```bash
ssh root@<IP> 'sh -s' <<'EOF'
iptables -A INPUT -p tcp --dport 80  -j ACCEPT
iptables -A INPUT -p tcp --dport 443 -j ACCEPT
iptables -A INPUT -p tcp --dport 22  -j ACCEPT
/etc/init.d/iptables save
rc-update add iptables default
service iptables restart
EOF
```

---

## 3. `.env.prod`

### 3.1 Regras obrigatórias (validadas no beta)

1. **`DATABASE_URI` (app)** → **pooler SESSION** (`aws-<region>.pooler.supabase.com:5432`), usuário `<role>.<ref>`.
2. **`DATABASE_URI_SERVICE`** e **`MIGRATION_DATABASE_URI`** → **conexão DIRETA** (`db.<ref>.supabase.co:5432`), usuário **sem** o sufixo `.ref`. O gate compara `session_user` com o nome da role.
3. Porta `6543` (transaction pooling) é **proibida** em qualquer URI.
4. **`GRAFANA_BASIC_AUTH_USERS`** → hash htpasswd (`openssl passwd -apr1 'SENHA'`), `$` escapado como `$$`. Formato: `admin:$$apr1$$<salt>$$<hash>`.
5. **`GRAFANA_ALLOWED_IPS`** → CIDR obrigatório (vazio faz o compose falhar).
6. **`ACME_EMAIL`** → e-mail real, **sem** `<>`.
7. **`CLICKSIGN_WEBHOOK_SECRET`** → segredo **HMAC**, não a URL do webhook.
8. **`OCR_CPU_LIMIT`** ≤ `nproc` da VPS.
9. Não declarar `IMAGE_TAG` (injetado pelo pipeline).

### 3.2 Preparar e enviar

1. Copie o esqueleto: `cp .env.prod.example .env.prod` (ou use o `.env.prod` já preparado) e preencha os `<placeholders>` com valores do cofre.
2. Envie e fixe permissões:

```bash
scp .env.prod root@<HOSTINGER_PROD_HOST>:/root/toca/.env.prod
ssh root@<HOSTINGER_PROD_HOST> 'chmod 600 /root/toca/.env.prod && chown root:root /root/toca/.env.prod'
```

3. Apague a cópia local: `rm -P .env.prod` (macOS).

> Referência rápida das roles no `.env.prod`:
> | Variável | Host | Role | BYPASSRLS |
> |---|---|---|---|
> | `DATABASE_URI` / `SUPABASE_DB_URL` | pooler | `toca_app` (tenant) | não |
> | `DATABASE_URI_SERVICE` | direta | `toca_service` | sim |
> | `MIGRATION_DATABASE_URI` | direta | `postgres` (DDL) | sim |

---

## 4. Pipeline de deploy

```bash
export HOSTINGER_PROD_HOST=<IP-ou-host>
make deploy-prod
```

Se o preflight listar migrations pendentes, ele **para de propósito** (não é erro).
Revise o dry-run e repita com a aprovação operacional:

```bash
MIGRATION_APPROVAL_SHA="$(git rev-parse HEAD)" make deploy-prod
```

`MIGRATION_APPROVAL_SHA` é **por ambiente/execução** — gere uma nova a cada deploy,
nunca a salve no `.env` nem no shell permanente.

### O que o pipeline faz (resumo)

1. Exige árvore limpa + tag = `HEAD`.
2. Gera snapshot write-once a partir de `git archive <sha>` (com atestado de SHA).
3. Publica atomicamente em `.deploy/sources/<sha>` (replay só após comparação xxh128 integral).
4. Copia `.env.prod` uma única vez (arquivo temporário `0600`; dotenv literal, nunca `source`).
5. **Preflight de migrations**: manifest + ledger + `db push --dry-run` (para se houver pendência sem approval).
6. Constrói as 15 imagens; baixa infraestrutura; grava `local-images.tsv`; valida release/rollback.
7. Advisory lock Postgres → aplica só as migrations aprovadas → registra checksums.
8. Aplica a release (`--no-build`), aguarda readiness, confere image IDs, smoke, reverifica.
9. Promove `current-sha` com liberação controlada do advisory lock.

> Cada execução preserva evidência em `.deploy/prod/migrations/<sha>/`. Para detalhes,
> veja `hostinger.md` §"Pipeline direto".

### Deploy sem indisponibilidade (rolling update)

O passo 8 **não** para os containers para subir os novos: para cada serviço o
pipeline sobe um gêmeo `<svc>-next` com a imagem da release (mesmas labels de
Traefik, mesmas redes e o alias do serviço original), espera o gêmeo ficar
pronto, só então recria o container canônico e remove o gêmeo. Enquanto a troca
acontece existem dois backends no ar — a API e o app não têm janela sem backend.

Como a prontidão é medida: do host (IP do container na rede do Compose, com
`curl`), aceitando como pronto `/ready` 200, `/ready` ou `/live` 401/403 (health
atrás de autenticação, como o `toca-core`), `/` 200 (nginx do frontend), a porta
aceitando TCP ou, por último, o healthcheck do próprio container.

Degradação é sempre por serviço, nunca pela stack: um serviço que não sobe o
gêmeo entra em `ROLLING_DEFERRED_SERVICES`, os demais continuam trocando, e no
fim só os adiados passam por `compose up -d --no-deps`. O caminho rolling **não**
roda reconciliação global: só infraestrutura (que não tem imagem da release) e
os adiados são reconciliados — um `compose up -d` da stack inteira recriaria de
uma vez todos os serviços que já trocaram.

Controles: `DEPLOY_ROLLING_UPDATE=false` restaura o comportamento antigo (stack
inteira) e `DEPLOY_ROLLING_READY_TIMEOUT_SECONDS` (padrão 120) é o tempo máximo
de espera por serviço.

**Janela residual conhecida (sub-segundo, 2 amostras por deploy):** o provider
Docker do Traefik (v2.10) leva até o `providersThrottleDuration` (~2s) para
esquecer um container removido. Ao remover o gêmeo da borda (`gateway` e
`toka-frontend`) o Traefik ainda pode sortear aquele backend morto por um
instante — uma requisição recebe 502 ou espera o dial. É a única falha de
disponibilidade medida (0,4% das amostras, contra 5% no deploy clássico). O
resto da stack (services internos) já é indistinguível de disponibilidade total.
Para zerar esse resto seria preciso failover no proxy (middleware `retry` ou
healthcheck ativo do Traefik), o que exige um recarregamento do Traefik e, na
v2.10, retentativa de métodos não idempotentes (risco de POST duplicado) — por
isso não está habilitado.

---

## 5. Verificação pós-deploy

### 5.1 Smoke (o pipeline já faz)

- `https://api.suitee.com.br/health` → 200
- `https://api.suitee.com.br/api/v1/health` → 200
- `https://app.suitee.com.br/` → 200

### 5.2 Fluxos funcionais (na mão)

```bash
BASE=https://api.suitee.com.br/api/v1
EMAIL="prod-check-$(date +%s)@suitee.com.br"
PW='Test12345!'

# register (201)
curl -sS -o /tmp/r.json -w "%{http_code}\n" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PW\",\"confirm_password\":\"$PW\",\"type\":\"individual\",\"firstname\":\"Prod\",\"lastname\":\"Check\"}" \
  "$BASE/auth/register"
TOKEN=$(python3 -c 'import json;print((json.load(open("/tmp/r.json")).get("data") or {}).get("access_token") or "")')

# login (200) + /me (200)
curl -sS -o /dev/null -w "login %{http_code}\n" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PW\"}" "$BASE/auth/login"
curl -sS -o /dev/null -w "me %{http_code}\n" -H "Authorization: Bearer $TOKEN" "$BASE/auth/me"

# criar imobiliária (201) + listar (200)
curl -sS -o /dev/null -w "companies %{http_code}\n" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"Prod Imob","legal_name":"Prod Imob","tax_id":"11.222.333/0001-81","email":"prod@suitee.com.br","phone":"11999998888","address":{"street":"R","number":"1","district":"C","city":"SP","state":"SP","zip_code":"01001000"},"type":"imobiliaria"}' \
  "$BASE/companies"
curl -sS -o /dev/null -w "list %{http_code}\n" -H "Authorization: Bearer $TOKEN" "$BASE/auth/companies"
```

- **Convite**: criar convite na UI → abrir o link → deve renderizar (não "inválido/expirado") → aceitar.
- **E-mail**: conferir que o logo/ícones carregam (o logo vem de `https://app.suitee.com.br/email/suitee-logo.png`).

### 5.3 Indexação (beta vs produção)

O frontend é a **mesma imagem** nos dois ambientes; a política de indexação é
resolvida em runtime pelo entrypoint, a partir de `SITE_NOINDEX`:

| Ambiente | `SITE_NOINDEX` | `robots.txt` | `<meta name="robots">` |
|---|---|---|---|
| beta (`docker-compose.beta.yml`) | `true` | `Disallow: /` | `noindex, nofollow` |
| produção (`docker-compose.prod.yml`) | `false` | `Allow: /` | ausente |

Confirmar após o deploy (beta):

```bash
curl -sS https://app-beta.suitee.com.br/robots.txt        # Disallow: /
curl -sS https://app-beta.suitee.com.br/ | grep -i robots # <meta name="robots" ... noindex ...>
# produção deve ser o oposto:
curl -sS https://app.suitee.com.br/robots.txt             # Allow: /
```

---

## 6. Rollback

Não use `docker compose down/up` manualmente. Siga `docs/operations/runbooks/deploy-rollback.md`.
O estado de release fica em `/root/toca/.deploy/prod/state/` (`current-sha`, releases por SHA).

---

## 7. Troubleshooting (consolidado)

| Sintoma | Causa | Correção |
|---|---|---|
| `make deploy-prod` para com "migrations pendentes" | migrations novas sem approval | repita com `MIGRATION_APPROVAL_SHA=$(git rev-parse HEAD)` |
| `timeout aguardando advisory lock` | `pg_sleep` órfão segurando `pg_advisory_xact_lock(1937006964, 20260721)` | `SELECT pg_terminate_backend(<pid>)` no holder |
| `release pendente/promovendo existente` | `pending-sha`/`promoting-sha` órfão | `rm -f /root/toca/.deploy/prod/state/pending-sha promoting-sha` |
| `ledger de checksums nao cobre exatamente` | apply interrompido | insira checksums faltantes em `ops.deployment_migration_checksums` |
| `rsync: unknown checksum name` | `--checksum-choice` inválido | usar `xxh128` (não sha256) |
| `docker image tag ... @sha256:` recusado | ref por digest | só re-etiquetar refs sem digest |
| build Go diverge da mesma SHA | build não reproduzível | sempre commitar antes de re-deployar |
| `remaining connection slots reserved for SUPERUSER` (53300) | `max_connections` direto (60) esgotado | reduzir `DATABASE_MAX_POOL_SIZE`/`MIN` |
| `/auth/me` → 404 "account not found" / queries vazias | `toca_app` não é membro de `authenticated` | `GRANT authenticated TO toca_app;` |
| criar imobiliária → 500 "row-level security" | policy `account_isolation` não cobre contas de empresa | migration `20260929020000_fix_accounts_rls_for_companies.sql` |
| link de convite → "inválido/expirado" | fluxo público usando pool tenant | fluxo roteado pela pool de serviço (correção #21) |
| assets do frontend 403 | source publicada write-once com `0400` | `normalize_read_only` usa `a-w,a+rX` + chmod no Dockerfile/entrypoint |
| logo do e-mail não carrega | URL fixa do domínio de produção (404) | logo segue `FRONTEND_URL` (`{{{LOGO_URL}}}` no Resend) |
| `ERR_CERT_AUTHORITY_INVALID` | Traefik sem certificado (DNS/proxy/porta) | validar DNS, 80/443, proxy Cloudflare OFF, logs do Traefik |

---

## 8. Checklist final (do zero ao live)

- [ ] Projeto Supabase de produção criado (ref + senha anotadas).
- [ ] Roles `toca_app`/`toca_service` criadas (SQL editor).
- [ ] `GRANT authenticated TO toca_app` aplicado.
- [ ] Grants de DML em todos os schemas.
- [ ] Chaves anon/service_role coletadas.
- [ ] VPS Alpine criada + chave SSH autorizada.
- [ ] DNS `app`/`api`/`grafana` apontando (proxy Cloudflare OFF).
- [ ] Docker + IPv6 + firewall na VPS.
- [ ] `.env.prod` preenchido e enviado (`chmod 600`).
- [ ] `make deploy-prod` (+ approval se migrations pendentes).
- [ ] Smoke + fluxos funcionais (register/login/imobiliária/convite/e-mail).
