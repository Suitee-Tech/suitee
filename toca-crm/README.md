# toca-crm

> Microserviço responsável pelo CRM: gestão de leads, corretores, roleta de atribuição, SLA de atendimento e relacionamento com clientes.

## Responsabilidade

O toca-crm é o núcleo do funil de captação de clientes da plataforma. Ele gerencia o ciclo completo do lead: recepção (via webhook dos portais imobiliários ou criação manual), atribuição automática a corretores via roleta round-robin, acompanhamento de SLA de primeiro contato, qualificação, agendamento de visitas, e conversão em cliente.

A roleta de atribuição é configurável por tenant e opera de forma durável via RabbitMQ: ao receber o evento `lead.created`, o serviço atribui automaticamente um corretor disponível respeitando horário comercial e regras de alçada. Workers de background monitoram SLA de aceitação e primeiro contato, redirecionando leads não atendidos dentro dos prazos configurados.

O serviço também expõe um portal do cliente (`/client-portal`) onde o usuário com papel `cliente` consulta o próprio lead, imóveis recomendados pelo corretor, solicita visitas e abre canal de comunicação direto. Suporta ainda parcerias entre imobiliárias (`/partnerships/shared/leads`) e exportação assíncrona de leads em CSV.

## Endpoints principais

| Método | Rota | Permissão | Descrição |
|--------|------|-----------|-----------|
| `GET` | `/api/v1/leads` | `leads:read` | Listar leads do tenant |
| `POST` | `/api/v1/leads` | `leads:write` | Criar lead |
| `GET` | `/api/v1/leads/:id` | `leads:read` | Buscar lead por ID |
| `PUT` | `/api/v1/leads/:id` | `leads:write` | Atualizar lead |
| `POST` | `/api/v1/leads/:id/first-contact` | `leads:write` | Registrar primeiro contato |
| `POST` | `/api/v1/leads/:id/disqualify` | `leads:write` | Desqualificar lead |
| `POST` | `/api/v1/leads/:id/convert` | `leads:write` | Converter lead em cliente |
| `POST` | `/api/v1/leads/:id/invite` | `leads:write` | Convidar cliente para o portal |
| `GET` | `/api/v1/leads/:id/matched-properties` | `leads:read` | Imóveis compatíveis com interesse do lead |
| `GET` | `/api/v1/leads/roulette` | `leads:view_roulette` | Config da roleta de atribuição |
| `PUT` | `/api/v1/leads/roulette` | `leads:configure_roulette` | Atualizar configuração da roleta |
| `POST` | `/api/v1/leads/export` | `leads:import_export` | Exportar leads em CSV (async) |
| `GET` | `/api/v1/brokers` | Autenticado | Listar corretores |
| `POST` | `/api/v1/brokers` | `brokers:write` | Cadastrar corretor |
| `GET` | `/api/v1/brokers/:id/performance` | `brokers:read` | Performance do corretor |
| `GET` | `/api/v1/customers/:id/summary` | `customers:read` | Resumo do cliente |
| `GET` | `/api/v1/client-portal/overview` | `cliente` (JWT) | Overview do portal do cliente |
| `POST` | `/api/v1/client-portal/leads/:id/visit-request` | `cliente` (JWT) | Solicitar visita |
| `GET` | `/api/v1/partnerships/shared/leads` | `shared_content:read` | Leads compartilhados (parcerias) |

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `PORT` | Não | Porta do serviço (default `8084`) |
| `APP_ENV` | Não | Ambiente (`development`, `production`) |
| `APP_MODE` | Não | Modo Gin (`debug`, `release`) |
| `DATABASE_URI` | Sim | URI de conexão com o Postgres |
| `DATABASE_URI_SERVICE` | Não | URI para pool de serviço (BYPASSRLS) |
| `DATABASE_NAME` | Sim | Nome do banco (`toca_crm`) |
| `SUPABASE_URL` | Sim | URL do projeto Supabase |
| `SUPABASE_JWKS_URL` | Sim | URL do JWKS para validação de JWT |
| `RABBITMQ_URI` | Não | URI do RabbitMQ para eventos |
| `INTERNAL_API_KEY` | Sim | Chave para rotas internas |

## Como rodar localmente

```bash
cp env.example .env
make run
```

## Testes

```bash
make test
```

## Dependências externas

- **PostgreSQL** — leads, corretores, roleta, histórico de atribuição e audit trail
- **RabbitMQ** — eventos `lead.created` (atribuição), `deal.contract.signed` (conversão), `property.captured` (promoção a cliente), `appointment.created` (sincronia de visitas)
- **Supabase** — validação de JWT
- **toca-core** — busca de imóveis disponíveis para cruzamento inteligente
- **toca-calendar** — agendamento de visitas no calendário do corretor
- **toca-comm** — notificações de primeiro contato via WhatsApp/e-mail

## Documentação relacionada

- [`docs/`](../docs/) — documentação geral da plataforma
