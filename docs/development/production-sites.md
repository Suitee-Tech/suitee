# Sites das imobiliárias em produção

Este runbook cobre o domínio, TLS automático, publicação segura e indexação da
vitrine. O deploy continua sendo feito exclusivamente por `make deploy
ENV=prod ENV_FILE=.env.prod`.

## Domínios separados

| Ambiente | Sufixo | DNS |
|---|---|---|
| produção | `imoveis.suitee.com.br` | `imoveis` e `*.imoveis` → Traefik de produção |
| beta | `beta.imoveis.suitee.com.br` | `beta.imoveis` e `*.beta.imoveis` → Traefik de beta |

O `.env.prod` aponta para `imoveis.suitee.com.br`; o `.env.beta` usa o sufixo
`beta.imoveis.suitee.com.br`. Não compartilhe o mesmo host entre beta e
produção: cookies, TLS e DNS ficariam ambíguos.

## Indexação

Produção é indexável por definição:

```text
SITE_NOINDEX=false
robots.txt: Allow: /
sitemap.xml: 200
sem X-Robots-Tag: noindex
```

O `docker-compose.prod.yml` fixa `SITE_NOINDEX=false` no `toca-web` e no
`toka-frontend`; o overlay `docker-compose.beta.yml` sobrescreve para `true`.
Portanto um deploy de produção não herda o bloqueio de beta.

## TLS automático

O `toca-sites` consulta os sites habilitados a cada 30 segundos e escreve
`/var/lib/toca/tls/sites.yml`. O Traefik lê o arquivo pelo file provider e cria
um router TLS literal por host, emitindo o certificado via ACME/TLS-ALPN.

- `site_tls_dynamic` precisa estar montado no `toca-sites` e no Traefik;
- o DNS curinga precisa apontar para o Traefik do ambiente;
- o Traefik usa `preferredChain=ISRG Root X1`, compatível com Chrome/macOS.

Nenhum host de imobiliária é cadastrado manualmente. Criar, renomear ou
desabilitar um site atualiza o router automaticamente.

## Painel `/site`

O endpoint autenticado `GET /api/v1/sites/me/readiness` valida:

1. certificado TLS do host público;
2. resposta HTTP 200 da home.

Enquanto não estiver pronto, o painel mostra **“Publicando seu site com
segurança”** e mantém **Abrir site** e **Copiar link** bloqueados. Quando o
certificado e a publicação terminam, libera os botões automaticamente.

## Checklist antes do deploy

1. Criar os registros DNS de produção.
2. Confirmar que o DNS de beta já aponta para o VPS de beta.
3. Rodar o preflight:

```bash
make doctor ENV=prod ENV_FILE=.env.prod
make config ENV=prod ENV_FILE=.env.prod
```

4. Fazer o deploy com a aprovação de migrations quando solicitada:

```bash
make deploy ENV=prod ENV_FILE=.env.prod
```

5. Validar um host real:

```bash
curl -sI https://<slug>.imoveis.suitee.com.br | grep -i x-robots-tag
curl -s https://<slug>.imoveis.suitee.com.br/robots.txt
curl -s -o /dev/null -w '%{http_code}\n' https://<slug>.imoveis.suitee.com.br/sitemap.xml
```

Resultado esperado em produção:

```text
sem X-Robots-Tag
robots.txt: Allow: /
sitemap.xml: 200
```

## Escala

O fluxo atual emite um certificado por site. Para muitas imobiliárias, emitir
`*.imoveis.suitee.com.br` via DNS-01 reduz emissões e limites do ACME; o fluxo
automático por host continua sendo o fallback.
