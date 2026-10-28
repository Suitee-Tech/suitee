# Build, testes e deploy

O `Makefile` da raiz é a interface canônica para desenvolvimento, validação e
entrega. Os mesmos comandos aceitam `ENV=local`, `ENV=test`, `ENV=beta` ou
`ENV=prod`; `ENVIRONMENT` continua aceito para compatibilidade.

## Preparação

As versões de referência são Go 1.25.2, Node 24.22.1, pnpm 10.15.0 e Supabase
CLI 2.110.0. Docker e Docker Compose continuam sendo necessários para os fluxos
de stack e release. O `golangci-lint` é instalado automaticamente, na versão
pinada pelo projeto, em `.tools/bin`.

```bash
cp .env.example .env
# Preencha os valores locais obrigatórios.

make help
make doctor ENV=local
make config ENV=local
```

`doctor` verifica ferramentas, arquivo de ambiente e a configuração Compose sem
iniciar containers. `config` valida silenciosamente a resolução do Compose e
não imprime os valores do dotenv.

## Desenvolvimento local

```bash
# Build sequencial de todas as imagens próprias, inclusive o frontend.
make build ENV=local

# Build + Supabase local + inicialização com espera real pelos healthchecks.
make up ENV=local

make status ENV=local
make logs ENV=local SERVICE=gateway
make restart ENV=local SERVICE=toca-financial
make down ENV=local
```

Com a stack já inicializada, informe `SERVICE` para reconstruir ou reiniciar
somente um componente:

```bash
make build ENV=local SERVICE=toka-frontend
make up ENV=local SERVICE=toka-frontend
```

O frontend em Docker fica em `http://localhost:3000`. Para HMR, mantenha a
stack de APIs ativa e execute:

```bash
make frontend-install
cd toka && pnpm dev
```

Os aliases `make local-run` e `make local-stop` preservam o mesmo fluxo.

## Testes

Os alvos abaixo são componíveis e também são usados pelo CI:

```bash
# Backend Go completo.
make test-backend

# Gate do frontend: tipos/fronteiras, Vitest, build e budget.
make frontend-check

# RLS, sintaxe/configuração operacional e suítes do pipeline de release.
make check-rls
make check-compose
make test-deployment

# Playwright determinístico, sem depender de serviços hospedados.
make test-e2e

# Sobe a composição de integração com Postgres local, aguarda readiness,
# verifica o gateway e sempre remove a stack de teste.
make test-stack
```

Para validar um único módulo Go:

```bash
make test-go MODULE=toca-financial
```

`make check` reúne os gates rápidos de configuração. `make test` reúne as
suítes unitárias e operacionais; `make ci` acrescenta coverage e lint por
módulo, além de lint/build/budget do frontend e dos testes de deployment.
Playwright e o smoke de containers continuam explícitos em `make test-e2e` e
`make test-stack`.

O alias legado `make test-e2e-isolated` executa os dois gates independentes:
o smoke Docker isolado e as jornadas determinísticas com API stub. Ele não
habilita as specs classificadas como `fullStack`.

## Beta e produção

Builds de release exigem o arquivo real e privado do ambiente:

```bash
make doctor ENV=beta ENV_FILE=.env.beta
make config ENV=beta ENV_FILE=.env.beta
make build ENV=beta ENV_FILE=.env.beta
```

Esse build é uma verificação local do artefato e não é promovido diretamente.
O deploy remoto reconstrói uma candidate tag e congela os image IDs no
manifesto write-once antes de alterar a stack.

O único comando público de mutação remota é `deploy`. Ele reutiliza o pipeline
protegido por snapshot Git write-once, locks, manifesto de imagens, preflight,
aprovação de migrations, smoke, promoção e rollback:

```bash
make deploy ENV=beta

# Quando o preflight encontrar migrations pendentes, revise o dry-run e repita:
MIGRATION_APPROVAL_SHA="$(git rev-parse HEAD)" make deploy ENV=beta

make deploy ENV=prod
MIGRATION_APPROVAL_SHA="$(git rev-parse HEAD)" make deploy ENV=prod
```

### E-mail transacional

O diagnóstico e o registro DKIM pendente do domínio Resend estão em
[resend-email.md](resend-email.md).

### Sites em produção

O runbook de domínios, TLS automático, publicação segura e indexação está em
[production-sites.md](production-sites.md). Produção usa
`SITE_NOINDEX=false` e `PUBLIC_SITE_HOST_SUFFIX=imoveis.suitee.com.br`; beta
usa um sufixo próprio (`beta.imoveis.suitee.com.br`) e mantém noindex.

### TLS automático das vitrines

O `toca-sites` consulta os sites habilitados e escreve
`/var/lib/toca/tls/sites.yml` a cada 30 s. O Traefik lê esse arquivo pelo file
provider e cria um router TLS literal para cada host, emitindo o certificado
via ACME/TLS-ALPN. Criar, renomear ou desabilitar uma imobiliária no painel não
exige comando nem deploy: o router é atualizado automaticamente.

Pré-requisitos:

- volume `site_tls_dynamic` montado no `toca-sites` e no Traefik;
- DNS curinga `*.imoveis.suitee.com.br` apontando para o Traefik;
- `PUBLIC_SITE_HOST_SUFFIX` correto no ambiente.

Para muitas imobiliárias, o certificado curinga via DNS-01 reduz o número de
emissões e evita limites de rate do ACME; o fluxo por host continua sendo o
fallback automático.

### Indexação da vitrine

Beta **não** indexa os sites das imobiliárias. O override
`docker-compose.beta.yml` define `SITE_NOINDEX=true` no `toca-web`; produção
mantém `SITE_NOINDEX=false` por padrão. A mesma imagem pode ser promovida, pois
a decisão é lida em runtime.

Com o beta no ar, valide antes de liberar:

```bash
# Deve retornar noindex, nofollow, noarchive.
curl -sI https://<site-beta>/ | grep -i x-robots-tag
curl -s https://<site-beta>/ | grep -o '<meta name="robots"[^>]*>'

# Deve bloquear tudo e não anunciar sitemap.
curl -s https://<site-beta>/robots.txt

# Deve retornar 404.
curl -s -o /dev/null -w '%{http_code}\n' https://<site-beta>/sitemap.xml
```

Em produção, a checagem inversa precisa passar: `robots.txt` com `Allow: /`,
sitemap 200, metadata indexável e **sem** `X-Robots-Tag: noindex`.

O deploy exige uma árvore limpa e usa a SHA completa do `HEAD`. Beta e produção
devem apontar para hosts distintos. Não execute `release.sh promote`, o gate de
migration ou `docker compose up` diretamente como substitutos de `make deploy`.

Os aliases `make run`, `make stop`, `make build-beta`, `make build-prod`,
`make deploy-beta` e `make deploy-prod` continuam funcionando, mas novos
scripts e runbooks devem preferir a interface parametrizada.

## Limpeza

`make down` remove containers e redes sem apagar dados. A remoção de volumes é
deliberadamente explícita:

```bash
make reset ENV=local CONFIRM=reset
```

Nunca use `reset` em beta ou produção; a interface recusa esses ambientes.
