# Site de imóveis (`/site`)

> **Rota do painel:** `/site`  
> **Permissões:** `module:portfolio` + `sites:read`; escrita exige `sites:write`.  
> **Serviço dono:** `toca-sites`; a projeção pública é consumida pelo
> `toca-web`/Payload e roteada pelo Traefik.

## Para que serve

A página `/site` configura a **vitrine pública da imobiliária**, sem misturar
com o cadastro do estoque: publicar um imóvel continua sendo uma ação em
`/imoveis`. Nela o administrador:

- ativa ou desliga o site da empresa;
- define o nome exibido e a marca (slug/host);
- configura logo, capa, cores, tema e frase de destaque;
- mantém as páginas institucionais **Início**, **Sobre** e **Contato**;
- herda contato e identidade visual de Configurações da empresa;
- acompanha métricas, últimos leads e o estado de publicação do host;
- sincroniza a projeção do estoque sob demanda.

Cada imobiliária tem seu próprio tenant no Payload e seu próprio host. A rota
nunca usa um host de produto (`sites.suitee`) na copy nem no endereço público.

## Ciclo de publicação

1. Ao salvar o site como ativo, o `toca-sites` grava a configuração e
   provisiona/atualiza o tenant no Payload.
2. O estoque já cadastrado é projetado em background; imóveis em rascunho não
   são publicados.
3. O sincronizador de TLS gera um router literal para o host no file provider
   do Traefik e o certificado é emitido via ACME/TLS-ALPN.
4. O painel consulta `GET /api/v1/sites/me/readiness` a cada 4 segundos.
5. Somente com certificado válido e home respondendo `200` os botões
   **Abrir site** e **Copiar link** são liberados.

Desligar o site remove o router, desliga o tenant no Payload e faz o host
responder como inexistente; o histórico de métricas e leads permanece no painel.

## Readiness

`GET /api/v1/sites/me/readiness` (autenticado, tenant-scoped) devolve um dos
estados:

| Status | Significado | Painel |
|---|---|---|
| `not_configured` | a empresa ainda não criou o site | mostra o formulário de ativação |
| `disabled` | site criado, mas desligado | não oferece link público |
| `awaiting_certificate` | host existe, TLS ainda não é válido | **Publicando seu site com segurança** |
| `awaiting_publication` | TLS válido, home ainda não responde `200` | mantém os botões bloqueados |
| `ready` | TLS válido + home `200` | **Site publicado com HTTPS válido** |

A URL pública é recalculada com o sufixo do ambiente atual. Isso evita que um
site configurado em produção continue exibindo um endereço `beta.*` (ou o
contrário) no painel.

## SEO e indexação

| Ambiente | Comportamento |
|---|---|
| produção (`SITE_NOINDEX=false`) | `robots.txt` com `Allow: /`, `sitemap.xml` `200`, HTML indexável, sem `X-Robots-Tag: noindex` |
| beta (`SITE_NOINDEX=true`) | `Disallow: /`, `sitemap.xml` `404`, meta robots e `X-Robots-Tag: noindex, nofollow, noarchive` |

O `robots.txt` e o `sitemap.xml` são resolvidos **por tenant/host**; não são
arquivos globais. Imóvel despublicado deixa de aparecer no sitemap e não é
indexável.

## APIs principais

```text
GET  /api/v1/sites/me
PUT  /api/v1/sites/me
GET  /api/v1/sites/me/readiness
GET  /api/v1/sites/pages
PUT  /api/v1/sites/pages/:key
POST /api/v1/sites/me/reconcile
GET  /api/v1/sites/stats
GET  /api/v1/sites/leads
GET  /api/v1/sites/listings/:propertyId/url
GET  /api/v1/sites/listings/:propertyId/stats
```

As rotas de gestão são tenant-scoped. Papel funcional `cliente` recebe `403`
nas rotas de escrita; o isolamento entre empresas é coberto pelos cenários de
segurança da feature.

## Integrações

- **toca-sites:** configuração, projeção, métricas, leads e readiness;
- **toca-core:** estoque canônico e eventos `property.updated`;
- **toca-web/Payload:** páginas públicas, branding e contato;
- **Traefik:** routers TLS por host e renovação automática;
- **toca-crm:** leads originados na vitrine e convite para o portal do cliente.

## Cenários e referências

- [site-painel.feature](./site-painel.feature) — configuração, permissões,
  isolamento por empresa, branding, páginas, TLS/readiness, leads e métricas.
- [site-publico.feature](./site-publico.feature) — host, SEO, listagem,
  detalhe, formulário de interesse, WhatsApp, sitemap e indexação.
- [production-sites.md](../../development/production-sites.md) — operação,
  DNS, TLS automático e checklist de deploy.
- [run-local.md](../../development/run-local.md) — como subir a vitrine local.
- [ADR 0006](../../architecture/adrs/0006-sites-payload-projection.md) — decisão
  de projeção do estoque no Payload.
