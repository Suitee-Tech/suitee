# Disco da VPS (beta/prod) — por que cresce e a retenção

O banco é o Supabase (fora da VPS); quem consome o disco é o **Docker** e os
**builds**. O padrão que levou a 43 GB em um disco de 50 GB:

| O que ocupa | Por quê | Tamanho típico |
|---|---|---|
| Imagens por release (`ghcr.io/suitee/local/<svc>:<sha>-beta`) | cada deploy constrói ~24 imagens com tag do SHA; nada removia as antigas | ~15 MB–1,5 GB **por release** |
| Cache de build (BuildKit) | cada build deixa camadas intermediárias | GB |
| Volumes órfãos | composes antigos/temporários | pequeno |
| Logs `json-file` | crescem sem rotação | pequeno (mas sem teto) |
| `/swapfile` | reserva fixa para o `pnpm build`/Go não estourarem memória | 4 GB (deliberado) |

## Retenção (aplicada)

1. **No pipeline** — `scripts/deployment/release.sh`, `prune_release_images()`:
   ao promover uma release, mantém só as imagens da release **atual** e da
   **anterior** (rollback rápido; as demais seguem no GHCR), remove as outras
   tags `-beta`, limpa cache de build com mais de 72 h e volumes órfãos.
2. **Rotação de logs** — âncora `x-logging` no `docker-compose.prod.yml`
   (`json-file`, 10 MB × 3 arquivos por serviço). Vale a partir do próximo deploy.
3. **Rede de segurança diária** — cron no host (4h da manhã) poda cache antigo,
   camadas dangling e volumes órfãos, cobrindo deploys que falharam antes da
   promoção.

## Se precisar liberar na mão

```bash
# Ver o que está ocupando
docker system df
du -xsh /var/lib/docker /root /var/log /swapfile

# Liberar mantendo a release atual em execução + rollback (current/previous):
#   (o pipeline faz exatamente isto em prune_release_images)

# Cache de build + dangling + volumes órfãos (seguro em qualquer momento):
docker builder prune -a -f --filter 'until=72h'
docker image prune -f
docker volume prune -f
```

Nunca rode `docker image prune -a` à mão sem filtrar por SHA: ele removeria a
imagem da release **anterior**, usada no rollback (que passaria a puxar do GHCR —
mais lento, mas não quebra). A função do pipeline mantém `current` + `previous`
justamente para o rollback continuar instantâneo.

## Cron instalado

```cron
0 4 * * * docker builder prune -a -f --filter 'until=72h' >/dev/null 2>&1; docker image prune -f --filter 'until=168h' >/dev/null 2>&1; docker volume prune -f >/dev/null 2>&1
```

O `/swapfile` (4 GB) não é "vazamento": é a reserva que permite o `pnpm run
build:ci` (frontend) e o build Go rodarem na VPS sem OOM. Se for removido, os
deploys voltam a estourar memória.
