# Finalize Supabase Integration & Fix Data Retrieval

## Context

O projeto (monorepo de 10 microsserviços Go + frontend React em `toka/` + gateway) migrou auth para Supabase em commits recentes (`58ceaf7`, `9f56296`, `a8862e3`), mas a integração com o banco está meio-pronta e nenhum dado carrega de ponta a ponta. Investigação identificou **8 bugs concretos** que, juntos, explicam o comportamento (listas vazias, sem erros visíveis):

1. **Drift triplo de schema** — `/supabase/migrations/20231026000000_init_jsonb_pilot.sql`, `/scripts/postgres/init.sql` e `/scripts/postgres/reconcile.sql` descrevem o schema em 3 formas divergentes (nomes: `core.appearance` vs `core.appearance_settings`, `core.settings` vs `core.company_settings`, `auth.preferences` vs `auth.user_preferences`, `core.permissions` vs `core.role_permissions`; colunas: `deleted_at`/`updated_at` só existem via reconcile.sql; tabelas `financial.nfse/dimob/informes` só existem no init.sql). O Supabase remoto só aplica `/supabase/migrations/*`, então o schema produtivo diverge do código.
2. **Pool mismatch RLS x sqlx (CRÍTICO)** — [pkg/database/postgres.go:58-80](pkg/database/postgres.go:58) instala `BeforeAcquire` hook no `pgxpool` para setar `request.jwt.claims`. Porém repositórios usam `r.db.QueryRowContext(...)` ([toca-core/internal/repository/property_postgres.go:52](toca-core/internal/repository/property_postgres.go:52)) que cai no `sqlx.DB` — um pool INDEPENDENTE criado em [pkg/database/postgres.go:126](pkg/database/postgres.go:126) sem o hook. Resultado: `auth.jwt()` retorna NULL em toda query, RLS filtra todas as linhas silenciosamente.
3. **ServicePool latente** — grep confirma zero consumidores de `ServicePool` hoje. Em docker-compose, `DATABASE_URI_SERVICE` default = `DATABASE_URI`, então o fallback em `postgres.go:121-123` faz `servicePool = pool` (sem separação real).
4. **docker-compose.yml** — linhas 243-257 repetem S3_* 3-4x (copy-paste).
5. **Erros silenciosos no frontend** — [toka/src/app/context/AuthContext.tsx:149-151](toka/src/app/context/AuthContext.tsx:149) com `catch { /* handle error */ }` vazio; [toka/src/app/services/api.ts:110-113](toka/src/app/services/api.ts:110) só loga ≥500; `sonner@2.0.3` já instalado + wrapper em [toka/src/app/components/ui/sonner.tsx](toka/src/app/components/ui/sonner.tsx) mas pouco usado.
6. **Cobertura RLS incompleta** — `supabase_rls.sql` lista ~30 tabelas manualmente; várias tenant tables ficam sem policy.
7. **Scripts externos nunca rodam no Supabase remoto** — `reconcile.sql`, `supabase_rls.sql`, `supabase_buckets.sql` são aplicados só via docker-compose init, não pelo `supabase db push`.
8. **RLS assume `auth.jwt()`** — função Supabase-only; aplicar policies em Postgres local puro quebra.

**Resultado esperado**: dados voltam a carregar end-to-end (backend retorna linhas, frontend exibe listas ou mostra toast de erro), schema unificado entre local e Supabase, RLS ativa e auditável, ServicePool documentado como hook para futuras operações internas.

---

## Sequência de implementação (ordem importa)

### Fase A — Diagnóstico remoto (read-only, antes de qualquer escrita)

Comandos a rodar contra o Supabase remoto apontado por `DATABASE_URI`:

```bash
# Tabelas existentes por schema
psql "$DATABASE_URI" -c "\dt auth.*" -c "\dt core.*" -c "\dt crm.*" \
  -c "\dt deal.*" -c "\dt financial.*" -c "\dt ops.*" \
  -c "\dt portal.*" -c "\dt comm.*" -c "\dt calendar.*"

# Colunas críticas
psql "$DATABASE_URI" -c "SELECT column_name FROM information_schema.columns \
  WHERE table_schema='core' AND table_name='properties';"

# RLS atualmente habilitado
psql "$DATABASE_URI" -c "SELECT schemaname, tablename FROM pg_tables \
  WHERE rowsecurity=true ORDER BY 1,2;"

# Helper Supabase disponível
psql "$DATABASE_URI" -c "SELECT auth.jwt();"

# Migrations já registradas
psql "$DATABASE_URI" -c "SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;"
```

O output define: (a) quais nomes de tabela vigoram no remoto, (b) quais colunas precisam ser adicionadas via `IF NOT EXISTS`, (c) quais tabelas renomear com guardas.

### Fase B — Migration consolidada (uma nova entrada em `/supabase/migrations/`)

### Fase C — Corrigir pool mismatch (`pkg/database/postgres.go`)

### Fase D — Higiene docker-compose + documentar ServicePool

### Fase E — Surfacing de erros no frontend

### Fase F — Verificação end-to-end

---

## Arquivos a modificar

### 1. `supabase/migrations/20260421120000_finalize_jsonb_rls.sql` (NOVO)

Única migration que consolida `reconcile.sql` + `supabase_rls.sql` + `supabase_buckets.sql` + normalização de nomes. Estrutura em 7 seções, toda idempotente:

**Seção 1** — Extensões + schemas (`CREATE EXTENSION IF NOT EXISTS pgcrypto`, `CREATE SCHEMA IF NOT EXISTS` para auth/core/crm/deal/financial/ops/portal/comm/calendar/events).

**Seção 2 — Rename de nomes divergentes** (canônico = nomes do [scripts/postgres/init.sql](scripts/postgres/init.sql), que é o que o código Go referencia):

```sql
DO $$
BEGIN
  -- core.appearance -> core.appearance_settings
  IF to_regclass('core.appearance') IS NOT NULL
     AND to_regclass('core.appearance_settings') IS NULL THEN
    ALTER TABLE core.appearance RENAME TO appearance_settings;
  END IF;
  -- idem para: core.settings->company_settings, core.permissions->role_permissions,
  -- auth.preferences->user_preferences
END $$;
```

**Seção 3 — Tabelas que faltam no init_jsonb_pilot** (presentes em init.sql mas não na migration): `financial.nfse`, `financial.dimob`, `financial.informes`, `crm.roulette_configs`, `crm.roulette_history`, `portal.*`. `CREATE TABLE IF NOT EXISTS` com padrão JSONB (id/tenant_id/metadata/created_at/updated_at/deleted_at).

**Seção 4 — Reconciliação de colunas** (substitui [scripts/postgres/reconcile.sql](scripts/postgres/reconcile.sql)):

```sql
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT n.nspname AS s, c.relname AS t
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind='r'
      AND n.nspname IN ('auth','core','crm','deal','financial','ops','portal','comm','calendar')
      AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema=n.nspname AND table_name=c.relname
                    AND column_name='tenant_id')
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL', r.s, r.t);
    EXECUTE format('ALTER TABLE %I.%I ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()', r.s, r.t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%s_%s_tenant_deleted_at ON %I.%I (tenant_id, deleted_at)', r.s, r.t, r.s, r.t);
  END LOOP;
END $$;
```

**Seção 5 — RLS sistemático** (substitui [scripts/postgres/supabase_rls.sql](scripts/postgres/supabase_rls.sql)):

```sql
DO $$
DECLARE r RECORD;
BEGIN
  IF to_regproc('auth.jwt()') IS NULL THEN RETURN; END IF;  -- pula em Postgres local
  FOR r IN
    SELECT n.nspname AS s, c.relname AS t
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind='r'
      AND n.nspname IN ('auth','core','crm','deal','financial','ops','portal','comm','calendar')
      AND EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema=n.nspname AND table_name=c.relname
                    AND column_name='tenant_id')
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', r.s, r.t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_select ON %I.%I', r.s, r.t);
    EXECUTE format('CREATE POLICY tenant_isolation_select ON %I.%I FOR SELECT USING (tenant_id = ((auth.jwt() -> ''app_metadata'' ->> ''tenant_id'')::uuid))', r.s, r.t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_modify ON %I.%I', r.s, r.t);
    EXECUTE format('CREATE POLICY tenant_isolation_modify ON %I.%I FOR ALL USING (tenant_id = ((auth.jwt() -> ''app_metadata'' ->> ''tenant_id'')::uuid)) WITH CHECK (tenant_id = ((auth.jwt() -> ''app_metadata'' ->> ''tenant_id'')::uuid))', r.s, r.t);
  END LOOP;
END $$;
```

Tabelas sem `tenant_id` (`events.*`, `auth.credentials`) ficam automaticamente fora — são acessadas apenas via ServicePool/service_role.

**Seção 6 — Storage buckets** — copia [scripts/postgres/supabase_buckets.sql](scripts/postgres/supabase_buckets.sql) envolto em `IF to_regclass('storage.buckets') IS NOT NULL`.

**Seção 7 — Comentário final** documentando: "Esta migration substitui scripts/postgres/{reconcile,supabase_rls,supabase_buckets}.sql. Não edite os scripts antigos; novos ajustes = nova migration."

### 2. `pkg/database/postgres.go` — Pool mismatch (Opção A1 recomendada)

Problema: `r.db.QueryRowContext` resolve via embedded `*sqlx.DB`, que tem seu próprio pool sem o `BeforeAcquire` hook. Solução: **sombrear** `QueryRowContext`/`QueryContext`/`ExecContext` no tipo `PostgresDB` para acquirir uma conn dedicada do sqlx, rodar `SELECT set_config('request.jwt.claims', $1, false)` na mesma sessão, e então rodar a query real.

```go
func (p *PostgresDB) QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row {
    conn, err := p.DB.Conn(ctx)
    if err != nil { /* retornar *sql.Row com erro */ }
    p.applyTenantClaims(ctx, conn)  // set_config com claims do ctx
    row := conn.QueryRowContext(ctx, query, args...)
    // Retornar wrapper que libera conn após Scan()
}

func (p *PostgresDB) QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error) {
    conn, err := p.DB.Conn(ctx)
    if err != nil { return nil, err }
    if err := p.applyTenantClaims(ctx, conn); err != nil { conn.Close(); return nil, err }
    rows, err := conn.QueryContext(ctx, query, args...)
    if err != nil { conn.Close(); return nil, err }
    // Wrapper que libera conn em rows.Close()
    return rows, nil
}

func (p *PostgresDB) ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error) {
    conn, err := p.DB.Conn(ctx)
    if err != nil { return nil, err }
    defer conn.Close()
    p.applyTenantClaims(ctx, conn)
    return conn.ExecContext(ctx, query, args...)
}

func (p *PostgresDB) applyTenantClaims(ctx context.Context, conn *sql.Conn) error {
    tenantID, _ := appCtx.GetTenantID(ctx)
    if tenantID == "" {
        _, err := conn.ExecContext(ctx, "SELECT set_config('request.jwt.claims', '', false)")
        return err
    }
    claims, _ := json.Marshal(map[string]any{"app_metadata": map[string]string{"tenant_id": tenantID}})
    _, err := conn.ExecContext(ctx, "SELECT set_config('request.jwt.claims', $1, false)", string(claims))
    return err
}
```

Pontos críticos:
- **`is_local=false`**: set_config fica válido pela sessão (a conn) inteira, não só dentro de uma transação. Quando `conn.Close()` devolve ao pool, o próximo checkout vai re-setar ou limpar via `applyTenantClaims`.
- **Wrapper de Rows** para garantir que `conn.Close()` seja chamado após o caller fechar os `Rows`. Padrão: struct `trackedRows { *sql.Rows; conn *sql.Conn }` com `Close()` que chama ambos.
- **JSONB helper** ([pkg/database/jsonb_query.go](pkg/database/jsonb_query.go)) usa os métodos do `PostgresDB` via `q.db` — passa a receber claims automaticamente.
- **Transações** via `RunInTx` ([pkg/database/postgres.go:170](pkg/database/postgres.go:170)): adicionar `applyTenantClaims` em `BeginTxx` (pegar conn da tx).
- **Também existe `pool *pgxpool.Pool`** com `BeforeAcquire` — preservar (é usado por outras rotas que não passam por sqlx; grep para `.GetPool()` revela os consumidores). Não remover.

**Alternativa B** (rejeitada): migrar todos os repos para `pgxpool` direto — mudança de 67+ arquivos, alta área de risco, não cabe no escopo.

**Teste novo** em [pkg/database/rls_test.go](pkg/database/rls_test.go) (habilitar via tag `integration`):
1. Inserir 2 rows (tenant A, tenant B).
2. `ctx = appCtx.WithTenantID(ctx, tenantA)`.
3. `SELECT COUNT(*) FROM core.properties` → deve retornar 1.
4. Trocar `ctx` para tenant B → deve retornar 1 diferente.
5. Sem tenantID no ctx → deve retornar 0 (RLS bloqueia).

### 3. `docker-compose.yml`

- **Linhas 243-257 (toca-core)**: colapsar o bloco S3 duplicado; manter cada var uma vez.
- **Linhas 15-16 (postgres)**: trocar mount do `reconcile.sql` por mount da nova migration consolidada: `./supabase/migrations/20260421120000_finalize_jsonb_rls.sql:/docker-entrypoint-initdb.d/002_finalize.sql:ro`. Como a Seção 5 tem guarda `auth.jwt()`, é seguro em Postgres vanilla (RLS simplesmente não aplica local).
- **Documentar `DATABASE_URI_SERVICE`**: adicionar comentário acima da primeira ocorrência (linha ~196) explicando que em Supabase deve ser conexão direta (porta 5432) com role que tenha `BYPASSRLS` ou service_role; em dev local pode ser igual a `DATABASE_URI`.

### 4. `pkg/config/config.go` + `.env.example`

- Garantir que `DatabaseConfig.ServiceURI` é lido de `DATABASE_URI_SERVICE` com fallback claro para `DATABASE_URI` (já existe; apenas validar).
- `.env.example`: adicionar bloco
  ```
  # Conexão para operações internas que bypassam RLS (outbox, broadcasts, invitations cross-tenant).
  # Em produção Supabase: use a connection string DIRETA (porta 5432), role service_role ou com BYPASSRLS.
  # Em dev local: pode ser igual a DATABASE_URI.
  DATABASE_URI_SERVICE=${DATABASE_URI}
  ```

**Nota sobre ServicePool**: manter a plumbing, NÃO migrar callers nesta PR. Adicionar TODO-comment em `postgres.go:121` apontando: "ServicePool is wired but has zero callers today; use it for outbox/DLQ/invitations when those need cross-tenant access."

### 5. `toka/src/app/services/api.ts` + contexts

Criar helper `notifyApiError` em `toka/src/app/services/errorToast.ts` (novo, ~30 linhas) usando `sonner` já instalado:

```ts
import { toast } from 'sonner';

export function notifyApiError(err: unknown, opts: { context: string; silent?: boolean }) {
  if (opts.silent) return;
  const anyErr = err as any;
  const status = anyErr?.response?.status;
  // 401 é tratado pelo refresh; não duplica toast
  if (status === 401) return;
  const msg = anyErr?.response?.data?.error ?? anyErr?.message ?? 'Erro desconhecido';
  toast.error(`${opts.context}: ${msg}`);
  console.error(`[${opts.context}]`, status ?? '', err);
}
```

Aplicar em:

- [toka/src/app/services/api.ts:110-113](toka/src/app/services/api.ts:110) — alargar log para ≥400 exceto 401.
- [toka/src/app/context/AuthContext.tsx:149-151](toka/src/app/context/AuthContext.tsx:149) — `catch (e) { notifyApiError(e, { context: 'Carregar usuário', silent: true }); }` (silent durante bootstrap).
- Todos os `.catch(() => {})` em `PropertiesContext.tsx`, `LeadsContext.tsx`, `CRMContext.tsx`, `DealsContext.tsx`, `PortalDealsContext.tsx`, `PortalAuthContext.tsx` — substituir por `.catch((e) => notifyApiError(e, { context: 'Carregar <recurso>' }))`.
- Confirmar que `<Toaster />` do sonner está montado no root (grep confirma [toka/src/app/components/ui/sonner.tsx](toka/src/app/components/ui/sonner.tsx) existe; verificar uso em `main.tsx`/`App.tsx` e montar se não estiver).

---

## Arquivos críticos a modificar

- [pkg/database/postgres.go](pkg/database/postgres.go) — sombrear QueryRowContext/QueryContext/ExecContext + RunInTx
- [supabase/migrations/20260421120000_finalize_jsonb_rls.sql](supabase/migrations/20260421120000_finalize_jsonb_rls.sql) — **NOVO** (migration consolidada)
- [docker-compose.yml](docker-compose.yml) — dedup S3, trocar mount de init
- [pkg/config/config.go](pkg/config/config.go) — validar ServiceURI fallback
- [.env.example](.env.example) — documentar DATABASE_URI_SERVICE
- [toka/src/app/services/errorToast.ts](toka/src/app/services/errorToast.ts) — **NOVO** helper
- [toka/src/app/services/api.ts](toka/src/app/services/api.ts) — alargar logging
- [toka/src/app/context/AuthContext.tsx](toka/src/app/context/AuthContext.tsx) — substituir catch vazio
- [toka/src/app/context/PropertiesContext.tsx](toka/src/app/context/PropertiesContext.tsx), [LeadsContext.tsx](toka/src/app/context/LeadsContext.tsx), [CRMContext.tsx](toka/src/app/context/CRMContext.tsx), [DealsContext.tsx](toka/src/app/context/DealsContext.tsx), PortalDealsContext, PortalAuthContext — substituir `.catch(() => {})`
- [pkg/database/rls_test.go](pkg/database/rls_test.go) — adicionar teste de isolamento por tenant

## Arquivos a referenciar (read-only)

- [scripts/postgres/init.sql](scripts/postgres/init.sql) — fonte dos nomes canônicos
- [scripts/postgres/reconcile.sql](scripts/postgres/reconcile.sql) — lista de colunas a inlinar (agora feita via loop)
- [scripts/postgres/supabase_rls.sql](scripts/postgres/supabase_rls.sql) — formato das policies
- [scripts/postgres/supabase_buckets.sql](scripts/postgres/supabase_buckets.sql) — seção storage
- [pkg/database/jsonb_query.go](pkg/database/jsonb_query.go) — helper JSONB que herda o fix automaticamente
- [docs/supabase/migration.md](docs/supabase/migration.md) — checklist original da migração (cross-referência)
- [toka/src/app/components/ui/sonner.tsx](toka/src/app/components/ui/sonner.tsx) — wrapper sonner já existente

---

## Out of scope (explícito)

- Remoção de MongoDB residual (outro subsistema).
- Migração geral de `sqlx` → `pgxpool` (Opção B no design; adiada).
- Wire-up dos callers da `ServicePool` (outbox, DLQ, invitations) — só plumbing nesta PR.
- Seeding de dados de teste (tenant dev + propriedades sample). Assumimos que já existe.
- Deploys / setup de CI para `supabase db push` automático.
- Novas features ou colunas além de `deleted_at`/`updated_at`/tabelas faltantes no init.
- Refatoração do layer de repositórios (JSONBQuery builder, etc.).
- Rate-limiting no helper de toast (nice-to-have).
- Error boundary React no frontend (nice-to-have).

---

## Verificação end-to-end

### 1. Pós-migration (Fase B)

```bash
# Aplicar local primeiro
supabase db reset                     # ou: docker compose --profile local-db up -d
# Conferir que migration rodou sem erro
psql "$DATABASE_URI" -c "SELECT schemaname, tablename FROM pg_tables WHERE rowsecurity=true ORDER BY 1,2;"
# Deve listar ~40 tabelas tenant-aware
psql "$DATABASE_URI" -c "\d core.properties" | grep deleted_at
# Deve aparecer a coluna deleted_at

# Aplicar remoto
supabase db push
# Rodar de novo (idempotência)
supabase db push   # segunda vez deve ser no-op
```

### 2. Pós-fix do pool (Fase C)

```bash
cd /Users/macbookair/toca/.claude/worktrees/optimistic-nash-c4e63a
go test -tags=integration ./pkg/database/...
# O novo teste de isolamento RLS deve passar
```

### 3. Smoke backend (Fase C+D)

```bash
docker compose up --build -d toca-auth toca-core gateway

# Login
TOKEN=$(curl -sX POST http://localhost:8080/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"dev@example.com","password":"test1234"}' | jq -r .access_token)

# Listar propriedades
curl -s http://localhost:8080/api/v1/core/properties -H "Authorization: Bearer $TOKEN" | jq '.data | length'
# Deve ser > 0 para tenant com dados

# Repetir para: /crm/leads, /deal/deals, /financial/charges, /calendar/appointments

# Teste negativo: logar como segundo tenant, confirmar rowset diferente
```

### 4. Smoke frontend (Fase E)

```bash
cd toka && pnpm install && pnpm dev
```

Testar no browser `http://localhost:5173`:
1. Login → dashboard deve mostrar listas populadas.
2. Parar postgres (`docker stop toca-postgres`), refrescar uma página de listagem — toast vermelho deve aparecer com erro HTTP. Retomar: `docker start toca-postgres`.
3. Navegar por Properties, Leads, Deals, Calendar — todas devem renderizar.
4. Abrir DevTools Console — não deve haver erros 401/500 silenciosos; todo erro ≥400 (exceto 404 esperado) deve ter entrada de log.

### 5. Safety

- Rodar `supabase db reset && supabase db push` duas vezes em sequência — segunda deve ser no-op (idempotência).
- `go build ./...` em toda a raiz — deve compilar.
- `cd toka && pnpm run lint && pnpm run build` — deve passar.

---

## Riscos conhecidos

- **Rename de tabelas com dados** (Seção 2 da migration): se o remoto tiver dados tanto em `core.appearance` quanto em `core.appearance_settings` vazio, o `RENAME` falha. A guarda `IF ... IS NOT NULL AND ... IS NULL` previne. Se ambos existirem com dados, intervenção manual antes da migration — revisar no Fase A.
- **Ordem de deploy**: ativar RLS (Fase B) ANTES de corrigir pool (Fase C) = queries zeradas. Ordem obrigatória no deploy produtivo: merge + deploy Fase C primeiro (ou junto com B no mesmo release).
- **ServicePool direto na porta 5432 do Supabase**: exige IP allowlist (Fly/Render egress). Fallback: porta 6543 (pooler) com role que tenha `BYPASSRLS`.
- **Toast flood** se muitas chamadas falharem simultaneamente durante janela de fix — aceitável; debouncing fica para follow-up.

---

## Commits sugeridos (sequência)

1. `feat(db): consolidate Supabase schema reconciliation and RLS into single migration`
2. `fix(db): set request.jwt.claims on sqlx connections to enforce RLS`
3. `chore(compose): deduplicate S3 env block and mount consolidated migration`
4. `docs(config): document DATABASE_URI_SERVICE for service-role bypass`
5. `feat(frontend): surface API errors via sonner toast instead of silent catch`
6. `test(db): add RLS tenant isolation integration test`