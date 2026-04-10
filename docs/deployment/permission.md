# Permissões & Acessos — Funcionalidade End-to-End



## Context



A tela **Configurações → Permissões & Acessos** existe (`toka/src/app/pages/Settings.tsx:1785-2061`), persiste em MongoDB (`role_permissions` via `PUT /api/v1/company-settings/permissions`) e exibe uma matriz de 4 papéis × 15 permissões. Mas a configuração **não controla nada** que o usuário vê ou faz hoje. Achados confirmados:



1. **Mismatch de vocabulário**: a UI grava colunas com chaves `admin/gerente/corretor/assistente`, mas o claim JWT `Permission` é populado a partir de `CompanyMember.Profile` (`toca-auth/.../auth_service.go:405-411` no `SwitchContext`), cujos valores são `admin/manager/member/viewer` (AccountRole). O lookup `rolesMap["manager"]` sempre retorna nil → negação para qualquer não-admin. Hoje só funciona porque o middleware tem _bypass_ hardcoded para `admin/owner` (`pkg/auth/middleware.go:228-231`).

2. **Bug crítico no Login**: `auth_service.go:100` hardcoda `permission: "admin"` na geração do token — todo usuário recém-logado é admin até trocar de contexto. (`SwitchContext` corrige no fluxo normal porque a UI sempre auto-seleciona uma empresa, mas qualquer chamada antes disso bypassa tudo.)

3. **Catálogo descentralizado**: a UI usa IDs `p1..p15` (hardcoded em `Settings.tsx:165-181`); as rotas reais usam IDs como `properties:read`, `leads:write`, `deals:read`, `brokers:write`, `contracts:write` (em `toca-core/.../routes.go:63-67`, `toca-crm/.../routes.go:67-85`, `toca-deal/.../routes.go:72-105`). Os dois mundos não se conhecem.

4. **Frontend sem enforcement**: `ProtectedRoute` (`toka/src/app/components/ProtectedRoute.tsx`) só checa autenticação. `Layout.tsx:64-120` mostra todos os 18 itens de menu para todos. Não há `usePermission`, `<Can>` ou guards por rota.

5. **Buracos no backend**: `toca-financial` (todas as rotas), `toca-deal` (templates e documents), `toca-core` (`/company-settings/permissions` PUT, webhooks, api-keys, appearance), e `toca-crm` (todas as rotas de roleta) **não usam** `RequirePermission` — qualquer autenticado consegue tudo.

6. **`defaultRole` é placebo**: o dropdown "Perfil padrão para novos usuários" (`Settings.tsx:1877-1889`) mantém estado local mas o método `save` (linhas 1818-1831) nem o envia. A criação de membro em `toca-auth/.../invitation_service.go:440-442` usa o role do convite e não consulta o default da empresa.

7. **`SettingsService.GetPermissions` não tem seed** (`toca-core/.../settings_service.go:143-152`): retorna `RolePermissions{}` vazio quando não há config, fazendo a UI cair no mock `INITIAL_PERMISSIONS`.

8. **Custom roles são cosméticos**: salvos mas sem efeito na lookup do middleware.

9. **Spec de produto descreve 9 papéis funcionais** (`docs/product/plataforma-suite-imobiliarias.md` §3.3-3.4): admin, gestor, corretor, operações, financeiro, marketing, auditor, parceiro, cliente. A UI atual cobre só 4 e usa nomes que não batem com o backend.



**Objetivo desta mudança:** trazer as 6 dimensões para coerência — 9 papéis funcionais alinhados ao spec, vocabulário único de permissões compartilhado entre front e todos os backends, enforcement real em ambos os lados, configuração persistida e aplicada na criação de membros, e seed de defaults para que tenants novos já comecem com uma matriz sensata.



---



## Decisões de escopo (confirmadas com o usuário)



- **Backend enforcement**: aplicar em **todos os serviços** (`toca-core`, `toca-crm`, `toca-deal`, `toca-financial`).

- **Papéis**: **expandir para 9 papéis funcionais** definidos no spec.

- **Modelo de dados**: introduzir um **novo campo `FunctionalRole`** em `CompanyMember` (mantendo `Profile`/AccountRole intacto). Migração lazy — usuários sem `FunctionalRole` recebem o `defaultRole` do tenant na próxima troca de contexto.

- **Middleware**: passa a usar `FunctionalRole` para lookup na matriz; mantém o bypass de `Profile in {admin, owner}` como _safety net_ para administradores de sistema.

- **Custom roles**: continuam cosméticos nesta iteração (documentado como _Phase 2_).

- **ABAC scoping** ("corretor vê só leads atribuídos"): fora de escopo — _Phase 2_.

- **Compatibilidade de IDs**: as permissions já em uso nos backends (`leads:write`, `deals:read`, `properties:write`, etc.) **são preservadas**. Novos IDs são adicionados ao catálogo.



---



## Os 9 papéis funcionais



| ID | Label | AccountRole equivalente (bypass) |

|---|---|---|

| `admin` | Administrador | ✓ bypassa via Profile=admin/owner |

| `gestor` | Gestor Comercial | — |

| `corretor` | Corretor | — |

| `operacoes` | Operações & Compliance | — |

| `financeiro` | Financeiro | — |

| `marketing` | Marketing | — |

| `auditor` | Auditor / Leitor | — |

| `parceiro` | Parceiro / Stakeholder | — |

| `cliente` | Cliente Final | — (mantido para futuro; hoje clientes acessam via portal token) |



Defaults derivados de `docs/product/plataforma-suite-imobiliarias.md` §3.4. Marcados em arquivo único para front e back.



---



## Plano de implementação



### 1. Catálogo canônico de permissões e papéis



**1.1 — `pkg/auth/roles.go`** (novo) — enum de Go com as 9 constantes:

```go

const (

    FunctionalRoleAdmin      = "admin"

    FunctionalRoleGestor     = "gestor"

    FunctionalRoleCorretor   = "corretor"

    FunctionalRoleOperacoes  = "operacoes"

    FunctionalRoleFinanceiro = "financeiro"

    FunctionalRoleMarketing  = "marketing"

    FunctionalRoleAuditor    = "auditor"

    FunctionalRoleParceiro   = "parceiro"

    FunctionalRoleCliente    = "cliente"

)

var AllFunctionalRoles = []string{...}

func IsValidFunctionalRole(r string) bool {...}

```



**1.2 — `pkg/auth/permission_catalog.go`** (novo) — slice canônico de permissions com defaults:

```go

type PermissionDef struct {

    ID            string

    Label         string

    Module        string

    DefaultRoles  map[string]bool // 9 roles

}

var PermissionCatalog = []PermissionDef{...}

```

Cobertura mínima (~40 entradas, IDs no formato `modulo:acao`):

- **Leads** — `leads:read`, `leads:write`, `leads:delete`, `leads:reassign`, `leads:import_export`, `leads:configure_roulette` _(reaproveita `leads:read/write` que já existem em toca-crm)_

- **Brokers** — `brokers:read`, `brokers:write`, `brokers:delete` _(já existem em toca-crm)_

- **Properties** — `properties:read`, `properties:write`, `properties:delete`, `properties:publish` _(reaproveita ids de toca-core; alias `imoveis:*` opcional)_

- **Deals/Esteira** — `deals:read`, `deals:write`, `deals:delete`, `deals:approve` _(reaproveita ids de toca-deal)_

- **Contracts** — `contracts:read`, `contracts:write`, `contracts:delete`, `contracts:sign` _(reaproveita ids de toca-deal)_

- **Templates** — `templates:read`, `templates:write`, `templates:delete`

- **Documents** — `documents:read`, `documents:write`, `documents:delete`, `documents:validate`

- **Financeiro** — `finance:read`, `finance:write`, `finance:export`, `finance:approve_transfer`

- **Charges/Cobranças** — `charges:read`, `charges:write`

- **Fiscal** — `fiscal:read`, `fiscal:generate`

- **Locação** — `rentals:read`, `rentals:write`, `rentals:inspect`

- **Reports** — `reports:read`, `reports:export`

- **Empresa** — `company:read_members`, `company:manage_members`

- **Settings** — `settings:manage_appearance`, `settings:manage_permissions`, `settings:manage_general`, `settings:manage_integrations`

- **Audit** — `system:view_audit_trail`



**1.3 — `toka/src/lib/permissions/catalog.ts`** (novo) — espelho TS com `PERMISSION_CATALOG`, `FUNCTIONAL_ROLES`, `ROLE_LABELS`, `PERMISSION_LABELS_PT`, `DEFAULT_MATRIX`. Importado em `Settings.tsx` no lugar do `INITIAL_PERMISSIONS` hardcoded (linhas 165-181) e usado pelos hooks de frontend.



**Convenção:** Go é a fonte da verdade dos IDs (porque os middlewares usam strings literais nas rotas hoje). O TS é gerado/copiado manualmente — sem codegen, mas a doc em `permissions.md` instrui a manter sincronizado.



---



### 2. Modelo de dados — `FunctionalRole` em CompanyMember



**2.1 — `toca-auth/internal/domain/company/company.go`** — adicionar campo:

```go

type CompanyMember struct {

    AccountID      string

    Profile        string // existente: AccountRole (admin/manager/member/viewer)

    FunctionalRole string // novo: 9 valores funcionais

}

```



**2.2 — `toca-auth/internal/service/auth_service.go`** (linhas 397-419, `SwitchContext`):

- Após localizar o member (loop linhas 406-411), também extrair `FunctionalRole`.

- Se vazio: chamar (via interface nova) o `toca-core` `SettingsService.GetDefaultRole(tenantID)` e usar como fallback. Se falhar: cair em `corretor`.

- Persistir o `FunctionalRole` resolvido de volta no member (`accountRepo.Update`) — _migração lazy_.

- Passar `functionalRole` (não mais `member.Profile`) como o `permission` ao `GenerateTokenPair`.

  - **Importante**: preservamos o bypass — incluir um **novo claim** `FunctionalRole` no JWT e manter `Permission` como o profile (admin/manager/etc.). O middleware passa a ler o novo claim para lookup, e mantém `Permission` para o fallback de bypass.



**2.3 — `pkg/auth/middleware.go` Claims struct**:

```go

type Claims struct {

    ...

    Role             string `json:"role"`             // existente (functional do User)

    Permission       string `json:"permission"`       // existente (Profile/AccountRole)

    FunctionalRole   string `json:"functional_role"`  // NOVO (do CompanyMember)

    ...

}

```

- `RequirePermission` (linhas 209-255): bypass continua olhando `Permission == "admin"|"owner"`. **A nova lookup** lê `c.GetString("functional_role")` (após Middleware setar `c.Set("functional_role", claims.FunctionalRole)`) e usa esse valor em `rolesMap[functionalRole]`.



**2.4 — `toca-auth/internal/service/auth_service.go:100`** — corrigir o bug do Login:

- Antes do auto-switch context, o token de Login carrega só dados pessoais. Substituir o hardcode `"admin"` por `""` (string vazia). O middleware vai recusar permissões granulares quando `FunctionalRole == ""`, forçando o cliente a chamar `/auth/switch-context`. Endpoints que rodam pré-switch (como `/me`, `/companies`, `/switch-context`) não usam `RequirePermission`, então continuam funcionando.

- Documentar isso explicitamente em `auth_service.go` com um comentário.



**2.5 — `toca-auth/internal/service/invitation_service.go`** (linhas 391-449):

- Quando `AcceptInvitation` cria o `CompanyMember`, popular `FunctionalRole` com `invite.Role` se for um valor funcional válido, senão consultar `SettingsService.GetDefaultRole(tenantID)`.

- Em `AcceptPublicInvitation` (linha 320-389): substituir o `"admin"` hardcoded da geração de token (linha 377) pela mesma lógica de `FunctionalRole`.



---



### 3. Default Role e seed da matriz (toca-core)



**3.1 — `toca-core/internal/domain/core/settings/models.go`** (linhas 49-54):

```go

type RolePermissions struct {

    ID          interface{}  `bson:"_id,omitempty" json:"id"`

    TenantID    string       `bson:"tenant_id"     json:"tenant_id"`

    DefaultRole string       `bson:"default_role"  json:"defaultRole"` // NOVO

    Permissions []Permission `bson:"permissions"   json:"permissions"`

    CustomRoles []CustomRole `bson:"custom_roles"  json:"customRoles"`

}

```



**3.2 — `toca-core/internal/domain/core/settings/permission_catalog.go`** (novo) — função `BuildDefaultMatrix() []Permission` que retorna a matriz default a partir do catálogo de `pkg/auth/permission_catalog.go`. Usada como seed.



**3.3 — `toca-core/internal/service/settings_service.go`**:

- **`GetPermissions`** (linhas 143-152): se repo retorna nil, devolver `RolePermissions{TenantID, DefaultRole: "corretor", Permissions: BuildDefaultMatrix()}` em vez de struct vazio.

- **`UpdatePermissions`** (linhas 154-160): validar `DefaultRole` (deve estar em `auth.AllFunctionalRoles`); validar que cada `Permission.ID` está no catálogo; rejeitar permissions desconhecidas.

- **Novo método** `GetDefaultRole(ctx, tenantID) (string, error)` — leitura barata só do `default_role`. Cacheable em memória (TTL 60s) opcional, mas não obrigatório nesta fase.

- **Novo método** `GetEffectivePermissions(ctx, tenantID, functionalRole) ([]string, error)`:

  - Se `functionalRole == "admin"`: retorna **todas** as IDs do catálogo (consistência com bypass).

  - Senão: lê matriz do tenant, mescla com defaults do catálogo (se permissão não configurada → usa default do catálogo), filtra por `roles[functionalRole] == true`, retorna lista de IDs.



**3.4 — Novo handler** `toca-core/internal/api/v1/handlers/permissions_handler.go`:

- `GET /api/v1/me/permissions` → `{ functional_role: "corretor", profile: "member", permissions: ["leads:read", "properties:read", ...] }`. Lê tenant_id e functional_role do contexto, chama `GetEffectivePermissions`.



**3.5 — `toca-core/internal/api/routes/routes.go`**:

- Registrar a nova rota `v1.GET("/me/permissions", permissionsHandler.GetMyPermissions)` (sem `RequirePermission` — todo logado precisa).

- Atualizar permissions de properties para serem coerentes com o catálogo (manter `properties:read/write/delete`, adicionar middleware em `/interested-leads`, `/capturing-brokers`, `/owners`, `/active-deal` que hoje estão sem):

  - Linhas 70-74 → adicionar `RequirePermission(permissionAdapter, "properties:write")`.

- **Aplicar middleware nos endpoints administrativos** (linhas 86-109):

  - `PUT /company-settings/permissions` → `settings:manage_permissions`

  - `PUT /company-settings/appearance` → `settings:manage_appearance`

  - `PUT /company-settings` → `settings:manage_general`

  - `POST/PUT/DELETE /company-settings/webhooks*` → `settings:manage_integrations`

  - `POST/DELETE /company-settings/api-keys*` → `settings:manage_integrations`

  - `POST /company-settings/logo` → `settings:manage_appearance`

- **Cross-service**: `SettingsService` precisa expor `GetDefaultRole` via interface compartilhada para `toca-auth` poder consultar. Como `toca-auth` não importa `toca-core` (e vice-versa) hoje, usamos uma das opções:

  - **Opção A**: o `toca-auth` lê direto da collection `toca_core.role_permissions` via cliente Mongo compartilhado (mesmo padrão que `toca-crm/repository/mongodb/permission_repository.go` já usa para ler permissions de toca_core).

  - **Opção B**: HTTP call para toca-core.

  - **Decisão**: Opção A — direto via Mongo é consistente com o pattern existente, mais barato e sem dependência circular. Criar `toca-auth/internal/repository/mongodb/tenant_settings_repository.go` que lê só o `default_role` da collection `toca_core.role_permissions`.



---



### 4. Aplicar `RequirePermission` em todos os serviços



#### 4.1 toca-crm (`toca-crm/internal/api/routes/routes.go`)

Adicionar middleware nas rotas que hoje estão abertas:

- `leads.GET("/roulette", ...)` → `leads:configure_roulette`

- `leads.PUT("/roulette", ...)` → `leads:configure_roulette`

- `leads.POST("/roulette/simulate", ...)` → `leads:configure_roulette`

- `leads.GET("/roulette/history", ...)` → `leads:configure_roulette`

- (As demais rotas de leads e brokers já estão protegidas — mantém.)



#### 4.2 toca-deal (`toca-deal/internal/api/routes/routes.go`)

Adicionar middleware nos grupos templates e documents:

- `templates.POST` → `templates:write`

- `templates.GET, GET/:id` → `templates:read`

- `templates.PUT, DELETE` → `templates:write` / `templates:delete`

- `documents.POST, PUT, *upload, *versions` → `documents:write`

- `documents.GET, /search, /entity` → `documents:read`

- `documents.DELETE` → `documents:delete`

- `documents.GET/:id/download*` → `documents:read`



#### 4.3 toca-financial (`toca-financial/internal/api/routes/routes.go`)

**Não tem `permission_repository.go` — criar primeiro.**



- **Novo** `toca-financial/internal/repository/mongodb/permission_repository.go` — copy-paste do `toca-crm/.../permission_repository.go`, ajustando o package. Lê de `toca_core.role_permissions`.

- Em `routes.go`:

  - Inicializar `permissionRepo := mongodb.NewPermissionRepository(db.Client)`

  - Aplicar middleware:

    - commissions: `finance:read` (GET) / `finance:write` (POST)

    - invoices: `finance:read` (GET) / `finance:write` (POST, /pay)

    - transactions: `finance:read` / `finance:write` / `finance:delete`

    - charges: `charges:read` / `charges:write`

    - transfers: `finance:read` (GET) / `finance:write` (POST) / `finance:approve_transfer` (POST /approve, /process)

    - collections: `charges:read` / `charges:write`

    - delinquency: `charges:read`

    - payments: `finance:write`

    - fiscal: `fiscal:read` (GET) / `fiscal:generate` (POST)

  - Webhooks (linha 162-165) ficam públicos como hoje (assinados pelo provedor).



---



### 5. Frontend — camada de enforcement



**5.1 — `toka/src/lib/permissions/catalog.ts`** (novo, item 1.3 acima).



**5.2 — `toka/src/app/services/settings.service.ts`**:

- Adicionar `defaultRole` em `RolePermissions` (linha 75) e em `Permission` (linha 61): `roles` continua `Record<string, boolean>` mas as keys agora são as 9 funcionais.

- Adicionar `getMyPermissions()` chamando `GET /me/permissions`.



**5.3 — `toka/src/lib/permissions/PermissionsContext.tsx`** (novo):

- Provider que carrega `/me/permissions` e expõe `{ functionalRole, profile, permissions: Set<string>, can(id), isLoading, refresh() }`.

- Refresh automático após `selectCompany` (escuta no `AuthContext`) ou expor um método `refresh` chamado pelo `AuthContext`.



**5.4 — `toka/src/lib/permissions/usePermission.ts`** (novo):

- `usePermission(id: string): boolean`

- `useCan(): (id: string, opts?: { anyOf?: string[] }) => boolean`

- `useFunctionalRole(): string`



**5.5 — `toka/src/lib/permissions/Can.tsx`** (novo):

```tsx

<Can permission="leads:import_export">

  <Button>Exportar</Button>

</Can>

<Can anyOf={["leads:read", "leads:write"]} fallback={<Locked/>}>...</Can>

```



**5.6 — `toka/src/app/components/RequirePermission.tsx`** (novo) — guard de rota. Renderiza `<AccessDenied/>` quando negado.



**5.7 — `toka/src/app/pages/AccessDenied.tsx`** (novo) — página simples com mensagem + botão "Voltar".



**5.8 — `toka/src/app/context/AuthContext.tsx`**:

- Em `fetchUserData` (linhas 53-117), após setar usuário, disparar `permissionsContext.refresh()` (via callback ou eventbus simples). Alternativa: deixar o `PermissionsContext` observar `user.id`/`current_company_id` e refazer fetch sozinho.

- Em `selectCompany` (linhas 178-196): forçar refresh das permissions após o switch context.



**5.9 — `toka/src/main.tsx`** ou onde o `<AuthProvider>` mora — envolver com `<PermissionsProvider>` (depois de `AuthProvider`).



---



### 6. Frontend — aplicar guards no roteamento, navegação e ações



**6.1 — `toka/src/app/routes.tsx`**:

- Adicionar rota `{ path: "access-denied", Component: AccessDenied }` dentro do bloco protegido.

- Envolver rotas com `<RequirePermission permission="...">`:

  - `/leads`, `/leads/:id` → `leads:read`

  - `/roleta` → `leads:configure_roulette`

  - `/imoveis`, `/imoveis/:id` → `properties:read`

  - `/contratos/:id` → `contracts:read`

  - `/modelos-contrato` → `templates:read`

  - `/documentos` → `documents:read`

  - `/esteira` → `deals:read`

  - `/financeiro` → `finance:read`

  - `/inadimplencia` → `charges:read`

  - `/fiscal` → `fiscal:read`

  - `/relatorios` → `reports:read`

  - `/locacao` → `rentals:read`

  - `/manutencao` → `rentals:inspect`

  - `/parceiros` → (manter aberto por enquanto — escopo Phase 2)

  - `/audit-trail` → `system:view_audit_trail`

  - `/empresas` → `company:read_members`

  - `/configuracoes` → todos podem entrar; abas internas filtradas pelo próprio Settings.tsx

  - `/notificacoes` → todos

  - Dashboard (`/`), `/mensagens`, `/agenda`, `/assinatura` → todos



**6.2 — `toka/src/app/components/Layout.tsx`** (linhas 64-120):

- Adicionar campo opcional `permission?: string` a cada item de `navGroups`.

- No render (linha 211+), filtrar: `group.items.filter(i => !i.permission || can(i.permission))`. Grupos vazios são removidos.

- Mapeamento: idêntico ao item 6.1.



**6.3 — Aplicar `<Can>` em botões/ações nas páginas mais visíveis** (não exaustivo, mas suficiente para validação end-to-end):

- **`Leads.tsx`**: botão Exportar/Importar (`leads:import_export`), Reatribuir (`leads:reassign`), Deletar lead (`leads:delete`).

- **`LeadRoulette.tsx`**: a página inteira já está coberta pela rota; o botão de Salvar continua visível dentro.

- **`Properties.tsx` / `PropertyDetails.tsx`**: Novo Imóvel (`properties:write`), Editar (`properties:write`), Excluir (`properties:delete`).

- **`Esteira.tsx`**: Aprovar (`deals:approve`), Mover etapa (`deals:write`).

- **`Finance.tsx`**: Exportar (`finance:export`), Nova transação (`finance:write`).

- **`FiscalReports.tsx`**: Gerar DIMOB/NFS-e (`fiscal:generate`).

- **`Settings.tsx`**: refatorar `TABS` (linhas 124-132) para filtrar por permission. A aba `permissions` exige `settings:manage_permissions`; `appearance` exige `settings:manage_appearance`; `integrations` exige `settings:manage_integrations`; `general` exige `settings:manage_general`; as outras (`profile`, `company`, `notifications`) ficam abertas.



---



### 7. Settings.tsx — Permissions Tab refatorada



**Arquivo:** `toka/src/app/pages/Settings.tsx` linhas 1785-2061.



- Remover `INITIAL_PERMISSIONS` hardcoded (linhas 165-181) e o tipo `PermissionRow` 4-fields (linhas 86-94). Usar `PermissionDef` do catálogo.

- O state `permissions` passa a ser `Record<PermissionId, Record<FunctionalRole, boolean>>`.

- A renderização da matriz (linhas 1891-1958) gera **9 colunas** ao invés de 4. UI ajustes:

  - Header da tabela: substituir as 4 `<th>` por um loop sobre `FUNCTIONAL_ROLES`.

  - O container da tabela ganha `overflow-x-auto` para acomodar 9 colunas em telas menores.

  - Nomes em PT: Admin, Gestor, Corretor, Operações, Financeiro, Marketing, Auditor, Parceiro, Cliente.

- O dropdown `defaultRole` (linhas 1877-1889): trocar as 4 opções pelas 9 do catálogo (`ROLE_LABELS`).

- O método `save` (linhas 1816-1833): incluir `defaultRole` no payload de `updatePermissions`.

- O `useEffect` (linhas 1797-1814): após receber a matriz do backend, mesclá-la com `DEFAULT_MATRIX` para preencher permissions novas que ainda não existem na config do tenant (forward compatibility).

- A aba inteira é envolvida por `<Can permission="settings:manage_permissions">` no `TABS` filter — usuário sem permissão nem vê.



---



### 8. Default Role aplicado a novos membros



**Fluxo**: quando admin convida → admin escolhe um role no convite (ou usa default da empresa) → invite criado com `Role` → usuário aceita → `CompanyMember.FunctionalRole` populado.



**8.1 — `toca-auth/internal/service/invitation_service.go`** (criação do invite):

- O endpoint `POST /companies/:id/invite` (em `routes.go:122` ou similar) recebe `{ email, role }`. Se `role` vazio, consultar `tenantSettingsRepo.GetDefaultRole(tenantID)`. Validar contra `auth.AllFunctionalRoles`.



**8.2 — `toca-auth/internal/service/invitation_service.go:391-449`** (`AcceptInvitation`):

- Ao adicionar `CompanyMember`, popular `FunctionalRole: invite.Role`.

- Manter `Profile` com mapping default: `admin` (functional) → `Profile=admin`, qualquer outro → `Profile=member`. Isso preserva o bypass de admin do middleware.



**8.3 — `toka/src/app/pages/Empresas.tsx`** (form de convite) e `toka/src/app/services/settings.service.ts` `createInvitation`:

- O dropdown de role do convite passa a listar os 9 roles funcionais.

- Default selecionado é o `defaultRole` retornado por `getPermissions()`.



---



### 9. Documentação



**9.1 — `docs/development/permissions.md`** (novo) — 1-2 páginas:

- Como adicionar uma nova permission ao catálogo (Go + TS, lembrando de manter sincronizados).

- Como aplicar `RequirePermission` em uma rota Go.

- Como usar `<Can>` e `usePermission` no React.

- Como o claim `FunctionalRole` flui pelo JWT.

- Roadmap: custom roles funcionais, ABAC scoping, audit log de mudanças, codegen do catálogo.



**9.2 — `docs/architecture/diagrams/permissions.md`** — atualizar o diagrama Mermaid existente para incluir o novo `FunctionalRole` field em `CompanyMember` e o claim `FunctionalRole` no `Claims`.



---



## Arquivos críticos



### Frontend (toka)

- **Novos**:

  - `toka/src/lib/permissions/catalog.ts`

  - `toka/src/lib/permissions/PermissionsContext.tsx`

  - `toka/src/lib/permissions/usePermission.ts`

  - `toka/src/lib/permissions/Can.tsx`

  - `toka/src/app/components/RequirePermission.tsx`

  - `toka/src/app/pages/AccessDenied.tsx`

- **Modificados**:

  - `toka/src/app/pages/Settings.tsx` — catálogo, 9 colunas, defaultRole salvo, abas filtradas

  - `toka/src/app/services/settings.service.ts` — `defaultRole`, `getMyPermissions`

  - `toka/src/app/context/AuthContext.tsx` — disparar refresh de permissions em login/switch

  - `toka/src/app/routes.tsx` — `RequirePermission` por rota + rota `/access-denied`

  - `toka/src/app/components/Layout.tsx` — filtrar `navGroups` por `can()`

  - `toka/src/app/main.tsx` (ou equivalente) — envolver com `<PermissionsProvider>`

  - `toka/src/app/pages/Empresas.tsx` — dropdown de convite com 9 roles

  - Páginas onde entram `<Can>`: `Leads.tsx`, `Properties.tsx`, `PropertyDetails.tsx`, `Esteira.tsx`, `Finance.tsx`, `FiscalReports.tsx`



### Shared (pkg)

- **Novos**: `pkg/auth/roles.go`, `pkg/auth/permission_catalog.go`

- **Modificado**: `pkg/auth/middleware.go` — adicionar `FunctionalRole` em `Claims`, em `Middleware()` setar no contexto, em `RequirePermission()` ler do contexto



### toca-auth

- **Modificados**:

  - `internal/domain/company/company.go` — `CompanyMember.FunctionalRole`

  - `internal/service/auth_service.go` — Login (sem hardcode), SwitchContext (lazy migration), GenerateTokenPair* (assinatura ganha `functionalRole`)

  - `internal/service/invitation_service.go` — populate `FunctionalRole` em accept; aceita `role` do convite com fallback no default do tenant

  - `internal/api/v1/handlers/auth_handler.go` — propagar `FunctionalRole` em Me / response

- **Novo**: `internal/repository/mongodb/tenant_settings_repository.go` — leitura de `toca_core.role_permissions` para `default_role`



### toca-core

- **Novos**:

  - `internal/domain/core/settings/permission_catalog.go` — `BuildDefaultMatrix()`

  - `internal/api/v1/handlers/permissions_handler.go` — `GET /me/permissions`

- **Modificados**:

  - `internal/domain/core/settings/models.go` — `RolePermissions.DefaultRole`

  - `internal/service/settings_service.go` — seed em `GetPermissions`, validações em `UpdatePermissions`, novos `GetDefaultRole`/`GetEffectivePermissions`

  - `internal/api/routes/routes.go` — nova rota `/me/permissions`, middleware nos endpoints administrativos de `/company-settings/*` e nos sub-endpoints de properties



### toca-crm

- **Modificado**: `internal/api/routes/routes.go` — middleware nas rotas de roleta



### toca-deal

- **Modificado**: `internal/api/routes/routes.go` — middleware em templates e documents



### toca-financial

- **Novo**: `internal/repository/mongodb/permission_repository.go` (cópia adaptada do toca-crm)

- **Modificado**: `internal/api/routes/routes.go` — middleware em todas as rotas



### Docs

- **Novo**: `docs/development/permissions.md`

- **Modificado**: `docs/architecture/diagrams/permissions.md` — incluir `FunctionalRole`



### Reuso (já existente, sem mudança)

- `pkg/auth/middleware.go` `Middleware()` e estrutura geral — só adicionando claim

- `toca-core/internal/api/middleware/permission_adapter.go` — interface compatível

- `toca-crm/internal/repository/mongodb/permission_repository.go` — pattern a seguir em toca-financial

- `toca-deal/internal/repository/mongodb/permission_repository.go` — idem



---



## Verificação end-to-end



Ambiente: `make dev` ou `docker-compose up` (frontend + toca-auth + toca-core + toca-crm + toca-deal + toca-financial + mongodb).



### Testes manuais



1. **Login + bootstrap admin**

   - Login como usuário com `Profile=admin`.

   - Verificar no DevTools que `GET /me/permissions` retorna lista completa.

   - Sidebar mostra todos os 18 itens.

   - `/configuracoes` → aba Permissões visível, matriz carrega com 9 colunas.



2. **Setup default role**

   - Em Configurações → Permissões, alterar default para `gestor`, salvar.

   - Inspecionar MongoDB `toca_core.role_permissions.<tenant>` → `default_role: "gestor"` persistido.



3. **Convite com role escolhido**

   - Em Empresas, convidar `gestor1@test.com` com role `gestor`.

   - Aceitar convite em sessão anônima.

   - Verificar no Mongo que `Account.Company.Members[gestor1].FunctionalRole == "gestor"`.



4. **Login como gestor**

   - Sidebar **não** mostra: Audit Trail, Fiscal (se default não permitir), Recuperação (se charges:read não permitir gestor).

   - `/me/permissions` retorna subset filtrado por gestor.

   - Acessar `/fiscal` direto → `<AccessDenied/>`.

   - `/configuracoes` → aba Permissões **escondida**.



5. **Marcar permission e refrescar**

   - Como admin, marcar `fiscal:read` para `gestor`, salvar.

   - Como gestor, refresh → sidebar agora mostra Fiscal, `/fiscal` carrega.



6. **Bypass via API direta**

   ```bash

   # como gestor

   curl -X DELETE -H "Authorization: Bearer $TOKEN" http://localhost/api/v1/properties/abc

   # → 403 Forbidden (properties:delete não está em gestor)

   

   curl -X PUT -H "Authorization: Bearer $TOKEN" http://localhost/api/v1/company-settings/permissions \

     -d '{"permissions":[]}'

   # → 403 Forbidden (settings:manage_permissions só admin)

   

   curl -X POST -H "Authorization: Bearer $TOKEN" http://localhost/api/v1/transactions \

     -d '{"amount":100}'

   # → 403 Forbidden ou 200 dependendo de finance:write para gestor

   ```



7. **Migração lazy**

   - Pegar um usuário existente (CompanyMember sem `FunctionalRole`).

   - Logar → SwitchContext deve popular `FunctionalRole` com `defaultRole` do tenant ou `corretor`.

   - Verificar no Mongo após o login.



### Testes automatizados



- **Backend**:

  - `pkg/auth`: testes de `IsValidFunctionalRole`, `BuildDefaultMatrix` cobertura.

  - `toca-core/internal/service/settings_service_test.go`: 

    - `GetEffectivePermissions(admin)` → todas

    - `GetEffectivePermissions(corretor)` → subset

    - `UpdatePermissions` rejeita IDs fora do catálogo

    - `UpdatePermissions` rejeita `DefaultRole` inválido

  - `toca-auth/internal/service/auth_service_test.go`: SwitchContext lazy-migrates `FunctionalRole`.

  - Integração: `httptest` simulando uma chamada `DELETE /properties/:id` com user gestor → 403.



- **Frontend** (opcional, mas recomendado):

  - `toka/src/lib/permissions/usePermission.test.ts` com `renderHook` e mock de `PermissionsContext`.

  - `RequirePermission.test.tsx` smoke.



---



## Fora de escopo (próxima iteração)



1. **Custom roles funcionais** — hoje cosméticos. Estender `RolePermissions.CustomRoles` com overrides por permission e ensinar o middleware a herdar do base role.

2. **ABAC scoping** — "corretor vê só leads atribuídos". Exige filtros no repositório (`assigned_to`, `team_id`, `carteira`) e decisão de ownership por recurso. Documentado em §4.4 do spec.

3. **Audit log de mudanças na matriz** — registrar em `audit_events` quem alterou permissão de quem, quando.

4. **Codegen catálogo Go → TS** — eliminar a duplicação manual entre `pkg/auth/permission_catalog.go` e `toka/src/lib/permissions/catalog.ts`.

5. **Cache distribuído de permissões** — hoje cada serviço lê Mongo direto a cada requisição. Adicionar Redis cache com TTL curto e invalidação via pub/sub.

6. **UI de criação de invite com preview de permissions** — mostrar ao admin o que cada role vai poder fazer antes de enviar o convite.

7. **Migração eager** — script para popular `FunctionalRole` em todos os members existentes de uma vez (hoje fazemos lazy).

