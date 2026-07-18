# Runbook: deploy com falha e rollback

> Sintoma: pipeline de beta/produção falha durante build, readiness ou smoke; API ou frontend deixam de responder depois de uma release.
> Severidade: P0 quando há indisponibilidade ou corrupção funcional; P1 quando o rollback automático recuperou o serviço sem impacto relevante.

## Como o deploy funciona

O fluxo principal roda diretamente por SSH com `make deploy-beta` ou `make deploy-prod`. Cada serviço próprio recebe uma tag imutável derivada da SHA e é construído na VPS. O gerenciador mantém estado separado em `.deploy/beta/state` ou `.deploy/prod/state`; uma release pendente impede outro deploy concorrente no mesmo ambiente.

> Produção usa `/root/toca`, `.env.prod`, projeto Compose `toca`, snapshot `.deploy/prod/docker-compose.prod.yml` e ledger `.deploy/prod/state`. O workflow de GitHub Actions está versionado, mas indisponível por `startup_failure` antes dos jobs; a causa ainda não foi confirmada e seus defaults antigos não devem ser usados para operar esta stack.

O fluxo é:

1. validar o arquivo de ambiente e o Compose; migrations são aplicadas separadamente antes do deploy;
2. registrar a SHA como `pending` e preservar a última SHA verificada;
3. construir na VPS e aplicar todas as imagens dessa SHA;
4. aguardar containers em `running` e healthchecks em `healthy`;
5. testar, externamente, gateway, core via gateway e frontend;
6. promover a SHA para `current` somente após o smoke;
7. em qualquer falha após o passo 2, reaplicar automaticamente a última SHA verificada; no pipeline direto, o operador ainda precisa repetir o smoke público depois da recuperação.

O estado de produção fica em `/root/toca/.deploy/prod/state/`:

| Arquivo | Significado |
|---|---|
| `current-sha` | release ativa que passou pelo último smoke |
| `previous-sha` | release verificada anterior, alvo do rollback manual sem argumento |
| `pending-sha` | release aplicada, ainda não promovida |
| `pending-previous-sha` | release segura a restaurar se a pendente falhar |
| `releases/<sha>/docker-compose.prod.yml` | Compose preservado junto da release para rollback coerente |

## Triagem imediata

Não dispare outro deploy enquanto a execução atual estiver em rollback. O `pending-sha` bloqueia um segundo deploy gerenciado, mas uma intervenção manual concorrente ainda pode disputar containers.

```bash
ssh root@$VPS_HOST
cd /root/toca
set -a
. ./.env.prod
set +a
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-toca}"
export COMPOSE_FILE=.deploy/prod/docker-compose.prod.yml
export COMPOSE_PROJECT_DIRECTORY="$PWD"
export DEPLOY_STATE_DIR=.deploy/prod/state
export DEPLOY_IMAGE_MODE=local
export GITHUB_REPOSITORY="${GITHUB_REPOSITORY:-suitee/local}"
export IMAGE_TAG="$(tr -d '\r\n' < "$DEPLOY_STATE_DIR/current-sha")"

bash scripts/deployment/release.sh status
docker compose --project-directory "$PWD" -f "$COMPOSE_FILE" ps
docker compose --project-directory "$PWD" -f "$COMPOSE_FILE" logs --tail=200
```

No log do pipeline SSH, confirme qual etapa falhou:

- `build <serviço>`: compilação/imagem local;
- `validando Compose` ou `aplicando release`: configuração, startup ou healthcheck;
- `smoke`: tráfego real via DNS/TLS/Traefik;
- `promote`: persistência do estado da release;
- `rollback`: SHA anterior ausente ou stack antiga sem saúde.

## Rollback automático

Se existir qualquer `pending-sha` não promovida, o pipeline tenta executar:

```bash
bash scripts/deployment/release.sh rollback
```

O script prefere `pending-previous-sha` e, fora de um deploy pendente, usa `previous-sha`. No modo direto (`DEPLOY_IMAGE_MODE=local`), ele reutiliza as imagens por SHA já construídas na VPS, recria a stack, espera readiness e atualiza o estado apenas depois que os containers ficam saudáveis. A execução original permanece com falha mesmo quando a recuperação funciona, para que a release defeituosa não pareça bem-sucedida.

O trap do deploy direto não repete o smoke público após o rollback. Assim que a execução terminar, rode `DEPLOY_ENV=prod bash scripts/deployment/smoke-production.sh`; se o smoke falhar, mantenha o incidente como P0.

No primeiro deploy gerenciado ainda não existe uma SHA promovida. Nesse caso, o pipeline informa que não há alvo automático. Depois do primeiro deploy com smoke aprovado, os próximos passam a ter rollback automático.

## Rollback manual para a última release verificada

Use quando o problema foi detectado depois da promoção:

```bash
ssh root@$VPS_HOST
cd /root/toca
# Execute primeiro o bloco de variáveis da seção "Triagem imediata".

bash scripts/deployment/release.sh status
bash scripts/deployment/release.sh rollback
DEPLOY_ENV=prod bash scripts/deployment/smoke-production.sh
```

## Rollback manual para uma SHA específica

Confirme antes que o snapshot existe em `.deploy/prod/state/releases/<sha>/` e que as 15 imagens locais dessa SHA continuam disponíveis. O modo direto não baixa imagens do GHCR. Uma SHA histórica sem snapshot ou sem imagens locais não é um alvo válido até ser reconstruída e validada de forma controlada.

```bash
ssh root@$VPS_HOST
cd /root/toca
# Execute primeiro o bloco de variáveis da seção "Triagem imediata".

bash scripts/deployment/release.sh rollback <sha-completa>
DEPLOY_ENV=prod bash scripts/deployment/smoke-production.sh
```

Para conferir as imagens realmente ativas:

```bash
IMAGE_TAG="$(tr -d '\r\n' < .deploy/prod/state/current-sha)" \
docker compose --project-directory "$PWD" \
  -f .deploy/prod/docker-compose.prod.yml images
```

## Verificação pós-rollback

```bash
curl -fsS https://api.suitee.com.br/health
curl -fsS https://api.suitee.com.br/api/v1/health
curl -fsS https://app.suitee.com.br/ >/dev/null

docker compose --project-directory "$PWD" -f "$COMPOSE_FILE" ps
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
