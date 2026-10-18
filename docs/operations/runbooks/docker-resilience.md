# Runbook — resiliência do Docker (docker-guard)

## Contexto

As VPSs de beta e produção rodam Alpine Linux com OpenRC e Docker. Em 17/10/2026
as duas máquinas ficaram com o daemon parado após um shutdown/restart; no boot
seguinte o serviço `docker` não subiu e os containers permaneceram parados, o que
derrubou `app`/`api` até intervenção manual.

O `docker-guard` cobre esse cenário e a queda do daemon sem depender de ninguém
olhando o painel:

1. **daemon**: se `docker info` falha, faz `start` (serviço parado) ou `restart`
   (serviço travado) e espera até 60s pela API voltar;
2. **containers**: se o container sentinela (`toca-gateway`) não está rodando,
   executa `docker compose up -d --no-build` com
   `IMAGE_TAG=<current-sha>-<prod|beta>`;
3. **boot**: `/etc/local.d/10-docker-guard.start` roda o guard no boot;
4. **cron**: `/etc/crontabs/root` executa o guard a cada minuto;
5. **deploy**: se `deploy.lock`/`pipeline.lock` do ambiente estão ativos, o guard
   não age para não competir com um deploy em andamento.

O guard não reinicia a VPS: se a máquina estiver desligada ou suspensa no
provedor, é preciso ligar no hPanel. Para detectar esse caso, use monitoramento
externo (UptimeRobot/Better Stack) em `app` e `api/health` — veja
[monitoramento externo](../monitoring-external.md).

## Instalação

No host, como root:

```bash
scp scripts/deployment/docker-guard.sh scripts/deployment/install-docker-guard.sh root@<host>:/tmp/
ssh root@<host> 'sh /tmp/install-docker-guard.sh /tmp/docker-guard.sh prod'   # produção
ssh root@<host> 'sh /tmp/install-docker-guard.sh /tmp/docker-guard.sh beta'   # beta
```

O instalador é idempotente e grava:

| Arquivo | Função |
|---|---|
| `/usr/local/bin/docker-guard` | script executável |
| `/etc/docker-guard.conf` | projeto, diretório, compose, env, state, sufixo da tag, sentinela e prefixo dos locks |
| `/etc/local.d/10-docker-guard.start` | hook de boot |
| `/etc/crontabs/root` | linha `* * * * * /usr/local/bin/docker-guard` |

Ele também habilita `docker` no runlevel `boot` e `local`/`crond` no `default`.

## Configuração por ambiente

Produção (`/etc/docker-guard.conf`):

```ini
GUARD_PROJECT=suitee-prod
GUARD_DIR=/root/toca
GUARD_COMPOSE=/root/toca/.deploy/prod/docker-compose.prod.yml
GUARD_ENV=/root/toca/.env.prod
GUARD_STATE=/root/toca/.deploy/prod/state
GUARD_TAG_SUFFIX=-prod
GUARD_SENTINEL=toca-gateway
GUARD_LOCK_PREFIX=/root/toca/.deploy/prod
```

Beta:

```ini
GUARD_PROJECT=suitee-beta
GUARD_DIR=/root/toca-beta
GUARD_COMPOSE=/root/toca-beta/.deploy/beta/docker-compose.beta.yml
GUARD_ENV=/root/toca-beta/.env.beta
GUARD_STATE=/root/toca-beta/.deploy/beta/state
GUARD_TAG_SUFFIX=-beta
GUARD_SENTINEL=toca-gateway
GUARD_LOCK_PREFIX=/root/toca-beta/.deploy/beta
```

A tag da release **inclui o sufixo do ambiente** (`release.sh` usa
`ACTIVE_IMAGE_TAG="${tag}-${DEPLOY_ENV}"`). O guard replica esse comportamento.

## Verificação

```bash
rc-service docker status
rc-service crond status
rc-update show | grep -E 'docker|local|crond'
cat /etc/docker-guard.conf
tail -20 /var/log/docker-guard.log
```

Teste sem impacto (daemon e containers já saudáveis):

```bash
/usr/local/bin/docker-guard; echo "exit=$?"
```

## Testes de recuperação (beta)

Já executados e aprovados em 18/10/2026:

1. **Docker parado** — `rc-service docker stop`; guard iniciou o daemon em 5s e os
   25 containers voltaram.
2. **Daemon morto** — `kill -9 $(pidof dockerd)`; o `supervise-daemon` reiniciou o
   daemon e o guard subiu o compose, restaurando os containers.
3. **Reboot do host** — host voltou em ~30s, o hook de boot subiu o daemon em 5s e
   os containers voltaram; `app-beta` e `api-beta/health` responderam 200.

Em produção, a recuperação do daemon e o caminho de `docker compose up` foram
validados em 18/10/2026. Um reboot de produção deve ser feito em janela
acordada, com o mesmo checklist.

## Troubleshooting

- **`docker compose up` falha**: confira `docker images | grep <sha>` e se a tag
  é `<sha>-prod`/`<sha>-beta`; veja o erro em `/var/log/docker-guard.log`.
- **Guard não age**: pode haver `deploy.lock`/`pipeline.lock` ativo (comportamento
  esperado). Se o lock estiver órfão, confirme o `pid=` do `owner`, encerre o
  processo se necessário e remova o diretório do lock.
- **Sem espaço em disco**: `docker compose up` falha; limpe imagens antigas
  (`docker image prune`) antes.
- **VPS desligada/suspensa**: o guard local não resolve; ligue no hPanel e
  verifique a causa (pagamento, manutenção, reboot).

## Limitações

- O guard não substitui monitoramento externo: se a VPS inteira cair, ele também
  está fora.
- O guard não altera a release; ele apenas sobe a release já promovida
  (`current-sha`).
- Durante um deploy, o guard se abstém; se o host reiniciar no meio do deploy,
  siga o runbook de deploy/rollback em vez de deixar o guard decidir.
