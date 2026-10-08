# Provisionamento de ambiente Hostinger (beta/produção)

Runbook operacional para subir um ambiente Suitee (beta ou produção) do zero numa
VPS Hostinger. Complementa `docs/deployment/hostinger.md` (arquitetura/pipeline) e
`docs/operations/runbooks/deploy-rollback.md` (rollback). Este documento consolida o
que foi validado no primeiro deploy real do beta e os ajustes que ele exigiu.

> **Guia consolidado de produção:** para o fluxo linear completo (Supabase → VPS →
> `.env.prod` → pipeline → verificação), consulte
> [`production-deploy.md`](./production-deploy.md). Este arquivo segue como referência
> detalhada de provisionamento e histórico de correções.

## Pré-requisitos na máquina do operador

- `git`, `ssh`, `rsync` (o `openrsync` do macOS serve para o envio do snapshot), `jq`.
- Chave SSH pessoal (`~/.ssh/id_ed25519`) — a mesma que o pipeline usa por padrão.
- A árvore git deve estar **limpa** (o pipeline recusa alterações não commitadas).

---

## 1. Criar a VPS (Hostinger hPanel)

1. Criar a VPS com **Alpine Linux 3.22.x** (plano KVM com ≥ 4 GB de RAM).
2. Na aba **SSH Keys** (ou no console VNC), autorizar a chave pública
   `~/.ssh/id_ed25519.pub`. Sem isso, o `ssh` só aceita senha de root.
3. Anotar o IP e o hostname (`srv<id>.hstgr.cloud`).

> ⚠️ Recriar uma VPS no mesmo IP **troca a host key SSH**. Se o `ssh` reclamar de
> `REMOTE HOST IDENTIFICATION HAS CHANGED`, limpe a entrada antiga:
> `ssh-keygen -R <ip> && ssh-keygen -R <hostname-antigo>`.

## 2. DNS (painel de DNS do domínio)

Criar registros **A** apontando para o IP da VPS, com **proxy Cloudflare desativado**
(nuvem cinza — caso contrário o Traefik não emite o certificado Let's Encrypt).

| Ambiente | Registros A |
|---|---|
| beta | `cloud-beta`, `app-beta`, `api-beta`, `grafana-beta` |
| produção | `app`, `api`, `grafana` |

## 3. Bootstrap da VPS (via SSH como root)

```bash
ssh root@<IP> 'sh -s' <<'EOF'
set -eu
apk update
apk add bash curl vim htop git make rsync docker docker-cli-compose postgresql-client openssl jq
rc-update add docker boot
service docker start
mkdir -p /root/toca-beta   # ou /root/toca em produção
EOF
```

### 3.1. Habilitar IPv6 no Docker (obrigatório)

O gate de migrations roda `psql`/`supabase db push` **dentro de containers**, e a
conexão **direta** do Supabase (`db.<ref>.supabase.co`) é **IPv6-only**. O bridge
padrão do Docker é IPv4-only; sem IPv6 os containers não alcançam o host direto.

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

## 4. Preparar o `.env.<ambiente>`

Copiar o arquivo e fixar permissões (o pipeline rejeita symlink, owner divergente ou
bits de grupo/outros):

```bash
scp .env.beta root@<IP>:/root/toca-beta/.env.beta
ssh root@<IP> 'chmod 600 /root/toca-beta/.env.beta && chown root:root /root/toca-beta/.env.beta'
```

### Regras obrigatórias do `.env` (validadas no beta)

1. **`DATABASE_URI` (app)** → **pooler SESSION** (`aws-<region>.pooler.supabase.com:5432`),
   usuário `<role>.<ref>`. É a conexão de runtime; não é inspecionada pelo gate.
2. **`DATABASE_URI_SERVICE` e `MIGRATION_DATABASE_URI`** → **conexão DIRETA**
   (`db.<ref>.supabase.co:5432`), usuário **sem** o sufixo `.ref`. O gate de migrations
   compara `session_user` com o nome da role; no pooler o usuário vira `postgres.<ref>`
   mas o `session_user` real é `postgres`, o que faz a checagem falhar. As duas URIs
   precisam apontar para o **mesmo host/porta/database**, só com roles distintas.
3. **`GRAFANA_BASIC_AUTH_USERS`** → hash **htpasswd** (não senha crua). Gerar com
   `openssl passwd -apr1 'SENHA'` (ou `htpasswd -nbB user SENHA`) e **escapar o `$`**
   como `$$` no `.env` (o compose interpola o env-file). Formato final:
   `admin:$$apr1$$<salt>$$<hash>`.
4. **`GRAFANA_ALLOWED_IPS`** → CIDR obrigatório (ex.: `200.100.50.10/32`). Vazio faz o
   compose falhar (`GRAFANA_ALLOWED_IPS_required`).
5. **`ACME_EMAIL`** → e-mail real, **sem** `<>`.
6. **`CLICKSIGN_WEBHOOK_SECRET`** → segredo **HMAC** do Clicksign, **não** a URL do
   webhook (o `toca-signature` faz `VerifyHMAC` com ele).
7. Porta `6543` (transaction pooling) é **proibida** em qualquer URI.
8. Não declarar `IMAGE_TAG` (injetado pelo pipeline).

## 5. Provisionar as roles do Supabase (obrigatório)

As roles `toca_app`/`toca_service` **não** estão nas migrations (carregam senha de
login). Crie as roles e o membership no SQL Editor **antes** do primeiro deploy:

```sql
-- 1. Role de aplicação (tenant-scoped, SEM BYPASSRLS — o backstop de RLS depende disso)
CREATE ROLE toca_app LOGIN PASSWORD '<senha-forte>';
-- 2. Role de serviço (cross-tenant/outbox/DLQ, COM BYPASSRLS)
CREATE ROLE toca_service LOGIN BYPASSRLS PASSWORD '<senha-forte>';
-- 3. Membership em authenticated: SEM isto as políticas RLS (`FOR ALL TO authenticated`)
--    não se aplicam a toca_app e ele vira deny-by-default em toda tabela com RLS.
GRANT authenticated TO toca_app;
```

> ⚠️ A `GRANT authenticated TO toca_app` também é reproduzida pela migration
> `20260929010000_grant_authenticated_to_toca_app.sql` (idempotente), então não é
> crítico repeti-la à mão — mas crie as roles aqui, pois a migration só faz o
> membership, não cria roles.

As migrations criam os schemas e tabelas. Depois do primeiro deploy, antes de
liberar tráfego de clientes, aplique grants de runtime e default privileges como
descrito em [`production-deploy.md` §1.4](./production-deploy.md). O SQL inclui o
ledger append-only de checksums e deve ser aplicado após o ledger existir; não
conceda acesso a `ops.deployment_migration_checksums` às roles de runtime.

## 6. Deploy

```bash
export HOSTINGER_BETA_HOST=<IP-ou-host>     # HOSTINGER_PROD_HOST em produção
make deploy-beta                            # make deploy-prod em produção
```

Se o preflight listar migrations pendentes, ele **para de propósito** e pede aprovação
operacional (não é erro). Revise o dry-run e repita:

```bash
MIGRATION_APPROVAL_SHA="$(git rev-parse HEAD)" make deploy-beta
```

`MIGRATION_APPROVAL_SHA` é por ambiente/execução: gere uma nova a cada deploy e nunca a
salve no `.env` nem no shell permanente.

---

## Correções aplicadas ao pipeline (histórico)

| # | Problema | Correção |
|---|---|---|
| 1 | `rsync --checksum-choice=sha256` não existe (sha256 é só para *daemon-auth*; file checksums suportam md4/md5/sha1/xxhash) | `sha256` → `xxh128` em `deploy-hostinger.sh` |
| 2 | `docker compose config --images <svc>` (v2.36.x) retorna o serviço **+** as imagens dos `depends_on` (multi-linha, ordem não determinística) | extrair via `config --format json` + `jq` em `deploy-environment.sh` e `release.sh` |
| 3 | Gate de migrations exige `session_user == role`; pooler quebra isso | `MIGRATION_DATABASE_URI`/`DATABASE_URI_SERVICE` em conexão direta |
| 4 | Containers sem IPv6 não alcançam o host direto (IPv6-only) | habilitar IPv6 no Docker (daemon.json + forwarding) |
| 5 | Grafana: hash de basic auth cru / `GRAFANA_ALLOWED_IPS` vazio | hash apr1 + CIDR |
| 6 | `docker image tag` recusa referência por digest (`@sha256:`) no freeze de infra | só re-etiquetar refs sem digest |
| 7 | Normalização do corpo da trigger (`btrim` só remove espaço, não `\n`) | `btrim(regexp_replace(...))` |
| 8 | `ALTER DEFAULT PRIVILEGES` vazava `toca_app`/`toca_service` no ledger | migration forward-only revogando |
| 9 | Re-build da mesma SHA diverge (build Go não reproduzível) | sempre commitar antes de re-deployar |
| 10 | psql não interpola `:'var'` em `-c` (só stdin/`-f`) | inline das variáveis via shell no `insert_remote_checksum` |
| 11 | `pg_sleep(2147483647)` não detecta desconexão → advisory lock órfão | `pg_sleep(60)` + `\watch 60` no holder |
| 12 | `OCR_CPU_LIMIT` > CPUs da VPS (1 CPU) → container `toca-ocr` não sobe | ajustar `OCR_CPU_LIMIT` ≤ `nproc` da VPS |
| 13 | `redis` sem healthcheck, mas referenciado com `condition: service_healthy` | adicionar `redis-cli ping` ao serviço redis |
| 14 | containers de app sem IPv6 (rede `toca-network`) não alcançam o host direto | `enable_ipv6: true` + subnet ULA na rede |
| 15 | `max_connections` do Supabase direto (60) esgotado por 15 containers × pool direto | reduzir `DATABASE_MAX_POOL_SIZE`/`MIN` (pool direto) |
| 16 | `toca-auth` crash-loop: `Failed to bootstrap auth schema: permission denied for database postgres` (register → 502) | `BootstrapAuthSchema` só roda o DDL quando o schema `toca_auth` não existe; em produção ele vem das migrations (owner `postgres`) |
| 17 | register/login → 500: `new row violates row-level security policy for table "accounts"` | fluxos pré-auth (register/login/OTP) usam a pool de serviço (BYPASSRLS) via `account.ServiceRepository`/`auth.ServiceRepository` |
| 18 | `/auth/me` e queries tenant-scoped → 404/deny: `toca_app` não era membro de `authenticated` | migration `GRANT authenticated TO toca_app` (políticas RLS são `FOR ALL TO authenticated`) |
| 19 | criar imobiliária (`POST /companies`) → 500 `new row violates row-level security policy for table "accounts"` | migration corrige `account_isolation` para tratar contas de EMPRESA (dono/membro), não só `id = auth.uid()` |
| 20 | assets estáticos do frontend 403 (`env.js`/`site.webmanifest`/`favicon`) | `umask 077` + `chmod a-w` do pipeline deixavam a source 0400; `normalize_read_only` agora usa `a-w,a+rX` + chmod defensivo no Dockerfile/entrypoint |
| 21 | link público de convite (`GET /auth/invitations/:token`) → 400 "inválido/expirado" | fluxo público de convite (link + aceite) roteado pela pool de serviço (`invitation.ServiceRepository`) |
| 22 | Serviço sobe antes do DNS `redis` existir: cliente Redis nasce nulo e TODO `/auth/otp/request` responde 500 com panic de ponteiro nulo (ninguém loga) | anchor `x-service-ready` no `docker-compose.prod.yml` (RabbitMQ **e** Redis saudáveis) + `NewOTPContactLimiter` normaliza store nulo (falha aberta) |
| 23 | Pooler do Supabase em modo sessão limita a **15 clientes**; 12 serviços × `DATABASE_MAX_POOL_SIZE=5` estouram com `EMAXCONNSESSION` e a API responde 500 em qualquer rota | `DATABASE_URI`/`SUPABASE_DB_URL` na conexão **direta** com `toca_app` (limite é o `max_connections` da instância) e `DATABASE_MAX_POOL_SIZE=2` (piso da readiness); sessões ociosas do pooler encerradas |
| 24 | `/deals/:id/contracts` com 500 para negócio fora do escopo do corretor | handler compara `errors.Is(err, ErrDealNotInScope)` em vez do texto do erro → 404 |
| 25 | Deploy morre em `release:deploy` com `stack nao ficou pronta em 300s` e volta a release anterior, mesmo com a aplicação inteira no ar | O gate de health exigia `healthy` de **todos** os serviços num prazo fixo de 300s, mas o `clamav` declara `start_period: 600s` (baixa o banco de assinaturas no boot). Num boot frio ele nunca fica `healthy` em 300s | O prazo agora é `max(DEPLOY_HEALTH_TIMEOUT_SECONDS, maior start_period declarado + DEPLOY_HEALTH_MARGIN_SECONDS)`; o banco do ClamAV passou a viver no volume `clamav_db` (sem ele, toda recriação baixava o `main.cvd` de novo). Se acontecer, a release anterior continua ativa e saudável — basta repetir o deploy |
| 26 | Assinatura sempre falha com **409** de texto genérico (e antes 503 "não foi possível confirmar") mesmo com produto criado e webhook conferido | O `.env.prod` **do servidor** ainda tinha a chave `abc_dev_…` (sandbox) enquanto os produtos foram criados na conta de produção (`abc_prod…`): `EnsureProduct` procurava o produto na conta de sandbox, criava um com `devMode=true` e devolvia conflito com `ABACATEPAY_DEV_MODE=false`. Editar o `.env.prod` **local** não muda nada — quem alimenta os contêineres é o do host | Troque a chave no `/root/toca/.env.prod` (prefixo `abc_prod`) e recrie só o financeiro (`docker compose up -d --no-deps toca-financial`). Confira com `docker exec toca-financial printenv PAYMENT_GATEWAY_API_KEY | cut -c1-8` e com um checkout real: `POST /api/v1/platform-subscription/checkout` deve devolver 200 com URL em `app.abacatepay.com` |

Correções 1–2 nos commits `3185c4fd`/`833ab88b`; as demais nos commits seguintes do `develop`.

## Troubleshooting

### Advisory lock de migrations preso

Se o deploy falhar com `timeout aguardando advisory lock compartilhado do Postgres`,
uma execução anterior deixou uma conexão `pg_sleep` segurando
`pg_advisory_xact_lock(1937006964, 20260721)`:

```sql
SELECT l.pid, a.query FROM pg_locks l
LEFT JOIN pg_stat_activity a ON a.pid = l.pid
WHERE l.locktype = 'advisory' AND l.classid = 1937006964 AND l.objid = 20260721;
-- encerre o holder (pg_sleep); a role postgres é membro de pg_signal_backend:
SELECT pg_terminate_backend(<pid>);
```

### Release pendente/promovendo órfã

Se o deploy falhar com `release pendente/promovendo existente; conclua ou reverta
antes de novo deploy`, uma tentativa anterior gravou `pending-sha`/`promoting-sha`
e não conseguiu reverter (comum no **primeiro** deploy, em que não há release
anterior para rollback). Limpe o estado órfão e recomece:

```bash
ssh root@<IP> 'rm -f /root/toca-beta/.deploy/beta/state/pending-sha \
                    /root/toca-beta/.deploy/beta/state/promoting-sha'
```

### Ledger de checksums incompleto (apply interrompido)

Se `schema_migrations` tem mais versões que `ops.deployment_migration_checksums`
(migrations aplicadas mas checksums não gravados), o preflight falha com
`ledger de checksums nao cobre exatamente as migrations aplicadas`. Reconcilie
inserindo os checksums faltantes (role `postgres`, owner do ledger):

```sql
INSERT INTO ops.deployment_migration_checksums (version, sha256, migration_name, provenance, release_tag)
VALUES ('<version>', '<sha256-do-arquivo>', '<nome.sql>', 'gate', '<sha-da-release>');
```

### `toca-auth` crash-loop com `permission denied for database postgres`

O `toca-auth` executa `repository.BootstrapAuthSchema` no boot (DDL idempotente
`CREATE SCHEMA toca_auth` + `CREATE TABLE`). No Supabase o schema e as tabelas já
são criados pelas **migrations** (owner `postgres`), e o runtime conecta com a
role tenant `toca_app` — que **não tem `CREATE` no banco `postgres`**. O Postgres
checa a permissão `CREATE` **antes** do `IF NOT EXISTS`, então o bootstrap falha
mesmo com o schema existente e o container reinicia em loop (register devolve 502).

A correção faz o bootstrap pular o DDL quando `toca_auth` já existe (produção) e só
rodar quando ele está ausente (dev local). Diagnóstico:

```bash
ssh root@<IP> 'docker logs toca-auth --tail 60 2>&1 | grep -iE "bootstrap|permission denied"'
```

Confirmação no banco (role `postgres`, conexão direta):

```sql
SELECT rolname,
       has_database_privilege(rolname, 'postgres', 'CREATE') AS db_create
FROM pg_roles WHERE rolname IN ('postgres','toca_app','toca_service');
-- toca_app/toca_service => db_create = f (esperado)
SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'toca_auth'); -- deve ser t
```

### `/auth/me` e endpoints autenticados devolvem "account not found"/vazio (RLS deny-by-default)

Se o register/login funcionam mas **toda** leitura tenant-scoped devolve 404/vazio,
`toca_app` provavelmente não é membro de `authenticated`. As políticas RLS são
`FOR ALL TO authenticated`; uma role que não é membro de `authenticated` não recebe
política nenhuma e fica deny-by-default em toda tabela com RLS.

```sql
-- deve devolver UMA linha (member=toca_app):
SELECT roleid::regrole, member::regrole FROM pg_auth_members
WHERE roleid = 'authenticated'::regrole AND member = 'toca_app'::regrole;
-- correção (idempotente; role postgres tem admin option sobre authenticated):
GRANT authenticated TO toca_app;
```

## Pendências conhecidas

- **`CLICKSIGN_WEBHOOK_SECRET` do beta** ainda contém a URL no lugar do segredo HMAC
  (não bloqueia o deploy, mas os webhooks do Clicksign falham na verificação de
  assinatura até ser trocado pelo token real).
- `scripts/stack.sh` (caminho de `make build-beta`/build local) ainda usa
  `config --images`; não afeta `make deploy-beta` (que usa `deploy-environment.sh`), mas
  convém aplicar a mesma correção ao build local antes de usá-lo.
