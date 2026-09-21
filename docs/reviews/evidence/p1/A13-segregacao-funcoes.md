# P1/A13 — segregação de funções em repasses, payouts e saques

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A13.
**Data:** 2026-09-19.
**Módulo tocado:** `toca-financial` (serviços de transfer/payout/withdrawal e
handlers que os expõem).

## O que estava aberto

A segregação de funções existia **apenas** no fluxo de managed bills
(`managed_bill_service.go`: pagador ≠ aprovador, estornador ≠ pagador, com teste
próprio). `TransferService.Approve/Process`,
`PayoutOrderService.Approve/MarkPaid`, `WithdrawalService.Approve/Settle` não
tinham nenhuma verificação. Como `financeiro` detém `finance:write` **e**
`finance:approve_transfer`, **um único usuário criava, aprovava e pagava** — e o
comentário em `handlers/finance_authority.go` afirmava, incorretamente, que o
catálogo dava as duas permissões ao `gestor` (os defaults são admin e financeiro).

## Correção

Mesmas regras do fluxo que já existia, com o mesmo mecanismo de dispensa
(`WithSeparationOfDutiesWaiver`, aplicada **só na borda**, a partir do papel
autenticado — nunca do corpo):

| Fluxo | Regra | Onde |
| --- | --- | --- |
| Repasse (transfer) | **aprovador ≠ pagador** | `ProcessWithEvidence` (`t.ApprovedBy`) |
| Payout order | **criador ≠ aprovador** (`RequestedBy`) e **aprovador ≠ pagador** (`ApprovedBy`) | `Approve`, `ApproveIdempotent`, `MarkPaid`, `MarkPaidIdempotent` |
| Saque (withdrawal) | **criador ≠ aprovador** (`RequestedBy`) e **aprovador ≠ pagador** (`ApprovedBy`) | `Approve`, `Settle` |

- Erros novos e explícitos: `ErrSegregationOfDutiesRequesterCannotApprove` e
  `ErrSegregationOfDutiesApproverCannotPay`
  (`internal/services/separation_of_duties.go`), com os helpers
  `requireDistinctRequesterAndApprover` / `requireDistinctApproverAndPayer`.
- **Campo vazio não cria conflito**: nem todo registro carrega o autor (dados
  legados, imports, workers). Inventar conflito a partir de campo vazio pararia
  operação legítima; a decisão está documentada no código e coberta por teste.
- **Dispensa**: `withFinanceAuthorityWaiver` passou a ser aplicada também em
  `transfer_handler` (Approve/Process), `payout_order_handler` (Approve/MarkPaid)
  e `withdrawal_handler` (Approve/Submit). Sem isso, admin/gestor — que hoje
  operam sozinhos em imobiliária pequena, como já acontece em managed bills —
  passariam a levar 409.
- **Premissa corrigida** em `handlers/finance_authority.go`: o comentário deixou
  de afirmar que o catálogo dá `finance:write`/`finance:approve_transfer` ao
  `gestor` (não dá) e passou a registrar por que `gestor` continua na lista e por
  que `financeiro` fica **fora** dela de propósito.

## Testes

`toca-financial/internal/services/separation_of_duties_p1_test.go`:

| Teste | O que trava |
| --- | --- |
| `TestTransfer_ApproverCannotProcessOwnApproval` | aprovador não efetiva o próprio repasse |
| `TestTransfer_AnotherOperatorCanProcess` | outro operador efetiva (sem regressão) |
| `TestTransfer_FinanceAuthorityWaiverAllowsSingleActor` | dispensa libera o ator único |
| `TestPayoutOrder_RequesterCannotApproveAndApproverCannotPay` | criador ≠ aprovador, aprovador ≠ pagador, dispensa |
| `TestWithdrawal_RequesterCannotApproveAndApproverCannotSettle` | idem para saques |
| `TestSeparationOfDuties_EmptyActorsDoNotConflict` | campo vazio não bloqueia |

Além dos novos, três testes existentes foram ajustados porque exercitavam o
ciclo com um **único** ator (o comportamento que A13 proíbe):
`TestTransferService_Process_NoBus_NoError`,
`TestTransferLifecycleCASPreservesConcurrentDeductions` e
`TestParity_FullStack_CommissionLifecycle` — agora usam um segundo operador para
o pagamento, o que é exatamente o contrato novo.

## Prova por mutação

Log cru: `docs/reviews/evidence/p1/A13-mutation.txt`. Com as três verificações
desligadas (comportamento antigo), os três testes de conflito falham (todos com
`veio <nil>`, isto é, a operação passou):

```
--- FAIL: TestTransfer_ApproverCannotProcessOwnApproval
        esperava ErrSegregationOfDutiesApproverCannotPay, veio <nil>
--- FAIL: TestPayoutOrder_RequesterCannotApproveAndApproverCannotPay
        esperava ErrSegregationOfDutiesRequesterCannotApprove, veio <nil>
        esperava ErrSegregationOfDutiesApproverCannotPay, veio <nil>
--- FAIL: TestWithdrawal_RequesterCannotApproveAndApproverCannotSettle
        esperava ErrSegregationOfDutiesRequesterCannotApprove, veio insufficient balance available to withdraw
        esperava ErrSegregationOfDutiesApproverCannotPay, veio <nil>
```

## Suíte

`toca-financial`: 17 pacotes `ok`, 0 falhas.

## Lacuna registrada (não silenciosa)

**Comissão standalone** (`POST /commissions/:id/approve`) não tem
`requested_by`/`created_by` no agregado — o domínio registra o ator apenas na
trilha de auditoria (`audit.Record`), não no estado. Sem um campo de autor não há
como comparar criador × aprovador, então a segregação não é aplicável por esse
caminho. O caminho **vinculado** (comissão aprovada pela cascata do payout order)
está coberto, porque a regra vale na aprovação do payout order. Fechar o caso
standalone exige acrescentar `RequestedBy` ao agregado `commission` (migração +
persistência) — fica como item de acompanhamento, não como meio-feito.

> **Fechada em 2026-09-19 (P2.21).** `RequestedBy`/`ApprovedBy` entraram no
> agregado **sem migration** (o estado de `commission` vive em JSONB
> `financial.commissions.metadata`), `Approve`/`MarkPaidWithProof` passaram a
> exigir o ator, e o lançamento manual lê o solicitante do contexto autenticado.
> Evidência: `docs/reviews/evidence/p2/A13-comissao-avulsa-sod.md`. O incremento
> também corrigiu a promessa de status deste documento: a recusa de segregação
> agora responde **409 com a causa** também em comissão e payout (e saiu do 500
> mudo em repasse/saque).
