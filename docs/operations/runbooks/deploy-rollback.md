# Runbook: deploy com falha e rollback

> Sintoma: workflow de produção falha durante readiness/smoke, API ou frontend deixam de responder depois de uma release.
> Severidade: P0 quando há indisponibilidade ou corrupção funcional; P1 quando o rollback automático recuperou o serviço sem impacto relevante.

## Como o deploy funciona

O job `deploy` de `.github/workflows/deploy-hostinger.yml` usa o GitHub Environment **`production`** e serializa execuções concorrentes. Cada serviço próprio é aplicado com a tag imutável `${{ github.sha }}`; `latest` continua sendo publicada, mas não é usada para selecionar a release em produção.

O fluxo é:

1. validar segredos, conectividade e migrations;
2. registrar a SHA como `pending` e preservar a última SHA verificada;
3. baixar/aplicar todas as imagens dessa SHA;
4. aguardar containers em `running` e healthchecks em `healthy`;
5. testar, externamente, gateway, core via gateway e frontend;
6. promover a SHA para `current` somente após o smoke;
7. em qualquer falha após o passo 2, reaplicar automaticamente a última SHA verificada e repetir o smoke.

O estado fica em `~/toca/.deploy/`:

| Arquivo | Significado |
|---|---|
| `current-sha` | release ativa que passou pelo último smoke |
| `previous-sha` | release verificada anterior, alvo do rollback manual sem argumento |
| `pending-sha` | release aplicada, ainda não promovida |
| `pending-previous-sha` | release segura a restaurar se a pendente falhar |
| `releases/<sha>/docker-compose.prod.yml` | Compose preservado junto da release para rollback coerente |

## Triagem imediata

Não dispare outro deploy enquanto a execução atual estiver em rollback. O workflow serializa o job, mas uma intervenção manual concorrente ainda pode disputar containers.

```bash
ssh root@$VPS_HOST
cd ~/toca

bash scripts/deployment/release.sh status
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail=200
```

No GitHub Actions, confirme qual etapa falhou:

- `Execute deployment on VPS`: preflight, pull, startup ou healthcheck;
- `Smoke public production endpoints`: tráfego real via DNS/TLS/Traefik;
- `Promote verified release`: persistência do estado da release;
- `Roll back failed release`: GHCR, SHA anterior ausente ou stack antiga sem saúde;
- `Verify automatic rollback`: rollback aplicado, mas serviço público ainda indisponível.

## Rollback automático

Se existir qualquer `pending-sha` não promovida (inclusive deixada por uma execução interrompida), o workflow executa:

```bash
bash scripts/deployment/release.sh rollback
```

O script prefere `pending-previous-sha` e, fora de um deploy pendente, usa `previous-sha`. Ele faz `pull`, recria a stack, espera readiness e atualiza o estado apenas depois que os containers ficam saudáveis. O job original permanece vermelho mesmo quando a recuperação funciona, para que a release defeituosa não pareça bem-sucedida.

No primeiro deploy gerenciado ainda não existe uma SHA promovida. Nesse caso, o workflow informa que não há alvo automático. Depois do primeiro deploy com smoke aprovado, os próximos passam a ter rollback automático.

## Rollback manual para a última release verificada

Use quando o problema foi detectado depois da promoção:

```bash
ssh root@$VPS_HOST
cd ~/toca
export GITHUB_REPOSITORY=<owner>/<repositorio-em-minusculas>

bash scripts/deployment/release.sh status
bash scripts/deployment/release.sh rollback
bash scripts/deployment/smoke-production.sh
```

## Rollback manual para uma SHA específica

Confirme antes que **todos** os serviços próprios possuem a mesma tag no GHCR. Use a SHA completa do commit, preferencialmente copiada de uma execução verde do workflow. Releases já gerenciadas reutilizam o snapshot de Compose daquela SHA; para uma SHA histórica sem snapshot, o script avisa e usa o Compose atual:

```bash
ssh root@$VPS_HOST
cd ~/toca
export GITHUB_REPOSITORY=<owner>/<repositorio-em-minusculas>

bash scripts/deployment/release.sh rollback <sha-completa>
bash scripts/deployment/smoke-production.sh
```

Para conferir as imagens realmente ativas:

```bash
IMAGE_TAG="$(cat .deploy/current-sha)" \
GITHUB_REPOSITORY=<owner>/<repositorio-em-minusculas> \
docker compose -f docker-compose.prod.yml images
```

## Verificação pós-rollback

```bash
curl -fsS https://api.suitee.com.br/health
curl -fsS https://api.suitee.com.br/api/v1/health
curl -fsS https://app.suitee.com.br/ >/dev/null

docker compose -f docker-compose.prod.yml ps
bash scripts/deployment/release.sh status
```

Critérios para encerrar a mitigação:

1. smoke completo aprovado;
2. nenhum container em restart loop ou `unhealthy`;
3. logs sem `panic`/`fatal` novos;
4. `current-sha` corresponde ao alvo restaurado;
5. incidente e SHA defeituosa registrados.

## Migrations e dados

Rollback de imagem **não reverte migrations de banco**. Toda migration entregue pelo fluxo deve ser backward-compatible com pelo menos a release anterior. Se a release aplicou uma alteração destrutiva ou incompatível:

1. mantenha a mitigação da aplicação;
2. não execute SQL reverso improvisado;
3. acione o responsável pelo domínio e o DBA;
4. restaure/compense o schema com uma migration revisada e auditável;
5. trate perda ou corrupção de dados pelo plano de [Disaster Recovery](../dr.md).

## Escalation e pós-incidente

- Rollback automático falhou ou smoke continua vermelho: P0 e page imediato do tech lead/SRE.
- Rollback recuperou produção: manter P1 até validar métricas, filas e erros por 15 minutos.
- Sempre registrar SHA defeituosa, SHA restaurada, horário e causa observada.
- Abrir postmortem quando houve impacto ao cliente ou intervenção manual; usar o [template](../postmortem-template.md).
