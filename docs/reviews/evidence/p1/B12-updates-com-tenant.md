# P1 / B12 — UPDATEs de agregado com predicado de tenant (e falha alta)

Data: 2026-09-19. Serviço: `toca-deal`.

## O que estava errado

A revisão (achado B12) registrou `UPDATE ... WHERE id = $n` **sem `tenant_id`** em
`deal.deals` e `deal.contracts` (`document_postgres.go` já tinha o predicado):

```
internal/repositories/deal_postgres.go:68,82
internal/repositories/contract_postgres.go:77,132
```

Na prática a segurança dependia de TODO chamador ter feito um `GetByID`
tenant-scoped antes de gravar — exatamente o modo de falha do achado C9, onde um
agregado montado a partir do corpo da requisição sobrescreveu a linha de outro
tenant. O `Update` do documento (`A19`-style) já usava o tenant do agregado.

## O que foi feito

1. `AND tenant_id = $3` nos quatro UPDATE (com o tenant do **próprio agregado**,
   que é a fonte de verdade de uma linha carregada de forma tenant-scoped).
2. **Falha alta em vez de no-op silencioso**: `RowsAffected() == 0` devolve erro
   (`deal not updated: id=... tenant=... not found`). Um `UPDATE` que casa com
   zero linhas significa id inexistente **ou** tenant divergente entre agregado e
   linha — antes, sem o predicado, esse caso gravava na linha alheia; com o
   predicado e sem a checagem, viraria um sucesso mentiroso.

## Evidência

`internal/repositories/aggregate_update_tenant_test.go` (harness de banco QA
descartável `toca_review_qa_*`, skips sem a env): um agregado com **tenant
forjado** não altera a linha da vítima (narração: `ESCRITA CROSS-TENANT`) e o
`Update` retorna erro; o fluxo legítimo (carrega com `GetByID` do próprio tenant,
altera, grava) segue funcionando.

Mutação (`B12-mutation.txt`) — restaurando `WHERE id = $2`:
```
--- FAIL: TestAggregateUpdateTenantPredicate/deal:_agregado_com_tenant_forjado_não_grava
    ESCRITA CROSS-TENANT: metadata do deal da vítima mudou com um agregado de outro tenant
--- CORREÇÃO RESTAURADA --- ok
```
A primeira versão do teste acusava primeiro o "no-op silencioso"; reordenei as
asserções para a evidência nomear o **vazamento** (linha da vítima alterada), que
é o que importa.

## Suítes
`toca-deal` (6 pacotes) verde, incluindo o novo teste de repositório.

## Pendências
- Mesma varredura ainda vale para outros serviços com JSONB + `WHERE id = $n`
  (ex.: `toca-ops` manutenção/chaves, apontado no relatório do P0/C8) — fica no
  mesmo item P1.
