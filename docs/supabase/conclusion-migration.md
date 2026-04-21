# Conclusão da Migração MongoDB → Supabase

## Context

A branch `develop` iniciou a migração MongoDB → Supabase (Auth RS256 + Postgres + Storage) seguindo o `docs/supabase/migration.md`, mas o trabalho está inacabado. Hoje o sistema tem três classes de gap simultâneas:

1. **~120 métodos de repositório stubbed** (retornam `errors.New("not implemented in postgres pilot")`) em todos os serviços Go — quebrando a maioria dos endpoints de listagem/busca/stats.
2. **Divergência schema × código**: o schema central é `(id, tenant_id, metadata JSONB, timestamps)` mas `property_postgres.go` escreve em colunas `title, price, status, type, deleted_at` que não existem, e `roulette_postgres.go` usa `crm.roulette_configs` (tabela inexistente — só há `crm.roulettes`). Properties falham em runtime.
3. **Auth assimétrico**: `pkg/auth/middleware.go:132` aceita apenas RS256/ES256, mas `auth_service.go:256,284` continua emitindo HS256 via `jwt.SigningMethodHS256`. Login gera tokens inválidos para qualquer chamada subsequente.

Também faltam: RLS em todas tabelas exceto `core.properties` (contra `migration.md §6.3`), tabelas `comm.templates`, `comm.channels`, `portal.feed_cache`, buckets de Storage não documentados, `go.mongodb.org/mongo-driver` indireto em 12 `go.mod`, e frontend `toka/` sem `@supabase/supabase-js` (ainda chama `/auth/login` do backend).

**Objetivo**: restaurar paridade funcional do backend + migrar frontend para SDK Supabase, sem migração de dados.

**Decisões tomadas com o usuário**:
- Remover HS256, login vira proxy Supabase.
- Manter JSONB puro, adicionar índices de expressão em hot paths.
- RLS em todas tabelas tenant-scoped + segundo pool (`service_role`) para workers.
- Incluir migração completa do frontend (SDK + interceptors).

---

## Fase 0 — Reconciliação de schema + infraestrutura compartilhada

Pré-requisito para todo o resto. Nada abaixo funciona com schema/código divergentes.

### 0.1 Nova migração `supabase/migrations/20260421000000_reconcile_schema.sql`

Adicionar tudo que falta no schema central ([supabase/migrations/20231026000000_init_jsonb_pilot.sql](supabase/migrations/20231026000000_init_jsonb_pilot.sql)):

- **Coluna `deleted_at TIMESTAMPTZ`** em: `core.properties`, `core.partnerships`, `core.webhooks`, `core.api_keys`, `crm.leads`, `crm.brokers`, `crm.roulettes`, `crm.roulette_history`, `deal.deals`, `deal.contracts`, `deal.documents`, `deal.templates`, `financial.*` (todas), `ops.*` (todas), `portal.*` (todas), `calendar.appointments`, `comm.*` (todas), `auth.invitations`. Audit prévio: `grep -r "deleted_at IS NULL" internal/repository/` para cobertura completa.
- **Tabelas faltando**:
  - `comm.templates` (CRUD de templates email/SMS)
  - `comm.channels` (chat — 11 métodos stubbed assumem a tabela)
  - `portal.feed_cache` (cache de feeds externos; `FeedCacheRepository.Get/Set` 100% stubbed)
- **Renomear ou criar alias**: código em [toca-crm/internal/repository/roulette_postgres.go:23,43](toca-crm/internal/repository/roulette_postgres.go:23) usa `crm.roulette_configs`, mas migração cria `crm.roulettes`. Decidir: renomear a tabela na migração ou criar `crm.roulette_configs` como nova tabela distinta — verificar em Fase 1 se ambas fazem sentido (config vs runtime state).

### 0.2 Índices de expressão em hot paths

No mesmo migration file. Padrão geral: um índice por filtro frequente. Exemplos críticos:

```sql
-- CRM
CREATE INDEX idx_leads_tenant_status ON crm.leads (tenant_id, ((metadata->>'status'))) WHERE deleted_at IS NULL;
CREATE INDEX idx_leads_tenant_broker ON crm.leads (tenant_id, ((metadata->>'broker_id')));
CREATE INDEX idx_leads_tenant_account ON crm.leads (tenant_id, ((metadata->>'account_id')));
CREATE INDEX idx_leads_sla_deadline ON crm.leads (tenant_id, ((metadata->>'sla_deadline')::timestamptz)) WHERE (metadata->>'assigned') = 'false';

-- Deal (FindByPartyEmail / FindBySignerEmail / FindByPartyAccountID etc)
CREATE INDEX idx_deals_metadata_gin ON deal.deals USING GIN (metadata jsonb_path_ops);
CREATE INDEX idx_deals_tenant_customer ON deal.deals (tenant_id, ((metadata->>'customer_id')));

-- Financial (delinquência, aging, overdue)
CREATE INDEX idx_charges_tenant_status_due ON financial.charges (tenant_id, ((metadata->>'status')), ((metadata->>'due_date')::date));
CREATE INDEX idx_charges_tenant_party ON financial.charges (tenant_id, ((metadata->>'party_id')));

-- Calendar (FindConflicts usa overlap)
CREATE INDEX idx_appointments_tenant_period ON calendar.appointments (tenant_id, ((metadata->>'starts_at')::timestamptz), ((metadata->>'ends_at')::timestamptz));

-- Core (partnership lookup)
CREATE INDEX idx_partnerships_requester ON core.partnerships (tenant_id, ((metadata->>'requester_id')));
CREATE INDEX idx_partnerships_target ON core.partnerships (tenant_id, ((metadata->>'target_id')));
```

GIN com `jsonb_path_ops` para containment (`@>`) em tabelas com busca por elemento em array (signers, parties). Equality index por expressão para `->> = $` (o padrão das queries geradas pelo helper).

### 0.3 Helper JSONB compartilhado em `pkg/database/jsonb_query.go`

Implementar uma vez, usar em ~90 lugares. Assinatura proposta:

```go
type JSONBQuery struct {
    db         *PostgresDB
    schema     string
    table      string
    softDelete bool // controla "WHERE deleted_at IS NULL"
}

type FilterOp int
const (
    OpEq FilterOp = iota
    OpIn
    OpGte
    OpLte
    OpILike
    OpContains // JSONB @>
    OpExists
)

type Filter struct {
    Field   string   // "status", "customer_id" — autom. vira metadata->>'X'
    Op      FilterOp
    Value   any      // primitivos ou []any
    IsJSONB bool     // true = metadata->>'X', false = coluna nativa (id/tenant_id/created_at)
}

type ListOptions struct {
    TenantID  string
    Filters   []Filter
    Limit     int64
    Offset    int64
    OrderBy   string // default: "created_at"
    OrderDesc bool
}

type Row struct {
    ID        string
    Metadata  []byte
    CreatedAt time.Time
    UpdatedAt time.Time
}

func New(db *PostgresDB, schema, table string, softDelete bool) *JSONBQuery
func (q *JSONBQuery) List(ctx context.Context, opts ListOptions) (rows []Row, total int64, err error)
func (q *JSONBQuery) Count(ctx context.Context, tenantID string, filters []Filter) (int64, error)
func (q *JSONBQuery) GetByIDs(ctx context.Context, tenantID string, ids []string) ([]Row, error)
```

Cada repositório faz unmarshal de `Row.Metadata` no seu domínio — o helper não conhece domínio. Centraliza: numeração de placeholders `$N`, filtro `tenant_id = $1`, suporte a soft-delete, paginação, ordem.

### 0.4 Helper de contexto tipado em `pkg/context/tenant.go`

Substituir o padrão repetido `tenantID, _ := ctx.Value("tenant_id").(string)` (string-keyed, linter flag) por:

```go
func RequireTenantID(ctx context.Context) (string, error)
func RequireAccountID(ctx context.Context) (string, error)
```

Já existe `pkg/context/context.go` com setters tipados (`WithTenantID`, etc.) — adicionar os getters estritos ao mesmo arquivo e refatorar todos os repos para usá-los. Isto também prepara para RLS da Fase 3 (onde o tenant_id da sessão precisa ser injetado no JWT claim via `SET LOCAL "request.jwt.claims"`).

### 0.5 Reconciliar [property_postgres.go](toca-core/internal/repository/property_postgres.go)

Reescrever `Create`, `GetAll`, `Update` para não referenciar colunas `title, price, status, type`. `INSERT INTO core.properties (id, tenant_id, metadata) VALUES ($1, $2, $3)`. Filtros em `GetAll` viram `metadata->>'status' = $N` etc. Implementar `GetByIDs` ([property_postgres.go:104](toca-core/internal/repository/property_postgres.go:104)) usando o helper 0.3. Este arquivo serve de template para os outros.

---

## Fase 1 — Implementar stubs, ordenado por impacto de endpoint

Todo método list/search/stats usa o helper 0.3. Ordem dentro de cada serviço prioriza endpoints mais visíveis.

### 1.1 toca-crm (11 stubs)

- [lead_postgres.go:63](toca-crm/internal/repository/lead_postgres.go:63) `List` — endpoint `/leads` (página principal).
- [lead_postgres.go:67,71](toca-crm/internal/repository/lead_postgres.go:67) `GetStats`, `GetActiveLeadCountsByBroker` — dashboard.
- [lead_postgres.go:53](toca-crm/internal/repository/lead_postgres.go:53) `AssignBrokerIfUnassigned` — UPDATE condicional atômico: `UPDATE crm.leads SET metadata = jsonb_set(metadata, '{broker_id}', to_jsonb($1::text)) WHERE id = $2 AND tenant_id = $3 AND (metadata->>'broker_id') IS NULL RETURNING id`.
- [lead_postgres.go:75,79](toca-crm/internal/repository/lead_postgres.go:75) `ListForSLARedirect`, `ReassignBrokerIfCurrent` — worker SLA.
- [lead_postgres.go:83,87](toca-crm/internal/repository/lead_postgres.go:83) `CountUnassigned`, `ListUnassigned` — roleta.
- [lead_postgres.go:42](toca-crm/internal/repository/lead_postgres.go:42) `ListByAccountID`.
- [broker_postgres.go:83,87](toca-crm/internal/repository/broker_postgres.go:83) `GetPerformance` (agregação em Go sobre leads+deals), `GetByIDs`.
- [roulette_postgres.go:56](toca-crm/internal/repository/roulette_postgres.go:56) **`SetIndexCAS`** — CAS em JSONB: `UPDATE crm.roulettes SET metadata = jsonb_set(metadata, '{last_index}', to_jsonb($1::int)) WHERE tenant_id = $2 AND (metadata->>'last_index')::int = $3`. Testar concorrência (ver 5.4). Se benchmark mostrar contenção, promover `last_index` para coluna.
- [roulette_postgres.go:60](toca-crm/internal/repository/roulette_postgres.go:60) `ListEnabledTenantIDs` — worker cross-tenant: **usa pool service-role** (ver 3.2).
- [roulette_history_postgres.go:31](toca-crm/internal/repository/roulette_history_postgres.go:31) `List`.

### 1.2 toca-deal (24 stubs)

Colapsam em cinco shapes:

- **List variants** (6): [deal_postgres.go:55,67](toca-deal/internal/repository/deal_postgres.go:55) `List`, `ListScoped`, [deal_postgres.go:59,63](toca-deal/internal/repository/deal_postgres.go:59) `GetByIDScoped`, `DeleteScoped`, [deal_postgres.go:87,91](toca-deal/internal/repository/deal_postgres.go:87) `GetStats`, `GetStatsScoped`. Scoped = filtro extra `metadata->>'account_id' = $N`.
- **ByCustomerIDs** (2): [deal_postgres.go:71,75](toca-deal/internal/repository/deal_postgres.go:71). `metadata->>'customer_id' = ANY($::text[])`.
- **FindByParty/Signer** (5): [deal_postgres.go:79,83,95,99,103](toca-deal/internal/repository/deal_postgres.go:79). Containment em array: `metadata->'signers' @> jsonb_build_array(jsonb_build_object('email', $1))`. GIN da 0.2 cobre.
- **Contracts/Documents** (6): [contract_postgres.go:43,59](toca-deal/internal/repository/contract_postgres.go:43) `GetByDealID`, `List`; [document_postgres.go:55,59,63,67](toca-deal/internal/repository/document_postgres.go:55) `ListByContract`, `ListByEntity`, `List`, `Search` (ILIKE em `metadata->>'title'`).
- **Cross-domain** (4): [cross_postgres.go](toca-deal/internal/repository/cross_postgres.go) faz SELECT direto em `crm.leads` e `core.properties` do contexto do deal service. Manter SQL direto, documentar o acoplamento via comentário do pacote. Alternativa HTTP seria custosa sem ganho real aqui.
- [deal_service.go:66](toca-deal/internal/service/deal_service.go:66) `GetMyLeads` stub na camada service — delegar a `ListByPartyAccountID` do deal repo.
- Ignorar `cmd/migrate/backfill_parties/main.go` (ferramenta de migração de dados — fora do escopo).

### 1.3 toca-financial (31 stubs)

- **Charges** primeiro (receita, UI visível): [charge_postgres.go:46-82](toca-financial/internal/repository/charge_postgres.go:46). `List`, `ListByPartyIDs`, `ListOverdue`, `ListByIDs`, `ListPendingPastDue`, `ListByDealAndCustomer` via helper. `BulkUpdateStatus` com `UPDATE ... WHERE id = ANY($::uuid[])` + `jsonb_set`. `AgingReport` e `GetDelinquencyStats` como UMA query com `CASE WHEN` em aging buckets — evitar N round-trips.
- [charge_postgres.go:70](toca-financial/internal/repository/charge_postgres.go:70) `ListDistinctTenantIDs` — **pool service-role**.
- **Fiscal** (11 stubs): [fiscal_postgres.go:35-135](toca-financial/internal/repository/fiscal_postgres.go:35). NFSE/DIMOB/Informes podem compartilhar helper se um campo `metadata->>'type'` discriminar; senão, 3 implementações com filtro de tipo.
- **Collection/Invoice/Transfer/Transaction/Commission/RentalChargeConfig**: lower priority, mesmo pattern de helper.

### 1.4 toca-comm (30 stubs)

Pré-requisito: tabelas `comm.templates` e `comm.channels` da Fase 0.1 aplicadas.

- **Channels** primeiro (UI de chat): `CreateChannel`, `GetChannel`, `ListChannels`, `ListChannelsByParticipant` (containment `metadata->'participants' @> '[{"account_id":"X"}]'`), `GetChannelByReference`.
- **Messages**: `GetMessages`, `CreateMessage` (atomicidade: inserir + atualizar `channels.metadata->>'last_message_at'` em transação), `MarkMessagesAsRead`, `UpdateMessageContent/PinStatus/Reactions`, `DeleteMessage`, `SearchMessages`, `GetMetrics`.
- **InAppNotification**: `List`, `GetUnreadCount`, `MarkAsRead`, `MarkAllAsRead`.
- **Template**: 6 stubs, CRUD básico.

### 1.5 toca-calendar (2 stubs) e toca-ops (7 stubs)

- [appointment_postgres.go](toca-calendar/internal/repository/appointment_postgres.go) `List` e `FindConflicts` — este último é `tstzrange` overlap: `WHERE tstzrange((metadata->>'starts_at')::timestamptz, (metadata->>'ends_at')::timestamptz) && tstzrange($1, $2)`. Usa o índice criado em 0.2.
- toca-ops: 7 `List*` stubs para Maintenance/Ticket/Key/Inspection. Helper padrão.

### 1.6 toca-portal (14 stubs)

- Integration (4 stubs): `ListByTenant`, `ListActive`, `GetByFeedToken`, `GetByTenantAndPortal`.
- Sync (2 stubs): `GetLatestByIntegrationID` (com `ORDER BY created_at DESC LIMIT 1`), `ListByIntegrationID`.
- PortalLead (6 stubs): incluindo `FindDuplicate` — crítico pra evitar dedup de leads. Chave: `(tenant_id, metadata->>'portal', metadata->>'external_id')` — adicionar unique constraint se fizer sentido semântico.
- FeedCache (2 stubs): TTL via `expires_at TIMESTAMPTZ` em `metadata`. Tabela nova da Fase 0.

### 1.7 toca-core (5 stubs) e toca-auth (3 stubs)

- [partnership_postgres.go:40,44,48,63](toca-core/internal/repository/partnership_postgres.go:40) `GetByRequesterID`, `GetByTargetID`, `List`, `AddAuditLog` (append em array: `metadata = jsonb_set(metadata, '{audit_log}', COALESCE(metadata->'audit_log', '[]'::jsonb) || $1::jsonb)`).
- [webhook_postgres.go:40](toca-core/internal/repository/webhook_postgres.go:40) `ListByTenantID`.
- [api_key_postgres.go:28](toca-core/internal/repository/api_key_postgres.go:28) `ListByTenantID`.
- [tenant_settings_postgres.go:19,23](toca-auth/internal/repository/tenant_settings_postgres.go:19) `GetByTenantID`, `GetDefaultRole` — agora que a Fase 2 removeu HS256, este vira source of truth para role default em novos convites.
- [invitation_postgres.go:57](toca-auth/internal/repository/invitation_postgres.go:57) `ListByCompany`.

### 1.8 DLQ admin replay em `pkg/events/dlq_consumer.go`

Implementar `RegisterDLQAdminRoutes` — hoje é no-op. Rota `POST /admin/events/dlq/replay/:message_id` que lê de `events.dlq_events`, republica no exchange original, marca `replayed_at = NOW()`.

---

## Fase 2 — Decomissionar HS256 no toca-auth

### 2.1 Remover emissão HS256 em [auth_service.go](toca-auth/internal/service/auth_service.go)

- Deletar [auth_service.go:256](toca-auth/internal/service/auth_service.go:256) e [auth_service.go:284](toca-auth/internal/service/auth_service.go:284) (`jwt.SigningMethodHS256` + `SignedString([]byte(secret))`) e toda a machinery associada (`family_id`, `session_id` em Redis, rotation CAS).
- Reescrever `GenerateTokenPairWithSession` para virar thin wrapper sobre Supabase Auth Admin API:
  1. Login flow: `POST /api/v1/auth/login` recebe `email/password`, chama Supabase `signInWithPassword` via service-role key (https://<project>.supabase.co/auth/v1/token?grant_type=password), anexa `tenant_id/role/permission/functional_role/partner_tenant_ids` ao `app_metadata` do usuário via `auth.admin.updateUserById` antes de retornar a sessão.
  2. Register flow: já delega pra Supabase (OK per gap analysis).
  3. Refresh flow: [auth_service.go:304](toca-auth/internal/service/auth_service.go:304) já chama `s.supabaseAuth.RefreshToken` — manter.
- Endpoint de logout: invalidar refresh token via `supabase.auth.signOut` (revoga família).

### 2.2 Remover `JWT_SECRET` do config

- [pkg/auth/middleware.go:53](pkg/auth/middleware.go:53) `Config.JWTSecret` fica sem uso — remover o campo.
- Limpar env vars `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `REFRESH_TOKEN_EXPIRATION` se não forem mais lidas. Audit em `*/internal/config/*.go`.
- Atualizar `docs/supabase/migration.md §4` para marcar `JWT_SECRET` como "removido" (era "legado fase transição").

### 2.3 Ajustar claims do Supabase para o middleware existente

O middleware ([middleware.go:192-208](pkg/auth/middleware.go:192)) já lê `AppMetadata.TenantID/PartnerTenantIDs/Permission/FunctionalRole/Type`. A única dependência é que o login popule corretamente `app_metadata` antes de retornar. Garantir ordem: consultar DB → `updateUserById` → retornar sessão (se a ordem inverter, o primeiro token emitido não terá claims).

---

## Fase 3 — RLS em todas tabelas + pool duplo

### 3.1 Migração `supabase/migrations/20260422000000_rls_rollout.sql`

Loop por toda tabela tenant-scoped. Policy única por tabela:

```sql
ALTER TABLE <schema>.<table> ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON <schema>.<table> FOR ALL
  USING (tenant_id = ((auth.jwt()->'app_metadata'->>'tenant_id')::uuid))
  WITH CHECK (tenant_id = ((auth.jwt()->'app_metadata'->>'tenant_id')::uuid));
```

Excluir: `events.outbox_events`, `events.dlq_events`, `events.processed_events` (tabelas de worker, sem contexto de tenant na query). Também excluir tabelas que já têm policy (`core.properties` já foi feita per migration.md §6.3, verificar e ajustar se houver conflito de nome).

### 3.2 Pool duplo em `pkg/database/postgres.go`

Adicionar segunda pool que bypassa RLS para workers cross-tenant:

```go
type PostgresDB struct {
    Pool        *pgxpool.Pool // pool padrão, RLS ativa
    ServicePool *pgxpool.Pool // usa service_role key, bypassa RLS
}

func New(uri, serviceURI string) (*PostgresDB, error)
```

Env nova: `DATABASE_URI_SERVICE` (mesma string base mas user `postgres` direto, sem role `authenticated`). Se não configurada, ServicePool = Pool (degrada para sem-RLS em dev).

Workers que usam ServicePool:
- `ListDistinctTenantIDs` ([charge_postgres.go:70](toca-financial/internal/repository/charge_postgres.go:70))
- `ListEnabledTenantIDs` ([roulette_postgres.go:60](toca-crm/internal/repository/roulette_postgres.go:60))
- `ListForSLARedirect` ([lead_postgres.go:75](toca-crm/internal/repository/lead_postgres.go:75))
- Outbox publisher ([pkg/events/outbox.go](pkg/events/outbox.go))
- DLQ consumer ([pkg/events/dlq_consumer.go](pkg/events/dlq_consumer.go))

Documentar no README de `pkg/database/` quando usar qual pool.

### 3.3 Injeção de JWT por request no pool padrão

Com RLS ligada, cada query precisa conhecer o JWT da request para a policy avaliar `auth.jwt()`. Duas opções:

- **Preferida**: middleware HTTP define `SET LOCAL "request.jwt.claims" = $json` na transação. Implementar em `pkg/database/postgres.go` via `BeforeAcquire` hook do pgxpool que lê `ctx` (populado pelo middleware via `appCtx.WithAuthToken`).
- **Alternativa**: repo faz set-local na primeira query. Mais frágil (esquecer um método quebra RLS silenciosamente em erro 42501).

### 3.4 Storage buckets + policies

Aplicar `migration.md §6.4` como migração separada `20260423000000_storage_buckets.sql`:
- Criar buckets `toca-avatars`, `toca-logos`, `toca-property-images` (públicos), `toca-documents`, `toca-message-attachments` (privados).
- RLS em `storage.objects` para buckets privados: `(storage.foldername(name))[1] = (auth.jwt()->'app_metadata'->>'tenant_id')`.
- Auditar [toca-core/internal/storage/](toca-core/internal/storage) para confirmar que uploads usam path `{tenant_id}/{domain}/{uuid}.{ext}`. Se não, corrigir.
- Documentar mapping domínio→bucket em `docs/supabase/storage_buckets.md`.

---

## Fase 4 — Migração do frontend para `@supabase/supabase-js`

### 4.1 Dependência e cliente

- `cd toka && pnpm add @supabase/supabase-js`.
- Criar [toka/src/lib/supabase.ts](toka/src/lib/supabase.ts):
  ```ts
  import { createClient } from '@supabase/supabase-js'
  export const supabase = createClient(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_ANON_KEY,
    { auth: { persistSession: true, autoRefreshToken: true, storage: localStorage } }
  )
  ```
- Env vars em `toka/.env.example`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. **Nunca** a `SERVICE_ROLE_KEY` no frontend.

### 4.2 Refatorar `auth.service.ts`

- `login({email, password})` → `supabase.auth.signInWithPassword(...)`.
- `register(...)` → `supabase.auth.signUp(...)`.
- `logout()` → `supabase.auth.signOut()`.
- `refresh()` → `supabase.auth.refreshSession()` (autoRefreshToken já cuida disso, mas expor para uso manual).
- `forgotPassword(email)` → `supabase.auth.resetPasswordForEmail(email, { redirectTo: ... })`.
- `resetPassword(newPwd)` → `supabase.auth.updateUser({ password: newPwd })`.
- Aceitar convite: como invitations são Postgres custom, manter chamada ao backend `POST /auth/invitations/:token/accept` (nada muda).

### 4.3 Atualizar interceptor Axios em [toka/src/app/services/api.ts](toka/src/app/services/api.ts)

Substituir o fluxo de token in-memory + refresh:

```ts
api.interceptors.request.use(async (config) => {
  const { data: { session } } = await supabase.auth.getSession()
  if (session?.access_token) config.headers.Authorization = `Bearer ${session.access_token}`
  return config
})

// Response interceptor: em 401, refreshSession + retry uma vez. O SDK lida com a maioria dos casos automaticamente.
```

Remover `/auth/refresh` manual — o SDK faz background refresh.

### 4.4 AuthContext em [toka/src/app/context/AuthContext.tsx](toka/src/app/context/AuthContext.tsx)

- Substituir estado de `accessToken` + `user` pelo listener `supabase.auth.onAuthStateChange`.
- User info vem de `session.user.user_metadata` + `session.user.app_metadata` (tenant_id, role, etc.).
- Company switch: endpoint backend `/auth/switch-company` retorna `{ token }` — substituir por backend atualizar `app_metadata.tenant_id` via `auth.admin.updateUserById` e frontend chamar `supabase.auth.refreshSession()` pra puxar o novo claim.

### 4.5 Deletar endpoints obsoletos no backend

Após validação do frontend em staging:
- `POST /auth/login` pode virar 410 Gone ou redirect.
- `POST /auth/refresh` idem.
- `/auth/logout` idem.

Manter `/auth/me`, `/auth/companies`, `/auth/switch-company`, `/auth/forgot-password`, `/auth/invitations/*` pois lidam com lógica de domínio além do Supabase.

---

## Fase 5 — Testes

### 5.1 Testes de isolamento RLS (integração)

Novo arquivo `pkg/database/rls_test.go` com build tag `//go:build integration`. Setup: spin up Postgres via `docker-compose.test.yml`, rodar todas migrações, conectar como role `authenticated`. Um test table-driven sobre toda tabela tenant-scoped:

```go
func TestRLS_TenantIsolation(t *testing.T) {
    tables := []struct{ schema, table string }{
        {"crm", "leads"}, {"deal", "deals"}, {"financial", "charges"}, ... // todas
    }
    for _, tc := range tables {
        t.Run(tc.schema+"."+tc.table, func(t *testing.T) {
            // INSERT como tenant A com SET LOCAL request.jwt.claims
            // SELECT como tenant B: deve retornar 0 linhas
        })
    }
}
```

### 5.2 Testes de repositório com docker-compose.test.yml

Para cada serviço, `internal/repository/*_postgres_test.go` que:
1. Cria schema de teste
2. Executa Create → GetByID → List(com filtros) → Update → Delete
3. Valida tenant isolation no filtro (insert tenant A, list tenant B retorna vazio)

O helper 0.3 permite gerar testes parametrizados sobre múltiplos repos.

### 5.3 Contract tests HTTP

Por serviço, `internal/api/v1/*_contract_test.go`:
- httptest server com JWKS mockado (chave privada de teste assinando tokens RS256)
- Request → assert shape da resposta
- Snapshot fixtures pra estabilidade entre mudanças de schema metadata

### 5.4 Teste de concorrência SetIndexCAS

`roulette_postgres_test.go`:
```go
func TestSetIndexCAS_Concurrent(t *testing.T) {
    // N goroutines, cada uma tenta CAS(i → i+1)
    // Assert: exatamente 1 sucesso por valor de i
    // Se falhar sob carga → promover last_index pra coluna real
}
```

### 5.5 Frontend: smoke tests

Em `toka/`:
- Teste Vitest de `auth.service.ts` mockando `supabase.auth.*`.
- Teste manual (documentado) dos fluxos: login, logout, refresh automático, forgot password, switch company.

---

## Fase 6 — Cleanup de dependências MongoDB

**Só depois** que todos os builds e testes das Fases 1-5 passam. Go não vai compilar se qualquer import mongo sobreviver.

- Grep `"go.mongodb.org/mongo-driver"` em `*.go` — deve retornar vazio (já verificado que não há código mongo ativo, só imports indiretos).
- `go mod tidy` em cada módulo: `toca-portal/`, `toca-ops/`, `toca-mcp/`, `toca-financial/`, `toca-deal/`, `toca-crm/`, `toca-core/`, `toca-comm/`, `toca-calendar/`, `toca-auth/`, `pkg/`, `gateway/`. Se `Makefile` tem target `tidy`, usar.
- Deletar `env.example` entries: `MONGO_URI`, `MONGODB_URL`, `MONGO_DB_NAME`.
- Remover container mongo em `docker-compose.yml` e `docker-compose.test.yml` se ainda houver.
- Reescrever `docs/supabase/migration.md` §2/§3/§4: marcar mongo como histórico, remover como ativo.

---

## Arquivos críticos a modificar

- [supabase/migrations/20231026000000_init_jsonb_pilot.sql](supabase/migrations/20231026000000_init_jsonb_pilot.sql) — baseline; adicionar migrations novos ao lado (20260421 reconcile, 20260422 RLS, 20260423 storage).
- [pkg/database/postgres.go](pkg/database/postgres.go) — pool duplo (ServicePool), BeforeAcquire hook injetando JWT.
- **[pkg/database/jsonb_query.go](pkg/database/jsonb_query.go)** — NOVO, helper compartilhado.
- [pkg/context/context.go](pkg/context/context.go) — adicionar getters `RequireTenantID/AccountID`.
- [pkg/auth/middleware.go](pkg/auth/middleware.go) — remover campo `JWTSecret` da Config.
- [pkg/events/dlq_consumer.go](pkg/events/dlq_consumer.go) — implementar replay admin handler.
- [toca-auth/internal/service/auth_service.go](toca-auth/internal/service/auth_service.go) — remover HS256, proxy Supabase login.
- [toca-auth/internal/repository/tenant_settings_postgres.go](toca-auth/internal/repository/tenant_settings_postgres.go) + [invitation_postgres.go](toca-auth/internal/repository/invitation_postgres.go) — completar stubs.
- [toca-core/internal/repository/property_postgres.go](toca-core/internal/repository/property_postgres.go) — reconciliar com schema JSONB puro.
- [toca-core/internal/repository/partnership_postgres.go](toca-core/internal/repository/partnership_postgres.go) + [webhook_postgres.go](toca-core/internal/repository/webhook_postgres.go) + [api_key_postgres.go](toca-core/internal/repository/api_key_postgres.go) — stubs list.
- [toca-crm/internal/repository/lead_postgres.go](toca-crm/internal/repository/lead_postgres.go) + [broker_postgres.go](toca-crm/internal/repository/broker_postgres.go) + [roulette_postgres.go](toca-crm/internal/repository/roulette_postgres.go) + [roulette_history_postgres.go](toca-crm/internal/repository/roulette_history_postgres.go) — stubs + SetIndexCAS atômico.
- [toca-deal/internal/repository/deal_postgres.go](toca-deal/internal/repository/deal_postgres.go) + [contract_postgres.go](toca-deal/internal/repository/contract_postgres.go) + [document_postgres.go](toca-deal/internal/repository/document_postgres.go) + [cross_postgres.go](toca-deal/internal/repository/cross_postgres.go) + [deal_service.go:66](toca-deal/internal/service/deal_service.go:66) — 24 stubs.
- [toca-financial/internal/repository/charge_postgres.go](toca-financial/internal/repository/charge_postgres.go) + [fiscal_postgres.go](toca-financial/internal/repository/fiscal_postgres.go) + outros — 31 stubs.
- [toca-comm/internal/repository/postgres_repos.go](toca-comm/internal/repository/postgres_repos.go) — 30 stubs (após criar comm.channels/templates).
- [toca-calendar/internal/repository/appointment_postgres.go](toca-calendar/internal/repository/appointment_postgres.go) — List + FindConflicts.
- [toca-ops/internal/repository/postgres_repos.go](toca-ops/internal/repository/postgres_repos.go) — 7 stubs.
- [toca-portal/internal/repository/postgres_repos.go](toca-portal/internal/repository/postgres_repos.go) — 14 stubs + feed_cache.
- **[toka/src/lib/supabase.ts](toka/src/lib/supabase.ts)** — NOVO, cliente Supabase frontend.
- [toka/src/app/services/auth.service.ts](toka/src/app/services/auth.service.ts) + [api.ts](toka/src/app/services/api.ts) + [AuthContext.tsx](toka/src/app/context/AuthContext.tsx) — SDK Supabase.

---

## Verificação end-to-end

Antes de dar a migração por concluída:

1. **Build limpo**: `go build ./...` em cada módulo + `pnpm build` em toka/ — zero imports Mongo, zero erros de compilação.
2. **Migrações aplicadas**: `supabase db reset` localmente aplica os três novos migration files sem erro. Verificar com `\d+ core.properties` que `deleted_at` existe e `tenant_isolation` policy está ativa.
3. **Smoke API por serviço**: usar `scripts/` ou curl para listar recursos em cada endpoint antes stubbed (`GET /leads`, `GET /deals`, `GET /charges`, `GET /appointments`, `GET /channels`, `GET /tickets`, `GET /integrations`, `GET /company-settings/webhooks`, `GET /company-settings/api-keys`, `GET /companies/:id/invitations`, `GET /partnerships`) — resposta 200 com shape esperado.
4. **Isolamento RLS**: rodar `go test -tags=integration ./pkg/database/rls_test.go` — todos sub-tests passam.
5. **Auth end-to-end**: frontend em dev, `pnpm dev`, login com usuário real do Supabase. Verificar no Network tab que o Bearer token é RS256 (`header.alg = "RS256"` via jwt.io) e que `app_metadata.tenant_id` está presente.
6. **Fluxo completo**: login → listar leads → criar deal → upload de documento pra bucket privado → verificar que usuário de outro tenant não vê o objeto (consultando `storage.objects` direto).
7. **Workers**: logs do SLA worker e outbox publisher mostram que ServicePool funciona (processa múltiplos tenants).
8. **DLQ replay**: forçar uma mensagem a DLQ, chamar `/admin/events/dlq/replay/:id`, confirmar re-entrega.
9. **Cleanup**: `grep -r "go.mongodb.org" .` retorna vazio. `docker-compose ps` não mostra container mongo.

---

## Escopo explicitamente fora

- Migração de dados MongoDB → Postgres (ETL).
- Ferramenta `toca-deal/cmd/migrate/backfill_parties/main.go` — deixar stub.
- Realtime subscriptions via Supabase Realtime (pode virar trabalho separado após frontend migrar).
- Otimização de performance além dos índices de expressão listados — medir e otimizar só se hot paths mostrarem regressão.