# Validação — Jornada 09 (Multi-tenant Workspaces)

Data da revalidação: 2026-07-17
Versão: 2.0 (estado autoritativo + auditoria histórica)

Documento de auditoria comparando o BDD esperado em
[09-multi-tenant-workspaces.feature](./09-multi-tenant-workspaces.feature) com a
implementação real do **frontend** (`AuthContext`, `CompanySelection`, `api.ts`), do
**backend Go** (`toca-auth` handlers + JWT middleware + `SwitchContext`) e da configuração
**transversal de RLS** (`supabase/migrations/*` + `pkg/database/postgres.go`).

> **Nota**: gaps já cobertos em auditorias anteriores não são repetidos.

## Revalidação de 17/07/2026 — estado autoritativo

**Estado atual:** ✅ a troca de empresa está acessível na interface e a configuração
de banco agora falha de forma segura em ambientes release. A base multitenant
continua madura, mas cache do frontend, auditoria before/after, convenção de storage
e exposição de tenant_id em métricas ainda não têm garantias suficientes para fechar
os refinamentos remanescentes.

**Gaps residuais:** **0 🔴**, **7 🟡** (M1, M2, M3, M5, M6, M7, M8) e
**3 🟢** (B1, B2, B3).

| Capacidade revalidada | Evidência atual | Resultado |
|---|---|---|
| Trocar empresa | Layout mostra Trocar empresa e navega a /company-selection para usuários com mais de uma empresa | A1 fechado |
| Banco de serviço | resolveServiceURI exige DATABASE_URI_SERVICE explícita e distinta em release; testes cobrem a política | M4 fechado |
| Cache na troca | selectCompany troca token/storage e refaz usuário, mas não cancela nem limpa o queryClient | M2/M3 residuais |
| Feedback de sessão | Falha de refresh limpa sessão e redireciona sem toast específico de vínculo removido | M1 residual |
| Auditoria | company.switched existe, mas registra apenas o tenant de destino, sem before/from | M6 parcial |
| Role, preferência e storage | Default corretor segue silencioso; last_company_id é fire-and-forget; não há enforcement central do prefixo de upload | M5/M7/M8 residuais |
| Hardening observável | Falha fechada sem claims não está documentada operacionalmente e métricas públicas ainda carregam tenant_id em labels | B1/B2 residuais |

**Evidência executável:** consulta escopada do grafo em
graphify-out/graph.json; testes aprovados em toca-auth/internal/service,
toca-auth/internal/api/v1/handlers, pkg/config e pkg/database. Os 19 testes frontend
de AuthContext e inspectionDiff também passaram na rodada conjunta.

> As seções seguintes preservam a auditoria inicial de 18/05/2026 para
> rastreabilidade. Seus percentuais e recomendações não representam o estado atual;
> use a seção acima e o resumo consolidado como fonte canônica.

## Resumo executivo histórico (18/05/2026)

| Camada | Status | Notas |
|---|---|---|
| **Frontend AuthContext + redirects** | ✅ ~95% | Login → company-selection / onboarding / "/" conforme `companies.length` |
| **Frontend CompanySelection UI** | ✅ ~100% | Top bar, título, subtítulo, cards com animação staggered, badge UPPERCASE, ArrowRight, botão "+ Cadastrar" |
| **Frontend HTTP client** | ✅ 100% | Header `X-Tenant-Id` em TODAS as requests + 401 handling |
| **Frontend "Trocar empresa" UX** | ❌ 0% | **Sem dropdown/menu** — usuário só troca via redirecionamento manual |
| **Backend login multi-tenant** | ✅ 100% | Retorna `companies[]` com tenant_id, role, profile |
| **Backend SwitchContext** | ✅ 100% | Valida membership, atualiza `app_metadata.tenant_id`, persiste `last_company_id` |
| **JWT claims (tenant_id, functional_role)** | ✅ 100% | App_metadata bem estruturado |
| **Tenant middleware** | ✅ 100% | Lê JWT, injeta tenant_id em `context.Context` |
| **RLS em schemas críticos** | ✅ ~100% | 11 schemas (core, crm, deal, financial, ops, portal, comm, ai, audit, signature, calendar) com policies automáticas |
| **JWT injection per-request (pool hook)** | ✅ 100% | `BeforeAcquire` injeta `request.jwt.claims` em cada checkout |
| **Storage buckets policy** | ✅ ~95% | Folder-based isolation por `foldername[1] = tenant_id` |
| **Cache reset on switch** | ⚠️ 70% | `removeQueries(['properties'])` genérico (sem key por company_id); `selectCompany` não chama `queryClient.clear()` direto |
| **Audit de troca de empresa** | ⚠️ Parcial | Backend tem infraestrutura mas falta `audit.Record("company.switched")` explícito |

**Veredito**: J09 é a **jornada mais madura entre as auditadas** (~85% cobertura). A arquitetura multi-tenant é **robusta com defesa em profundidade**: RLS no DB + JWT claims + middleware + filtros explícitos em repositories + storage policies alinhadas. **Risco global de vazamento: 1/5 (muito baixo)**. O único gap 🔴 é puramente UX (sem dropdown "Trocar empresa"); o resto são refinamentos de race condition de cache e fallback de configuração.

---

## Gaps por severidade

### 🔴 ALTA — Bloqueia experiência ou tem risco

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| A1 | **Sem item "Trocar empresa" no avatar dropdown** | Frontend ([Layout.tsx:335](toka/src/app/components/layout/Layout.tsx)) | 6 | Adicionar item no dropdown do avatar → `navigate('/company-selection')`. Hoje usuário precisa fazer logout para trocar |

### 🟡 MÉDIA

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| M1 | **Sem toast de feedback no 401** (vínculo removido) | Frontend ([api.ts:199](toka/src/lib/api/client.ts)) | Variação perder vínculo | Mostrar `notifyApiError("Seu acesso a esta empresa foi removido")` antes de limpar session |
| M2 | **Cache reset usa key genérica** (`removeQueries(['properties'])`) | Frontend (PropertiesContext, DealsContext) | 6 | Usar key com `company_id` ou chamar `queryClient.clear()` global no `selectCompany()` |
| M3 | **`selectCompany()` não invalida queryClient diretamente** — race condition | Frontend ([AuthContext.tsx:243-264](toka/src/app/contexts/AuthContext.tsx)) | 6 | Adicionar `await queryClient.cancelQueries()` + `queryClient.clear()` antes de mudar contexto |
| M4 | **`DATABASE_URI_SERVICE` fallback** — se não provisionado, service pool = pool normal | Backend ([pkg/database/postgres.go](pkg/database/postgres.go)) | infra | Validar em startup que `DATABASE_URI_SERVICE` ≠ `DATABASE_URI`; sem isso DLQ/outbox/cron rodam com RLS (bug latente) |
| M5 | **Storage folder convention edge case** | Backend / Storage | upload | Policies assumem `/tenant_id/...`. Se app upload sem pasta, RLS pode permitir erro ou bloquear. Validar convenção em todos os uploads |
| M6 | **Audit `company.switched` não publicado** | Backend (toca-auth `SwitchContext`) | 6 | Adicionar `audit.Record(ctx, "company.switched", account_id)` com from/to tenant_id |
| M7 | **Lazy migration de `functional_role`** com default "corretor" sem alerta | Backend ([auth_service.go:237-343](toca-auth/internal/service/auth_service.go)) | 5/7 | Logar warning quando migration cai no default; pode mascarar permissões erradas |
| M8 | **Preferences sync `last_company_id`** sem validação de timing no refresh token | Backend | 9 | Se refresh acontece durante write, race pode salvar valor antigo |

### 🟢 BAIXA

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| B1 | JWT claims vazios fazem RLS negar tudo (seguro by-default) | Backend | infra | OK — comportamento esperado, mas vale documentar |
| B2 | `/metrics` é público (read-only Prometheus) | Backend | infra | Validar que não vaza métricas com tenant_id em labels |
| B3 | Sem mensagem clara quando usuário sem empresa tenta acessar rota privada | Frontend | Variação sem empresa | Hoje redireciona silencioso para /onboarding |

---

## Auditoria detalhada por etapa

### Etapa 1 — Login inicial ✅

- **Backend**: [auth_handler.go:379-397](toca-auth/internal/api/v1/handlers/auth_handler.go) retorna `accounts` (companies) com tenant_id, role, label.
- **Frontend**: [AuthContext.tsx:10](toka/src/app/contexts/AuthContext.tsx) carrega `companies[]` no state.

### Etapa 2 — Detecção multi-tenant + redirect ✅

- **Frontend Login**: [Login.tsx:276-286](toka/src/app/pages/Login.tsx):
  - 0 companies → `/onboarding`
  - >0 companies sem `current_company_id` → `/company-selection`
  - caso contrário → `/`
- **CompanySelection top bar**: [CompanySelection.tsx:29-34](toka/src/app/pages/CompanySelection.tsx) ✅
- **Título** "Selecione seu Workspace" + **subtítulo** ✅

### Etapa 3 — Selecionar empresa ✅

- **Cards** com Avatar (1ª letra), Nome, Badge UPPERCASE, Email, ArrowRight: [CompanySelection.tsx:54-82](toka/src/app/pages/CompanySelection.tsx) ✅
- **Animação staggered**: `delay: index * 0.1` ✅
- **handleSelectCompany**: [CompanySelection.tsx:12-18](toka/src/app/pages/CompanySelection.tsx) chama `selectCompany()` + redirect
- **selectCompany() persistência**: [AuthContext.tsx:243-264](toka/src/app/contexts/AuthContext.tsx) salva localStorage + chamada backend
- **Backend SwitchContext**: [auth_handler.go:819-850](toca-auth/internal/api/v1/handlers/auth_handler.go) valida membership + atualiza `app_metadata.tenant_id` ✅

### Etapa 4 — Operação isolada (header X-Tenant-Id) ✅

- **Frontend api.ts:135-138**: header `X-Tenant-Id` em **todas** as requests ✅
- **Backend middleware**: [pkg/auth/middleware.go:90-293](pkg/auth/middleware.go) valida JWT + injeta `tenant_id` em context ✅

### Etapa 5 — Permissões admin ✅

- **Backend RBAC**: `RequirePermission()` middleware aplica catalog.ts ([middleware.go:593-670](pkg/auth/middleware.go)) ✅

### Etapa 6 — Trocar empresa via menu ❌

- **Frontend**: [Layout.tsx:335](toka/src/app/components/layout/Layout.tsx) **só tem logout button, sem item "Trocar empresa"** (A1)
- **Cache reset**: PropertiesContext/DealsContext escutam `user?.current_company_id` e chamam `removeQueries(['properties'])` genérico (M2)
- **selectCompany não invalida queryClient direto** (M3) — race condition

### Etapa 7 — Permissões gestor ✅

- **Backend catalog.ts** diferencia profile (admin vs gestor) — abas "Permissões" e "Notificações" só para admin ✅

### Etapa 8 — Isolamento de dados (RLS) ✅

**Esta é a melhor parte da jornada:**
- **RLS automático** via PL/pgSQL loop em [supabase/migrations/20260421120000_finalize_jsonb_rls.sql](supabase/migrations/20260421120000_finalize_jsonb_rls.sql)
- **Policies padrão**:
  ```sql
  SELECT: tenant_id = (auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid
  ALL:    tenant_id = (auth.jwt() -> 'app_metadata' ->> 'tenant_id')::uuid (USING + WITH CHECK)
  ```
- **JWT injection per-request**: [pkg/database/postgres.go](pkg/database/postgres.go) `BeforeAcquire` callback injeta `request.jwt.claims` em cada checkout
- **Repositories duplicam filtro**: `WHERE tenant_id = $1` em queries (defense in depth)
- **Schemas com RLS**: core, crm, deal, financial, ops, portal, comm, ai, audit, signature, calendar (11 schemas)
- **Service pool separado** para bypass via `service_role` (DLQ/outbox/cron)

### Etapa 9 — Persistência de "última empresa" ✅

- **Backend**: [auth_service.go:117-166](toca-auth/internal/service/auth_service.go) atualiza `accounts.user_preferences.last_company_id`
- **Frontend AuthContext:85-114** auto-recupera no próximo login
- ⚠️ M8: race condition em refresh token

### Variação — Cadastrar nova empresa ✅

- **Backend `CreateCompany`**: [auth_handler.go:612-639](toca-auth/internal/api/v1/handlers/auth_handler.go) cria tenant + adiciona user como owner
- **Frontend**: botão "+ Cadastrar Nova Empresa" em CompanySelection ✅
- **Onboarding modal 3 passos**: Empresas.tsx renderiza fluxo ✅

### Variação — Tentar acessar entidade de outro tenant ✅

- **RLS** filtra automaticamente; repository retorna 404 (não encontrado) por filtro `tenant_id`
- Nenhum vazamento via URL direta

### Variação — Usuário com 1 empresa ✅

- **Frontend Login** pula `/company-selection` quando `companies.length === 1`

### Variação — Usuário sem empresa ✅

- **Frontend** redireciona para `/onboarding`

### Variação — Perder vínculo (401) ⚠️

- **Backend** retorna 401 quando user removido (token continua válido mas RLS nega tudo)
- **Frontend api.ts:199** limpa session + redireciona para /login
- ⚠️ Sem toast/mensagem clara (M1)

---

## Pontos positivos

### Frontend
- ✅ AuthContext robusto com auto-select + sync server-side `last_company_id`
- ✅ CompanySelection bem implementada (animação, badges UPPERCASE, layout limpo)
- ✅ Header `X-Tenant-Id` em todas requests via interceptor
- ✅ ProtectedRoute redirect não-autenticado
- ✅ Login redireciona corretamente nos 3 casos (0/1/N empresas)

### Backend
- ✅ JWT app_metadata bem estruturado (tenant_id + functional_role + permissions)
- ✅ SwitchContext valida membership antes de mudar
- ✅ Persistência multi-device via `app_metadata` (não session server state)
- ✅ Refresh token preserva tenant_id existente
- ✅ Functional role com lazy migration (default "corretor" se ausente)

### Transversal (RLS)
- ✅ **Dupla camada de isolamento**: app queries + RLS policies (defense in depth)
- ✅ **Automação** via loop PL/pgSQL: qualquer nova tabela com `tenant_id` ganha policies automaticamente
- ✅ **JWT injection per-request** garante isolamento mesmo com pool compartilhado
- ✅ **Storage policies alinhadas** com DB (folder-based isolation)
- ✅ **Service pool separado** para bypass autorizado
- ✅ **Sem queries hardcoded sem tenant_id** nos spot checks

---

## Comparação cross-jornada

| Aspecto | J01 | J02 | J03 | J04 | J05 | J06 | J07 | J08 | **J09** | J10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Frontend ~ % | 70% | 70% | 75% | 40% | 80% | 75% | 96% | 60% | **82%** | 65% |
| Backend ~ % | 67% | 60% | 80% | 75% | 60% | 80% | 80% | 50% | **82%** | 35% |
| Risco segurança | (audit) | — | — | — | (2 bugs) | (CORS) | (PII) | (transfers leak) | **🟢 1/5** | LGPD risk |
| Maturidade | médio | médio | back > front | back > front | médio | bom | excelente | front ok, back fraco | **mais madura** | infra ok, cobertura fraca |

A **J09 é a jornada mais madura** entre as 10 auditadas. A arquitetura multi-tenant é o ponto forte da plataforma — isolamento robusto, automação de policies, defesa em profundidade. Gaps são pontuais e majoritariamente UX.

---

## Plano de correção sugerido

### Sprint 0 — UX gap (1-2 dias)

1. **A1**: Adicionar item "Trocar empresa" no dropdown do avatar (Layout.tsx)
2. **M1**: Toast no 401 ("Seu acesso a esta empresa foi removido")

### Sprint 1 — Cache hygiene + audit (1 semana)

3. **M2 + M3**: `queryClient.clear()` global em `selectCompany()` + cancelQueries antes
4. **M6**: `audit.Record("company.switched")` em SwitchContext
5. **M7**: Logar warning quando lazy migration cai no default "corretor"

### Sprint 2 — Hardening infra (3-5 dias)

6. **M4**: Validar `DATABASE_URI_SERVICE` distinto em startup + falha se igual ao pool
7. **M5**: Validar convenção `/tenant_id/...` em todos os uploads + testes
8. **M8**: Lock no preferences update durante refresh token

---

## Próximos passos sugeridos

1. **Sprint 0 imediato** — UX gap (A1) impacta percepção de qualidade
2. **Documentar arquitetura multi-tenant** — esta é uma das peças mais sofisticadas e poderia ser referência interna (case study)
3. **Penetration test cross-tenant** — testar 2 tenants reais tentando vazar dados via:
   - URL direta a entidade de outro tenant
   - Refresh token com tenant_id manipulado
   - Upload em pasta de outro tenant
   - SQL injection via filtros

---

## Anexos

- BDD: [09-multi-tenant-workspaces.feature](./09-multi-tenant-workspaces.feature)
- Auditorias anteriores: [VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md) a [VALIDATION-08](./VALIDATION-08-portal-proprietario.md)
- Frontend AuthContext: [toka/src/app/contexts/AuthContext.tsx](../../toka/src/app/contexts/AuthContext.tsx)
- Frontend CompanySelection: [toka/src/app/pages/CompanySelection.tsx](../../toka/src/app/pages/CompanySelection.tsx)
- Frontend Login redirects: [toka/src/app/pages/Login.tsx](../../toka/src/app/pages/Login.tsx)
- Frontend api.ts: [toka/src/lib/api/client.ts](../../toka/src/lib/api/client.ts)
- Backend auth_handler: [toca-auth/internal/api/v1/handlers/auth_handler.go](../../toca-auth/internal/api/v1/handlers/auth_handler.go)
- Backend auth_service: [toca-auth/internal/service/auth_service.go](../../toca-auth/internal/service/auth_service.go)
- Backend middleware: [pkg/auth/middleware.go](../../pkg/auth/middleware.go)
- Backend postgres pool: [pkg/database/postgres.go](../../pkg/database/postgres.go)
- Migration RLS automation: [supabase/migrations/20260421120000_finalize_jsonb_rls.sql](../../supabase/migrations/20260421120000_finalize_jsonb_rls.sql)
