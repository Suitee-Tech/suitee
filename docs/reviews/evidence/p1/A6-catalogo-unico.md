# P1 / A6 — Fonte única do catálogo de permissões

Data: 2026-09-19. Escopo: `pkg/auth` (fonte), `pkg/cmd/gen-permission-catalog` (gerador),
`toka/src/shared/permissions/*` (consumidor), `toca-core` (validação do PUT),
`Makefile` (verificação de CI) e as telas que usavam ids inexistentes.

## O problema (achado A6 da revisão)

Backend e frontend mantinham **dois catálogos escritos à mão**, divergentes:

| Sintoma | Medição |
|---|---|
| Defaults divergentes | **46 de 63** permissões, **todas** na direção frontend mais permissivo |
| Ids só no frontend | 4 (`leads:receive_roulette`, `settings:manage_commission`, `company:manage_groups`, `company:manage_group_members`) — descartados em silêncio pelo `PUT /permissions` |
| Ids só no backend | 1 (`properties:capture`) — o tenant **não conseguia configurá-la** |
| Id fantasma | `properties:create` usado em 3 componentes, existente em catálogo nenhum |

Consequências reais: salvar a tela de Permissões persistia os defaults do FE e
**escalava privilégios** (`cliente` ganhava `documents:write`/`contracts:read`,
`operacoes` ganhava `settings:manage_general`); o `PUT` respondia
`200 permissions updated` mesmo descartando toggles; e a aba de Comissões estava
governada por uma permissão que não existe.

## O que foi feito

### 1. O catálogo Go é a única fonte; o TS é artefato gerado
- **Novo** `pkg/cmd/gen-permission-catalog` (roda no módulo `pkg`, então importa
  `pkg/auth` diretamente e não faz parsing de código):
  - valida o catálogo antes de gerar (ids únicos, `label`/`module` presentes,
    papéis dentro de `AllFunctionalRoles`, rótulo para todo papel);
  - resolve o caminho de saída a partir da **raiz do repo** (subindo até achar
    `go.work`) — a primeira execução gravou em `pkg/toka/...` por engano;
  - `-check` não escreve: falha com exit 1 quando o arquivo está defasado.
- **Gerado** `toka/src/shared/permissions/catalog.generated.ts` (64 permissões,
  9 papéis, `FUNCTIONAL_ROLES`, `ROLE_LABELS`, `PermissionDef`,
  `PERMISSION_CATALOG`, `DEFAULT_MATRIX`, `PERMISSION_LABELS_PT`, `PERMISSION_IDS`,
  `PERMISSION_MODULES`).
- `toka/src/shared/permissions/catalog.ts` passou a ser **só** `export * from "./catalog.generated"`.
- `make check-permission-catalog` (dentro de `make check`) falha se alguém editar
  o Go e esquecer de regerar.

### 2. Validação estrita no `PUT /company-settings/permissions`
- Novo `settings.InvalidPermissionMatrixError` + `settings.NormalizePermissionMatrix`:
  id fora do catálogo e chave de papel fora de `AllFunctionalRoles` viram **erro
  explícito** (não mais descarte silencioso); papéis ausentes viram `false`
  explícito no documento salvo.
- Handler mapeia para **400** com `unknown_permission_ids`/`unknown_roles`
  (antes: 200 mentiroso ou 500).

### 3. Frontend: a tela não salva às cegas e não usa ids fantasmas
- `PermissionsTab`: estado `loadState` (`loading|ready|failed`); `save()` **recusa**
  quando a carga não concluiu, com mensagem no `toast` do `Settings`; banner
  `role="alert"` visível enquanto não estiver pronto.
- `_constants.ts`: aba Comissões passa a usar `finance:write` (a permissão real da
  API de regras de comissão, `toca-financial/router.go:391-392`) em vez do id
  inexistente `settings:manage_commission`.
- `CompanyTab`: grupos passam a ser governados por **perfil** (owner/admin), que é
  como o backend decide (`group_service.checkCompanyAdmin`) — os ids
  `company:manage_groups`/`company:manage_group_members` saíram.
- `Properties.tsx`/`PropertyDetails.tsx`: removido `properties:create`; a criação
  de imóvel é gated por `properties:capture` (`toca-core/router.go:93`).

## Evidência

### Antes → depois (backend)
```
--- MUTAÇÃO 1: descarte silencioso de ids desconhecidos (comportamento anterior) ---
--- FAIL: TestUpdatePermissions_RejectsUnknownPermissionIDs
    MATRIZ INVÁLIDA ACEITA EM SILÊNCIO: ids desconhecidos deveriam gerar erro, não 200
--- FAIL: TestUpdatePermissions_RejectsUnknownRoleKeys
    chave de papel desconhecida aceita — viraria concessão viva na matriz
--- CORREÇÃO RESTAURADA ---
ok  github.com/oginoino/toca-core/internal/services
```
(`A6-mutation-silent-drop.txt`)

Testes novos: `toca-core/internal/services/settings_permissions_p0_test.go`
(5 casos: ids desconhecidos, papéis desconhecidos, default role inválido, catálogo
completo aceito + normalização, fantasma `settings:manage_commission` recusado —
em todos, **nada é persistido** quando a validação falha).

### Drift detectado no CI
```
--- catálogo Go alterado (auditor ganhou leads:read) SEM regerar o TS ---
Rode: go run ./pkg/cmd/gen-permission-catalog
exit status 1
make: *** [check-permission-catalog] Error 1
--- após regerar ---
gen-permission-catalog: .../catalog.generated.ts está atualizado (64 permissões, 9 papéis)
```
(`A6-drift-check.txt`)

Higiene da fonte: `pkg/auth/permission_catalog_test.go` (6 casos — ids
únicos/labels/módulos, papéis válidos, `RoleLabels` cobrindo `AllFunctionalRoles`,
capacidades documentadas concedidas, **fantasma não pode voltar**, ordem dos módulos).

### Antes → depois (frontend)
```
--- MUTAÇÃO: guarda de save removida (comportamento anterior) ---
AssertionError: promise resolved "undefined" instead of rejecting
 Tests  1 failed | 1 passed (2)
--- CORREÇÃO RESTAURADA ---
 Tests  2 passed (2)
```
(`A6-fe-save-guard-mutation.txt`)

Testes novos: `PermissionsTab.test.tsx` (recusa salvar com GET falho e **não chama
a API**; salva normalmente enviando o catálogo completo) e
`catalog.test.ts` (7 casos: `catalog.ts` é só reexport, cabeçalho de geração,
9 papéis com rótulo, `properties:capture` presente, fantasmas ausentes,
`DEFAULT_MATRIX` completo, nenhum papel fora da lista).

### Suítes
| Verificação | Resultado |
|---|---|
| `pnpm test` (frontend) | **177 arquivos / 1258 testes, 0 falhas** |
| `pnpm lint` (types + boundaries) | ok |
| `pnpm build` + `bundle:check` | ok (95 chunks, limite por chunk respeitado) |
| `go test ./...` em `pkg` | ok (todos os pacotes) |
| `go test ./...` em `toca-core` | ok (4 pacotes) |
| `make check` | `check-shell`, `check-compose`, `check-rls`, `check-route-guards`, `check-permission-catalog` — todos ok |

## Nota de infraestrutura (não é mudança de produto)
`VariableActions.test.tsx` (contract-editor, **sem relação** com permissões — não
importa o catálogo) falhava de forma intermitente por timeout de 5 s quando a
suíte completa roda em paralelo; o corpo do teste é síncrono e o caso passa
isolado. Apliquei timeout explícito de 20 s nesse único caso para a suíte não
produzir falha falsa. Nenhum comportamento do produto mudou.

## Pendências do A6 (conscientes)
- `GetEffectivePermissions` continua devolvendo o catálogo inteiro para
  `functional_role == "admin"` e o perfil root continua ignorando a matriz. Isso é
  o achado §3.3 (bypass de root) — decidir se o perfil root passa a ser limitável
  é decisão de produto, registrada no P2.
- Custom roles (`customRoles`) continuam persistidos sem serem lidos por nenhuma
  lógica de autorização — item separado (M6/P2).
- A matriz persistida de tenants existentes pode conter ids que hoje são
  rejeitados; o `PUT` passará a devolver 400 nesses casos (com a lista), o que é o
  comportamento desejado — mas vale rodar uma consulta em produção para saber
  quantos tenants seriam afetados antes do deploy:
  `SELECT tenant_id, jsonb_array_elements(metadata->'permissions')->>'id' FROM core.role_permissions;`
