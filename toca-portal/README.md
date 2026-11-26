# toca-portal

> Microserviço responsável pela integração com portais imobiliários (ZAP, OLX, VivaReal, Chaves na Mão, ImovelWeb): geração de feeds XML, recepção de leads via webhook e sincronização de imóveis.

## Responsabilidade

O toca-portal gerencia as integrações da imobiliária com os principais portais imobiliários do mercado. Para cada portal, o tenant configura uma integração com suas credenciais; o serviço gera um feed XML no padrão esperado pelo portal (crawleado por bots como ZAP, OLX e VivaReal) e expõe um webhook público para receber leads gerados pelos portais.

Cada lead recebido via webhook é normalizado e encaminhado para o toca-crm (via chamada HTTP interna) para entrar no fluxo de atribuição da roleta. O serviço mantém um histórico de sincronizações (`SyncService`) e reage a eventos de atualização de imóveis (`property.updated`) para invalidar e regenerar o feed XML em cache.

Um scheduler interno dispara sincronizações periódicas para manter os feeds atualizados. As credenciais dos portais são armazenadas cifradas em Postgres (`PORTAL_CREDENTIALS_KEY` obrigatório em produção).

## Endpoints principais

| Método | Rota | Permissão | Descrição |
|--------|------|-----------|-----------|
| `GET` | `/api/v1/portals/feed/:token` | Público | Feed XML crawleado pelos portais (ZAP, OLX, VivaReal) |
| `POST` | `/api/v1/portals/webhook/:integrationID` | Público | Receber lead do portal imobiliário |
| `GET` | `/api/v1/integrations` | `settings:manage_integrations` | Listar integrações configuradas |
| `POST` | `/api/v1/integrations` | `settings:manage_integrations` | Criar nova integração com portal |
| `GET` | `/api/v1/integrations/:id` | `settings:manage_integrations` | Detalhar integração |
| `PUT` | `/api/v1/integrations/:id` | `settings:manage_integrations` | Atualizar integração |
| `DELETE` | `/api/v1/integrations/:id` | `settings:manage_integrations` | Remover integração |
| `POST` | `/api/v1/integrations/:id/sync` | `settings:manage_integrations` | Disparar sincronização manual |
| `GET` | `/api/v1/integrations/:id/syncs` | `settings:manage_integrations` | Histórico de sincronizações |
| `GET` | `/api/v1/integrations/:id/leads` | `settings:manage_integrations` | Leads recebidos pela integração |
| `GET` | `/api/v1/portal-stats/dashboard` | `settings:manage_integrations` | Dashboard de estatísticas dos portais |
| `GET` | `/api/v1/portal-stats/leads` | `settings:manage_integrations` | Leads por portal |

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `PORT` | Não | Porta do serviço (default `8089`) |
| `APP_ENV` | Não | Ambiente (`development`, `production`) |
| `APP_MODE` | Não | Modo Gin (`debug`, `release`) |
| `DATABASE_URI` | Sim | URI de conexão com o Postgres |
| `DATABASE_URI_SERVICE` | Não | URI para pool de serviço (BYPASSRLS) |
| `DATABASE_NAME` | Sim | Nome do banco (`toca_portal`) |
| `SUPABASE_URL` | Sim | URL do projeto Supabase |
| `SUPABASE_JWKS_URL` | Sim | URL do JWKS para validação de JWT |
| `RABBITMQ_URI` | Não | URI do RabbitMQ para eventos |
| `INTERNAL_API_KEY` | Sim | Chave para chamadas internas (ao toca-crm) |
| `PORTAL_CREDENTIALS_KEY` | **Sim (produção)** | Chave AES para cifrar credenciais de portais em repouso |
| `CORE_SERVICE_URL` | Não | URL do toca-core para busca de imóveis (default `http://localhost:8082`) |
| `CRM_SERVICE_URL` | Não | URL do toca-crm para criação de leads (default `http://localhost:8084`) |
| `FEED_BASE_URL` | Não | URL base para geração dos links do feed (default `http://localhost:8080`) |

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

- **PostgreSQL** — integrações, histórico de sincronizações, cache de feed e leads de portais
- **RabbitMQ** — eventos `property.updated` para invalidar e regenerar feeds
- **Supabase** — validação de JWT
- **toca-core** — busca e listagem de imóveis para compor o feed XML
- **toca-crm** — criação de leads recebidos dos portais (via chamada HTTP interna)
- **Portais imobiliários** — ZAP, OLX/Grupo ZAP, VivaReal, Chaves na Mão, ImovelWeb

## Documentação relacionada

- [`docs/`](../docs/) — documentação geral da plataforma
