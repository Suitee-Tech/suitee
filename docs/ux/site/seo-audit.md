# SEO da vitrine da imobiliária — auditoria e correções

**Data:** 27/10/2026  
**Escopo:** `toca-web` (site público), Payload `tenants/pages` e painel Toka `/site`.

## O que foi auditado

- title, meta description e canonical;
- Open Graph e Twitter Card;
- JSON-LD de organização, website, anúncio e breadcrumb;
- sitemap.xml e robots.txt;
- páginas de coleção e estados sem estoque;
- dados da imobiliária usados no SEO: nome, tagline, logo, capa, contato, endereço, CRECI;
- configuração de SEO das páginas no painel.

## Lacunas encontradas

1. **Sem JSON-LD de organização/website** na home e nas páginas institucionais; só o anúncio tinha JSON-LD.
2. **Campos de SEO das páginas não apareciam no painel**, embora existissem em Payload e no contrato do `toca-sites` (`seo_title`/`seo_description`).
3. **Sem controle da imagem de capa** no painel, apesar de ser usada no hero e no compartilhamento.
4. **Meta title da home com SEO customizado** ainda recebia `| nome da imobiliária`, podendo estourar o limite.
5. **Twitter Card sem title/description** no metadata do tenant.
6. **Anúncio sem `dateModified` e sem `BreadcrumbList`**.
7. **Coleções vazias** entravam no sitemap e podiam ser indexadas como páginas de conteúdo fino.
8. **Sitemap** anunciava rotas de coleção sem estoque.
9. **Limpar o SEO de uma página no painel não limpava o Payload**: o cliente
   omitia o grupo `seo` quando os dois campos ficavam vazios, mantendo o título
   antigo no ar.
10. **Título padrão da home** ficava só com o nome da imobiliária; agora usa
    `Nome | Imóveis` quando não há meta title customizado.

## Correções aplicadas

- JSON-LD global `RealEstateAgent + WebSite`, com:
  - nome, URL, logo, descrição;
  - telefone, e-mail, endereço e CRECI;
  - `SearchAction` para a busca da vitrine.
- `RealEstateListing` com `dateModified`.
- `BreadcrumbList` do anúncio.
- `robots` explícito no metadata do tenant.
- Twitter Card com título, descrição e imagem.
- `meta title` customizado é absoluto e não concatena a marca novamente.
- Campos no painel `/site`:
  - Título de SEO (máx. 70);
  - Descrição de SEO (máx. 170, alinhada ao truncamento do metadata);
  - URL da imagem de capa.
- Coleções sem estoque: `noindex, follow` e fora do sitemap.
- Sitemap com apenas coleções que têm imóveis publicados.
- Coleções vazias retornam `noindex, follow` (ex.: `/aluguel` sem estoque).
- Limpeza de SEO no Payload corrigida: o grupo `seo` é enviado mesmo vazio.
- Título padrão da home: `Imobiliária | Imóveis`; SEO customizado é absoluto.
- Capa configurável no painel e usada no hero/OG.

## Dados da imobiliária usados

O SEO público lê do snapshot da vitrine:

```text
name / branding.tagline / branding.logo / branding.cover
contact.phone / contact.email / contact.addressLine / contact.city / contact.state / contact.creci
```

Fallbacks: logo/nome/tagline da Suitee; quando não há cover, usa o logo como imagem social. Contato e CRECI só aparecem quando configurados.

## Validação

- Home: `RealEstateAgent` + `WebSite` no JSON-LD.
- Anúncio: `RealEstateListing` + `BreadcrumbList`.
- `canonical` absoluto no host correto.
- `og:image` e `twitter:image` do anúncio.
- Sitemap XML válido com 7 URLs no cenário local atual.
- `robots.txt` aponta para o sitemap.
- Painel: campos de SEO e capa no bundle servido.
- `pnpm typecheck` em `toca-web` e Toka.
- `make check`, documentação e `make sites-smoke`.
- Teste de escrita/limpeza de SEO de página via API: o title/meta description
  público refletiu o valor salvo e voltou ao padrão ao limpar.
- `/aluguel` sem estoque: `noindex, follow` e ausente do sitemap.

## Próximos passos recomendados

- configurar domínio próprio e canonical nele quando a fase 2 entrar;
- adicionar verificação do Google Search Console/Bing por tenant;
- gerar OG image dedicada por imóvel (hoje usa a primeira foto);
- marcar coleções com `ItemList` quando fizer sentido;
- revisar conteúdo editorial (H1 único, descrições únicas, alt de imagens);
- medir Core Web Vitals no host público;
- validar rich results com dados reais de produção.
