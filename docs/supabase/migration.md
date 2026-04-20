# Migração para Supabase (Auth + Postgres + Storage)

## Objetivo
- Migrar autenticação, banco e storage para Supabase:
  - Auth: Supabase Auth substituindo JWT HS256 atual do backend em [middleware.go](file:///Users/macbookair/toca/pkg/auth/middleware.go#L46-L178).
  - Banco: Postgres do Supabase com schema novo (sem migração de dados).
  - Arquivos: Supabase Storage com upload via multipart no Go.

## Fora de escopo (agora)
- Migração de dados do Mongo para Postgres.
- Refactor completo de permissões/RBAC (somente o necessário para manter endpoints funcionando).
- Multi-tenant com “tenant ativo” alternável (ficamos com `tenant_id` fixo no token até existir fluxo explícito).

---

## Pré-requisitos
- Um projeto Supabase (cloud) ou Supabase local via CLI.
- Acesso ao painel para:
  - Criar buckets do Storage.
  - Criar policies (RLS e Storage).
  - Ajustar Auth (providers e JWT).

## Variáveis de ambiente sugeridas
- `SUPABASE_URL` (ex.: `https://<project-ref>.supabase.co`)
- `SUPABASE_ANON_KEY` (para web/mobile)
- `SUPABASE_SERVICE_ROLE_KEY` (somente backend; nunca expor no frontend)
- `SUPABASE_JWKS_URL` (recomendado configurar explicitamente)
  - padrão: `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`
- `SUPABASE_DB_URL` (connection string do Postgres do Supabase; idealmente via pooler)

---

## 1) Supabase Auth (substituir `toca-auth` como emissor de token)
### Estado atual
- Middleware valida JWT HS256 com `JWTSecret` e extrai claims incluindo `tenant_id` ([middleware.go](file:///Users/macbookair/toca/pkg/auth/middleware.go#L46-L178)).

### Alvo
- Frontend (web/mobile) autentica no Supabase e manda `Authorization: Bearer <jwt>` para o Go.
- Backend Go valida JWT RS256 via JWKS do Supabase (não usa `JWTSecret`).
- Backend continua preenchendo `context` (`tenant_id`, `account_id`, etc.) como hoje; muda apenas a origem das claims.

### Claims e mapeamento
- `account_id`: `sub` (UUID do usuário Supabase).
- `email`: claim padrão `email`.
- `tenant_id`: claim customizada (definição abaixo).
- Legado (se ainda for necessário manter comportamento):
  - `functional_role`, `permission`: preferir lookup em DB em vez de tokens “gordos”.
  - `session_id`: Supabase já inclui `session_id` no JWT; usar apenas se o fluxo “cliente” exigir.

### Definição do `tenant_id` no JWT (decisão)
- Padrão escolhido: `tenant_id` fixo por usuário como custom claim.
- Onde armazenar:
  - `app_metadata.tenant_id` (recomendado para “atributos de autorização”).
  - Alternativa: `user_metadata.tenant_id` (menos rígido para autorização).

### Como usar o `tenant_id` no banco (RLS)
- Em policies, usar `auth.jwt()` para ler a claim:

```sql
((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid)
```

### Checklist de implementação no Go
- Trocar parser HS256 por validação RS256 via JWKS:
  - Baixar JWKS do Supabase e resolver chave por `kid`.
  - Cache local por `kid` com expiração.
  - Rejeitar tokens sem `kid`, `iss` fora do esperado ou `aud` inesperado.
- Popular o contexto como hoje:
  - `tenant_id` e `user_id` no Gin context.
  - Contexto de request via `pkg/context` (como já é feito no middleware atual).

---

## 2) Postgres do Supabase (schema novo + RLS)
### Estado atual
- MongoDB com filtros por `tenant_id` na maioria dos repositórios.
- Componentes transversais Outbox/DLQ persistem em Mongo ([outbox.go](file:///Users/macbookair/toca/pkg/events/outbox.go#L17-L86), [dlq_consumer.go](file:///Users/macbookair/toca/pkg/events/dlq_consumer.go#L20-L113)).

### Alvo
- Criar migrations SQL por domínio/serviço.
- Padronizar UUID como PK.
- Multi-tenant com `tenant_id uuid not null` em tabelas aplicáveis.
- Ativar RLS e policies por tabela comparando `tenant_id` com claim do JWT.

### Convenções de schema
- Colunas mínimas:
  - `id uuid primary key default gen_random_uuid()`
  - `tenant_id uuid not null`
  - `created_at timestamptz not null default now()`
  - `updated_at timestamptz not null default now()`
- Índices:
  - sempre que houver filtro frequente: `(tenant_id, <coluna>)`

### Estrutura recomendada de migrations
- Um schema por domínio para reduzir colisão de nomes:
  - `core`, `crm`, `deal`, `financial`, `ops`, `calendar`, `portal`, `comm`

### Template de RLS (por tabela)
```sql
alter table core.properties enable row level security;

create policy "tenant_isolation_select"
on core.properties
for select
using (
  tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid)
);

create policy "tenant_isolation_modify"
on core.properties
for all
using (
  tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid)
)
with check (
  tenant_id = ((auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid)
);
```

### Camada de banco no Go
- Criar `pkg/database/postgres.go` equivalente ao [mongo.go](file:///Users/macbookair/toca/pkg/database/mongo.go#L13-L96).
- Trocar transações Mongo (`WithTransaction`) por transações SQL.
- Garantir “plumbing” do tenant no DB:
  - Se a aplicação acessar o DB como service role (sem RLS), o isolamento precisa acontecer no Go.
  - Se a aplicação acessar o DB com JWT do usuário (RLS ativa), garantir que o JWT chegue ao Postgres (via PostgREST/Edge Functions) ou adotar estratégia explícita de “session variables” por transação.

### Migração incremental dos repositórios
- Onde existe interface: adicionar implementação Postgres e alternar via DI (ex.: [PropertyRepository](file:///Users/macbookair/toca/toca-core/internal/repository/property_repository.go#L18-L64), [MessageRepository](file:///Users/macbookair/toca/toca-comm/internal/repository/message_repository.go#L14-L56)).
- Onde há acoplamento ao Mongo: criar interface e remover dependência concreta (ex.: [deal_service.go](file:///Users/macbookair/toca/toca-deal/internal/service/deal_service.go#L28-L55)).
- Evitar acesso cross-service por DB:
  - trocar por chamada HTTP ao serviço dono do dado, ou
  - criar tabela compartilhada explícita (exceção, com governança).

---

## 3) Supabase Storage (imagens/arquivos via multipart no Go)
### Buckets (decisão final)
- Públicos: `toca-avatars`, `toca-logos`, `toca-property-images`
- Privados: `toca-message-attachments`, `toca-documents`

### Convenção de path
- `{tenant_id}/{dominio}/{uuid}.{ext}`

### Fluxo
- Upload: cliente → multipart → Go → Storage (usando `SUPABASE_SERVICE_ROLE_KEY`).
- Retorno de URL:
  - buckets públicos: URL pública.
  - buckets privados: signed URL para download (documentos já têm `download-url` em [document_handler.go](file:///Users/macbookair/toca/toca-deal/internal/api/v1/handlers/document_handler.go#L272-L291)).

### Ações no código
- Implementar provider `supabase` na interface [storage.Service](file:///Users/macbookair/toca/pkg/storage/storage.go#L9-L28) e ativar via [config.go](file:///Users/macbookair/toca/pkg/storage/config.go).
- Padronizar nomes de bucket:
  - `toca-auth`: `"avatars"` → `toca-avatars` ([auth_service.go](file:///Users/macbookair/toca/toca-auth/internal/service/auth_service.go#L759-L788)).
  - `toca-core`: `"logos"` → `toca-logos` ([settings_service.go](file:///Users/macbookair/toca/toca-core/internal/service/settings_service.go#L73-L100)).
  - `toca-comm`: unificar em `toca-message-attachments` (hoje há conflito handler/service) ([message_handler.go](file:///Users/macbookair/toca/toca-comm/internal/api/v1/handlers/message_handler.go#L588-L646), [message_service.go](file:///Users/macbookair/toca/toca-comm/internal/service/message_service.go#L566-L598)).
- Garantir caminho de download (signed URL) para anexos privados, similar ao padrão de documentos.

### Ações no Supabase
- Criar os 5 buckets com `public=true/false` conforme acima.
- Criar policies em `storage.objects` por bucket + prefixo `{tenant_id}/...` para reforçar o isolamento.

---

## Sequência recomendada de entrega (ordem prática)
- Auth: validar JWT Supabase (JWKS) + injetar `account_id`/`tenant_id` no context.
- DB base: conexão Postgres + migrations iniciais + RLS mínimo + uma entidade piloto (ex.: `core.property`).
- Storage: provider Supabase + padronização de buckets + ajustar endpoints de avatar/logo/property-images.
- Privados: `toca-documents` + `toca-message-attachments` com signed URL.
- Restante dos serviços: migrar repositórios por domínio até remover Mongo do compose/env.
- Outbox/DLQ: migrar persistência para Postgres e remover dependência Mongo nesses componentes.
