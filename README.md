# Suitee Platform

Este é o repositório do projeto Suitee, uma plataforma de gestão imobiliária baseada em microsserviços.

## Estrutura do Projeto

O projeto segue uma arquitetura de microsserviços orquestrada via Docker Compose.

- **Gateway** (:8080): Ponto de entrada único.
- **Auth Service** (:8081): Autenticação e Gestão de Usuários.
- **Core Service** (:8082): Domínio Imobiliário (Propriedades, Contas).
- **Financial Service** (:8083): Gestão de Comissões e Pagamentos.
- **CRM Service** (:8084): Gestão de Leads e Atendimento.
- **Deal Service** (:8085): Gestão de Propostas e Contratos.
- **Comm Service** (:8086): Notificações (Email, SMS).

## Como Rodar

### Pré-requisitos
- Docker
- Docker Compose
- Go 1.25+ (para desenvolvimento local)
- Make (opcional, mas recomendado)

### Configuração Inicial

1. Copie o arquivo de exemplo de variáveis de ambiente:
   ```bash
   cp .env.example .env
   ```
2. Edite o arquivo `.env` conforme necessário (ex: altere senhas e portas).

### Comandos Rápidos

Use o `Makefile` para facilitar a execução:

```bash
# Iniciar todos os serviços
make run

# (Opcional) Subir o frontend em Docker (porta 3000 por padrão)
make run-frontend

# Parar todos os serviços
make stop

# Ver logs
make logs

# Rodar testes E2E (requer que o stack esteja rodando)
make test-e2e

# Limpar volumes e containers
make clean
```

### Endpoints Principais

Acesse via Gateway (http://localhost:8080):

- **Health Check**: `GET /health`
- **Auth**: `/api/v1/auth/...`
- **Core**: `/api/v1/properties`, `/api/v1/health`
- **CRM**: `/api/v1/leads`
- **Financial**: `/api/v1/commissions`
- **Deal**: `/api/v1/deals`
- **Comm**: `/api/v1/notifications`

### Frontend (Toka)

O frontend fica em `./toka` e pode rodar de duas formas:

- **Local (Vite)**: `cd toka && pnpm install && pnpm dev` (padrão `http://localhost:5173`)
- **Docker (opcional)**: `make run-frontend` (padrão `http://localhost:3000`, com proxy para `/api` e `/uploads`)

## Documentação

A documentação completa da plataforma (arquitetura, deploy, testes, etc.) foi movida e reorganizada.
👉 **[Acesse a Documentação Completa (Índice)](./docs/README.md)**

Principais tópicos:
- 🏗️ **[Arquitetura](./docs/architecture/system-overview.md)**
- 🚀 **[Deployment na Hostinger](./docs/deployment/hostinger.md)**
- 💻 **[Desenvolvimento e Testes](./docs/development/testing.md)**
- 🏢 **[Domínio e Produto](./docs/product/plataforma-suite-imobiliarias.md)**

## Acesso a Painéis e Ferramentas

Documentação de acesso aos serviços de infraestrutura e monitoramento rodando no Docker.

### RabbitMQ Management
Interface para gerenciamento de filas e exchanges.
- **URL**: [http://localhost:15672](http://localhost:15672)
- **Credenciais**: Consulte `RABBITMQ_DEFAULT_USER` e `RABBITMQ_DEFAULT_PASS` no arquivo `.env` (padrão: `guest`/`guest` em dev).
- **Porta AMQP**: `5672` (para conexão de aplicações)

### MongoDB
Banco de dados NoSQL utilizado pelos serviços.
- **Connection String**: Consulte `DATABASE_URI` no arquivo `.env`.
- **Host**: `localhost`
- **Porta**: `27017`
- **Ferramentas Recomendadas**: [MongoDB Compass](https://www.mongodb.com/products/compass), Studio 3T

### Redis
Cache e armazenamento em memória.
- **Connection String**: Consulte `REDIS_URI` no arquivo `.env`.
- **Host**: `localhost`
- **Porta**: `6379`
- **Ferramentas Recomendadas**: [Redis Insight](https://redis.com/redis-enterprise/redis-insight/), `redis-cli`

## Documentação da API (Swagger)

A documentação Swagger está disponível individualmente em cada serviço:

- **Auth Service**: [http://localhost:8081/api/v1/swagger/index.html](http://localhost:8081/api/v1/swagger/index.html)
- **Core Service**: [http://localhost:8082/api/v1/swagger/index.html](http://localhost:8082/api/v1/swagger/index.html)
- **Financial Service**: [http://localhost:8083/api/v1/swagger/index.html](http://localhost:8083/api/v1/swagger/index.html)
- **CRM Service**: [http://localhost:8084/api/v1/swagger/index.html](http://localhost:8084/api/v1/swagger/index.html)
- **Deal Service**: [http://localhost:8085/api/v1/swagger/index.html](http://localhost:8085/api/v1/swagger/index.html)
- **Comm Service**: [http://localhost:8086/api/v1/swagger/index.html](http://localhost:8086/api/v1/swagger/index.html)

**Nota**: O Gateway (porta 8080) não expõe a documentação Swagger agregada. Acesse diretamente pela porta do serviço.

## Desenvolvimento

Para adicionar uma nova funcionalidade:
1. Identifique o serviço responsável.
2. Crie a entidade de domínio e repositório.
3. Exponha via Handler/Router.
4. Atualize o `docker-compose.yml` se houver novas variáveis de ambiente.
5. Verifique o roteamento no Gateway.
