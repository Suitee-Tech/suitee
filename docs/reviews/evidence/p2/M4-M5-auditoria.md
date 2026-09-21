# P2/M4+M5 — auditoria de negações e de mutações de controle de acesso

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achados M4 e
M5 (plano §10, item 29).
**Data:** 2026-09-19.
**Módulos tocados:** `pkg/auth`, `pkg/audit`, `toca-auth` e `toca-core`.

## O que estava aberto

- **M4** — falhas de autorização saíam como **HTTP 500** em `group_handler.go`
  (todo erro virava 500, inclusive "unauthorized") e, mesmo quando saíam como 403,
  **não deixavam trilha**: não havia como reconstituir quem tentou o quê e foi
  barrado.
- **M5** — **nenhuma auditoria** em eventos de controle de acesso: remoção de
  membro, troca de papel/perfil, convite, grupo e — o mais grave — **a própria
  matriz de permissões** (o mapa de autorização do tenant) e as mutações de
  segredo (webhook/API key).

## Correção

### Neumeração com trilha (M4)

- **`pkg/auth`**: novo `denyAuthz` (ponto único) + `audit.DenyGinRequest` para
  handlers. `RequirePermission` e `RequireAnyPermission` passaram a usá-lo em
  **todas** as negativas (tenant ausente, perfil ausente, sem papel funcional,
  provider ausente/sem matriz, papel sem a permissão exigida). Cada negação gera
  log `authz.denied` e um `audit.Entry` compacto (`action=authz.denied`,
  `entity=http_route`, id = `MÉTODO /rota`, metadata com motivo, permissão
  exigida, papel e ator) — pequeno de propósito: negação repetida não pode inflar
  a tabela com retenção de 5 anos.
- **`toca-auth` `group_handler`**: os 7 handlers deixaram de devolver 500 para
  tudo. `respondGroupError` mapeia `unauthorized` → **403 + trilha**, "not found"
  → 404, regra de negócio → 400, resto → 500.

### Auditoria das mutações sensíveis (M5)

| Evento | Ação na trilha | Antes/depois |
| --- | --- | --- |
| remover membro da empresa | `company.member_removed` | — (guardou empresa + ator) |
| troca de papel (add/remove/move de grupo) | `company.member_role_changed` | `functional_role` antes → depois |
| criação/edição/exclusão de grupo | `company.group_created/updated/deleted` | nome/role; exclusão guarda o estado anterior |
| convite criado/reenviado/cancelado | `company.invitation_created/resent/canceled` | e-mail **mascarado** (`pii.KindEmail`); token nunca entra |
| cadastro da empresa editado | `company.updated` | nome/e-mail/telefone antes → depois |
| **matriz de permissões salva** (`toca-core`) | `settings.permissions_updated` | matriz resultante (ids do catálogo) |
| webhook criado/editado | `settings.webhook_created/updated` | url/eventos/estado — **nunca** o segredo |
| API key revogada | `settings.api_key_revoked` | — (só o id) |

Reaplicar o **mesmo** papel não gera evento de mudança (o evento é de mudança;
ruído esconde o evento real) — comportamento coberto por teste.

### Seam de teste no `pkg/audit`

`audit.SetTestSink(fn)` permite aos testes provarem o contrato da trilha sem
Postgres e sem parsing de log. É usado só em teste; `audit.Record` já registrava
o evento no log estruturado de qualquer forma.

## Testes

| Teste | O que trava |
| --- | --- |
| `pkg/auth` `TestRequirePermission_RecordsDenialInAudit` | 403 + `authz.denied` com rota (`GET /leads`), permissão exigida e motivo |
| `pkg/auth` `TestRequireAnyPermission_RecordsDenialInAudit` | idem, com a lista de permissões (`a\|b`) |
| `pkg/auth` `TestRequirePermission_AllowsWithoutDenialEntry` | autorizado **não** gera evento de negação |
| `toca-auth` `TestAudit_RemoveMemberFromCompany` | trilha com empresa e ator |
| `toca-auth` `TestAudit_RoleChange` | antes/depois do papel (corretor → financeiro) |
| `toca-auth` `TestAudit_RoleUnchangedDoesNotRecordChange` | papel inalterado não gera evento |
| `toca-auth` `TestAudit_GroupMutations` | criação, edição e exclusão de grupo |
| `toca-auth` `TestAudit_InvitationMutations` | convite criado/cancelado; e-mail mascarado e **sem token** |
| `toca-auth` `TestGroupHandler_UnauthorizedIsForbiddenWithAudit` | "unauthorized" → 403 + `authz.denied` |
| `toca-auth` `TestGroupHandler_NotFoundIsNotFound` | grupo inexistente → 404 |
| `toca-auth` `TestGroupRoutes_DenialIsForbiddenAndAudited` | na rota real: 403 com trilha e rota completa |

## Prova por mutação

Log cru: `docs/reviews/evidence/p2/M4-M5-mutations.txt`.

| Mutação | Resultado |
| --- | --- |
| `denyAuthz` sem `audit.Record` | FALHA — `esperava 1 evento de auditoria da negação, veio 0` |
| chamadas de auditoria de vínculo/grupo viram no-op | FALHA — `remoção de membro sem trilha`, `troca de papel sem trilha`, `criação de grupo sem trilha` |
| `respondGroupError` volta a devolver 500 para `unauthorized` | FALHA — `deveria ser 403, veio 500` |

## Suítes

`pkg` 20 pacotes `ok`, `toca-auth` 6 pacotes `ok`, `toca-core` 5 pacotes `ok`,
0 falhas.

## Observações

- O `audit.Entry` da negação guarda o **motivo** e a permissão exigida, não o
  corpo da requisição — trilha de autorização não é lugar de payload (PII).
- `DenyGinRequest` é a API pública para handlers que detectam a negação fora de um
  middleware (ex.: o serviço devolveu `unauthorized`), mantendo o mesmo formato de
  trilha em qualquer ponto do código.
