# P2/M6+M7 — membros: papel/perfil, desativação de vínculo e grupos no catálogo

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achados M6 e
M7 (plano §10, item 31).
**Data:** 2026-09-19.
**Módulos tocados:** `toca-auth` (domínio, serviço, handler, rotas), `pkg/auth`
(suspensão durável) e frontend (`settings.service`, `TeamSection`, teste).

## M6 — não havia como mudar papel/perfil de um membro

A revisão mostrou três caminhos tortos para o papel de um membro: `AddUserToCompany`
(ao adicionar), o papel do convite e o **efeito colateral de grupo**. Nenhum
servia para alterar um vínculo existente, e os grupos customizados gravavam
`RoleID = "custom_" + uuid` — um identificador que **não existe em catálogo
nenhum** e que, ao ser copiado para `functional_role` do membro, deixava o
usuário sem permissão na matriz do tenant e fora de todos os grupos reais.

**Correções**

| O quê | Antes | Depois |
| --- | --- | --- |
| Alterar papel/perfil de membro existente | não existia endpoint | `PATCH /companies/:id/members/:member_id` (`company:manage_members`), com `functional_role`, `profile` e `is_active` |
| Validação do papel | grupos gravavam `custom_<uuid>`; o valor ia literal para o vínculo | papel validado contra o catálogo (`pkgAuth.IsValidFunctionalRole`) no PATCH, na criação de grupo e no `syncCompanyMemberRole` (choke point do efeito de grupo, **fail-closed**) |
| Autoridade | — | dono ou admin da empresa; `admin` só o dono concede; `owner` nunca é atribuível; ninguém altera o próprio vínculo; o dono não é alterável nem desativável |
| Grupos | "é default" inferido de `RoleID ∈ papéis do catálogo` | campo explícito `IsDefault` (com `CreatedBy == "system"` cobrindo dados antigos) — sem isso um grupo **custom** que agora aponta para papel do catálogo ficaria indevidamente protegido de renomear/apagar |
| Grupo legado (`custom_*`) | aplicava o papel sintético ao membro | recusado com mensagem explicando; `PUT /groups/:group_id` aceita `functional_role` para **reparar** |

## M7 — não havia como bloquear um usuário

`IsActive` era escrito `true` no cadastro e **nunca lido**: o fluxo LGPD marcava a
conta inativa e o login continuava funcionando; a única forma de tirar o acesso
de alguém era removê-lo da empresa.

**Correções**

1. **Suspensão de vínculo** (`is_active=false` no PATCH): grava
   `DeactivatedAt`, escreve a marca de revogação do A15 **sem TTL** (decisão
   administrativa não expira sozinha, ao contrário da remoção/troca de papel, que
   usa TTL do tamanho do token) e audita `company.member_deactivated`.
2. **Reativação** remove a marca (`ClearMembershipRevocation`) — sem isso o
   vínculo reativado continuaria recusado para sempre — e audita
   `company.member_reactivated`.
3. **Login** (`Login` e `OAuthLogin`) recusa conta com `Individual.IsActive=false`
   → `ErrAccountInactive` → **403** com motivo. A checagem acontece **depois** de
   a senha conferir no Supabase, então não vira oráculo de existência de conta.
4. **Switch-context** recusa emitir token para vínculo suspenso →
   `ErrMembershipInactive` → 403. Sem isso o suspenso voltava trocando de
   contexto (a marca cobre o token vigente, não a emissão de um novo).
5. `GET /companies/:id/members` passou a devolver `is_active` (vínculos antigos,
   sem o campo, continuam ativos) e o vínculo ganhou `DeactivatedAt`.

## Contrato de erro (M4)

`respondCompanyMemberError` substitui o mapeamento antigo do handler de membros:
`unauthorized` → **403 + `authz.denied`** (era 400, indistinguível de corpo
inválido), alvo inexistente → 404, regra de negócio → 400.

## Frontend

- `settingsService.updateCompanyMember(companyId, memberId, {functional_role?,
  profile?, is_active?})` (PATCH) e `CompanyMember.is_active`.
- `TeamSection`: a coluna de status lê `is_active` (mostra **Suspenso**) e há ação
  de suspender/reativar ao lado de "alterar grupo/perfil" e "remover", restrita a
  quem gerencia membros (e nunca para owner/admin).

## Testes

| Teste | O que trava |
| --- | --- |
| `toca-auth` `TestUpdateCompanyMember_ValidatesFunctionalRoleAgainstCatalog` | papel fora do catálogo é recusado e nada é gravado |
| `…_RequiresCompanyAdminAuthority` | membro comum não altera outro vínculo |
| `…_ProtectsOwnerAndSelfChanges` | dono não é rebaixado/desativado; ninguém altera o próprio vínculo |
| `…_OwnerProfileRequiresOwnerCaller` | `admin` só pelo dono; `owner` não atribuível |
| `…_SuspendsMembershipAndRevokesToken` | `is_active=false` + marca **durável** (TTL 0) + trilha |
| `…_ReactivatesAndClearsMark` | reativação limpa a marca e o `DeactivatedAt` |
| `…_RoleChangeRevokesAndAudits` | troca de papel audita antes/depois e revoga com TTL do token |
| `…_NoOpDoesNotRevoke` | PATCH sem mudança não derruba token de ninguém |
| `…_MemberNotFound`, `…_IsActiveSurvivesLegacyRows` | 404 no alvo inexistente; vínculo antigo segue ativo |
| `TestLogin_DeniesDeactivatedAccount`, `…_AllowsActiveAccount`, `TestOAuthLogin_DeniesDeactivatedAccount` | `IsActive` no login (senha e OAuth) |
| `TestSwitchContext_DeniesSuspendedMembership`, `…_AllowsLegacyMembershipWithoutFlag` | vínculo suspenso não recebe token; legado segue válido |
| `TestCreateGroup_RequiresCatalogRole` | papel de catálogo obrigatório/validado; default `corretor` |
| `TestAddMemberToGroup_LegacyCustomGroupFailsClosed` | grupo legado não corrompe o papel do membro |
| `TestUpdateGroup_RepairsLegacyCustomRole` | reparo de grupo legado (e recusa de papel inválido) |
| `TestGroupDefaultDetectionIsExplicit` | default x custom por campo explícito (renomear/apagar) |
| handlers `TestUpdateCompanyMember_UnauthorizedIsForbiddenWithAudit`/`_InvalidRoleIsValidationError`/`_UnknownMemberIsNotFound` | 403 com trilha, 400 de validação, 404 |
| rotas `TestCompanyRoutes_RequireManageMembersPermission` (2 casos novos) | a rota nova exige `company:manage_members` |
| FE `settings.service.member.test.ts` | PATCH no caminho certo para papel e para suspender/reativar |

## Prova por mutação (vermelho antes / verde depois)

Logs: `p2/M6-M7-mutations.txt` (10 mutações de backend) e
`p2/M6-M7-fe-mutation.txt` (1 de frontend).

| Mutação | Resultado |
| --- | --- |
| validação de papel sai do PATCH | FALHA — `papel fora do catálogo deveria ser recusado` |
| autoridade de admin sai do PATCH | FALHA — `membro comum não pode alterar vínculo de outro` |
| proteção do dono/self sai | FALHA — `ninguém altera o próprio vínculo` |
| suspensão volta a usar TTL do token | FALHA — `marca de SUSPENSÃO tem TTL 1h0m0s; deveria ser durável (0)` |
| reativação não limpa a marca | FALHA — `marca de suspensão não foi limpa` |
| login deixa de checar `IsActive` | FALHA — `login de conta desativada devolveu <nil>` |
| switch-context deixa de checar vínculo | FALHA — `switch-context de vínculo suspenso devolveu <nil>` |
| `syncCompanyMemberRole` volta a aceitar papel fora do catálogo | FALHA — `grupo sem papel de catálogo não pode ser aplicado ao membro` |
| detecção de default volta a ser por `RoleID` | FALHA — `renomeação ignorada em grupo custom` |
| rota PATCH removida do router | FALHA — `respondeu 404` (antes da rota existir, era 404 em vez do 403 da guarda) |
| FE: PATCH aponta para `/users/<id>` | FALHA — 3 testes |

## Suítes

- Go: **87 pacotes `ok`, 0 falhas** nos 14 módulos (ver `final-p2-M6-M7.txt`).
- `make check`: RLS (66 + 8 identidade), `check-route-guards`, catálogo sem drift,
  Compose válido nos quatro stacks, shell ok.
- Frontend: `tsc` limpo e suíte completa verde (contagem no log da rodada).

## Observações

- `UpdateCompanyMember` é **idempotente e silencioso** quando nada muda: não
  escreve, não audita ruído e não revoga o token de quem não foi alterado.
- A suspensão vale para a empresa (vínculo). Desativação da **conta** (global)
  continua sendo o fluxo LGPD/ops, que marca `Individual.IsActive` — agora
  efetivamente lido no login.
- `AddUserToCompany` segue validando `profile`/`functional_role` (correção do
  P0/C3) e atribui o vínculo como ativo.
