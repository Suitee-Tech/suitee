# P1/A3 — primitivo de envio arbitrário `POST /notifications/send`

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A3.
**Data:** 2026-09-19.
**Módulos tocados:** `toca-comm` (rota + handler), `pkg/clients` (contrato do cliente),
`toca-financial` e `toca-auth` (chamadores).

## O que estava aberto

O achado A3 registrava três pontas ainda não cobertas pelo mecanismo de
credencial+tenant. Esta é a primeira:

> `POST /notifications/send` é um primitivo de envio de e-mail/SMS arbitrário
> **alcançável pelo gateway** (`comm.go:19-20`).

Concretamente:

```go
// toca-comm/internal/api/v1/routes/routes.go (antes)
notifications := v1.Group("/notifications")
notifications.Use(pkgauth.RequireInternalKey())
notifications.POST("/send", notifHandler.Send)
```

- o gateway proxia `/api/v1/notifications/*path` →
  `toca-comm` (`gateway/internal/handlers/comm.go:19-20`);
- a denylist de borda do P0/C10 recusa apenas caminhos com o segmento
  `internal` — `/api/v1/notifications/send` **não** tem esse segmento, então
  passava;
- a única credencial era a `INTERNAL_API_KEY` estática, compartilhada por ~10
  serviços: quem a tivesse escolhia destinatário, assunto e corpo do e-mail ou
  SMS em nome da plataforma (phishing e queima de crédito de SMS), da internet.

## Correção

1. **Rota movida para debaixo do prefixo interno:**
   `POST /api/v1/comm/internal/notifications/send`
   (`toca-comm/internal/api/v1/routes/routes.go`). O segmento `internal` faz a
   denylist de borda responder 404 antes do proxy — a exposição pública
   desaparece por construção, sem depender de o gateway enumerar rotas. O
   tráfego legítimo não passa pela borda: os serviços falam direto em
   `COMM_SERVICE_URL` (rede do compose).
2. **Tenant resolvido pela credencial** (`resolveSendNotificationTenant`, em
   `toca-comm/internal/api/v1/handlers/internal_tenant_p1.go`):
   - tenant informado no corpo passa por `auth.ResolveTenantForInternalRequest`
     — JWT manda o tenant do token (pedir outro = 403); credencial de serviço
     fica restrita à allowlist da chave;
   - sem tenant e com JWT → vale o tenant do token;
   - sem tenant e com credencial de serviço → mensagem de **SISTEMA**, aceita e
     registrada em log (`comm.notification_send_system`, só com o domínio do
     destinatário). É o caso do e-mail de recuperação de senha, pedido por quem
     ainda não tem tenant: recusar ali quebraria a recuperação de conta.
3. **Contrato do cliente atualizado** (`pkg/clients/comm_client.go`):
   `SendNotification` passou a chamar o caminho interno e o
   `SendNotificationRequest` ganhou `tenant_id` opcional.
4. **Chamadores:** `toca-financial` (lembrete de cobrança por e-mail e WhatsApp)
   passa `TenantID`; `toca-auth` (fallback de recuperação de senha) envia sem
   tenant **de propósito**, com comentário no ponto de chamada.

## Testes

`toca-comm/internal/api/v1/handlers/notification_send_p1_test.go`:

| Teste | O que trava |
| --- | --- |
| `TestSendNotification_LegacyPublicPathIsNotServed` | `/api/v1/notifications/send` responde 404 mesmo com chave válida — o caminho que o gateway proxia não existe mais |
| `TestSendNotification_InternalPathRequiresIdentity` | a rota interna exige chave ou JWT |
| `TestSendNotification_ServiceCredentialCannotPickForeignTenant` | credencial restrita a `tenant-a` pedindo `tenant-vitima` → 403 |
| `TestSendNotification_SystemSendWithoutTenantIsNotBlocked` | envio de sistema (sem tenant) chega ao `NotificationService` — não é recusado por falta de tenant |
| `TestSendNotification_UserJWTCannotPickAnotherTenant` | JWT de `tenant-b` pedindo `tenant-vitima` → 403 |
| `TestCommClientPathsAreRegisteredInternalRoutes` | todo caminho de `pkg/clients/comm_client.go` existe no router do `toca-comm` e nenhum é público |

`toca-financial/internal/services/charge_notify_test.go`:

| Teste | O que trava |
| --- | --- |
| `TestChargeService_Notify_inAppPushCarriesTenant` | o push in-app do lembrete de cobrança carrega `data.tenant_id` (o worker não tem JWT; sem o tenant o resolver interno devolve 400 e a notificação não é criada) |

## Prova por mutação

Log cru: `docs/reviews/evidence/p1/A3-mutation-comm-notifications-send.txt`.
Achado colateral útil: com a rota estática removida, gin casa
`/comm/internal/notifications/send` com `/comm/internal/notifications/:accountId`
(push in-app) — daí a resposta `200 Notification pushed successfully` na
mutação 1. Ou seja, o caminho interno precisa da rota estática registrada, e o
teste de envio de sistema (que exige "not configured" no corpo) também protege
essa precedência.

| Mutação | Resultado |
| --- | --- |
| rota de volta ao namespace público | `TestSendNotification_LegacyPublicPathIsNotServed` FALHA (rota servida, 500) + contrato do cliente FALHA |
| `CommClient` chamando o caminho público | `TestCommClientPathsAreRegisteredInternalRoutes` FALHA |
| handler ignorando o resolver (`req.TenantID, true`) | os dois testes de tenant estrangeiro FALHAM (403 → 500) |

`toca-financial`:

| Mutação | Resultado |
| --- | --- |
| remover `"tenant_id": tenantID` do `Data` do push in-app | `TestChargeService_Notify_inAppPushCarriesTenant` FALHA (`data[tenant_id]=""`) — log em `A3-mutation-financial-inapp-push.txt` |

## Suítes

| Módulo | Resultado |
| --- | --- |
| `toca-comm` | 3 pacotes `ok`, 0 falhas |
| `pkg` | 20 pacotes `ok`, 0 falhas |
| `toca-financial` | 17 pacotes `ok`, 0 falhas |
| `toca-auth` | 5 pacotes `ok`, 0 falhas |
| `gateway` | 3 pacotes `ok`, 0 falhas |

## Observações

- **Swagger do `toca-comm` regenerado** (`make swagger` no módulo): os artefatos
  versionados estavam defasados em 24 rotas, não só nesta — a regeneração traz
  esse churn junto. O que importa para este item é que a documentação deixou de
  anunciar `/notifications/send` como rota pública e passou a
  `/comm/internal/notifications/send`.
- **Pendências irmãs do A3** (mesmo mecanismo, ainda abertas):
  `GET /comm/internal/channels?participant=` (listagem sem predicado de tenant)
  e a adoção de chaves por serviço (`INTERNAL_SERVICE_KEYS`) nos ambientes.
