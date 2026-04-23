# Acesso à Produção (VPS Hostinger)

Este guia cobre o acesso do dia-a-dia ao ambiente de produção descrito em [hostinger.md](file:///Users/macbookair/toca/docs/deployment/hostinger.md).

## Pré-requisitos

- IP/host da VPS e usuário de SSH (ex.: `root@<VPS_HOST>`)
- Chave SSH com acesso à VPS
- Secrets usados em produção (mantidos no GitHub Secrets e no `.env` do deploy)

## Conexão SSH

```bash
ssh root@<VPS_HOST>
```

Após logar:

```bash
cd ~/toca
docker compose -f docker-compose.prod.yml ps
```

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

## Acesso via túnel SSH (serviços internos)

Padrão geral (rodar na máquina local):

```bash
ssh -N -L <porta_local>:<container>:<porta_container> root@<VPS_HOST>
```

| Serviço | Túnel | Como acessar |
|---|---|---|
| Redis | `ssh -N -L 6379:redis:6379 root@<VPS_HOST>` | `redis-cli -h 127.0.0.1 -p 6379` |
| RabbitMQ (AMQP) | `ssh -N -L 5672:rabbitmq:5672 root@<VPS_HOST>` | `amqp://<user>:<pass>@localhost:5672/` |
| RabbitMQ UI | `ssh -N -L 15672:rabbitmq:15672 root@<VPS_HOST>` | http://localhost:15672 |
| Prometheus | `ssh -N -L 9090:prometheus:9090 root@<VPS_HOST>` | http://localhost:9090 |
| Loki | `ssh -N -L 3100:loki:3100 root@<VPS_HOST>` | `curl http://localhost:3100/ready` |
| Jaeger UI | `ssh -N -L 16686:jaeger:16686 root@<VPS_HOST>` | http://localhost:16686 |
| Grafana (bypass Traefik) | `ssh -N -L 3000:grafana:3000 root@<VPS_HOST>` | http://localhost:3000 |

## Operações comuns

```bash
cd ~/toca
docker compose -f docker-compose.prod.yml logs -f gateway
docker compose -f docker-compose.prod.yml restart gateway
```

