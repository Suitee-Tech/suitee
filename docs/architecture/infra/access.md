# Documentação de acesso à infraestrutura em produção (Hostinger VPS)

## Context

Hoje a doc de deploy ([docs/deployment/hostinger.md](docs/deployment/hostinger.md)) cobre o setup inicial da VPS e o fluxo de CI/CD, mas **não existe um guia prático para o dia-a-dia** — como o usuário deve fazer SSH, abrir túneis para os serviços internos (Mongo/Redis/RabbitMQ/Prometheus), acessar o Grafana, rodar backups e ler logs.

A arquitetura atual expõe publicamente apenas 4 subdomínios via Traefik (`app`, `api`, `grafana`, `media` em `suitee.com.br`). MongoDB, Redis, RabbitMQ, Prometheus e Loki **não têm portas abertas ao mundo** — precisam ser acessados via **SSH tunnel**. MinIO e Jaeger expõem portas no host (9000/9001 e 16686/4317), mas o firewall iptables só libera 22/80/443, então na prática também dependem de túnel.

O usuário precisa de um guia direto, em português, para conectar-se a cada serviço, que ficará em `docs/operations/access-production.md` (nova pasta operacional, separada do setup de deploy).

## Arquivo a criar

- `docs/operations/access-production.md` — novo arquivo (a pasta `docs/operations/` ainda não existe, será criada junto)

## Estrutura do documento (seções)

1. **Pré-requisitos**
   - Chave SSH pública cadastrada em `~/.ssh/authorized_keys` no VPS (mesma chave do secret `VPS_SSH_PRIVATE_KEY` ou chave pessoal adicional)
   - Variáveis para preencher: `VPS_HOST` (IP), `VPS_USER=root`
   - Credenciais: `RABBITMQ_DEFAULT_USER` (default `toca_mq_user`), `RABBITMQ_DEFAULT_PASS`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` — todos armazenados como GitHub Secrets e presentes no `.env` em `~/toca/.env` no VPS
   - Observação: sem os valores dos secrets em mãos, recuperar via `ssh root@$VPS_HOST 'cat ~/toca/.env | grep ^VAR='`

2. **Conexão SSH básica**
   - `ssh root@<IP_DO_VPS>`
   - Recomendação de entrada em `~/.ssh/config` para virar `ssh toca-prod`
   - Dica: após logar, `cd ~/toca && docker compose -f docker-compose.prod.yml ps` para ver o estado geral

3. **Serviços públicos (acesso direto pelo navegador)**

   | Serviço | URL | Autenticação |
   |---|---|---|
   | Frontend | `https://app.suitee.com.br` | Login normal da aplicação |
   | API Gateway | `https://api.suitee.com.br` | JWT via login (ou headers nas chamadas) |
   | Grafana | `https://grafana.suitee.com.br` | **Basic Auth** (user/senha do htpasswd em `GRAFANA_BASIC_AUTH_USERS`) + **IP whitelist** (`GRAFANA_ALLOWED_IPS`). Após passar, login do Grafana: `GRAFANA_ADMIN_USER`/`GRAFANA_ADMIN_PASSWORD` |
   | ImgProxy | `https://media.suitee.com.br` | Assinatura de URL (gerada pelos serviços) |
   | Gateway /metrics | `https://api.suitee.com.br/metrics` | Basic Auth (`GATEWAY_METRICS_BASIC_AUTH_USERS`) + IP whitelist (`GATEWAY_METRICS_ALLOWED_IPS`) |

   - **Atenção IP whitelist**: se o IP do usuário mudar (troca de rede, operadora móvel), Grafana e `/metrics` retornam 403. Nesses casos: atualizar o secret `GRAFANA_ALLOWED_IPS` (CIDR) no GitHub e redeployar, **ou** usar o modo alternativo via túnel SSH descrito mais abaixo.

4. **Acesso via túnel SSH (serviços internos)**

   Padrão geral — rodar na máquina local:
   ```bash
   ssh -N -L <porta_local>:<container>:<porta_container> root@$VPS_HOST
   ```

   | Serviço | Comando de túnel | Como conectar depois |
   |---|---|---|
   | **MongoDB** | `ssh -N -L 27017:mongo:27017 root@$VPS_HOST` | `mongosh "mongodb://localhost:27017/?directConnection=true"` — ver seção 5 |
   | **Redis** | `ssh -N -L 6379:redis:6379 root@$VPS_HOST` | `redis-cli -h 127.0.0.1 -p 6379` |
   | **RabbitMQ (AMQP)** | `ssh -N -L 5672:rabbitmq:5672 root@$VPS_HOST` | URI: `amqp://$RABBITMQ_USER:$RABBITMQ_PASS@localhost:5672/` |
   | **RabbitMQ Management UI** | `ssh -N -L 15672:rabbitmq:15672 root@$VPS_HOST` | Navegador: `http://localhost:15672` (login `toca_mq_user` / `$RABBITMQ_DEFAULT_PASS`) |
   | **MinIO Console** | `ssh -N -L 9001:minio:9001 root@$VPS_HOST` | `http://localhost:9001` (login `$MINIO_ROOT_USER` / `$MINIO_ROOT_PASSWORD`) |
   | **MinIO API (S3)** | `ssh -N -L 9000:minio:9000 root@$VPS_HOST` | `aws --endpoint-url http://localhost:9000 s3 ls` |
   | **Prometheus** | `ssh -N -L 9090:prometheus:9090 root@$VPS_HOST` | `http://localhost:9090` |
   | **Loki** | `ssh -N -L 3100:loki:3100 root@$VPS_HOST` | `curl http://localhost:3100/ready` |
   | **Jaeger UI** | `ssh -N -L 16686:jaeger:16686 root@$VPS_HOST` | `http://localhost:16686` |
   | **Grafana (bypass IP whitelist)** | `ssh -N -L 3000:grafana:3000 root@$VPS_HOST` | `http://localhost:3000` — pula o Traefik inteiro |

   - Flag `-N` = não abre shell, só forward. Ctrl+C encerra.
   - Para rodar múltiplos túneis ao mesmo tempo, usar bloco `LocalForward` em `~/.ssh/config`.
   - Template de `~/.ssh/config` será incluído pronto para copiar.

5. **MongoDB: cheat-sheet de conexão**
   - URI para `mongosh`/Compass após abrir túnel: `mongodb://localhost:27017/?directConnection=true`
   - `directConnection=true` é essencial — sem ele o driver tenta resolver o nome `mongo` do replica set e falha
   - Cada microsserviço usa um database separado (conforme `docker-compose.prod.yml`):
     - `toca_auth`, `toca_core`, `toca_financial`, `toca_crm`, `toca_deal`, `toca_comm`, `toca_ops`, `toca_calendar`, `toca_portal`
   - MongoDB Compass: string completa → conecta → visualizar dbs
   - Comandos úteis no `mongosh`:
     - `show dbs`
     - `use toca_core` → `show collections`
     - `rs.status()` para ver estado do replica set

6. **Operações no VPS (logs, restart, backup)**

   Sempre começar com `cd ~/toca` após o SSH.

   **Inspecionar:**
   ```bash
   docker compose -f docker-compose.prod.yml ps           # estado de todos containers
   docker compose -f docker-compose.prod.yml logs -f gateway   # logs ao vivo
   docker logs -f traefik                                 # logs do proxy (útil para SSL)
   docker stats                                           # CPU/RAM em tempo real
   ```

   **Restart:**
   ```bash
   docker compose -f docker-compose.prod.yml restart gateway    # reinicia um serviço
   docker compose -f docker-compose.prod.yml up -d              # aplica qualquer mudança de compose
   ```

   **Backup:**
   - MinIO: `bash scripts/backup-minio.sh` (já existe no repositório)
   - MongoDB (manual, dentro do container):
     ```bash
     docker exec toca-mongo mongodump --archive=/tmp/backup.archive --gzip
     docker cp toca-mongo:/tmp/backup.archive ./mongo-backup-$(date +%F).archive
     ```
   - Volumes persistidos em `/var/lib/docker/volumes/<nome>/_data` — apontar para incluir em rotina externa de backup caso exista.

   **Localização dos volumes (referência):** `mongo_data`, `redis_data`, `rabbitmq_data`, `minio_data`, `uploads_data`, `prometheus_data`, `grafana_data`, `loki_data`, `letsencrypt_data` — prefixados com `toca_` pelo Docker Compose.

7. **Troubleshooting rápido**
   - **403 no Grafana** → IP mudou; atualizar `GRAFANA_ALLOWED_IPS` no GitHub e redeploy, ou usar túnel SSH direto (linha final da tabela da seção 4)
   - **SSH recusando conexão** → conferir se chave pública está em `~/.ssh/authorized_keys` do `root@VPS`
   - **Túnel abre mas conexão ao DB falha** → provavelmente outra coisa já usa a porta local; trocar `27017` por `37017` no lado esquerdo do `-L`
   - **`rs.status()` retorna `NotYetInitialized`** → rodar `docker compose -f docker-compose.prod.yml up -d mongo-init` para re-executar a inicialização do replica set
   - Para troubleshooting de SSL/Traefik, ver seção 7 de [docs/deployment/hostinger.md](docs/deployment/hostinger.md)

## Arquivos de referência consultados (não serão modificados)

- [docker-compose.prod.yml](docker-compose.prod.yml) — fonte da verdade de portas, nomes de container, env vars
- [docs/deployment/hostinger.md](docs/deployment/hostinger.md) — setup inicial do VPS (link cruzado no doc novo)
- [docs/deployment/secrets-management.md](docs/deployment/secrets-management.md) — origem dos valores de credenciais
- [scripts/backup-minio.sh](scripts/backup-minio.sh) — backup já pronto, referenciado no doc
- [.env.example](.env.example) — lista completa de variáveis (não vou duplicar, só referenciar)

## Verificação (após implementação)

1. `ls docs/operations/access-production.md` — confirma que o arquivo existe
2. Abrir o arquivo e validar que:
   - Todos os comandos SSH estão formatados como blocos de código
   - Tabela de serviços internos tem 10 linhas (Mongo, Redis, RabbitMQ AMQP, RabbitMQ UI, MinIO Console, MinIO API, Prometheus, Loki, Jaeger, Grafana bypass)
   - Links internos para `docs/deployment/hostinger.md` funcionam
3. Ler o doc como se fosse um novo dev e validar que é possível conectar ao Mongo sem perguntar nada externo
4. Opcional: testar um túnel real (`ssh -N -L 27017:mongo:27017 root@<IP>` + `mongosh mongodb://localhost:27017/?directConnection=true`) para garantir que as instruções funcionam de ponta a ponta