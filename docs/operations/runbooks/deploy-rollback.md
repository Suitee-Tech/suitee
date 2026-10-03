# Runbook: deploy com falha e rollback

> Sintoma: pipeline de beta/produção falha durante build, readiness ou smoke; API ou frontend deixam de responder depois de uma release.
> Severidade: P0 quando há indisponibilidade ou corrupção funcional; P1 quando o rollback automático recuperou o serviço sem impacto relevante.

## Como o deploy funciona

O fluxo principal começa diretamente por SSH com `make deploy-beta` ou `make deploy-prod`. Quando o preflight lista migrations pendentes, ele para antes do build; depois da revisão, repita com `MIGRATION_APPROVAL_SHA=<sha>`, usando a SHA completa da própria release. Sem pendências, a variável fica vazia. A árvore executada é um `git archive` do commit, publicado sem sobrescrita em `.deploy/sources/<sha>`, e cada serviço próprio recebe essa tag imutável. O estado fica separado em `.deploy/beta` ou `.deploy/prod`.

> Produção usa `/root/toca`, `.env.prod`, projeto Compose `toca`, snapshot `.deploy/prod/docker-compose.prod.yml` e ledger `.deploy/prod/state`. O job de GitHub Actions que alterava a VPS foi removido até P0-05. CI/GHCR não é um caminho alternativo de deploy, mesmo se o `startup_failure` observado deixar de ocorrer.

O fluxo é:

1. exigir árvore totalmente limpa, tag igual ao `HEAD` e validar a aprovação quando informada;
2. adquirir `.deploy/<ambiente>/pipeline.lock`, exportar o commit com `git archive`, enviar para um diretório `incoming` único e publicar atomicamente o snapshot write-once `.deploy/sources/<sha>`; um replay compara integralmente paths, tipos, modes e conteúdo SHA-256 antes de reutilizar uma source existente;
3. executar desse snapshot, adquirir `.deploy/<ambiente>/deploy.lock`, rejeitar env symlink/permissivo/owner divergente e copiar o arquivo para um temporário `0600`; dotenv é dado literal e a mesma cópia alimenta Compose, gate e rollback automático;
4. validar Compose; gerar o manifesto SHA-256; comparar tanto `supabase_migrations.schema_migrations` quanto `ops.deployment_migration_checksums`; exigir histórico forward-only e executar dry-run;
5. derivar os serviços do Compose, construir as imagens próprias (15 de aplicação), baixar infraestrutura e congelar todos os image IDs em `local-images.tsv`; validar manifesto, disponibilidade e rollback da `current-sha` antes de SQL;
6. adquirir o advisory lock compartilhado, validar também o ID do container holder, persistir `apply-intent.sha256`, aplicar apenas migrations aprovadas e registrar checksums; após crash parcial, aceitar somente o prefixo ordenado das pendências;
7. registrar a SHA como `pending`, preservar a última SHA verificada e aplicar todas as imagens dessa SHA;
8. aguardar containers em `running` e healthchecks em `healthy`, então testar externamente gateway, core via gateway e frontend;
9. sob o mesmo advisory lock, verificar novamente manifesto, versões, checksums e dry-run vazio;
10. gravar `promoting-sha` sob o lock, solicitar sua liberação controlada e promover para `current` somente depois que o ACK `db-lock.released` corresponder a PID/container/run/release e `verified.sha256` coincidir com `apply.sha256`;
11. em falha, executar rollback de imagens somente se `pending-sha` ainda for a SHA desta execução; o schema nunca é revertido e o operador repete o smoke público depois da recuperação.

Internamente, as três fases do gate podem ser auditadas com `MIGRATION_STATE_DIR=.deploy/<ambiente>/migrations MIGRATION_DIR=supabase/migrations bash scripts/deployment/migration-gate.sh <preflight|apply|verify> <env-file> <sha>`. `hold-lock` é reservado ao orquestrador para manter a conexão do advisory lock. Use essa interface para diagnóstico, não para contornar `make deploy-*`, os locks ou a aprovação.

O estado de produção fica em `/root/toca/.deploy/prod/state/`:

| Arquivo | Significado |
|---|---|
| `current-sha` | release ativa que passou pelo último smoke |
| `previous-sha` | release verificada anterior, alvo do rollback manual sem argumento |
| `pending-sha` | release aplicada, ainda não promovida |
| `pending-previous-sha` | release segura a restaurar se a pendente falhar |
| `promoting-sha` | release verificada aguardando ACK/finalização da promoção |
| `releases/<sha>/docker-compose.prod.yml` | Compose preservado junto da release para rollback coerente |
| `releases/<sha>/compose-env-file.path` | caminho absoluto do dotenv administrado; não contém o segredo |
| `releases/<sha>/local-images.tsv` | serviço, referência e image ID exato de toda a stack, inclusive infraestrutura |

O snapshot fica em `/root/toca/.deploy/sources/<sha>/`. A evidência de migrations fica em `.deploy/prod/migrations/<sha>/`, incluindo manifesto/ledgers e `apply.sha256`/`verified.sha256`. `apply-intent.sha256` precede o push; `db-lock.owner` contém PID, container, run e release; `db-lock.release-request` e `db-lock.released` registram a transição controlada. O binding global `.deploy/prod/migrations/database-target.sha256` ancora usuário, host, porta e database entre releases; senha não entra no hash. Preserve tudo no incidente e não remova intenção/binding para forçar progresso.

## Triagem imediata

Não dispare outro deploy enquanto a execução atual estiver ativa ou em rollback. Verifique os três escopos antes de remover qualquer diretório aparentemente órfão:

| Lock | O que conferir |
|---|---|
| `.deploy/<ambiente>/pipeline.lock/owner` | tag e caminho `source`; cobre upload e todo o comando SSH remoto |
| `.deploy/<ambiente>/deploy.lock/owner` | PID, tag e snapshot de origem; cobre o orquestrador do ambiente |
| advisory lock PostgreSQL `(1937006964, 20260721)` | container `suitee-migration-lock-*` e `db-lock.owner`; cobre apply até preparar promoção, depois exige request/ACK da liberação e pode pertencer a outro ambiente |

Cada fase também usa `.deploy/<ambiente>/migrations/<sha>/gate.lock/owner` para não reescrever evidência simultaneamente. Confirme que o processo e o container proprietários terminaram antes de remover locks de arquivo. O advisory lock é liberado ao encerrar sua conexão; não execute `pg_advisory_unlock*` em outra sessão para forçar concorrência.

```bash
ssh root@$VPS_HOST
export DEPLOY_ROOT=/root/toca
cd "$DEPLOY_ROOT"
export COMPOSE_PROJECT_NAME=toca
export COMPOSE_FILE="$DEPLOY_ROOT/.deploy/prod/docker-compose.prod.yml"
export DEPLOY_STATE_DIR="$DEPLOY_ROOT/.deploy/prod/state"
export DEPLOY_ENV_STATE_DIR="$DEPLOY_ROOT/.deploy/prod"
export DEPLOY_IMAGE_MODE=local
export DEPLOY_ENV=prod
export GITHUB_REPOSITORY="${GITHUB_REPOSITORY:-suitee/local}"
export IMAGE_TAG="$(tr -d '\r\n' < "$DEPLOY_STATE_DIR/current-sha")"
export DEPLOY_SOURCE_DIR="$DEPLOY_ROOT/.deploy/sources/$IMAGE_TAG"
export COMPOSE_PROJECT_DIRECTORY="$DEPLOY_SOURCE_DIR"

bash "$DEPLOY_SOURCE_DIR/scripts/deployment/release.sh" status
docker compose --env-file "$DEPLOY_ROOT/.env.prod" --project-directory "$COMPOSE_PROJECT_DIRECTORY" -f "$COMPOSE_FILE" ps
docker compose --env-file "$DEPLOY_ROOT/.env.prod" --project-directory "$COMPOSE_PROJECT_DIRECTORY" -f "$COMPOSE_FILE" logs --tail=200
```

No log do pipeline SSH, confirme qual etapa falhou:

- `migration preflight`, `manifest` ou `dry-run`: aprovação, histórico local ou divergência no ledger; nenhuma imagem foi construída e nenhum SQL foi aplicado;
- `build <serviço>`: compilação/imagem local;
- `migration apply`: o build terminou, mas uma ou mais versões não puderam ser aplicadas; preserve `apply-intent.sha256`, não promova nem improvise SQL reverso; a repetição validará se o push avançou o ledger antes da falha;
- `migration verify`: o schema já pode ter avançado, porém o ledger ou o dry-run não corresponde à release; a promoção permanece bloqueada;
- `validando Compose` ou `aplicando release`: configuração, startup ou healthcheck;
- `smoke`: tráfego real via DNS/TLS/Traefik;
- `promote`: persistência do estado da release;
- `rollback`: SHA anterior ausente ou stack antiga sem saúde.

## Rollback automático

O trap automático lê `pending-sha` e só tenta rollback quando ela é exatamente a tag desta execução. Ele já recebe o token do `deploy.lock`; não replique a chamada interna manualmente.

Se `pending-sha` estiver ausente ou pertencer a outra tag, o trap registra que a falha ocorreu antes da própria release pendente e não toca na stack. Isso evita que uma falha de preflight/build/lock reverta uma release alheia. Quando autorizado, o script prefere `pending-previous-sha` e, fora de um deploy pendente, usa `previous-sha`. O rollback automático reutiliza o mesmo snapshot dotenv `0600` da execução, mesmo que o arquivo administrado tenha sido rotacionado durante o deploy. No modo direto (`DEPLOY_IMAGE_MODE=local`), reutiliza as imagens por SHA já construídas, recria a stack com o Compose write-once da release-alvo, espera readiness e só então atualiza o estado. A execução original permanece com falha mesmo quando a recuperação funciona. Nenhuma dessas operações modifica os ledgers de migrations/checksums ou executa SQL reverso.

O trap do deploy direto não repete o smoke público após o rollback. Assim que a execução terminar, rode `DEPLOY_ENV=prod bash "$DEPLOY_SOURCE_DIR/scripts/deployment/smoke-production.sh"`; se o smoke falhar, mantenha o incidente como P0.

No primeiro deploy gerenciado ainda não existe alvo automático. Uma `current-sha` legada sem snapshot Compose falha antes do SQL. Se só faltar `local-images.tsv`, o preflight congela os IDs dos containers atuais apenas quando todos estão `running` e `healthy/none`, retagueia por ambiente, publica o manifesto atomicamente e o valida; qualquer inconsistência bloqueia antes do apply.

## Rollback manual para a última release verificada

Use quando o problema foi detectado depois da promoção:

Nesse modo não há snapshot temporário vivo. `release.sh` lê `releases/<sha>/compose-env-file.path` e passa o dotenv administrado atual com `--env-file`; isso permite usar segredos rotacionados sem armazená-los no estado da release.

```bash
ssh root@$VPS_HOST
cd /root/toca
# Execute primeiro o bloco de variáveis da seção "Triagem imediata".

bash "$DEPLOY_SOURCE_DIR/scripts/deployment/release.sh" status
bash "$DEPLOY_SOURCE_DIR/scripts/deployment/release-with-lock.sh" prod rollback
DEPLOY_ENV=prod bash "$DEPLOY_SOURCE_DIR/scripts/deployment/smoke-production.sh"
```

## Rollback manual para uma SHA específica

Confirme antes que Compose, source atestada e `local-images.tsv` existem e que todos os IDs (aplicação e infraestrutura) continuam locais. O modo direto não usa GHCR como fallback de rollback. Uma SHA histórica incompleta não é alvo válido.

```bash
ssh root@$VPS_HOST
cd /root/toca
# Execute primeiro o bloco de variáveis da seção "Triagem imediata".

bash "$DEPLOY_SOURCE_DIR/scripts/deployment/release-with-lock.sh" prod rollback <sha-completa>
DEPLOY_ENV=prod bash "$DEPLOY_SOURCE_DIR/scripts/deployment/smoke-production.sh"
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

docker compose --env-file "$DEPLOY_ROOT/.env.prod" --project-directory "$COMPOSE_PROJECT_DIRECTORY" -f "$COMPOSE_FILE" ps
bash "$DEPLOY_SOURCE_DIR/scripts/deployment/release.sh" status
```

Critérios para encerrar a mitigação:

1. smoke completo aprovado;
2. nenhum container em restart loop ou `unhealthy`;
3. logs sem `panic`/`fatal` novos;
4. `current-sha` corresponde ao alvo restaurado;
5. incidente e SHA defeituosa registrados.

## Migrations e dados

Rollback de imagem **não reverte migrations de banco**. O deploy integrado aceita somente avanço de versão: preflight e verificação comparam o ledger remoto por versão e `ops.deployment_migration_checksums` por conteúdo. A migration bootstrap `20260721190000_deployment_migration_checksums.sql` semeia checksums do histórico revisado; depois dela, cada versão recebe checksum write-once. Toda migration entregue pelo fluxo deve ser backward-compatible com pelo menos a release anterior.

Interprete falhas de acordo com a fase:

- **preflight ou build:** o banco não foi alterado;
- **apply:** versões anteriores do mesmo lote podem já constar no ledger; pare, capture a evidência e crie uma migration corretiva forward-only;
- **verify, readiness ou smoke:** o schema pode já estar avançado; a promoção é bloqueada e apenas as imagens podem voltar à SHA anterior.

Se a release aplicou uma alteração destrutiva ou incompatível:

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
