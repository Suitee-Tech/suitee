# P1/A9 — comissão de chat: membership auto-serviço e histórico cross-tenant

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A9.
**Data:** 2026-09-19.
**Módulos tocados:** `toca-comm` (rotas, handlers, serviços, repositório),
`pkg/clients` (contrato do cliente), `toca-deal` (portal do cliente).

## O que estava aberto

O achado aponta três furos no mesmo caminho de leitura de canal:

1. `AddParticipant`/`RemoveParticipant`/`UpdateStatus` exigiam apenas que o
   chamador **fosse membro** — qualquer membro adicionava **qualquer
   `account_id`**, sem validação de tenant (o `UPDATE` era tenant-less). O
   adicionado passava a ler o histórico completo, porque a participação é o único
   controle de leitura: **leitura cross-tenant de conversas**.
2. `checkParticipant` devolvia `nil` (autorizado) quando não havia account id no
   contexto — `// system call or no user context`.
3. `resolveChannel` caía para uma busca de canal **sem tenant** (`GetChannelByID`)
   em **qualquer** erro de `GetChannel` — inclusive falha de banco — e essa busca
   não exigia participação nenhuma.
4. Irmão do A3 na mesma superfície: `GET /comm/internal/channels?participant=`
   listava canais **sem predicado de tenant** (o cliente Go dizia "across all
   tenants"), então quem tinha a chave interna lia conversas de qualquer tenant.

## Correção

**Repositório** (`toca-comm/internal/repository/postgres_repos.go`)

- `GetChannelByID` (busca crua por id) foi substituído por
  `GetChannelForParticipant(ctx, id, accountID)`, cujo `WHERE` **exige** a
  participação (`metadata->'participants' ? $2`) e recusa account vazio.
- `ListChannelsByParticipant(ctx, tenantID, participantID)` ganhou o predicado
  `($1 = '' OR tenant_id = $1)`.
- Escritas de canal (`UpdateChannelParticipants`, `UpdateChannelStatus`,
  `UpdateChannelPinned`, `UpdateChannelMuted`) agora recebem o tenant resolvido e
  falham quando 0 linhas são afetadas (`execChannelWrite`) — sem "sucesso"
  silencioso em canal de outro tenant.
- `AccountBelongsToTenant(ctx, tenantID, accountID)`: lead por id/`AccountID` ou
  corretor por id/e-mail — as mesmas fontes que `GetParticipantProfiles` já usa
  por tenant (por isso o cliente do portal, ligado ao lead por `AccountID`,
  continua aceito).
- "Canal não existe para este tenant" virou o sentinel
  `message.ErrChannelNotFound`; erro de infraestrutura fica distinto
  (`channelLookupError`).

**Serviço** (`internal/service/message_service.go`,
`message_service_participant.go`)

- `checkParticipant` falha fechado sem account id (as rotas que o usam são de
  usuário; os fluxos de serviço — ensure/direct — não passam por ele).
- `resolveChannel(ctx, channelID, tenantID)` deriva o account do **contexto**
  (não de um `senderID` opcional), só faz fallback em `ErrChannelNotFound` e o
  fallback é a busca **com participação**. O caso legítimo do cliente do portal
  (tenant do token = a própria conta) continua atendido.
- `AddParticipant` valida `AccountBelongsToTenant(ch.TenantID, participantID)`
  antes de gravar (novo erro `ErrParticipantNotInTenant`) e grava com o tenant
  do canal. `RemoveParticipant`/`UpdateChannelStatus` idem.

**Rotas** (`internal/api/v1/routes/routes.go`)

Duas superfícies, com critérios diferentes:

| Superfície | Rotas | Autorização |
| --- | --- | --- |
| **Tenant** | `POST /channels`, `GET /channels`, `/:id/participants` (POST/DELETE), `/:id/status`, `/templates`, `/metrics`, `/autocomplete`, `/messages/search` | papel (rejeita `cliente`) |
| **Canal** | `GET/PATCH /channels/:id`, mensagens, reações, read, typing, upload, pin/mute | **participação** (fail-closed no serviço) |

**`GET /comm/internal/channels?participant=`** (irmão do A3): o handler resolve o
escopo pela credencial (`resolveParticipantListingScope`): JWT de usuário só
lista os **próprios** canais (pedir outro participante é 403, e aí a autorização
é a participação, sem recorte de tenant); credencial de serviço **precisa** do
`tenant_id`, que entra no `WHERE`. `pkg/clients.CommClient.ListChannelsByParticipant`
passou a exigir o tenant, e o `toca-deal` deriva os tenants dos **negócios** em
que o cliente é parte (`FindByPartyAccountID`) — que é o conjunto de tenants cujos
canais o portal deve mostrar.

## Regressão funcional encontrada no caminho (e corrigida)

O ajuste do P0/A11 pôs `RejectFunctionalRole("cliente")` no grupo `/channels`
**inteiro** — e o portal do cliente usa exatamente esse grupo
(`usePortalChannels` → `/channels/:id/messages`, `/read`, reações, upload,
pin/mute). Com o papel rejeitado no grupo, o chat do portal recebia 403 em tudo.
A nota de escopo do P0 afirmava ter conferido "o consumo real do frontend do
portal" antes da mudança, mas listava apenas `/notifications/inapp` e `/ws` para o
`toca-comm`. A separação por superfície (acima) preserva o ganho do A11 (o
`cliente` continua fora de criar/listar canais do tenant e de administrar
participantes) e devolve o chat — agora com autorização por participação, que é
mais forte do que o papel.

Também foi **verificada por execução** a precedência credencial × JWT que sustenta
os fluxos do portal: `BaseClient.Do` sempre manda `X-Internal-Key` e
`InternalOrUserMiddleware` decide pela chave quando ela existe, então a chamada do
`toca-deal` em nome do cliente (tenant do negócio ≠ tenant do token do cliente)
autentica como serviço. Se alguém inverter essa ordem, o portal quebra — por isso
o teste `TestInternalRoutes_ServiceKeyTakesPrecedenceOverForwardedUserJWT`
(a nota do P1.8 assumia o contrário: que o JWT encaminhado prevalecia).

## Testes

`toca-comm/internal/service/message_service_a9_test.go` (unitário, uma trava por
teste): `TestCheckParticipant_FailsClosedWithoutAccountInContext`,
`TestCheckParticipant_RejectsNonParticipant`,
`TestResolveChannel_DoesNotFallBackOnInfrastructureError`,
`TestResolveChannel_FallbackRequiresParticipation`.

`toca-comm/internal/api/v1/handlers/portal_chat_p1_test.go` (router real):
`TestPortalChat_ClientReadsOwnChannelMessages`,
`TestPortalChat_ClientSendsOwnChannelMessage`,
`TestPortalChat_ClientCannotReadChannelItDoesNotParticipate`,
`TestPortalChat_ClientStillCannotUseTenantWideChannelSurfaces`,
`TestPortalChat_InternalChannelListIsTenantScopedForServiceCallers`,
`TestPortalChat_InternalChannelListRequiresTenantForServiceCallers`,
`TestAddParticipant_RejectsAccountUnknownInChannelTenant`,
`TestAddParticipant_AllowsAccountKnownInChannelTenant`,
`TestInternalRoutes_ServiceKeyTakesPrecedenceOverForwardedUserJWT`.

`toca-comm/internal/repository/channel_tenant_scope_p1_test.go` (Postgres
descartável `toca_review_qa_comm_p1`): listagem por participante com/sem tenant,
`GetChannel` por tenant, `GetChannelForParticipant`, escrita de participantes com
tenant errado e `AccountBelongsToTenant`.

`toca-deal/internal/services/deal_portal_channels_p1_test.go`:
`TestListMyChannelsQueriesOnlyTenantsFromTheClientsDeals`,
`TestListMyChannelsWithoutDealsDoesNotQueryComm`,
`TestListMyChannelsSurfacesCommFailureWhenNothingCouldBeRead`.

## Prova por mutação

Log cru: `docs/reviews/evidence/p1/A9-mutation.txt`. Seis mutações, cada uma
detectada por um teste específico:

| Mutação | Resultado |
| --- | --- |
| `checkParticipant` volta a autorizar sem account id | FALHA (`AUTORIZAÇÃO VAZIA`) |
| `resolveChannel` mascara erro de infraestrutura | FALHA (`erro de infraestrutura foi mascarado`) |
| `AddParticipant` sem validação de tenant | FALHA (200 = cúmplice adicionado) |
| `RejectFunctionalRole("cliente")` de volta no grupo do canal | FALHA (chat do portal 403) |
| SQL: `ListChannelsByParticipant` sem predicado de tenant | FALHA (2 canais em vez de 1, no banco real) |
| SQL: `GetChannelForParticipant` sem predicado de participação | FALHA (não-participante alcançou o canal) |

## Suítes

| Módulo | Resultado |
| --- | --- |
| `toca-comm` | 4 pacotes `ok`, 0 falhas (inclui o teste de SQL no banco descartável) |
| `toca-deal` | 6 pacotes `ok`, 0 falhas |
| `pkg` | 20 pacotes `ok`, 0 falhas |

## Observações / pendências

- **Remoção de participante continua sendo operação de membro** (o corretor tira
  alguém do canal do negócio). O que fechou foi a ausência de validação de tenant
  na **adição** e as escritas tenant-less. Restringir a remoção ao criador do
  canal fica registrado como decisão de produto em aberto.
- O efeito visual no portal do cliente não foi verificado em tela (sem stack
  levantada nesta rodada): o que está provado é o comportamento HTTP por teste de
  router real (`200` do cliente participante, `403` do não-participante).
