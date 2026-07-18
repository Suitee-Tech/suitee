# Acesso à Produção (VPS Hostinger)

Este guia cobre o acesso do dia-a-dia ao ambiente de produção descrito em [hostinger.md](../deployment/hostinger.md).

## Pré-requisitos

- IP/host da VPS e usuário de SSH (ex.: `root@<VPS_HOST>`)
- Chave SSH com acesso à VPS
- Segredos de aplicação no arquivo `/root/toca/.env.prod`; o GitHub Environment, quando disponível, guarda apenas credenciais de infraestrutura do workflow

## Conexão SSH

```bash
ssh root@<VPS_HOST>
```

Após logar:

```bash
cd /root/toca
set -a
. ./.env.prod
set +a
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-toca}"
export COMPOSE_FILE=.deploy/prod/docker-compose.prod.yml
export DEPLOY_STATE_DIR=.deploy/prod/state
export IMAGE_TAG="$(tr -d '\r\n' < "$DEPLOY_STATE_DIR/current-sha")"

docker compose --project-directory "$PWD" -f "$COMPOSE_FILE" ps
bash scripts/deployment/release.sh status
```

Mantenha essas variáveis na sessão SSH. Sem `DEPLOY_STATE_DIR`, `release.sh` consultaria o ledger default `.deploy/`, que não representa o deploy direto de produção.

## Serviços públicos (acesso direto)

| Serviço | URL |
|---|---|
| Frontend | https://app.suitee.com.br |
| API Gateway | https://api.suitee.com.br |
| Grafana | https://grafana.suitee.com.br |

## Banco e Storage (Supabase)

Em produção, o banco e o storage são providos pelo Supabase:

- **DB (Postgres)**: acessar via Supabase Dashboard / connection string (`SUPABASE_DB_URL` / `DATABASE_URI_SERVICE`)
- **Storage**: Supabase Storage (buckets/policies via dashboard e migrations)

## Serviços internos e observabilidade

Redis, RabbitMQ, Prometheus e Loki não publicam portas no host no Compose de produção. Nomes como `redis` e `rabbitmq` só são resolvidos dentro da rede Docker, portanto não use `ssh -L ...:redis:...` a partir do host.

Para triagem por CLI:

```bash
docker exec toca-redis redis-cli ping
docker exec toca-rabbitmq rabbitmq-diagnostics -q ping
docker inspect --format '{{.Name}} running={{.State.Running}}' \
  toca-prometheus toca-loki toca-promtail
```

O Jaeger publica `16686` no host e pode ser acessado por túnel local:

```bash
ssh -N -L 16686:127.0.0.1:16686 root@<VPS_HOST>
```

Use Grafana pelo endpoint público protegido. Para abrir outra UI interna no navegador, crie um acesso temporário controlado; não publique portas no firewall durante uma triagem.

## Operações comuns

```bash
cd /root/toca
docker compose --project-directory "$PWD" -f "$COMPOSE_FILE" logs -f gateway
docker compose --project-directory "$PWD" -f "$COMPOSE_FILE" restart gateway
```
