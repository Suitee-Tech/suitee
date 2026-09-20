# P1/A15 — revogação de vínculo (remover membro não invalidava o token)

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A15.
**Data:** 2026-09-19.
**Módulos tocados:** `pkg/auth` (verificador + hook no middleware), `toca-auth`
(gravador na remoção de membro), `docker-compose{,.test,.prod}.yml` e
`.env.example` (rede).

## O que estava aberto

O middleware de autenticação nunca revalidava vínculo, sessão ou estado da conta:
o access token valia **até expirar**. Consequência prática: remover um membro da
empresa (ou tirar o papel dele) não tirava o acesso — o ex-membro continuava
lendo e escrevendo com o token que já tinha. O caminho de revogação que existia
(`session.Store`/`Blacklist` em Redis, em `toca-auth`) estava morto.

## Decisão de arquitetura

Das duas opções do relatório — (a) TTL curto do access token, (b) versão de
vínculo (`membership_version`) conferida a cada requisição — foi implementada uma
terceira, mais barata e igualmente fechada para o caso do A15:

**marca de revogação por (tenant, account), em Redis, com TTL do tamanho do
token.**

- quem **remove** o vínculo grava `revoked:{tenant}:{account}`;
- quem **autentica** (qualquer serviço, via `pkg/auth.Middleware`) consulta a
  marca a cada requisição autenticada e responde **401** quando ela existe;
- o TTL default é **1h** (a vida típica do access token do Supabase), ajustável
  por `MEMBERSHIP_REVOCATION_TTL` — um token emitido antes da remoção vale, no
  máximo, esse tempo.

Por que não (b) agora: `membership_version` exige coluna nova, claim no token,
migração e invalidação de cache em toda a frota — é uma mudança de schema, não um
ajuste de rodada. O mecanismo escolhido fecha a janela de "acesso indefinido"
para "no máximo a vida do token", que é o que o relatório pede como mínimo, e
pode ser substituído por (b) depois sem mudar quem chama.

**Fail-open deliberado em indisponibilidade do Redis:** a checagem é mitigação
suplementar (a autorização por permissão continua fail-closed) e derrubar todo o
tráfego autenticado por cache fora do ar seria pior que a janela de até 1h. A
falha é registrada como `auth.revocation_check_failed` para alarme. Também é
fail-open quando a remoção não consegue gravar a marca
(`auth.membership_revocation_failed`) — a remoção em si não pode depender do
cache, e o log diz o que aconteceu.

## Implementação

| Peça | Onde |
| --- | --- |
| `MembershipRevocationKey`, `MembershipRevocationTTL`, `RevokeMembership`, `RedisRevocationChecker`, `RevocationCheckerFromEnv`, `SetRevocationChecker` | `pkg/auth/revocation.go` |
| Checagem por requisição no caminho do JWT (401 + log `auth.membership_revoked`; pula quando tenant/account vazios) | `pkg/auth/middleware.go` |
| Gravador na remoção de membro (`RemoveMemberFromCompany`, no fim, depois de o vínculo sair da fonte de verdade) + `WithMembershipRevoker` para injeção | `toca-auth/internal/service/company_service.go` e `membership_revocation.go` |
| `REDIS_URI` nos serviços que autenticam usuário (ops, calendar, comm, portal, signature, ai) e em `.test.yml` | `docker-compose*.yml` |
| `MEMBERSHIP_REVOCATION_TTL` documentado | `.env.example` |

## Testes

`pkg/auth/revocation_test.go`:

| Teste | O que trava |
| --- | --- |
| `TestRevocationKeyIsSharedByWriterAndChecker` | gravador e verificador usam a MESMA chave e o mesmo TTL (divergir = revogação silenciosamente inócua) |
| `TestMembershipRevocationTTL` | default 1h, valor por env e fallback para env torta |
| `TestMiddleware_RejectsRevokedMembership` | vínculo revogado → **401** e o handler **não roda** |
| `TestMiddleware_AllowsNonRevokedMembership` | vínculo válido passa (sem regressão) |
| `TestMiddleware_FailsOpenWhenRevocationStoreIsDown` | Redis fora → 200 (decisão explícita) |
| `TestRedisRevocationChecker_RoundTrip` | implementação real contra **Redis de verdade** (gated por `REDIS_URI`; skip sem ele): marca ausente → não revogado, marca gravada → revogado, TTL dentro do esperado |

`toca-auth/internal/service/membership_revocation_test.go`:

| Teste | O que trava |
| --- | --- |
| `TestRemoveMemberFromCompany_RevokesMembership` | a remoção grava `revoked:{company}:{membro}` com o TTL configurado e o membro sai da empresa |
| `TestRemoveMemberFromCompany_RevocationFailureDoesNotBlockRemoval` | falha ao gravar não propaga erro nem desfaz a remoção |
| `TestRemoveMemberFromCompany_WithoutRedisStillRemoves` | sem `REDIS_URI` a remoção segue (com aviso) |

## Prova por mutação

Log cru: `docs/reviews/evidence/p1/A15-mutation-revogacao.txt`.

| Mutação | Resultado |
| --- | --- |
| middleware deixa de consultar a revogação | FALHA — `vínculo revogado deveria dar 401, veio 200` |
| remoção de membro deixa de gravar a marca | FALHA — `vínculo removido sem marcar revogação: [] (esperado revoked:company-1:member-1)` |

## Suítes

`pkg` 20 pacotes `ok`, `toca-auth` 6 pacotes `ok`, `make check-compose` ok
(local, test, beta, prod).

## Continuação (rodada 9) — troca de papel

O token carrega `functional_role`: mudar o papel de um membro sem invalidar o
token deixaria o papel ANTIGO valendo até expirar. `syncCompanyMemberRole`
(`toca-auth/internal/service/group_service.go`) é o funil único das trocas
(adicionar a grupo, remover de grupo, mover entre grupos) e agora grava a marca —
**somente quando houve mudança real de papel**:

- `previousRole != "" && previousRole != newRoleID` → grava
  (`auth.membership_revoked_on_role_change`);
- primeira atribuição (convite/entrada na empresa) **não** grava — marcar ali
  derrubaria o recém-chegado no primeiro request;
- reaplicar o mesmo papel (idempotência do fluxo de entrada) também não grava.

Testes: `TestAddMemberToGroup_RevokesWhenRoleChanges`,
`TestAddMemberToGroup_DoesNotRevokeWhenRoleIsUnchanged` e
`TestRoleChange_FirstAssignmentDoesNotRevoke`. Mutação
(`A15b-mutation-troca-papel.txt`): desligando a marca, o primeiro falha com
`troca de papel sem revogação: []`.

O `revokeMembershipMark` compartilhado entre os dois serviços encontrou (e o teste
de "sem Redis" pegou) um **bug real de typed nil**: atribuir um
`*redisclient.Client` nulo a uma interface a torna não nula, e a remoção de membro
com `REDIS_URI` ausente derrubava o processo ao desreferenciar o receptor. O
helper agora só atribui quando o cliente existe de fato.

## Pendências registradas

- **`membership_version`** (opção (b) do relatório) continua sendo o estado final
  mais forte: fecha a janela por completo em vez de limitá-la ao TTL do token.
- **`membership_version`** (opção (b) do relatório) continua sendo o estado final
  mais forte: fecha a janela por completo em vez de limitá-la ao TTL do token.
- O mecanismo cobre o **plano de usuário**: chamadas internas autenticadas por
  chave de serviço não passam por ele (e não deveriam — a identidade ali é do
  serviço).
