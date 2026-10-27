---
name: Sites Payload CMS
overview: Adicionar o site público multi-tenant das imobiliárias com Payload CMS 3 (Next.js SSR/SEO) e um microsserviço Go `toca-sites` que projeta anúncios a partir de `toca-core`, resolve a vitrine pelo host comercial `{marca}.imoveis.suitee.com.br` e devolve métricas/leads ao painel e ao portal — sem quebrar RLS, RBAC nem o barramento RabbitMQ.
todos:
  - id: toca-sites-go
    content: "Criar toca-sites (Go :8094): schema sites + RLS, sync property.updated, ingest views/leads, eventos, gateway e compose"
    status: completed
  - id: toca-web-payload
    content: "Criar toca-web (Payload 3 + Next): plugin multi-tenant, pages/listings, SSR/SEO por Host comercial *.imoveis.suitee.com.br"
    status: completed
  - id: toka-panel-portal
    content: "Integrar Toka: /site, Performance Web real, URL pública no detalhe do imóvel e CTA no portal do cliente"
    status: completed
  - id: docs-adr-tests
    content: Permissões sites:read/write, ADR 0006, docs de serviço/BDD, testes de isolamento e graphify update
    status: completed
isProject: false
---
# Sites das imobiliárias (Payload + Go)
> **Status:** Implementado — toca-sites (Go), toca-web (Payload/Next), Toka e ADR 0006.

## Status

Implementado: `toca-sites` (Go, `:8094`), `toca-web` (Payload 3 + Next),
painel `/site`, card Performance Web e link público no detalhe do imóvel, CTA
no portal do cliente, permissões `sites:read`/`sites:write`, ADR 0006 e BDD em
`docs/features/site/`.

Contratos e operação: [ADR 0006](../adrs/0006-sites-payload-projection.md),
[README do toca-sites](../services/toca-sites/README.md) e
[README do toca-web](../../../toca-web/README.md).

## Decisão de arquitetura

O estoque de imóveis **continua em** [`toca-core`](toca-core) (`core.properties`, `publication_status` + `status`). Payload **não** vira source of truth de anúncio.

Duas pastas na raiz, no padrão do monorepo:

- **[`toca-web/`](toca-web)** — Payload CMS 3 + Next.js App Router: site público (home/sobre/contato + vitrine), SEO, isolamento por tenant via [`@payloadcms/plugin-multi-tenant`](https://payloadcms.com/docs/plugins/multi-tenant).
- **[`toca-sites/`](toca-sites)** — microsserviço Go (`:8094`) conforme [`docs/development/creating-microservices.md`](docs/development/creating-microservices.md): registro do site, sync por eventos, ingestão de views/leads, APIs autenticadas para o painel.

O admin do Payload **não** é o painel da imobiliária. Agências publicam e acompanham no Toka (`/imoveis`, novo `/site`). Payload Admin fica restrito a super-admin / rede interna.

```mermaid
flowchart LR
  subgraph toka [Toka]
    Admin["Painel /imoveis e /site"]
    Portal["Portal /portal"]
  end
  subgraph go [Go]
    Core["toca-core"]
    Sites["toca-sites"]
    CRM["toca-crm"]
    Bus["RabbitMQ outbox"]
  end
  subgraph web [toca-web]
    Payload["Payload Postgres"]
    Next["Next.js SSR por Host"]
  end
  Admin -->|PATCH property| Core
  Core -->|property.updated| Bus
  Bus --> Sites
  Sites -->|upsert listing tenant-scoped| Payload
  Next -->|Host marca.imoveis| Payload
  Next -->|view e lead| Sites
  Sites -->|HTTP interno| CRM
  Sites -->|site.lead.received| Bus
  Admin -->|stats JWT| Sites
  Portal -->|URL pública se publicado| Sites
```

## URL comercial da vitrine (não usar `sites.`)

O comprador que abre um anúncio não deve ver um host de produto interno (`*.sites.suitee.com.br`). A zona pública é **vitrine de imóveis**, com a **marca da imobiliária na frente**:

- Produção: `{marca}.imoveis.suitee.com.br`
- Local: `{marca}.imoveis.localhost` (rewrite Next)
- Exemplo canônico: `https://imobiliaria-cariri.imoveis.suitee.com.br/imoveis/apartamento-3-quartos-centro`

`sites` permanece só no **código interno** (`toca-sites`, schema `sites.*`, `/api/v1/sites`). Copy do painel, e-mails, OG, canonical e sitemap usam “site de imóveis” / host `imoveis`.

Regras do `{marca}` (campo `sites.sites.slug`):

- Único, estável, derivado do nome comercial (não do UUID)
- `a-z0-9` + hífen; 3–48 chars; sem começar/terminar com hífen
- Reservados: `www`, `app`, `api`, `admin`, `portal`, `sites`, `mail`, `cdn`, `imoveis`, `suitee`
- Independente do `og:site_name` / título (esses usam o **nome fantasia**)

SEO no detalhe: title `{título do imóvel} | {nome da imobiliária}`; `og:site_name` = nome da imobiliária; JSON-LD `seller` = agência. Suitee não aparece como marca da página.

## Isolamento e host

- Identificador de tenant: UUID de company (igual ao JWT `app_metadata.tenant_id`).
- Resolução de tenant **só pelo Host** no site público (nunca querystring). 404 se slug inexistente ou site desligado.
- Produção: Traefik `HostRegexp` em `*.imoveis.suitee.com.br` → `toca-web` (isolado de `app.` / `api.` em [`docker-compose.prod.yml`](docker-compose.prod.yml)). DNS wildcard `*.imoveis.suitee.com.br`.
- Gateway CORS / CSRF: origem pública `https://*.imoveis.suitee.com.br` nas rotas públicas de view/lead (sem cookie de sessão Suitee nesse host).
- Env: `PUBLIC_SITE_HOST_SUFFIX=imoveis.suitee.com.br` (um único sufixo; URLs montadas no Go, não concatenadas no frontend).
- Collections Payload com campo `tenant` (plugin) + access control: leitura pública só de docs `published` do tenant do Host; writes só via API interna (`X-Internal-Key` + `X-Tenant-Id`) chamada pelo Go.
- APIs do painel em `toca-sites`: JWT + `RejectFunctionalRole("cliente")` + `properties:write` / novas permissões `sites:read` e `sites:write` em [`pkg/auth/permission_catalog.go`](pkg/auth/permission_catalog.go).
- Schema Postgres `sites.*` com `tenant_id` e RLS no mesmo padrão de [`toca-portal`](toca-portal) (`portal.*`). Testes de não-vazamento no estilo [`toca-ops/.../tenant_scope_test.go`](toca-ops).

## Payload (`toca-web`)

Stack: Payload 3, `@payloadcms/db-postgres`, `@payloadcms/next`, Lexical, plugin multi-tenant.

Collections tenant-scoped:

- `tenants` — `suiteeTenantId` (UUID), `slug` (marca no host `*.imoveis.suitee.com.br`), `domain`, `name` (fantasia), branding
- `pages` — `home` | `about` | `contact` (globals por tenant)
- `listings` — **projeção** (propertyId, slug SEO, título, descrição, preço, tipo, mídia, endereço, JSON-LD fields, `status`)
- `media` — assets do site (logo, capa); fotos do imóvel preferencialmente URL já existente no Storage

Rotas públicas (rewrite por Host, [docs Payload](https://payloadcms.com/docs/plugins/multi-tenant)):

- `/` home CMS
- `/sobre`, `/contato`
- `/imoveis` busca/filtros
- `/imoveis/[seoSlug]` detalhe SSR
- `/sitemap.xml`, `/robots.txt`

SEO por anúncio: `generateMetadata`, canonical absoluto no host `*.imoveis.suitee.com.br`, OG, JSON-LD `RealEstateListing`/`Offer` com `seller` da imobiliária, ISR + on-demand revalidate disparado pelo Go após sync. Sem indexar rascunho. Sitemap e robots por tenant nesse mesmo host.

Formulário de interesse e beacon de view chamam **toca-sites** (não o Payload), para o Go permanecer dono de CRM/eventos.

## Go (`toca-sites`)

Layout DDD: `cmd/server`, `internal/{api,domain,repository,service}`, `Dockerfile`, `go.mod` `github.com/oginoino/toca/toca-sites`, entrada em [`go.work`](go.work).

Consome (fila `toca-sites.property.updated`):

- `property.updated` e `property.captured` em [`pkg/events/contracts/captacao_events.go`](pkg/events/contracts/captacao_events.go)

Regra de publicação no site: site do tenant **enabled** **e** `status=published` **e** `publication_status=published`. Caso contrário, unpublish/delete da projeção Payload.

Publica contratos novos em `pkg/events/contracts/` (outbox `PublishReliable`):

- `site.listing.published` / `site.listing.unpublished`
- `site.lead.received` (espelha o fluxo de [`toca-portal` webhook](toca-portal/internal/services/webhook_service.go): grava lead local → cria lead no CRM via HTTP interno → evento para `toca-comm`)

Pageviews **não** vão para o bus (ruído). Persistência em `sites.listing_views` + agregados; o card **Performance Web** de [`docs/features/imoveis/property-detail.feature`](docs/features/imoveis/property-detail.feature) passa a ler dados reais.

HTTP via gateway (novo handler, porta `8094`):

- Autenticado: `GET/PUT /api/v1/sites/me` (slug/marca + `public_base_url` já montada com o sufixo `imoveis.suitee.com.br`), páginas CMS, `GET /api/v1/sites/listings/:propertyId/stats`, URL pública do anúncio
- Público (Host/token de site, rate-limit): `POST /api/v1/sites/public/views`, `POST /api/v1/sites/public/leads`

Cliente interno Payload: upsert listing com `overrideAccess` equivalente (API key), sempre com `tenant` = UUID da company.

## Integração Toka (painel + portal)

Painel ([`toka/src/apps/admin`](toka/src/apps/admin)):

- Rota `/site`: ligar **site de imóveis**, escolher `{marca}` com preview ao vivo `{marca}.imoveis.suitee.com.br` (nunca copy “sites.suitee”), branding (reusa appearance de [`AppearanceTab.tsx`](toka/src/shared/pages/Settings/AppearanceTab.tsx)), edição mínima das 3 páginas
- Em `/imoveis/:id`: link canônico no host `imoveis` + Performance Web (7d views, leads) via `sites` API
- Publicar anúncio permanece o PATCH atual (`properties:write`); o site reage ao evento automaticamente

Portal cliente ([`toka/src/apps/portal`](toka/src/apps/portal)):

- CTA “Ver anúncio no site” apontando para a URL `*.imoveis.suitee.com.br`, só se o imóvel estiver publicado na vitrine da **mesma** imobiliária do deal
- Sem listar estoque alheio; APIs `client-portal` continuam com `RequireFunctionalRole("cliente")`

## Infra

- [`docker-compose.yml`](docker-compose.yml) + prod: serviços `toca-sites` e `toca-web`
- Gateway: proxy `/api/v1/sites*` → `toca-sites` (padrão [`gateway/internal/handlers/portal.go`](gateway/internal/handlers/portal.go))
- CI: matriz Go + imagem Node do `toca-web` em deploy Hostinger
- Docs: `docs/architecture/services/toca-sites/README.md`, `toca-web/README.md`, ADR `0006` (Payload como projeção, Go como orquestração, host comercial `*.imoveis.suitee.com.br`), BDD em `docs/features/site/`
- `graphify update .` ao final das mudanças de código

## Recorte explícito (fora do primeiro PR)

- **Domínio próprio da imobiliária** (`www.imobiliariacariri.com.br` via CNAME) — melhor URL comercial possível; o campo `customDomain` de appearance já existe, mas Traefik/ACME por host arbitrário fica fase 2. O host `*.imoveis.suitee.com.br` é o fallback de produto, já aceitável para o comprador.
- Site builder / blog / blocos livres
- Payload Admin como ferramenta da imobiliária
- Indexação do Toka (`app.suitee.com.br`) — continua noindex operacional (só a zona `imoveis` é indexável)
