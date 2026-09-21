# P2/A13 (incremento) — segregação de funções na comissão avulsa

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A13.
**Data:** 2026-09-19.
**Módulo tocado:** `toca-financial` (domínio `commission`, `CommissionService`,
`TransactionService`, handlers de comissão/repasse/saque/payout) + dois toasts
do frontend.

Este incremento fecha a lacuna que o P1/A13 deixou **registrada** ("comissão
standalone sem campo de autor — SoD não aplicável, `evidence/p1/A13-segregacao-funcoes.md`).

## 1. O que estava aberto

O P1 endureceu repasses, payouts e saques, mas a comissão avulsa continuou sem
ninguém no agregado para comparar com quem aprova ou paga:

| Porta | Caminho | Estado antes |
| --- | --- | --- |
| API de comissão | `POST /commissions`, `POST /commissions/batch` | `Create*` gravava só a trilha de auditoria; `requested_by` não existia no estado |
| Lançamento manual | `POST /transactions/batch` com `commissions` | `BatchCreatePosting` criava comissão **sem autor** — inclusive a comissão avulsa pura (sem recibo), que é uma obrigação criada por decisão do operador |
| Ciclo de vida | `POST /commissions/:id/approve`, `/pay` | `Approve`/`MarkPaidWithProof` não recebiam ator: nada a comparar. `financeiro` (que tem `finance:write`) criava, aprovava e pagava a **própria** comissão |
| Legibilidade da recusa | responders de erro | a recusa de SoD do P1 caía no default: **500** em `transfer`/`withdrawal` (com a mensagem apagada pelo sanitizador M17) e **400** em `payout`/comissão |

Havia ainda um atalho morto: `CommissionService.Pay(ctx, tenantID, id)` — pagamento
sem ator e sem comprovante, sem rota e sem chamador. Era um caminho de pagamento
por construção fora da segregação; foi removido.

## 2. Correção

### Estado

`internal/domain/commission/commission.go` ganhou `RequestedBy` e `ApprovedBy`
(JSONB `financial.commissions.metadata`, **sem migration**). Vazio é dado legado,
worker ou import e **não** cria conflito — mesma decisão dos fluxos do P1.

### Regras

| Regra | Onde | Como o ator entra |
| --- | --- | --- |
| **criador ≠ aprovador** | `CommissionService.approve` (só standalone: `payoutOrderID == ""`) | parâmetro explícito `actor` em `Approve(ctx, tenantID, id, actor)` |
| **aprovador ≠ pagador** | `CommissionService.markPaidWithProof` (transição para PAID) | parâmetro explícito `actor` em `MarkPaidWithProof(ctx, tenantID, id, proofURL, note, actor)` |
| **solicitante registrado** | `Create`/`CreateWithRole`/`CreateFromRequest`/`CreateWithRoleFromEvent` + `BatchCreatePosting` | API: parâmetro vindo de `context.GetAccountID`; lançamento manual: `account_id` do **contexto autenticado** |

Decisões que valem registro:

1. **Comissão ligada a payout order continua sob a segregação do payout** (o
   aggregate root dela). `approve` só compara autor quando `payoutOrderID == ""`;
   `ApproveFromPayout`/`MarkPaidFromPayout` passam ator vazio de propósito.
2. **A checagem fica depois do curto-circuito idempotente.** Repetir uma
   aprovação já aprovada não exerce autoridade nova; colocar a guarda antes
   transformaria retry legítimo em conflito dependente de quem repete. (O probe
   de runtime cobre o retry: 200.)
3. **`Approve`/`MarkPaidWithProof` recebem o ator por parâmetro**, e não do
   contexto, porque o chamador precisa poder dizer "sem ator" (caminho de
   payout/worker). Já em `BatchCreatePosting` o ator vem do contexto autenticado:
   ali o chamador é sempre a borda HTTP, e ler `account_id` (o mesmo valor que a
   trilha de auditoria usa) elimina a variante sem ator em vez de criar uma.
4. **A dispensa continua vindo do papel autenticado.** `withFinanceAuthorityWaiver`
   (admin/gestor) passou a valer também nas duas rotas de comissão. `financeiro`
   fica **fora** de propósito — é exatamente o operador que a segregação separa.
5. **Comissão nascida de recibo também registra o solicitante.** Cheguei a
   implementar a exceção ("sem recibo") e a descartei: a partir do momento em que
   aprovador ≠ pagador já vale para toda comissão, o operador único não fecha o
   ciclo de qualquer forma; registrar o autor em todas as portas é mais simples de
   explicar e não deixa buraco dependente de um sinal indireto.

### Legibilidade (o P1 prometia 409; o código não entregava)

`handlers/finance_authority.go` ganhou `isSegregationOfDutiesError`, usada nos
quatro responders (`commission`, `payout_order`, `transfer`, `withdrawal`):
recusa de autoridade passa a ser **409 com a causa**, não 500 sem mensagem nem
400 culpando o corpo. No frontend, os dois toasts que engoliam a causa
(`LancamentosInbox`, `Finance/ComissoesTab`) passaram a mostrar a mensagem do
servidor, seguindo o padrão já usado em `PayoutOrderDetailModal`.

## 3. Testes

| Arquivo | O que trava |
| --- | --- |
| `internal/services/commission_standalone_sod_test.go` *(novo)* | criador ≠ aprovador; **aprovador fica gravado no agregado**; aprovador ≠ pagador; terceiro conclui; dispensa do ator único; comissão ligada continua do payout; `BatchCreatePosting` lê `account_id` do contexto e **não** grava autor sem identidade; `CreateWithRole` grava o solicitante e recusa autoaprovação |
| `internal/handlers/commission_standalone_sod_test.go` *(novo)* | as 7 combinações pela **rota HTTP**, provando que a identidade comparada é a do contexto autenticado: 409 para solicitante/aprovador, 200 para terceiro, 200 para admin (dispensa), 409 para `financeiro`, estado do agregado intacto na recusa |
| `internal/handlers/segregation_of_duties_http_test.go` *(novo)* | 409 + mensagem nos responders de comissão/payout/saque (e 500→409 no `transfer`, exercitando o handler com repositório duble); erro comum continua com o status de antes (400/400/500) |
| `commission_lifecycle_consistency_test.go`, `manual_sale_financial_journey_postgres_integration_test.go`, `manual_rent_financial_journey_postgres_integration_test.go`, `repositories/transaction_postgres_integration_test.go` | assinaturas atualizadas; as jornadas passaram a usar **dois operadores** (aprovador/pagador distintos) porque é isso que a regra exige |

### Mutações (7/7 detectadas)

`scripts/review/a13_commission_sod_mutations.py` remove cada guarda uma a uma,
roda o teste-alvo e restaura o arquivo de uma cópia em `/tmp` (nunca
`git checkout` — o repositório tem trabalho não commitado). Log:
`A13-comissao-sod-mutations.txt`. As mutações M1–M3 derrubam testes de serviço **e**
de handler; M4 derruba o registro do solicitante; M5–M7 derrubam o mapeamento
409 de comissão/saque/repasse.

## 4. Integração com Postgres real

Banco descartável `toca_review_qa_a13`: schema de produção restaurado do dump do
cluster local + as 88 migrations aplicadas em ordem (a única que não aplica é a
de partição de `audit.events`, que exige `pg_cron` no banco `postgres`).

- módulo completo `go test ./... -count=1` **17 pacotes ok, 0 falhas**;
- 24 testes de integração que normalmente são `SKIP` **rodaram de verdade**
  (jornada manual de venda, jornada manual de locação, repasse do proprietário,
  funding de comissão de venda, relatórios, CAS de transação, invisibilidade
  cross-tenant…). Logs: `A13-integracao-modulo.txt`, `A13-integracao-jornadas.txt`.

### Achado colateral (importante): as jornadas manuais estavam com um ator só

Na primeira execução contra o banco real, **as duas jornadas falharam**:

```
manual_sale_financial_journey_postgres_integration_test.go:189:
  process owner transfer: segregation of duties: the approver cannot settle the payment
manual_rent_financial_journey_postgres_integration_test.go:237: (idem)
```

Não era regressão deste incremento: eram os fixtures aprovando e efetivando o
repasse com o **mesmo** `operator-1` — o P1/A13 tornou isso impossível e os testes
nunca rodaram em CI (sem `TOCA_TEST_DATABASE_URI` são `SKIP`). Consequência de
produto, agora explícita: **um único `financeiro` não aprova e efetiva o mesmo
repasse**; admin/gestor (dispensa) e dois operadores fecham normalmente. Os
fixtures foram corrigidos para dois operadores, o que passa a documentar a regra
em vez de escondê-la.

## 5. Probe de runtime (stack local, borda HTTP)

`scripts/review/a13_runtime_probe.sh` cria três identidades descartáveis no
Supabase local com o **mesmo tenant** de probe e papel funcional `financeiro`
(sem dispensa), pega token real por grant de senha e exercita o ciclo pela
borda. Imagem do `toca-financial` reconstruída antes (`healthy`). Transcrição:
`A13-probe-runtime.txt`.

| Passo | Ator | Resultado |
| --- | --- | --- |
| `POST /commissions` | A | **201** (comissão avulsa criada) |
| `POST /commissions/:id/approve` | A (solicitante) | **409** `segregation of duties: the requester cannot approve` |
| `POST /commissions/:id/approve` | B | **200** |
| `POST /commissions/:id/approve` (retry) | B | **200** (idempotente, sem conflito falso) |
| `POST /commissions/:id/pay` | B (aprovador) | **409** `segregation of duties: the approver cannot settle the payment` |
| `POST /commissions/:id/pay` | C | **200** |

Estado final no banco: `status|requested_by|approved_by = PAID|aaaa…|bbbb…`. A
linha de probe e as três contas foram removidas ao fim (o script faz a limpeza).

## 6. Contratos de `make check` e suíte

- `make check` completo ok (66 tabelas RLS, route guards, catálogo de permissões,
  escritas com tenant, compose).
- `go build ./...` (workdir por módulo) ok em `toca-financial`, `toca-comm`,
  `toca-core`, `gateway`, `pkg`.
- Frontend: `tsc --noEmit` limpo; suíte completa em `A13-fe-suite.txt`.

## 7. Continuações registradas

1. **Mensagem de SoD em pt-BR na interface.** O toast agora mostra a mensagem do
   servidor, que é em inglês como as demais mensagens de conflito do financeiro.
   Traduzir (ou mapear por código de erro) é polimento de UX, não de autorização.
2. **`financeiro` em imobiliária de um operador só** passa a depender da dispensa
   de admin/gestor para fechar aprovação + pagamento de comissão e repasse. É o
   efeito pretendido da segregação; se o produto quiser outro limiar, o lugar é
   `rolesWithFinanceAuthority` (borda), nunca o serviço.
3. **Receipts**: comissão derivada de recibo registra o solicitante, mas o
   recibo em si não tem campo de autor. A segregação ali é a cadeia de funding
   (`requireRentalFundingConfiguration`), não a identidade — vale um item próprio
   se o produto quiser autor no recebimento.
