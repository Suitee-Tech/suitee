# P2/M11 + M19 + M20 — segunda assinatura em ajustes de valor e permissões declaradas no cliente

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achados M11,
M19 e M20 (plano §10, item 35 — parte 1).
**Data:** 2026-09-19.
**Módulos tocados:** `toca-financial`, `pkg/auth` (catálogo), `toka` (rotas do
cliente), `scripts/check-route-guards` (invariante nova).

## M11 — waive/adjust de valores sem limiar nem aprovador

`PUT /charges/:id` aceitava alterar `amount`, `late_fee`, `interest`, `discount`
e `line_items` com a MESMA permissão de escrita do dia a dia (`charges:write`), e
`POST /commissions/:id/deductions` criava dedução de qualquer valor com
`finance:write`. Um ator sozinho concedia desconto, perdoava multa/juros ou
abatia comissão — enquanto o mesmo repositório já exigia segunda assinatura nas
transições de deal (`deals:approve`, correção do A23).

**Correção — mesmo padrão do deal, com limiar próprio do domínio financeiro**

| Peça | Decisão |
| --- | --- |
| Permissão | `finance:approve_adjustment` (nova, no catálogo), default **só `admin`** — quem escreve valores tem `finance:write`/`charges:write` (admin+financeiro), então dar a aprovação a `financeiro` por default anularia a segregação |
| Limiar | `FINANCIAL_ADJUSTMENT_APPROVAL_THRESHOLD_BRL` (default R$ 5.000; `0` = toda alteração exige aprovação; valor inválido/negativo cai no default — erro de configuração nunca afrouxa o controle) |
| Magnitude | maior entre a variação do **total** e a soma dos módulos das variações de **desconto, multa e juros** — um desconto compensado por outro campo não moveria o total e passaria batido |
| Cobrança | `PUT /charges/:id`: acima do limiar exige a permissão; abaixo segue o fluxo normal |
| Comissão | `POST /commissions/:id/deductions`: acima do limiar exige a permissão |
| Fail-closed | `actorCanApproveAdjustment` nega com provider `nil` (regressão de wiring não desliga a segunda assinatura) |
| Trilha | `finance.charge_adjustment_denied` / `finance.charge_adjusted` (antes/depois + magnitude + limiar + decisão) e `finance.commission_deduction_denied|approved` |

Configuração nos stacks: `FINANCIAL_ADJUSTMENT_APPROVAL_THRESHOLD_BRL` passou a
ser repassada ao `toca-financial` em `docker-compose.yml` e `docker-compose.prod.yml`
(beta é override do prod) e está documentada no `.env.example`.

Continuação registrada: mover o limiar para a política por tenant — o
`approval_policy` do toca-auth é hoje o contrato v1 de deals (limiar único,
`deals:approve` fixo), então isso exige schema v2 e um provider de política no
toca-financial.

## M19 — rotas do cliente sem permissão declarada

| Antes | Depois |
| --- | --- |
| `/inteligencia` sem guarda de rota (só aviso dentro da página, P1/A8) | rota embrulhada em `<RequirePermission permission="ai:use">` |
| catch-all `*` DENTRO do `Layout` autenticado | `NotFoundRoute` fora do Layout, no nível do `ProtectedRoute` |
| `/configuracoes`, `/notificacoes`, dashboard e `access-denied` sem declaração | mantidos universais **com motivo explícito** em `universalClientRoutes` (`configuracoes` = página de perfil: a aba "Meu Perfil" é de todos e as demais abas já são gateadas individualmente e no servidor) |

Invariante nova no CI (`check-route-guards`): entrada da registry sem
`permissions:` fora da allowlist de rotas universais ⇒ violação; catch-all dentro
do `getAdminLayoutRouteObject` ⇒ violação; `/inteligencia` sem
`<RequirePermission` na rota ⇒ violação.

## M20 — `/parceiros` subdeclarado

A rota declarava só `module:intelligence` (o módulo do menu) enquanto a página e
a API operam `partnerships:read`/`partnerships:write`: quem tinha o menu mas não
o domínio abria a tela. Agora declara `["module:intelligence", "partnerships:read"]`
(write continua decidindo as ações dentro da página).

## Testes

| Teste | O que trava |
| --- | --- |
| `toca-financial` `TestActorCanApproveAdjustment_FailsClosed` | provider nil/sem permissão nega; permissão presente libera |
| `TestAdjustmentThresholdFromEnv` (5 casos) | default, valor, zero = sempre, inválido/negativo → default |
| `TestChargeAdjustmentMagnitude` (4 casos) | total, waive compensado, ajuste pequeno, ausência de mudança |
| `TestChargeUpdate_LargeAdjustmentRequiresApproval` | 403 + nada persistido (`updateCalls=0`) + trilha de negação |
| `TestChargeUpdate_LargeAdjustmentApprovedWithPermission` | 200 + persistência + trilha com `approved`/`approval_required` |
| `TestChargeUpdate_SmallAdjustmentNeedsNoApproval` | operação do dia a dia preservada |
| `TestChargeUpdate_GateFailsClosedWithoutProvider` | wiring ausente não libera ajuste grande |
| `TestCommissionDeduction_{AboveThresholdRequiresApproval,ApprovedWithPermission,SmallAmountNeedsNoApproval}` | mesmo contrato nas deduções de comissão |
| FE `adminRouteRegistry.p2.test.tsx` (3 testes) | toda rota declara permissão (exceto universais), `/parceiros` contém `partnerships:read`, catch-all fora do Layout |

## Prova por mutação (vermelho antes / verde depois)

Log: `p2/M11-M19-M20-mutations.txt` (8 mutações, 0 falhas).

| Mutação | Resultado |
| --- | --- |
| gate sai do update de cobrança | FALHA — ajuste grande persistido sem aprovação |
| aprovação volta a falhar ABERTO sem provider | FALHA — `provider nil liberou aprovação` |
| magnitude considera só o total | FALHA — desconto compensado passa sem aprovação |
| env inválida desliga o limiar | FALHA — default não aplicado |
| dedução de comissão sem gate | FALHA — dedução grande persistida |
| `/parceiros` volta a subdeclarar | FALHA (FE) + CI acusa |
| catch-all volta para dentro do Layout | FALHA (FE) + CI acusa |
| `/inteligencia` sem guarda de rota | CI acusa |

## Suítes

Ver `docs/reviews/evidence/p2/final-p2-M11-M19-M20.txt`.
