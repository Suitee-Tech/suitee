# Incidente: visibilidade recortada pelo PERFIL enquanto o papel atribuído é outro

**Data:** 2026-09-21 (relato: "algumas permissões não são corretamente aplicadas.
Operações não está vendo nada. E gestor e administrador atribuído depois não tem
acesso a leads e esteiras criadas anteriormente à mudança").
**Módulos tocados:** `pkg/auth` (fonte única da regra de escopo), `toca-crm`
(leads, stats, exports) e `toca-deal` (negócios, contratos, documentos).

## 1. Causa raiz: cada serviço tinha a SUA regra de "quem vê o tenant inteiro"

A visibilidade dentro do tenant é recortada pela própria carteira
(`brokerID = accountID`) para quem não é "elevado". O problema era **como cada
serviço decidia quem é elevado**:

| Serviço | Regra | Efeito |
| --- | --- | --- |
| `toca-crm` (leads, stats, exports) | PERFIL ∈ {admin, owner, manager} **ou** PAPEL ∈ {admin, owner, manager, gestor, operacoes} | gestor/operações viam o tenant |
| `toca-deal` (negócios, contratos, documentos) | **só** PERFIL ∈ {admin, owner, manager} | gestor/operações caíam na própria carteira |

A atribuição pelo **Grupo de Usuários** grava o `functional_role` do membro e
**não** mexe no perfil do vínculo, que continua `member`. Resultado para quem é
promovido a gestor/operações depois:

- **Esteira/negócios**: recortado por `account_id` → nenhum negócio, inclusive os
  criados antes da promoção (o negócio é do corretor que o cadastrou);
- **Contratos e documentos**: mesma regra (`callerBrokerScope`,
  `canAccessDeal`) → invisíveis;
- **Leads**: aqui funcionava, porque o CRM olhava o papel — a divergência entre
  as duas telas é o "algumas permissões não são aplicadas corretamente";
- **Operações**: papel elevado no CRM e não elevado no deal → "não vendo nada".

Reproduzido com tokens de PERFIL `member` (como um membro comum chega) antes da
correção: `deals = 200/0` para admin, gestor e operações.

## 2. Correção

1. **`pkg/auth.HasTenantWideScope(profile, functionalRole)`** — fonte única da
   regra, olhando os DOIS eixos (o mesmo valor chega por `permission` e por
   `functional_role`, com casing/espaços inconsistentes):
   `admin, owner, manager, gestor, operacoes`.
2. `toca-crm`: os três pontos (`List`, `GetStats`, `callerOwnsExport`) passaram a
   chamar a função (comportamento idêntico — agora com uma definição só).
3. `toca-deal`: `callerBrokerScope` (usada por `scopedBrokerID` em ~30 endpoints
   de negócio/contrato) e `document_handler.canAccessDeal` passaram a usar a
   função; o mapa local `privilegedRoles` foi removido.

**Limite preservado**: a regra é de VISIBILIDADE. Escrita continua sendo decidida
pela matriz por rota (`RequirePermission`). `corretor` segue na própria carteira,
e `auditor` **não** ganhou visão ampla — mesma decisão de produto que o CRM já
tinha (documentada no P0/A10: o auditor não pagina a base do tenant).

## 3. Testes

| Suíte | Casos |
| --- | --- |
| `pkg/auth` (`tenant_wide_scope_test.go`) | papel elevado com perfil `member` (gestor, operações, admin, manager), perfil elevado com papel corretor, caixa/espaços do JWT, e os negativos: corretor, auditor, cliente, vazio |
| `toca-deal` (`broker_scope_p1_test.go`) | papel promovido não é recortado; perfil elevado continua sem recorte; corretor e auditor recortados pela própria carteira; variantes de caixa/espaços nos dois eixos |

## 4. Verificação de runtime

`scripts/review/role_scope_matrix_probe.sh` monta a matriz papel × recurso com
tokens de **PERFIL `member`** (o caso do relato) — transcrição em
`role-scope-matrix-probe.txt`:

| PAPEL | leads | deals | contracts | appointments |
| --- | --- | --- | --- | --- |
| admin | 200/2 | **200/1** | 200/0 | 200/2 |
| gestor | 200/2 | **200/1** | 200/0 | 200/2 |
| operacoes | 200/2 | **200/1** | 200/0 | 200/2 |
| corretor | 200/0 | 200/0 | 403 | 200/2 |
| auditor | 200/0 | 200/0 | 403 | 200/2 |

(formato HTTP/itens; antes da correção a coluna `deals` era `0` para as três
primeiras linhas.) Os `403` de `contracts` para corretor/auditor são a matriz
funcionando: `contracts:read` é `false` por padrão para esses papéis.

Também conferi o outro lado do relato ("permissões não aplicadas"): a matriz
salva do tenant **não diverge** do catálogo canônico em nenhum papel (65
permissões × 5 papéis conferidos), e a lista efetiva de `/me/permissions` bate
com o catálogo para cada papel — ou seja, o que a tela mostra é o que o
enforcement aplica; o defeito era só o escopo de visão.

## 5. Continuação registrada

- `auditor` com carteira própria é uma decisão frágil na prática (o papel existe
  para ler tudo). Se o produto quiser auditoria de verdade, é uma linha em
  `HasTenantWideScope` + revisão do A10 — decidir de propósito, não por omissão.
- A regra de escopo continua duplicando o **caminho** em cada serviço (um helper
  por domínio que chama a fonte única). Um middleware/interceptor de escopo
  (`ctx` com "elevado/recortado") eliminaria a chance de um serviço novo nascer
  com a regra errada — e o `scripts/check-*` poderia travar isso.

## 6. Continuação do mesmo dia: PERFIL DE ACESSO personalizado também não enxergava

Relato seguinte: "o novo administrador não vê leads de corretores que deveria
ver assim como gestor". O primeiro ajuste (§2) cobriu o eixo do PAPEL, mas o
terceiro caso ficou de fora: **perfil de acesso personalizado** (`cr_…`).

Reprodução com um perfil idêntico ao gestor:

| papel/perfil | permissões | leads | deals |
| --- | --- | --- | --- |
| `gestor` (catálogo) | 48 | 2 | 1 |
| `cr_3fd39ef5…` "Gestor Comercial" (base gestor) | 48 | **0** | **0** |

O perfil concede exatamente as mesmas 48 permissões, mas o **id não casa com
nenhum papel do catálogo** — e era o papel que decidia a visibilidade.

### Correção: o papel BASE viaja no token

1. `toca-auth` resolve `customRoles[].baseRole` ao emitir o token do contexto da
   empresa (`TenantSettingsRepository.GetAccessProfileBaseRole`, leitura
   cross-schema de `core.role_permissions` — mesmo padrão do `GetDefaultRole`) e
   publica `base_role` no `app_metadata` **apenas** quando o `functional_role` é
   um perfil (`cr_…`).
2. `pkg/auth` lê o claim (`AppMetadata.BaseRole` → `Claims.BaseRole`), publica no
   `gin`/contexto (`base_role`) e `HasTenantWideScope(profile, functionalRole,
   baseRole)` passa a olhar um **terceiro eixo**.
3. CRM (3 pontos) e `toca-deal` (2 pontos) já usam a função — nenhum deles teve
   de saber que perfis existem.

Detalhe que custou uma iteração: o claim chegava no token mas o middleware só
copia `app_metadata` → claim para os campos que conhece; sem incluir `BaseRole`
nessa cópia, o serviço não o via (o probe voltou com 0 itens e denunciou).

### Verificação (perfil REAL do relato)

`scripts/review/access_profile_scope_probe.sh` — transcrição em
`incidente-perfil-base-scope-probe.txt`:

```
claims: cr_3fd39ef5-6d9c-4f1a-af33-4a7cfa6f6301 | base_role: gestor
GET /leads?limit=100 -> 200 itens=2
GET /deals?limit=100 -> 200 itens=1
```

Antes: 0 e 0. Perfil baseado em **corretor** continua na própria carteira (teste
de unidade garante que o papel base não é passe livre), e um token de papel do
catálogo não carrega `base_role` (nada muda para quem não usa perfil).

### Limite registrado

Trocar o `baseRole` de um perfil não invalida tokens já emitidos: quem está
dentro continua com o papel base antigo até o próximo login (o `membership_refresh`
compara papel e permissão, não o base). É a mesma janela dos outros claims —
candidato a entrar na comparação de contexto obsoleto.

## 7. Terceira camada, no FRONTEND: filtro por corretor escondia a lista

Relato seguinte: "O perfil de Yuri mesmo sendo administrador não vê leads" (Yuri:
vínculo com perfil `member` e **papel `admin`**; a API devolvia 2 leads para ele,
conferido com o token dele).

A página de Leads filtrava por corretor **no cliente**:

```js
const role = user?.permission?.toLowerCase() || user?.role?.toLowerCase() || "";
const isAdmin = role.includes("admin") || role.includes("owner") || role.includes("gestor") || role.includes("operacoes");
const matchesAgent = isAdmin || lead.agentId === user?.id || !!lead.sharedFrom;
```

`user.permission` é o eixo do **PERFIL** — `member` para um membro comum, mesmo
com papel `admin`. Como os leads eram do corretor `618cab16…`, o filtro derrubava
todos e a tela dizia "Nenhum lead encontrado" com a API tendo respondido 200/2.

Mesmo defeito em outros dois pontos: `LeadsContext` (guards de atualização em
tempo real, que ignoravam leads de outros corretores) e `NewLeadPanel` (corretor
padrão do formulário).

### Correção: uma regra no frontend, espelhando `pkg/auth`

- `src/shared/permissions/accessScope.ts` — `hasTenantWideScope(profile,
  functionalRole, baseRole)`, com o comentário apontando para a fonte Go.
- `GET /me/permissions` passou a devolver **`base_role`** (core resolve o papel
  base do perfil `cr_…` na matriz do tenant), então o frontend tem os MESMOS três
  eixos que o servidor.
- `PermissionsContext` expõe `baseRole` e `hasTenantWideScope` (com
  `isLoading`); as três telas usam isso — nenhuma volta a comparar string de
  papel. Enquanto as permissões carregam, a lista **não** é recortada (o servidor
  já entregou o que pode ser visto).
- O predicado da lista foi extraído para `leadMatchesAgentScope(lead, userId,
  tenantWideScope)` e testado.

### Testes e verificação

| Onde | O que trava |
| --- | --- |
| `src/shared/permissions/accessScope.test.ts` | os três eixos (papel com perfil `member`, perfil, papel base de perfil) e os negativos (corretor, auditor, cliente) |
| `src/apps/admin/leadsAgentScope.test.ts` | gestão vê lead de qualquer corretor; corretor vê o próprio e o compartilhado; lead sem responsável só para gestão |
| runtime | `GET /me/permissions` com o papel de Yuri devolve `{functional_role: admin, base_role: ""}` e **2 leads / 1 negócio**; com perfil `cr_3fd39ef5…` devolve `base_role: gestor` e a lista completa |

Frontend **197 arquivos / 1438 testes** verdes, `tsc` limpo, imagem reconstruída
(o bundle servido contém o helper — conferido dentro do container).
