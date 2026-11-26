# toca-comm

> Microserviço responsável por toda a comunicação da plataforma Suitee: mensagens em tempo real, e-mail transacional, WhatsApp (OpenWA) e notificações in-app.

## Responsabilidade

O toca-comm é o hub de comunicação do ecossistema. Ele gerencia **canais de mensagem** entre operadores e clientes (chat em tempo real via WebSocket), **envio de e-mail transacional** via Resend, e integração bidirecional com **WhatsApp** via OpenWA (Baileys). Cada tenant conecta o próprio número WhatsApp através de um fluxo de QR scan.

Os canais são criados automaticamente quando um negócio é aberto (`/comm/internal/channels/ensure`) ou quando o cliente inicia contato direto (`/comm/internal/channels/direct`). O sistema suporta mensagens com anexos, reações, edição, exclusão, pin de mensagens e canais, templates de mensagem, e marcação de leitura. O WebSocket (`/api/v1/ws`) entrega eventos em tempo real para o frontend.

O serviço também gerencia **notificações in-app** (push para o painel do operador) e **preferências de e-mail transacional** do usuário. Webhooks do OpenWA são protegidos por HMAC-SHA256 e rate limiting por IP.

## Endpoints principais

| Método | Rota | Permissão | Descrição |
|--------|------|-----------|-----------|
| `GET` | `/api/v1/channels` | `messages:read` | Listar canais do tenant |
| `POST` | `/api/v1/channels` | Autenticado (não-cliente) | Criar canal |
| `GET` | `/api/v1/channels/mine` | JWT | Meus canais (cliente e operador) |
| `GET` | `/api/v1/channels/:id/messages` | Participante | Mensagens do canal |
| `POST` | `/api/v1/channels/:id/messages` | Participante | Enviar mensagem |
| `POST` | `/api/v1/channels/:id/messages/upload` | Participante | Enviar anexo |
| `PATCH` | `/api/v1/channels/:id/messages/:messageId` | Participante | Editar mensagem |
| `DELETE` | `/api/v1/channels/:id/messages/:messageId` | Participante | Excluir mensagem |
| `POST` | `/api/v1/channels/:id/messages/:messageId/reactions` | Participante | Adicionar reação |
| `POST` | `/api/v1/channels/:id/read` | Participante | Marcar canal como lido |
| `GET` | `/api/v1/ws` | JWT | WebSocket em tempo real |
| `GET` | `/api/v1/notifications/inapp` | JWT | Notificações in-app |
| `GET` | `/api/v1/notifications/inapp/unread-count` | JWT | Contador de não lidas |
| `PUT` | `/api/v1/notifications/inapp/read-all` | JWT | Marcar todas como lidas |
| `GET` | `/api/v1/notifications/email-prefs` | JWT | Preferências de e-mail |
| `PUT` | `/api/v1/notifications/email-prefs` | JWT | Atualizar preferências de e-mail |
| `GET` | `/api/v1/comm/whatsapp/session` | `settings:manage_integrations` | Status da sessão OpenWA |
| `POST` | `/api/v1/comm/whatsapp/session` | `settings:manage_integrations` | Conectar número WhatsApp |
| `DELETE` | `/api/v1/comm/whatsapp/session` | `settings:manage_integrations` | Desconectar número WhatsApp |
| `GET` | `/api/v1/messages/search` | `messages:read` | Buscar mensagens |
| `POST` | `/api/v1/comm/internal/notifications/send` | Internal Key | Enviar e-mail/WhatsApp/SMS (interno) |
| `POST` | `/webhooks/openwa` | HMAC-SHA256 | Mensagens inbound WhatsApp |
| `POST` | `/webhooks/sms` | HMAC-SHA1 | Webhook de SMS (Zenvia) |

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|----------|-------------|-----------|
| `PORT` | Não | Porta do serviço (default `8086`) |
| `DATABASE_URI` | Sim | URI de conexão com o Postgres |
| `DATABASE_URI_SERVICE` | Não | URI para pool de serviço (BYPASSRLS) |
| `DATABASE_MAX_POOL_SIZE` | Não | Tamanho máximo do pool de conexões (default `5`) |
| `SUPABASE_URL` | Sim | URL do projeto Supabase |
| `SUPABASE_JWKS_URL` | Sim | URL do JWKS para validação de JWT |
| `RABBITMQ_URI` | Não | URI do RabbitMQ para eventos |
| `INTERNAL_API_KEY` | Sim | Chave para rotas internas |
| `FRONTEND_URL` | Não | URL do frontend |
| `PORTAL_URL` | Não | URL do portal do cliente |
| `EMAIL_FROM` | Não | Endereço de remetente dos e-mails |
| `RESEND_API_KEY` | Sim (produção) | Chave da API Resend para e-mail transacional |
| `STORAGE_PROVIDER` | Não | Provedor de storage para anexos (`supabase`, `s3`) |
| `S3_ENDPOINT` | Não | Endpoint S3/MinIO (quando `STORAGE_PROVIDER=s3`) |
| `S3_ACCESS_KEY` | Não | Access key S3 |
| `S3_SECRET_KEY` | Não | Secret key S3 |
| `OPENWA_BASE_URL` | Não | URL base do servidor OpenWA (vazio desabilita WhatsApp) |
| `OPENWA_API_KEY` | Não | Chave de API do OpenWA |
| `OPENWA_WEBHOOK_SECRET` | Sim (produção) | Secret HMAC-SHA256 para validar webhooks do OpenWA |
| `OPENWA_TIMEOUT_SECONDS` | Não | Timeout HTTP para chamadas ao OpenWA (default `15`) |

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

- **PostgreSQL** — canais, mensagens, notificações in-app e preferências de e-mail
- **RabbitMQ** — eventos de domínio recebidos e publicados
- **Supabase** — validação de JWT e storage de anexos
- **Resend** — envio de e-mail transacional
- **OpenWA (Baileys)** — canal bidirecional WhatsApp por tenant
- **MinIO / S3** — storage alternativo de anexos (desenvolvimento)

## Documentação relacionada

- [`docs/`](../docs/) — documentação geral da plataforma
