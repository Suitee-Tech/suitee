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

A rota `/site` configura a vitrine da empresa ativa: ativação, marca/host,
branding, contato, páginas institucionais, métricas e leads recentes. A rota
exige `module:portfolio` e `sites:read`; a escrita exige `sites:write`.

O endpoint autenticado `GET /api/v1/sites/me/readiness` valida:

1. certificado TLS do host público;
2. resposta HTTP 200 da home.

| Status | Significado | Ação no painel |
|---|---|---|
| `not_configured` | empresa ainda não criou o site | formulário de ativação |
| `disabled` | site desligado | não oferece link público |
| `awaiting_certificate` | TLS ainda inválido | “Publicando seu site com segurança” |
| `awaiting_publication` | TLS válido, home ainda não responde 200 | botões bloqueados |
| `ready` | TLS válido + home 200 | “Site publicado com HTTPS válido” |

O painel consulta o readiness a cada 4 segundos, sem exigir recarregar a
página. **Abrir site** e **Copiar link** ficam bloqueados até `ready`.

A URL exibida é recalculada com o sufixo do ambiente atual (`imoveis...` em
produção, `beta.imoveis...` em beta) para não reutilizar um endereço salvo de
outro ambiente.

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
