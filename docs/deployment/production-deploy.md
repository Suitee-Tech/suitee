# Deploy de Produção — Suitee (guia consolidado)

Runbook para provisionar o ambiente produtivo do zero e colocá-lo em operação: projeto Supabase novo → VPS Hostinger nova → segredos e provedores de produção → pipeline de release → validação funcional e de recuperação.

Este é o guia linear. Consulte também [arquitetura e pipeline Hostinger](./hostinger.md), [provisionamento detalhado](./hostinger-provisioning.md), [gestão de segredos](./secrets-management.md) e [rollback](../operations/runbooks/deploy-rollback.md).

> O deploy remoto atual é iniciado pelo operador com `make deploy ENV=prod`; GitHub Actions não publica na VPS. Não reutilize o banco, as chaves, os webhooks ou a VPS do beta. As migrations criam um schema vazio; elas não copiam usuários, tenants, arquivos ou dados de beta.

## 0. Preparação e domínios

- Tenha `git`, `ssh`, `rsync`, `jq` e uma chave SSH autorizada na VPS.
- Use uma branch/commit revisados, com a árvore git limpa. O pipeline rejeita alterações rastreadas ou não rastreadas.
- Tenha acesso ao DNS, Hostinger hPanel, Supabase, Clicksign, AbacatePay e Resend.
- Escolha um cofre compartilhado como fonte canônica dos segredos. `.env.prod` é dado sensível: nunca o versione, cole em chat ou envie para GitHub Actions.

Produção usa estes hosts independentes do beta:

| Uso | Host público |
|---|---|
| Frontend | `https://app.suitee.com.br` |
| API e webhooks | `https://api.suitee.com.br` |
| Grafana | `https://grafana.suitee.com.br` |

Há uma divergência que merece conferência antes de copiar qualquer configuração: `.env.beta.example` usa `beta.suitee.com.br`, enquanto o endereço de beta informado para esta implantação é `app-beta.suitee.com.br`. Confira o DNS e o `.env.beta` real; não use nenhum domínio beta no `.env.prod`.

## 1. Supabase — projeto produtivo novo

### 1.1 Criar e proteger o projeto

1. No Dashboard, crie um projeto novo, com `project-ref`, senha `postgres` e região próprios. Escolha capacidade e retenção de backup de acordo com o tráfego e o RPO exigido; não baseie produção em dados ou credenciais de beta. Use a [checklist de produção do Supabase](https://supabase.com/docs/guides/deployment/going-into-prod) para revisar as opções atuais do plano.
2. Registre a referência do projeto e guarde a senha `postgres` no cofre. Ela será usada apenas pela conexão de migrations, nunca por serviços de aplicação.
3. Ative MFA para as contas administrativas e reduza os membros com acesso de Owner.
4. Se usar Network Restrictions, permita a saída real da VPS e valide a conexão IPv6 direta antes de aplicar a restrição. O gate de migrations precisa alcançar `db.<project-ref>.supabase.co:5432` a partir de um container Docker.

### 1.2 Criar as roles de runtime

As roles `toca_app` e `toca_service` carregam senhas próprias e não são criadas pelas migrations. Execute uma vez no SQL Editor antes do primeiro deploy:

```sql
-- Role tenant-scoped; sem BYPASSRLS.
CREATE ROLE toca_app LOGIN PASSWORD '<senha-forte-exclusiva>';

-- Role de serviço para rotinas internas; BYPASSRLS é intencional.
CREATE ROLE toca_service LOGIN BYPASSRLS PASSWORD '<outra-senha-forte>';

-- Necessário para as policies RLS que se aplicam a authenticated.
GRANT authenticated TO toca_app;
```

Use `toca_app` no `DATABASE_URI`; use `toca_service` em `DATABASE_URI_SERVICE`. Não torne `toca_app` membro de `toca_service`, `postgres` ou outra role privilegiada. A migration `20260929010000_grant_authenticated_to_toca_app.sql` também faz o `GRANT` de membership de forma idempotente.

### 1.3 Configurar Auth e chaves

No Dashboard do Supabase (referência: [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)):

- **Authentication → URL Configuration**: `Site URL` = `https://app.suitee.com.br`; allowlist de redirect com o caminho de recuperação `https://app.suitee.com.br/reset-password`. Acrescente apenas outros caminhos que o fluxo realmente use.
- **Authentication → Providers → Email**: mantenha confirmação de e-mail ligada e desligue o signup público direto no Supabase. A Suitee registra usuários pela API administrativa do `toca-auth`; teste o registro e convite pela aplicação depois.
- Ative proteção contra senhas vazadas e defina limites de OTP adequados. Teste recuperação de senha pela interface Suitee, não pelo endpoint público de signup do Supabase.
- Revise os templates e URLs de e-mail do projeto. As mensagens transacionais da aplicação usam `toca-comm`/Resend; configure SMTP do Supabase apenas se algum fluxo do próprio Auth enviar e-mail diretamente.

Em **Settings → API**, guarde no cofre as chaves deste projeto:

- `SUPABASE_URL` e `SUPABASE_PUBLIC_URL` = `https://<project-ref>.supabase.co`.
- `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` para uso no backend.
- `SUPABASE_SERVICE_ROLE_KEY` nunca deve ir para o navegador. A arquitetura atual também não injeta a anon key no bundle: `env.js` do frontend só deve conter os valores públicos permitidos pelo entrypoint.

### 1.4 Primeira migration e grants de runtime

As migrations criam os schemas e tabelas. Portanto, crie primeiro as roles (§1.2), faça o primeiro deploy (§5) para aplicar o schema e, **antes de liberar cadastro ou tráfego de clientes**, execute o SQL abaixo no SQL Editor como `postgres` (ou a mesma role proprietária configurada em `MIGRATION_DATABASE_URI`). O smoke HTTP do deploy verifica saúde de rede; ele não comprova que os grants de banco estão prontos.

#### Ledger inicial do Supabase CLI

Em um projeto Supabase recém-criado, o primeiro `supabase db push` normalmente cria `supabase_migrations.schema_migrations`. O gate deste repositório valida esse ledger antes de chamar o CLI; por isso, inicialize apenas a tabela vazia de controle antes do primeiro preflight. No SQL Editor do projeto produtivo, conectado como `postgres`, execute:

```sql
CREATE SCHEMA IF NOT EXISTS supabase_migrations;

CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
    version text NOT NULL PRIMARY KEY,
    statements text[],
    name text
);

SELECT to_regclass('supabase_migrations.schema_migrations') AS ledger,
       count(*) AS applied_versions
FROM supabase_migrations.schema_migrations;
```

Antes do primeiro deploy, `applied_versions` deve ser `0`. Não insira versões manualmente nem marque migrations como aplicadas: a aplicação do schema e o preenchimento do histórico continuam exclusivamente pelo pipeline, após a aprovação SHA exigida pelo gate. Se a tabela já existir, não a recrie nem use `migration repair` para contornar o gate.

```sql
DO $$
DECLARE
    schema_name text;
BEGIN
    FOREACH schema_name IN ARRAY ARRAY[
        'ai', 'audit', 'calendar', 'comm', 'core', 'crm', 'deal', 'events',
        'exports', 'financial', 'ops', 'portal', 'signature', 'toca_auth'
    ] LOOP
        IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = schema_name) THEN
            EXECUTE format('GRANT USAGE ON SCHEMA %I TO toca_app, toca_service', schema_name);
            EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO toca_app, toca_service', schema_name);
            EXECUTE format('GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA %I TO toca_app, toca_service', schema_name);

            -- As migrations futuras são executadas pela role postgres.
            -- Não configure default privileges para ops: novas tabelas desse
            -- schema devem receber grants explícitos na migration que as cria.
            IF schema_name <> 'ops' THEN
                EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO toca_app, toca_service', 'postgres', schema_name);
                EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO toca_app, toca_service', 'postgres', schema_name);
            END IF;
        END IF;
    END LOOP;
END $$;

-- O ledger de checksums é append-only e exclusivo da role de migrations.
REVOKE ALL PRIVILEGES ON TABLE ops.deployment_migration_checksums FROM toca_app, toca_service;
-- Tabelas append-only ou geridas apenas pelo pool de serviço não devem manter DML direto de toca_app.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE financial.journal_entries, financial.platform_subscriptions, financial.platform_subscription_payments FROM toca_app;
REVOKE ALL PRIVILEGES ON TABLE financial.platform_subscription_events FROM toca_app;
```

Se `MIGRATION_DATABASE_URI` usar uma role DDL diferente de `postgres`, substitua `postgres` no `ALTER DEFAULT PRIVILEGES` pela role real. Não dê acesso ao ledger `ops.deployment_migration_checksums` para nenhuma role de runtime. Para novas tabelas em `ops`, declare os grants específicos na migration que as cria.

### 1.5 Storage, API e verificação de segurança

- Buckets, policies de storage e RLS são criados pelas migrations. Não crie buckets paralelos manualmente. Depois do deploy, confirme os buckets em Storage e faça um upload/download de arquivo público e de arquivo privado por tenant.
- A aplicação usa conexão direta ao Postgres e Auth do Supabase; não depende do PostgREST ou GraphQL. Siga [data-api-policy.md](../supabase/data-api-policy.md) para desligar Data API/GraphQL, se essa política continuar válida no projeto novo. Não desative endpoints de Auth.
- Rode Security Advisor e Performance Advisor depois da primeira migration. Corrija findings de RLS, SSL e exposição antes de abrir o ambiente.
- As migrations produtivas são forward-only e passam pelo gate de release. Não rode `supabase db push`, loops de `psql -f` nem replay manual em produção.

---

## 2. Hostinger — VPS

### 2.1 Criar a VPS

- hPanel → **VPS** com **Alpine Linux 3.22.x** (plano KVM, ≥ 4 GB RAM). Dimensione CPU e disco também; OCR, imagens e logs consomem recursos locais.
- Na aba **SSH Keys**, autorize `~/.ssh/id_ed25519.pub`.
- Anote IP e hostname.

### 2.2 DNS (painel do domínio)

Crie registros **A** para o IP da VPS com **proxy Cloudflare desativado** (nuvem cinza, conforme o resolver ACME do Compose):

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

O preflight do deploy valida a conectividade e as identidades do banco sem colocar a senha na linha de comando. Não use `psql postgresql://...` com senha literal em argumentos ou histórico do shell.

### 2.5 Firewall

Configure as regras no firewall do hPanel ou no firewall persistente da VPS, cobrindo IPv4 e IPv6. Permita entrada TCP 80/443 publicamente para Traefik e TCP 22 somente a partir dos CIDRs administrativos. Não publique Postgres 5432, Redis 6379, RabbitMQ 5672/15672, Prometheus, Loki ou Jaeger. Grafana só fica acessível pelo host HTTPS com autenticação e allowlist de IP. Antes de ativar uma política de bloqueio, mantenha o console VNC disponível e valide uma segunda sessão SSH para evitar perder acesso. A saída da VPS precisa continuar alcançando DNS/NTP, GitHub Container Registry e Supabase em TCP 5432, inclusive IPv6 para o banco direto.

---

## 3. `.env.prod` — configuração e segredos

Use [`.env.prod.example`](../../.env.prod.example) como esqueleto, mas confirme todas as variáveis exigidas pelo Compose da release atual com `make doctor` e `make config`. Não copie `.env.beta`, `.env.example` ou valores do host de beta: eles podem conter credenciais de sandbox, hosts errados ou defaults locais.

### 3.1 Banco e Supabase

| Variável | Uso | Destino/role em produção |
|---|---|---|
| `DATABASE_URI` | Pool principal da aplicação | Pooler **Session**, porta 5432, role `toca_app.<project-ref>` |
| `SUPABASE_DB_URL` | Alias de acesso Supabase usado por serviços | Mesmo valor de `DATABASE_URI` |
| `DATABASE_URI_SERVICE` | Operações internas que exigem bypass de RLS | Conexão direta `db.<ref>.supabase.co:5432`, role `toca_service` |
| `MIGRATION_DATABASE_URI` | Gate de migrations e ledger de checksums | Conexão direta no mesmo host/porta/database, role DDL `postgres` |
| `SUPABASE_URL` / `SUPABASE_PUBLIC_URL` | Auth no backend e URLs públicas de mídia | URL HTTPS do projeto novo |
| `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Integração de Auth no backend | Chaves do projeto produtivo; nunca no frontend |

As URIs diretas de `DATABASE_URI_SERVICE` e `MIGRATION_DATABASE_URI` precisam apontar para o mesmo host, porta e database, mas usar nomes de role diferentes. O gate vincula o alvo do banco por ambiente e falha se host, porta, database ou role mudar. A role de migrations deve ser dona do ledger e ter DDL; no template novo, use `postgres`. Porta `6543` (transaction pooling) é proibida. A conexão de runtime `DATABASE_URI` usa Session na porta 5432, com role `toca_app.<project-ref>`.

### 3.2 Segredos, URLs e limites de recursos

- Gere valores novos para `INTERNAL_API_KEY`, `INTERNAL_CALLER_KEY_*`, `INTERNAL_SERVICE_KEYS`, `RABBITMQ_DEFAULT_PASS`, `CALENDAR_LINK_SECRET`, `GRAFANA_ADMIN_PASSWORD`, senhas das roles do banco e segredos dos provedores. Para chaves internas e senhas interpoladas em URI, use segredo aleatório de 32 bytes em hexadecimal (64 caracteres) para evitar delimitadores de URI; codifique com percent-encoding a senha `postgres` do projeto ao inseri-la em `DATABASE_URI`/`MIGRATION_DATABASE_URI`. Gere e guarde os valores diretamente no cofre/terminal seguro, sem colá-los em chat, ticket ou histórico de comando. Cada `INTERNAL_CALLER_KEY_*` deve ser exclusivo e corresponder à entrada de mesmo nome em `INTERNAL_SERVICE_KEYS`; siga [credencial interna por serviço](../operations/credencial-interna-por-servico.md) e valide com `scripts/check-internal-keys.sh .env.prod` (não imprime os valores).
- `CLICKSIGN_CREDENTIALS_ENC_KEY`, se credenciais Clicksign por tenant forem usadas, precisa ter 64 caracteres hexadecimais (32 bytes). Guarde-a como segredo permanente: perder ou trocar essa chave sem recriptografar as credenciais salvas torna os tokens armazenados ilegíveis.
- `GRAFANA_BASIC_AUTH_USERS` é hash htpasswd, não senha crua. Gere o hash com `openssl passwd -apr1` e escape `$` como `$$` no arquivo Compose. `GRAFANA_ALLOWED_IPS` é obrigatório e deve ser o CIDR dos operadores.
- Defina `ACME_EMAIL` sem `< >`, `APP_TIMEZONE=America/Sao_Paulo`, as URLs públicas/CORS só com `https://app.suitee.com.br` e `https://api.suitee.com.br`, `SITE_NOINDEX=false` e `CLICKSIGN_ENVIRONMENT=production`.
- Mantenha `ABACATEPAY_DEV_MODE=false` em produção. Deixe `PLATFORM_SUBSCRIPTIONS_ENABLED`, `PLATFORM_ACCESS_CONTROL_ENABLED` e `COMM_EMAIL_ENABLED` desligados até concluir as configurações e os testes dos provedores (§4); habilite-os deliberadamente no go-live.
- `OCR_CPU_LIMIT` não pode exceder `nproc`; dimensione `OCR_MEMORY_LIMIT` para que sobre memória para banco de conexões, APIs e sistema operacional. Ajuste `DATABASE_MAX_POOL_SIZE`/`DATABASE_MIN_POOL_SIZE` ao limite agregado de conexões do plano Supabase.
- Não declare `IMAGE_TAG`; o pipeline injeta a SHA da release.

### 3.3 Validar e instalar o arquivo

Preencha o arquivo de ambiente no seu fluxo seguro e execute as validações sem mostrar valores:

```bash
make doctor ENV=prod ENV_FILE=.env.prod
make config ENV=prod ENV_FILE=.env.prod
scripts/check-internal-keys.sh .env.prod
```

Depois copie para a VPS e fixe permissões:

```bash
scp .env.prod root@<HOSTINGER_PROD_HOST>:/root/toca/.env.prod
ssh root@<HOSTINGER_PROD_HOST> 'chmod 600 /root/toca/.env.prod && chown root:root /root/toca/.env.prod'
```

Mantenha a cópia canônica no cofre. Apague somente o arquivo temporário local usado para a transferência, se aplicável; não remova o `.env.prod` da VPS. Nunca use `source .env.prod`: o pipeline trata dotenv como dados e não executa comandos.

---

## 4. Provedores externos em produção

### 4.1 Resend — domínio e e-mail transacional

1. No time de produção do Resend, cadastre o domínio de envio escolhido (por exemplo, `suitee.com.br`). Use os registros DNS exatos gerados pelo painel para ownership, DKIM, SPF/return-path e configure DMARC compatível com os registros já existentes. Não crie um segundo SPF no mesmo hostname. Consulte a [documentação do Resend](https://resend.com/docs) e verifique cada registro no painel.
2. Aguarde o status de domínio verificado e crie uma API key de produção com o menor escopo disponível.
3. Preencha `EMAIL_API_KEY` e `EMAIL_FROM` com essa chave e um remetente aprovado no domínio que acabou de verificar. O endereço é uma escolha operacional: confirme no painel do Resend antes de usá-lo. O Compose mapeia `EMAIL_API_KEY` para `RESEND_API_KEY` do serviço.
4. Antes de ligar notificações, envie e confirme mensagens de convite e recuperação de senha em caixas controladas. Habilite `COMM_EMAIL_ENABLED=true` e as categorias desejadas somente depois dessa prova.
5. Depois que a frontend estiver no ar, confirme `https://app.suitee.com.br/email/suitee-logo.png` com HTTP 200. Templates persistentes devem apontar para esse caminho estável; não atualize templates remotos para uma imagem que ainda não foi publicada.

### 4.2 Clicksign — assinatura digital

1. Use conta e token da **produção** Clicksign. Configure `CLICKSIGN_BASE_URL=https://app.clicksign.com` e `CLICKSIGN_ENVIRONMENT=production`; não use token nem host `sandbox.clicksign.com`. Referências oficiais: [ambientes e hosts](https://developers.clicksign.com/docs/informacoes-gerais) e [webhooks](https://developers.clicksign.com/docs/disparos-de-webhooks).
2. `CLICKSIGN_WEBHOOK_SECRET` precisa ser o segredo HMAC de webhook da conta Clicksign, nunca a URL do callback. O callback Suitee é `https://api.suitee.com.br/webhooks/clicksign` (sem `/api/v1`). Restrinja `CLICKSIGN_WEBHOOK_ALLOWED_IPS` às origens de produção publicadas pela Clicksign e mantenha a validação HMAC habilitada.
3. Depois do primeiro deploy, o serviço informa a URL esperada no log. Para registrar/verificar o webhook da conta global configurada no ambiente, rode na VPS:

```bash
cd /root/toca
export IMAGE_TAG="$(tr -d '\r\n' < .deploy/prod/state/current-sha)"
docker compose --env-file /root/toca/.env.prod \
  --project-directory /root/toca \
  -f /root/toca/.deploy/prod/docker-compose.prod.yml \
  run --rm --no-deps toca-signature register-webhook
```

O provedor precisa conseguir acessar o endpoint HTTPS sem redirecionamento e a assinatura recebida precisa validar com o segredo configurado. Faça um envelope de produção apenas com participantes e documento de teste aprovados: a Clicksign informa que documentos do ambiente de produção têm validade jurídica.

`CLICKSIGN_CREDENTIALS_ENC_KEY` habilita guardar credenciais por tenant cifradas no banco; sem ela o serviço usa somente as credenciais globais. O webhook atual valida HMAC com a credencial global do ambiente. Se cada imobiliária conectar uma conta Clicksign com segredo HMAC próprio, trate isso como bloqueio de homologação até validar o fluxo por conta: a configuração de chave de criptografia, sozinha, não prova que webhooks multi-conta estão roteados e autenticados.

### 4.3 AbacatePay — assinaturas da plataforma

1. Gere uma API key no espaço/conta de **produção** AbacatePay e configure `PAYMENT_GATEWAY_API_KEY`; não copie a chave do sandbox. Em produção, `ABACATEPAY_DEV_MODE=false` precisa permanecer explícito.
2. Gere `ABACATEPAY_WEBHOOK_SECRET` exclusivo e registre no painel o endpoint `https://api.suitee.com.br/webhooks/abacatepay`, com os eventos de assinatura usados pela aplicação: `subscription.trial_started`, `subscription.completed`, `subscription.renewed`, `subscription.payment_failed` e `subscription.cancelled`. O provedor envia o segredo em `webhookSecret` na query e a aplicação também valida `X-Webhook-Signature` sobre o corpo original. Veja a [configuração oficial de webhooks](https://abacatepay.readme.io/reference/webhooks).
3. O catálogo de produtos é criado pela aplicação ao iniciar checkout ou mudança de plano. Ele inclui plano, ciclo, preço e trial; não replique IDs do sandbox. Confira os valores ativos em [planos e assinaturas](../features/admin/planos-e-assinaturas.md) e o contrato/estados do fluxo em [assinaturas AbacatePay](../features/admin/subscription-abacate-beta.md).
4. Faça primeiro um checkout de produção controlado e confira no painel que a operação está em `devMode=false`. O retorno do navegador não ativa assinatura: a confirmação depende do webhook assinado e do evento persistido. Só habilite `PLATFORM_SUBSCRIPTIONS_ENABLED=true` e `PLATFORM_ACCESS_CONTROL_ENABLED=true` depois de confirmar preço, produto, endpoint público e persistência do evento. O primeiro acesso a um tenant sem assinatura pode iniciar o trial de 15 dias.
5. Um pagamento real é necessário para comprovar o caminho de ponta a ponta; execute-o somente em conta de teste controlada, com autorização para a cobrança e plano de cancelamento/estorno conhecido. Se nenhum pagamento real for feito, registre a ativação de webhook como não verificada.

### 4.3.1 Estado da ativação em produção (2026-10-07)

Configuração concluída e conferida contra a conta de produção do AbacatePay:

- **Produtos** criados pela aplicação e conferidos por `GET /products/get` com o
  mesmo `externalId` que o catálogo gera: `suitee-starter-monthly-49700-t15`
  (R$ 497,00), `suitee-starter-annually-477120-t15` (R$ 4.771,20),
  `suitee-pro-monthly-98700-t15` (R$ 987,00) e `suitee-pro-annually-947520-t15`
  (R$ 9.475,20) — todos `devMode=false`, `ACTIVE`, `trialDays=15`. O anual é 12×
  o mensal com 20% de desconto, igual ao catálogo.
- **Checkout** validado com o código real (`cmd/diag-subscription-checkout`):
  cria o checkout em `https://app.abacatepay.com/pay/...` com `devMode=false`.
  Antes disso a API recusava com `CARD is not available for this store` — a loja
  precisou habilitar a cobrança recorrente no painel do provedor.
- **Webhook** `https://api.suitee.com.br/webhooks/abacatepay`, `v2`, `devMode=false`,
  com os cinco eventos de assinatura (`trial_started`, `completed`, `renewed`,
  `payment_failed`, `cancelled`) e o segredo conferido ponta a ponta (401 sem o
  `webhookSecret`, HMAC validado). `ABACATEPAY_WEBHOOK_ALLOWED_IPS` pode ficar
  vazio; com valor, restringe a origem.
- **Interruptores**: `PLATFORM_SUBSCRIPTIONS_ENABLED=true`;
  `PLATFORM_ACCESS_CONTROL_ENABLED=false` por decisão do responsável (vender sem
  aplicar limites nem iniciar trial de quem já está na base). Ligar é uma linha
  no `.env.prod` + recriar o `toca-financial`.

**Falta**: um pagamento real controlado para provar a ativação de ponta a ponta
(o webhook só foi verificado até as barreiras e o processamento de evento). A
conta está limpa: nenhum checkout ou assinatura de teste ficou registrado.

Não use `scripts/billing/prepare-abacate-beta.py` para provisionar produção: o fluxo e as credenciais dele são específicos do sandbox e a preparação beta não comprova a conta live.

**Limite do código atual:** essa integração AbacatePay cobre assinaturas da própria plataforma. A cobrança de aluguel/venda/financeiro por link de pagamento não tem provider real conectado no Compose de produção; `PaymentProvider` ainda documenta a integração real como futura e o provider concreto existente é sandbox. Consulte [`payment.go`](../../toca-financial/internal/providers/payment.go) e não considere a chave AbacatePay suficiente para habilitar cobrança financeira de clientes.

---

## 5. Pipeline de deploy

Antes do release, rode os gates do projeto na branch de release (`make check` e `make test`) e mantenha a árvore limpa. O build local (`make build ENV=prod`) serve como validação; o deploy remoto reconstrói e congela os IDs das imagens da candidate release.

```bash
export HOSTINGER_PROD_HOST=<IP-ou-host>
make deploy ENV=prod
```

Em um Supabase novo, o preflight mostrará migrations pendentes e parará de propósito. Revise a lista/dry-run completa e repita com aprovação operacional da SHA atual:

```bash
MIGRATION_APPROVAL_SHA="$(git rev-parse HEAD)" make deploy ENV=prod
```

`MIGRATION_APPROVAL_SHA` é por ambiente e execução; gere uma nova somente após revisar as pendências. Nunca a salve no `.env` ou no shell permanente. Não contorne o gate com `supabase db push`, `docker compose up`, `release.sh promote` ou alteração manual de `current-sha`.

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

## 6. Verificação pós-deploy e go-live

O primeiro deploy aplica as migrations e sobe os serviços. Antes de permitir usuários, conclua os grants de runtime do §1.4 e execute estes gates.

### 6.1 Smoke e configuração pública

O pipeline já verifica os três endpoints abaixo; confirme após release e depois de qualquer mudança de DNS/TLS:

- `https://api.suitee.com.br/health` → HTTP 200.
- `https://api.suitee.com.br/api/v1/health` → HTTP 200.
- `https://app.suitee.com.br/` → HTTP 200.
- `https://app.suitee.com.br/robots.txt` deve permitir indexação (`Allow: /`); o beta permanece `noindex`.
- `https://app.suitee.com.br/email/suitee-logo.png` → HTTP 200.

Confira também no container `toka-frontend` que o `env.js` aponta para a API e o Supabase de produção e contém apenas valores públicos permitidos. Nunca copie o bundle do beta como artefato de produção; o Compose gera a configuração pública a partir do `.env.prod`.

### 6.2 Jornada funcional com contas controladas

Use uma identidade e uma imobiliária de homologação controladas, autorizadas para produção. Registre os dados criados e planeje a limpeza; não use dados de clientes nem uma senha fixa em comandos shell.

- **Auth**: registro pela rota da Suitee, confirmação de e-mail se habilitada, login, `/auth/me`, logout e recuperação via `/reset-password`. O signup direto em `SUPABASE_URL/auth/v1/signup` deve continuar bloqueado.
- **Tenant e permissões**: criar imobiliária, convidar membro, aceitar convite e confirmar que um usuário de outra imobiliária não acessa seus dados.
- **Storage**: validar upload, leitura pública de avatar/logo e leitura autorizada de arquivo privado; repetir o teste privado com outro tenant e esperar bloqueio.
- **E-mail**: receber convite e recuperação em caixa controlada; conferir SPF/DKIM/DMARC e que logo/links usam o host produtivo.
- **Clicksign**: testar callback assinado e atualização de estado do envelope com documento/participantes de teste aprovados. A assinatura em produção tem efeito jurídico.
- **AbacatePay**: criar checkout controlado, validar produto e `devMode=false`, pagar conforme autorização, confirmar webhook autenticado/persistido e estado da assinatura; testar cancelamento de acordo com a política comercial.
- **Operação**: confirmar containers `running`/`healthy`, ausência de crash loops, filas RabbitMQ funcionais, Grafana protegido pelo CIDR e logs sem erros novos de Auth, RLS, provider ou webhook.

O cadastro de webhook no painel não prova entrega pública. Para Clicksign e AbacatePay, confira o evento recebido pela aplicação e o estado gravado, não apenas a resposta de sucesso do provedor.

### 6.3 Indexação (beta vs produção)

O frontend é a **mesma imagem** nos dois ambientes; a política de indexação é
resolvida em runtime pelo entrypoint, a partir de `SITE_NOINDEX`:

| Ambiente | `SITE_NOINDEX` | `robots.txt` | `<meta name="robots">` |
|---|---|---|---|
| beta (`docker-compose.beta.yml`) | `true` | `Disallow: /` | `noindex, nofollow` |
| produção (`docker-compose.prod.yml`) | `false` | `Allow: /` | ausente |

Confirme beta no domínio que está efetivamente configurado nele. O template do repositório usa `beta.suitee.com.br`, embora a URL de beta informada seja `app-beta.suitee.com.br`.

```bash
curl -sS https://app-beta.suitee.com.br/robots.txt        # Disallow: /
curl -sS https://app-beta.suitee.com.br/ | grep -i robots # <meta name="robots" ... noindex ...>
# produção deve permitir indexação:
curl -sS https://app.suitee.com.br/robots.txt             # Allow: /
```

---

## 7. Backup e recuperação (gate de produção)

Antes do go-live, defina o plano Supabase e o RPO/RTO no Dashboard e faça um restore ensaiado em um projeto de recuperação isolado. Backups de banco não incluem os objetos binários do Supabase Storage; mantenha um processo separado para os buckets e prove a restauração de ao menos um arquivo privado e um público. Consulte [backups do Supabase](https://supabase.com/docs/guides/platform/backups) e [download de objetos](https://supabase.com/docs/guides/storage/management/download-objects).

O documento de DR do repositório registra o job de cópia off-site como “a criar” e a restauração em staging como ainda não provisionada. Portanto, não considere o RPO/RTO declarado lá comprovado até implementar e exercitar esses passos para o projeto e storage produtivos. Inclua também export/backup da configuração do projeto (Auth URLs, buckets/policies, secrets e webhooks): restore de banco não recria todas as configurações do Dashboard.

---

## 8. Rollback

Não use `docker compose down/up` manualmente. Siga `docs/operations/runbooks/deploy-rollback.md`.
O estado de release fica em `/root/toca/.deploy/prod/state/` (`current-sha`, releases por SHA).

---

## 9. Troubleshooting (consolidado)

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

## 10. Checklist final (do zero ao live)

- [ ] Projeto Supabase de produção criado (ref + senha anotadas).
- [ ] Roles `toca_app`/`toca_service` criadas (SQL editor).
- [ ] `GRANT authenticated TO toca_app` aplicado.
- [ ] Primeiro deploy aplicou migrations; grants de DML/default privileges aplicados e ledger mantido sem grants de runtime.
- [ ] Chaves anon/service_role coletadas.
- [ ] Auth com signup público desligado, URL produtiva, recuperação permitida, MFA administrativa e senha vazada habilitada.
- [ ] VPS Alpine criada + chave SSH autorizada.
- [ ] DNS `app`/`api`/`grafana` apontando (proxy Cloudflare OFF).
- [ ] Docker + IPv6 + firewall restrito na VPS; sem portas internas públicas.
- [ ] `.env.prod` preenchido e enviado (`chmod 600`).
- [ ] Resend verificado; Clicksign produção e HMAC validados; AbacatePay live e webhook configurados.
- [ ] `make doctor`/`make config` passaram; `scripts/check-internal-keys.sh` passou.
- [ ] `make deploy ENV=prod` (+ approval da SHA após revisar migrations pendentes).
- [ ] Grants de banco aplicados antes de tráfego de clientes.
- [ ] Smoke, Auth/tenant/RLS/Storage, e-mail, assinatura, pagamento/webhook e observabilidade validados com identidades controladas.
- [ ] Backup de Postgres e Storage configurado, restore isolado exercitado e evidência registrada.
