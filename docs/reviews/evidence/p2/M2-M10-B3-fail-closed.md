# P2/M2+M10+B3 — fail-closed em papel ausente e em segredo de webhook

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achados M2,
M10 e B3 (plano §10, item 33).
**Data:** 2026-09-19.
**Módulos tocados:** `pkg/auth` e `toca-comm`.

## M2 — `RejectFunctionalRole` era fail-open

A guarda deixava passar quando `functional_role` não existia ou vinha vazia:

```go
if !exists { c.Next(); return }          // token sem papel atravessava
if !ok || roleStr == "" { c.Next(); return }
```

Como ela é o que fecha os grupos de operador (`/companies`, `/deals`,
`/contracts`, `/channels`, `/documents`, `/templates`), um token sem papel
atravessava superfícies "protegidas" (o resto da autorização dependia do guarda de
permissão seguinte).

**Correção:** fail-closed, com **uma** exceção deliberada — perfil root
(owner/admin), que legitimamente pode não carregar papel funcional e tem bypass
registrado (`auth.permission_bypass`), na mesma decisão do `RequirePermission`.
A negação passa pelo `denyAuthz` (P2/M4): log + `authz.denied`.

## M10 — webhooks de canal falhavam abertos sem segredo

`WHATSAPP_APP_SECRET` e `SMS_ZENVIA_WEBHOOK_SECRET` ausentes ⇒ a assinatura era
**pulada** e o evento aceito. A ausência do segredo é justamente o estado de um
deploy mal configurado — ou seja, o modo de falha era "aceitar evento forjado".

**Correção** (`toca-comm/internal/api/v1/handlers/webhook_signature_policy.go`),
política única para os dois canais:

| Estado | Comportamento |
| --- | --- |
| segredo presente | assinatura **obrigatória** (inalterado) |
| segredo ausente em produção (`APP_MODE=release` ou `APP_ENV=production/prod`) | **recusa o evento** (200 ao provedor para não gerar retry infinito, mas **não processa**) + ERROR `webhook.missing_secret` |
| segredo ausente fora de produção | aceita com WARN `webhook.unsigned_accepted` (dev local não quebra) |

## B3 — contrato do `HasPermission` endurecido

`HasPermission` devolvia `true` para permissão vazia (semântica legítima de "só
autenticação", usada por rotas com `RequirePermission(provider, "")`) e `false`
sem tenant. O risco apontado é latente: dentro de um handler, passar a constante
errada (ou "") produz um `true` silencioso.

**Correção:** o retorno é preservado (não muda rota existente), mas permissão
vazia agora emite `authz.empty_permission_check` com rota/método e a dica de que
aquilo significa "apenas autenticação". O caso "sem tenant" continua negando
(fail-closed), agora coberto por teste.

## Testes

| Teste | O que trava |
| --- | --- |
| `pkg/auth` `TestRejectFunctionalRole_FailsClosedWithoutRole` | token sem papel → 403 (era 200) |
| `pkg/auth` `TestRejectFunctionalRole_RootProfileWithoutRolePasses` | perfil root sem papel continua passando |
| `pkg/auth` `TestRejectFunctionalRole_KeepsOriginalBehavior` | papel fora da lista passa; papel da lista é barrado |
| `pkg/auth` `TestHasPermission_EmptyPermissionIsAllowedAndLogged` | permissão vazia continua permitindo (contrato preservado) |
| `pkg/auth` `TestHasPermission_WithoutTenantDenies` | sem tenant → nega |
| `toca-comm` `TestWebhookSignatureMode` | 6 combinações de segredo × ambiente |
| `toca-comm` `TestWebhookSignatureMode_PerChannelEnv` | a política é por variável de canal (WhatsApp × SMS) |

## Prova por mutação

Log cru: `docs/reviews/evidence/p2/M2-M10-B3-mutations.txt`.

| Mutação | Resultado |
| --- | --- |
| `RejectFunctionalRole` volta a liberar sem papel | FALHA — `token sem papel funcional deveria ser barrado (fail-closed), veio 200` |
| produção deixa de ser reconhecida (webhook) | FALHA — `release = false, esperado true` (as três combinações de produção) |

## Suítes

`pkg` 20 pacotes `ok`, `toca-comm` 4 pacotes `ok`, 0 falhas. Os demais módulos
foram varridos após a mudança do `RejectFunctionalRole` (guarda usada em 6
serviços) sem nenhuma falha.

## Observações

- A mudança do `RejectFunctionalRole` **não** altera o comportamento de tokens
  com papel presente — só o caso "sem papel", que era o furo.
- O webhook continua respondendo 200 ao provedor em todos os casos de recusa
  (assinatura inválida ou recusa por falta de segredo): non-2xx faria Meta/Zenvia
  reentregar indefinidamente. O que muda é **não processar** o evento.
