# Deploy - Hostinger VPS (Docker + Traefik)

Este documento descreve a arquitetura e o pipeline direto para publicar a plataforma **Suitee** em VPSs da Hostinger usando Docker Compose, Traefik e SSH. O caminho operacional atual não depende de GitHub Actions: o código é sincronizado por `rsync`, as imagens são construídas na VPS e a release só é promovida depois do smoke público.

> **Estado em 18/07/2026:** produção usa Alpine Linux 3.22.1, `/root/toca`, `.env.prod`, projeto Compose `toca` e estado em `.deploy/prod/state`. O workflow de GitHub Actions continua versionado, mas as execuções estão indisponíveis por `startup_failure` antes de iniciar jobs; a causa ainda não foi confirmada e ele não é a fonte do estado da release atual.

## Ambientes beta e produção

Beta e produção possuem builds, configuração, projeto Docker e estado de rollback independentes. A configuração recomendada usa duas VPSs (ou duas VMs) para impedir compartilhamento acidental de Redis, RabbitMQ, certificados, volumes e credenciais:

| Ambiente | Compose | arquivo secreto na VPS | diretório efetivo | comandos |
|---|---|---|---|---|
| Beta | `docker-compose.prod.yml` + `docker-compose.beta.yml` + overlay de build | `.env.beta` | `/root/toca-beta` | `make build-beta`, `make deploy-beta` |
| Produção | `docker-compose.prod.yml` + overlay de build | `.env.prod` | `/root/toca` | `make build-prod`, `make deploy-prod` |

O script usa `/root/toca-prod` como default de produção, mas o ambiente existente define `HOSTINGER_PROD_DIR=/root/toca`; mantenha esse override para não criar uma segunda stack. O arquivo `docker-compose.hostinger-build.yml` adiciona os contextos de build sem alterar o Compose de runtime. O frontend recebe `PUBLIC_API_URL` no build, eliminando o risco de um bundle beta apontar para a API de produção. Exemplos versionados: `.env.beta.example` e `.env.prod.example`; os arquivos reais nunca devem entrar no repositório.

### Pipeline direto, sem GitHub Actions

Na máquina do operador, configure acesso SSH e execute:

```bash
export HOSTINGER_BETA_HOST=beta-vps.example.net
export HOSTINGER_PROD_HOST=prod-vps.example.net
export HOSTINGER_PROD_DIR=/root/toca
# opcionais: HOSTINGER_BETA_USER, HOSTINGER_PROD_USER,
# HOSTINGER_BETA_DIR

make deploy-beta
make deploy-prod
```

O pipeline `scripts/deployment/deploy-hostinger.sh`:

1. recusa worktree rastreada suja por padrão;
2. sincroniza o repositório por `rsync`, preservando `.env.*` e `.deploy` remotos;
3. constrói as 15 imagens sequencialmente para respeitar a memória da VPS;
4. aplica uma tag imutável baseada na SHA;
5. aguarda readiness/healthchecks e rejeita logs com `panic`/`fatal`;
6. executa smoke no domínio do ambiente;
7. promove a release ou tenta rollback para a última release saudável.

O pipeline direto valida o Compose, mas não executa migrations. Antes de publicar código que dependa de schema novo, aplique as migrations com o fluxo Supabase (`db push --dry-run` e, depois da revisão, `db push`) e registre a evidência separadamente.

Para testar alterações locais deliberadamente, `ALLOW_DIRTY_DEPLOY=true` libera o envio, mas a tag continuará sendo a SHA informada; prefira commits para preservar rastreabilidade. O host precisa de `bash`, `git`, `rsync`, Docker e Docker Compose. O arquivo `.env.<ambiente>` precisa usar sintaxe `KEY=VALUE` compatível com shell.

---

## Visão Geral

A plataforma foi migrada de uma arquitetura distribuída na AWS para uma infraestrutura consolidada em um VPS Hostinger. A máquina ativa foi verificada com Alpine Linux 3.22.1; confirme plano e capacidade no painel da Hostinger antes de executar procedimentos de bootstrap, pois esses atributos podem mudar sem alteração no repositório.

O ambiente ativo mantém frontend, API gateway, microsserviços, Redis e RabbitMQ no mesmo host e usa **Supabase Auth + Supabase Postgres + Supabase Storage** como infraestrutura gerenciada externa ao VPS.

---

## 1. Arquitetura da Infraestrutura

### Componentes Principais
- **Proxy Reverso (Traefik):** recebe HTTP/HTTPS, roteia para os containers com base no subdomínio (`app.` ou `api.`) e gerencia emissão/renovação automática de certificados SSL via Let's Encrypt.
- **Frontend (React/Vite):** container Nginx, servido no subdomínio `app.*`.
- **API Gateway (Go):** recebe requisições de `api.*` e roteia internamente para microsserviços.
- **Microsserviços:** 12 serviços Go (`toca-auth` até `toca-signature`) e o serviço Python `toca-ocr`, comunicando-se apenas pela rede interna Docker, sem exposição pública direta.
- **Bancos e Storage (externos):** Supabase Auth, Supabase Postgres e Supabase Storage.
- **Cache e Filas (no VPS):** Redis e RabbitMQ em containers na rede interna.

### Vantagens vs. Arquitetura AWS anterior
- **Sem overhead de VPC:** todos os serviços em um único host via Docker bridge interna. Elimina latência de NAT Gateway e ALB.
- **Latência entre serviços < 0.1ms** (mesma máquina, Docker network).
- **Custo reduzido** (incluído no plano KVM 4).

---

## 2. Bootstrap de uma nova VPS Alpine (referência)

Para preparar um VPS Alpine para receber o deploy, execute via SSH como `root`:

### 2.1. Instalar Docker e Dependências
```bash
# Atualiza repositórios e instala pacotes básicos
apk update
apk add bash curl vim htop git docker docker-cli-compose

# Configura o Docker para iniciar com o sistema
rc-update add docker boot
service docker start

# Cria o diretório do projeto
mkdir -p ~/toca
```

> Nota: o script `scripts/setup-vps-alpine.sh` automatiza a instalação do Docker no Alpine.

### 2.2. Configurar o Firewall (Iptables)
Alpine tem firewall rigoroso por padrão. Libere as portas HTTP/HTTPS (e mantenha SSH):
```bash
iptables -A INPUT -p tcp --dport 80 -j ACCEPT
iptables -A INPUT -p tcp --dport 443 -j ACCEPT
iptables -A INPUT -p tcp --dport 22 -j ACCEPT
/etc/init.d/iptables save
rc-update add iptables default
service iptables restart
```

---

## 3. Configuração de DNS (Hostinger Panel)

No painel de DNS do domínio, crie dois registros `A`:

1. **Frontend:**
   - Tipo: `A`
   - Nome: `app`
   - Aponta para: `IP_DO_VPS` (ex.: `203.0.113.1`)
   - Proxy (Cloudflare): Desativado (DNS only / nuvem cinza)

2. **API:**
   - Tipo: `A`
   - Nome: `api`
   - Aponta para: `IP_DO_VPS`
   - Proxy (Cloudflare): Desativado

> O proxy do Cloudflare deve estar desativado nestes subdomínios para não conflitar com a geração de SSL do Traefik.

---

## 4. Workflow versionado do GitHub Actions (indisponível)

O workflow `.github/workflows/deploy-hostinger.yml` permanece versionado, mas em 18/07/2026 as execuções encerram com `startup_failure` antes de iniciar jobs. O pipeline direto descrito acima é independente dele e não exige push de imagens ao GHCR.

Não reative o workflow sem antes alinhá-lo ao contrato operacional atual. Na forma versionada, ele espera `~/toca/.env` e usa o estado default `.deploy/`, enquanto o deploy direto usa `/root/toca/.env.prod` e `.deploy/prod/state`. Executar os dois contratos em paralelo criaria dois ledgers de release e tornaria o rollback ambíguo.

### Fluxo de Deploy
1. **Build:** GitHub Actions compila o código e constrói imagens Docker (frontend + microsserviços).
2. **Push imutável:** cada imagem é enviada ao **GitHub Container Registry (GHCR)** com `latest` e com a SHA completa do commit.
3. **Preflight:** o Actions conecta via SSH, transfere Compose, migrations, configurações operacionais e scripts; valida `~/toca/.env`, Postgres e migrations.
4. **Deploy por SHA:** a stack inteira é aplicada com `IMAGE_TAG=${{ github.sha }}`. O VPS aguarda todos os containers em execução e os healthchecks declarados.
5. **Smoke externo:** o runner consulta `api.suitee.com.br/health`, o core via gateway e `app.suitee.com.br`, exercitando DNS, TLS e Traefik.
6. **Promoção ou rollback:** a SHA vira a última release conhecida como saudável somente depois do smoke. Falhas restauram automaticamente a SHA verificada anterior e executam novo smoke.

O job aponta para o GitHub Environment **`production`**, pois os hosts e domínios acima são reais de produção. Execuções de deploy são serializadas (`deploy-production`) para impedir duas trocas de stack simultâneas. Configure nesse Environment reviewers obrigatórios e as regras de proteção adotadas pela equipe.

O Compose aceita `IMAGE_TAG` para todos os serviços próprios. O fallback `latest` existe apenas para compatibilidade operacional; uma release gerenciada usa sempre uma tag imutável. No fluxo direto, cada Compose é preservado em `/root/toca/.deploy/prod/state/releases/<sha>/`. Estado, procedimentos manuais e recuperação estão no [runbook de deploy/rollback](../operations/runbooks/deploy-rollback.md).

### Secrets necessários (GitHub Environment)
Cadastre os seguintes secrets em `Settings > Environments > production`:

**Autenticação SSH:**
- `VPS_HOST` — IP do servidor VPS
- `VPS_USERNAME` — `root`
- `VPS_SSH_PRIVATE_KEY` — chave SSH privada gerada para o deploy (a chave pública deve estar em `~/.ssh/authorized_keys` no VPS)

**Autenticação Docker (GHCR):**
- `GHCR_PAT` — Personal Access Token do GitHub (Classic) com escopo `read:packages`. Necessário para o VPS baixar imagens privadas.

Esses quatro secrets só são necessários ao workflow do Actions. As variáveis de aplicação ficam exclusivamente na VPS e, no fluxo direto atual, vivem em `/root/toca/.env.prod` (não no GitHub). Referência: [gestão de segredos](./secrets-management.md).

---

## 5. Variáveis de Ambiente (Comunicação Interna)

No VPS, todos os serviços se comunicam via rede Docker interna — não há URLs públicas entre serviços:

```env
DATABASE_URI=postgres://<tenant-role>:<tenant-password>@<session-or-direct-host>:5432/postgres?sslmode=require
SUPABASE_DB_URL=${DATABASE_URI}
DATABASE_URI_SERVICE=postgres://<bypass-role>:<service-password>@<session-or-direct-host>:5432/postgres?sslmode=require
RABBITMQ_URI=amqp://guest:guest@rabbitmq:5672/
REDIS_URI=redis://redis:6379/
FRONTEND_URL=https://app.suitee.com.br
PUBLIC_API_URL=https://api.suitee.com.br
```

`DATABASE_URI`/`SUPABASE_DB_URL` devem usar uma role tenant-scoped, sem `BYPASSRLS`, apta a assumir o papel `authenticated`. `DATABASE_URI_SERVICE` é exclusiva para rotinas internas e deve usar uma role distinta com bypass autorizado. Em modo release, o processo recusa `DATABASE_URI_SERVICE` igual a `DATABASE_URI`.

### Nota importante sobre Supabase Pooler (PgBouncer)
Evite a porta `6543` para `DATABASE_URI`, `SUPABASE_DB_URL` e `DATABASE_URI_SERVICE`. O PgBouncer em modo transaction pooling quebra configurações de sessão como `set_config('request.jwt.claims', ...)`, o que pode causar falhas de persistência em tabelas com RLS (ex.: `ai.conversations`, `ai.messages`).

Se o seu VPS não tem conectividade IPv6, a URL `db.<project-ref>.supabase.co:5432` pode falhar com `dial tcp [IPv6] ...: network is unreachable`. Nesse caso, use o Pooler em modo SESSION (porta 5432) do Supabase:

```env
DATABASE_URI=postgres://<tenant-role>:<tenant-password>@aws-<region>.pooler.supabase.com:5432/postgres?sslmode=require
SUPABASE_DB_URL=${DATABASE_URI}
DATABASE_URI_SERVICE=postgres://<bypass-role>:<service-password>@aws-<region>.pooler.supabase.com:5432/postgres?sslmode=require
```

---

## 6. Otimizações de Performance

### Arquitetura Flat Network / Edge-Optimized
Diferente da AWS anterior (VPC com subnets públicas/privadas, NAT Gateway, ALB), o setup Hostinger usa rede "flat":

| Métrica | AWS (VPC) anterior | Hostinger atual | Melhoria |
|---|---|---|---|
| Frontend | CloudFront/S3 | Nginx no VPS | Medir no SLI antes de comparar |
| API | ALB/VPC/ECS | Traefik direto | Medir no SLI antes de comparar |
| Inter-serviço | Rede entre workloads | Docker bridge no mesmo host | Menos saltos de rede |
| Custo | Vários serviços gerenciados | VPS consolidada | Conferir no billing vigente |

### Opção alternativa: Frontend em Edge CDN
Para maximizar performance do frontend, é possível deployar o frontend React/Vite diretamente em um serviço de CDN estático (ex.: Hostinger Static Website, Cloudflare Pages, Netlify) em vez de rodá-lo como container no VPS. Isso:
- Distribui assets globalmente (CDN)
- Elimina overhead de container Nginx
- Melhora TTFB para usuários distantes do VPS

Essa otimização é opcional e não está implementada no deploy atual — o frontend roda como container no próprio VPS via Traefik.

### Persistência de Dados e Backups
Os volumes Docker precisam estar mapeados para diretórios persistentes no host:
- `redis_data` — snapshots Redis
- `rabbitmq_data` — filas e exchanges
- `letsencrypt_data` — certificados SSL do Traefik

---

## 7. Troubleshooting

### Erro: `denied: denied` ou `manifest unknown` no workflow do Actions
- **Causa:** o VPS não conseguiu autenticar no GHCR para baixar imagens privadas.
- **Solução:** quando o Actions voltar a ser habilitado, verifique se o secret `GHCR_PAT` está válido e tem escopo `read:packages`. Esse erro não pertence ao pipeline direto, que usa imagens construídas localmente.

### Chrome exibe `ERR_CERT_AUTHORITY_INVALID` (TRAEFIK DEFAULT CERT)
- **Causa:** Traefik não conseguiu gerar certificado Let's Encrypt e usou certificado fake. Geralmente ocorre se:
  - DNS ainda não propagou
  - Portas 80/443 estão bloqueadas no firewall
  - O container alvo está `unhealthy`
- **Solução:** valide DNS, portas 80/443, logs do Traefik e healthcheck do container. Não remova o volume `letsencrypt_data` durante a triagem; isso apaga o estado ACME e exige um procedimento de recuperação aprovado.

### Healthcheck falhando em Alpine Linux
- **Atenção:** em imagens Alpine (Nginx), `wget http://localhost/` pode falhar porque resolve em IPv6 (`::1`), enquanto Nginx escuta em IPv4.
- **Solução:** usar IP explícito: `http://127.0.0.1/`. Já está corrigido no `docker-compose.prod.yml` atual.

---

## 8. Comandos Úteis no VPS

```bash
# Acessar o projeto
cd /root/toca

# Carregar o contrato do ambiente e selecionar a release promovida
set -a
. ./.env.prod
set +a
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-toca}"
export COMPOSE_FILE=.deploy/prod/docker-compose.prod.yml
export DEPLOY_STATE_DIR=.deploy/prod/state
export IMAGE_TAG="$(tr -d '\r\n' < "$DEPLOY_STATE_DIR/current-sha")"

# Status dos containers
docker compose --project-directory "$PWD" -f "$COMPOSE_FILE" ps

# Logs em tempo real (ex.: gateway)
docker compose --project-directory "$PWD" -f "$COMPOSE_FILE" logs -f gateway

# Logs do Traefik (útil para SSL)
docker logs -f traefik

# Estado da release direta
bash scripts/deployment/release.sh status
```

O último comando usa `DEPLOY_STATE_DIR` exportado acima. Para rollback, siga o [runbook](../operations/runbooks/deploy-rollback.md) em vez de executar `down`/`up` manualmente.
