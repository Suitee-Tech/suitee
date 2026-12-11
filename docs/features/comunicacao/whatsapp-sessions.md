# WhatsApp Sessions (OpenWA Integration)

## Visão Geral

O `toca-comm` integra com o [OpenWA](https://openwa.dev/) (implementação Baileys do protocolo WhatsApp) para permitir que imobiliárias conectem seu número de WhatsApp à plataforma. A integração é **multi-tenant**: cada tenant tem exactamente uma sessão (mapeamento 1:1 `sessionID no OpenWA = tenantID do sistema`).

O estado da sessão é persistido em `comm.whatsapp_sessions` para sobreviver a reinicializações do container. Eventos de mudança de estado são registrados em `comm.whatsapp_session_events` (append-only, histórico de auditoria).

> **Substituição do webhook Meta WhatsApp:** A integração com a API oficial do Meta (Issue #443) foi descontinuada e removida. O canal bidirecional agora usa exclusivamente OpenWA/Baileys.

---

## Pré-requisitos

- `OPENWA_BASE_URL` configurado apontando para a instância OpenWA (padrão no Compose: `http://openwa:2785`)
- `OPENWA_API_KEY` configurado com a chave admin do OpenWA (`>= 32` chars; mapeada para `API_MASTER_KEY` no container `openwa`, já pré-configurada em dev local)
- `OPENWA_WEBHOOK_SECRET` para validação de assinatura HMAC-SHA256 dos webhooks inbound (`>= 16` chars, já pré-configurado em dev local)

Sem `OPENWA_BASE_URL`, todos os endpoints retornam `503 Service Unavailable` com `status: "NOT_CONFIGURED"`.

---

## Endpoints (via Gateway)

Todas as rotas passam pelo gateway em `/api/v1/comm/whatsapp/session*` → `toca-comm:8086`.

| Método | Path | Descrição |
|--------|------|-----------|
| `GET`    | `/api/v1/comm/whatsapp/session`        | Retorna o status atual da sessão do tenant |
| `POST`   | `/api/v1/comm/whatsapp/session`        | Cria ou reconecta a sessão; retorna QR (202) ou status (200) |
| `DELETE` | `/api/v1/comm/whatsapp/session`        | Desconecta e remove a sessão do tenant |
| `GET`    | `/api/v1/comm/whatsapp/session/events` | Histórico paginado de eventos (`limit`, `offset`) |

**Autenticação:** JWT + permissão `settings:manage_integrations`. Role `cliente` bloqueado (`RejectFunctionalRole`).

**Webhook inbound (OpenWA → toca-comm):** `POST /api/v1/webhooks/openwa` — sem JWT, protegido por HMAC-SHA256 (`X-OpenWA-Signature`), rate limit 120 req/min por IP.

---

## Fluxo de Sessão

```
Tenant clica "Conectar WhatsApp"
        │
        ▼
POST /api/v1/comm/whatsapp/session
        │
        ├─ OpenWA ainda não iniciada → cria sessão no OpenWA
        │       └─ status: QR_READY → retorna 202 + QR code base64
        │
        └─ OpenWA já conectada → retorna 200 + status CONNECTED

Tenant escaneia QR com celular
        │
        ▼
OpenWA detecta conexão → chama webhook inbound
        │
POST /api/v1/webhooks/openwa (HMAC-SHA256)
        │
        ▼
toca-comm atualiza comm.whatsapp_sessions (status=CONNECTED, phone, push_name)
         + insere registro em comm.whatsapp_session_events (event_type=connected)
```

**Estados possíveis da sessão:**

| Status | Significado |
|--------|-------------|
| `NOT_CONNECTED` | Sessão não iniciada ou não existe no banco |
| `NOT_CONFIGURED` | `OPENWA_BASE_URL` não definido neste ambiente |
| `STARTING` | Sessão iniciando (aguardando QR ou reconexão automática) |
| `QR_READY` | QR gerado, aguardando escaneamento pelo usuário |
| `CONNECTED` | Número autenticado e operacional |
| `DISCONNECTED` | Sessão encerrada (logout manual ou timeout do WhatsApp) |

**Estratégia de cache:** `GetSessionStatus` faz fallback ao OpenWA quando o DB indica `CONNECTED` e `updated_at > 30s` — evita polling constante da instância externa enquanto mantém estado auditável.

---

## Tabelas de Banco

### `comm.whatsapp_sessions`

Estado **atual** da sessão por tenant (1 linha por tenant, upsert via `ON CONFLICT ON tenant_id`).

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | UUID | PK gerado |
| `tenant_id` | UUID | FK ao tenant (UNIQUE — 1 linha por tenant) |
| `session_uuid` | TEXT | UUID interno do OpenWA. NULL antes do primeiro start |
| `phone` | TEXT | Número E.164 sem `+` (ex.: `5511920897534`). NULL enquanto desconectado |
| `push_name` | TEXT | Nome do perfil WhatsApp. NULL enquanto desconectado |
| `status` | TEXT | Um dos status listados acima |
| `webhook_id` | TEXT | ID retornado pelo OpenWA ao registrar o webhook inbound |
| `connected_at` | TIMESTAMPTZ | Última vez que o status mudou para CONNECTED |
| `disconnected_at` | TIMESTAMPTZ | Última desconexão |
| `created_at` / `updated_at` | TIMESTAMPTZ | Trigger automático atualiza `updated_at` em todo UPDATE |

RLS: leitura isolada por tenant (`tenant_id = JWT.app_metadata.tenant_id`); escrita via `service_role` (bypassa RLS).

### `comm.whatsapp_session_events`

Histórico **imutável** (append-only) de mudanças de estado — não substitui `whatsapp_sessions`.

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | UUID | PK |
| `tenant_id` | TEXT | Tenant dono do evento |
| `session_id` | TEXT | `sessionName` no OpenWA (= `tenantID` em texto) |
| `event_type` | TEXT | `connected`, `disconnected`, `qr_generated`, `failed`, `deleted`, `starting` |
| `status_raw` | TEXT | Status bruto retornado pelo OpenWA |
| `phone` | TEXT | Número E.164 quando conhecido |
| `occurred_at` | TIMESTAMPTZ | Timestamp do evento |
| `metadata` | JSONB | Dados extras (`push_name`, `webhook_id`, etc.) |

---

## Eventos RabbitMQ

A integração OpenWA não publica eventos próprios no barramento `toca.events` atualmente. Os webhooks inbound (mensagens recebidas de clientes via WhatsApp) são processados diretamente em `toca-comm` e encaminhados para os canais de mensagem internos (`comm.messages`/`comm.channels`).

---

## Configuração

| Variável de ambiente | Obrigatória | Descrição |
|----------------------|-------------|-----------|
| `OPENWA_BASE_URL` | Não (serviço fica em modo NOT_CONFIGURED) | URL base da instância OpenWA (no Compose: `http://openwa:2785`) |
| `OPENWA_API_KEY` | Sim (quando OpenWA ativo) | Chave admin do OpenWA (`>= 32` chars; semeada via `API_MASTER_KEY` no boot inicial; pré-configurada no dev local) |
| `OPENWA_WEBHOOK_SECRET` | Sim (em produção) | Segredo HMAC-SHA256 (`>= 16` chars) para validar webhooks inbound do OpenWA (pré-configurado no dev local) |

Em desenvolvimento sem `OPENWA_BASE_URL`, todas as rotas de sessão retornam 503 — isso é o comportamento esperado e não bloqueia o restante do `toca-comm`.
