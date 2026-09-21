# P1 — lote 2: A5 (fonte de decisão única + invalidação do cache)

Data: 2026-09-19. Serviços: `toca-core` (matriz), `pkg/clients` (cache dos consumidores), compose.

O achado A5 tinha três partes. A validação de chaves de papel já havia sido
resolvida no A6 (junto com a validação estrita); este lote fecha as outras duas.

---

## A5.1 — `/me/permissions` e o enforcement passam a ter UMA decisão

**Antes** — duas implementações da mesma regra:

| Caminho | Regra |
|---|---|
| enforcement (`middleware.PermissionAdapter` → `RequirePermission`) | linha salva pelo tenant; sem linha, default do catálogo |
| `/me/permissions` (`GetEffectivePermissions`) | **curto-circuito**: `functional_role == "admin"` ⇒ catálogo inteiro |

Consequência: um tenant que salvasse `admin: false` numa permissão via o
enforcement **negar** e a tela **conceder** (e o inverso quando a permissão era
concedida depois removida). A tela mentia sobre o que o servidor aplicaria.

**Depois** — a regra vive em um só lugar, no domínio:

```go
// internal/domain/core/settings/effective_matrix.go
func EffectiveRoleMap(stored, defaultMatrix []Permission, permissionID string) map[string]bool
func EffectiveMatrix(stored []Permission) map[string]map[string]bool
func EffectivePermissionsForRole(stored []Permission, functionalRole string) []string
```

- `PermissionAdapter.GetRolesMap` → usa `EffectiveRoleMap`;
- `GetEffectivePermissions` → usa `EffectivePermissionsForRole` (curto-circuito
  removido);
- bypass de root continua existindo, mas no eixo de **perfil**
  (`IsRootProfile`), antes de qualquer consulta à matriz — como sempre foi.

**Evidência (mutação)** — `A5-decisao-unica-mutation.txt`:
```
--- MUTAÇÃO: /me/permissions volta a curto-circuitar admin ---
--- FAIL: TestGetEffectivePermissions_AdminNaoIgnoraMatrizSalva
    DIVERGÊNCIA A5: /me/permissions concedeu leads:read a admin, mas o tenant revogou essa linha
--- FAIL: TestEffectivePermissionsMatchesEnforcementDecision
    DIVERGÊNCIA: papel=admin permissão=leads:read listada=true aplicada=false
--- CORREÇÃO RESTAURADA ---
ok  github.com/oginoino/toca-core/internal/services
```

Testes (`toca-core/internal/services/settings_effective_single_source_test.go`):
o caso do admin com linha revogada; **o invariante central** — para todos os 9
papéis e as 64 permissões, a lista efetiva é exatamente o que o adapter
autorizaria; e o fallback para os defaults quando não há linha salva.

---

## A5.2 — revogação de permissão invalida o cache na hora

**Antes** (`pkg/clients/core_client.go`): `GET /me/permissions` era cacheado em
Redis por 30 s, por `(tenant, account)`, e **nada** invalidava esse cache quando
a matriz era salva. Revogar uma permissão levava até 30 s para valer em todos os
serviços.

**Depois** — versão da matriz compartilhada:

- o cache guarda um envelope `{v: <versão>, p: <payload>}`;
- os consumidores leem versão + entrada em **um MGET** e só usam o payload quando
  `envelope.v == permsver:{tenant}`;
- o `toca-core` incrementa `permsver:{tenant}` a cada `PUT /permissions`
  (`internal/cache/permissions_version.go`), **best-effort**: falha de Redis é
  logada e nunca impede o salvamento (o TTL de 30 s segue como rede de segurança);
- sem `REDIS_URI` no core, a versão fica ausente e o comportamento volta ao
  anterior (só TTL) — degradação segura, nunca cache eterno.

**Fiação**: `REDIS_URI` adicionada ao `toca-core` em `docker-compose.yml`,
`.test` e `.prod` (+ `depends_on: redis: service_healthy`), e
`settingsService.WithPermissionsInvalidator(cache.FromEnv())` no `main.go`.
O `docker-compose.beta.yml` é override do prod e não precisou mudar.

**Evidência**:
- `pkg/clients/core_client_permissions_cache_test.go` (Redis real; skips se
  ausente): 3 chamadas → **1** request ao core (cache serve); após o bump → **2**
  requests (`REVOGAÇÃO ATRASADA` falharia aqui); sem versão → volta ao
  comportamento por TTL.
- `toca-core/internal/cache/permissions_version_test.go`: ida e volta na **mesma
  chave** que o consumidor lê (dois bumps produzem versões diferentes) — se
  alguém renomear a chave de um lado só, este teste quebra.
- `toca-core/internal/services/settings_permissions_cache_test.go`: matriz válida
  ⇒ bumpa; matriz inválida ⇒ **não** bumpa e **não** persiste; Redis fora ⇒
  salvamento continua ok; sem invalidador ⇒ comportamento normal.

⚠️ **Nota de revisão de código**: a primeira tentativa de injetar `REDIS_URI` nos
composes usou uma regex que pulou o bloco do `toca-core` (ele não tinha
`environment:` no beta) e caiu no serviço **seguinte** — `toca-financial` (no dev)
e `gateway` (no beta). Revertido e refeito ancorando no bloco correto; conferido
com `awk '/^  toca-core:/,/^  toca-financial:/'` e `make check-compose`.

---

## Suítes depois do lote 2

| Módulo | Resultado |
|---|---|
| `pkg` (inclui `clients` com o cache versionado) | todos ok |
| `toca-core` (inclui o pacote novo `internal/cache`) | 5 pacotes ok |
| `make check` | shell + compose + RLS + route-guards + permission-catalog: ok |

## Pendências que seguem no P1
Ver a tabela de progresso na revisão. As maiores são A8 (aplicar o catálogo onde
ele não existe: calendar, comm, ops, portal, ai, auth), A10 (trocar
`RequirePermission(provider, "")` e derivar o escopo de leads no servidor) e
A2/A3 (credencial de serviço por serviço com tenant vinculado).
