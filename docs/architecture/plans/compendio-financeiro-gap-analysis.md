# Gap Analysis: Compêndio Financeiro para Imobiliárias × Implementação Atual

> **Status:** plano executável com os recortes de titularidade econômica, `ManagedBill`, reversão de seu pagamento e baixa contábil do repasse implementados até 22/08/2026. Itens futuros continuam marcados como gaps; o código e seus testes são a evidência canônica.
>
> **Referência:** [compendio_financeiro_imobiliarias.md](../../product/compendio_financeiro_imobiliarias.md) (v1.5, 22/08/2026).
>
> **Última verificação:** 22 de agosto de 2026.

## 1. Sumário executivo

O compêndio (54 seções) é uma **referência de arquitetura financeira/operacional** de imobiliária, não uma lista de tarefas. O serviço [`toca-financial`](../../../toca-financial) já implementa uma fração substancial do modelo — partidas dobradas imutáveis (`journal`), cobrança por itens com pagamento parcial (`charge`), repasse ao proprietário (`transfer`), ordens de pagamento a terceiros (`payout_order`), comissões versionadas por `PlanHash` (`commission`/`commission_resolver`), parcerias/royalties (`partner_royalty`/`cross_company`), inadimplência (`collection`/`reminder_rule`), DIMOB e demonstrativos (`owner_statement`/`informe`).

Os recortes implementados fecham a titularidade econômica e a liquidação das
contas administradas do caso-guia: itens tipados, alocações determinísticas,
journal por pagamento, saldo reservado do proprietário, repasse limitado ao
disponível, DRE baseada apenas em receita e `ManagedBill` normalizado com
aprovação, pagamento e conciliação. Os gaps restantes concentram-se em
**quatro blocos**:

1. **Titularidade econômica parcialmente normalizada.** `ManagedBill` possui tabela, constraints e RLS; `economic_owner_id`, `settlement_mode`, `Allocation`, `rule_version_id`, `OwnerBalance` e seus movimentos continuam nos agregados JSONB. Faltam normalização completa, backfill explícito e regras para multa/juros/desconto.
2. **Camada de pagamento/cobrança externa ausente** (confirmado pelo usuário). Não há emissão de cobrança (boleto/Pix), gateway, webhook, importação de extrato nem conciliação automática — decisão `FIN-E2E-35` (fluxo manual). Isso cobre as seções 9.5 (Pix Automático), 22 (conciliação), 39 (integrações) e 40.
3. **Motor de regras genérico ausente.** Existe resolução de comissão por `PlanHash`, mas não um motor versionado com vigência/prioridade/versão para `AdministrationFeeRule`, `RepasseRule`, `PenaltyRule`, `TaxRule` e `RoyaltyRule` (seções 2.5 e 48.1).
4. **Governança/compliance faltantes.** Sem alçada por valor (36.2), período fechado (44.1), módulo COAF/PLD (33), emissão NFS-e (31.3, pendência P1-05) e componente de tributo para *split payment* (31.4).

### Correção documental

A seção 53 existe e é o caso de aceite. A afirmação anterior de que ela estava
ausente estava desatualizada e foi removida. A versão 1.3 adiciona a seção 54,
que separa arquitetura-alvo, recorte implementado e próximos passos; a versão
1.4 acrescenta a baixa contábil atômica do repasse e a 1.5 fecha a reversão
compensatória do pagamento de `ManagedBill`, inclusive a exigência de um único
lançamento compensatório por original e tenant no mesmo commit.

## 2. Metodologia

Mapeamento seção a seção contra o código real de `toca-financial` (`internal/domain`, `internal/services`, `internal/handlers`, `internal/repositories`), `pkg/auth` (permissões/alçadas), `pkg/gdpr` (LGPD) e as decisões registradas em `docs/features/financeiro/README.md` e `docs/TODO.md`.

Legenda:

| Símbolo | Significado |
|---|---|
| ✅ | Implementado no código |
| 🟡 | Parcial — conceito presente, mas não com a fidelidade especificada |
| ⚪ | Gap — não implementado |
| ➖ | Referência/conceitual — sem correspondência direta a código |

## 3. Matriz de gaps (seção a seção)

| # | Seção | Status | Evidência | Gap / observação |
|---|---|---|---|---|
| 1 | Visão executiva | ➖ | — | Conceitual. |
| 2 | Princípios fundamentais | 🟡 | `journal` (append-only, reversão), `charge`/`transaction` (estorno), `events/dedup` (idempotência), `commission.Rule` (regra parametrizada) | Datas: `competence_date`/`reconciliation_date` não são campos de primeira classe em todo lançamento (só `due_date`/`paid_at`/`date`). |
| 3 | Receita × dinheiro de terceiros | 🟡 | `Payment.Allocations`, `journal` e DRE allocation-aware | Cobertura produtiva no recorte de locação; legado sem allocation mantém fallback sinalizado. |
| 4 | Participantes | 🟡 | `OwnerID`, `TenantPartyID`, `BrokerID`, `PropertyID`, plano `multi-parties.md` | Múltiplos coproprietários e espólio ainda são parciais. |
| 5 | Estrutura econômica | ➖ | — | Conceitual. |
| 6 | Intermediação compra/venda | ✅ | `commission`, `commission_resolver` (PlanHash), `sale_billing_plan`, `cross_company` | Exigibilidade fracionada/condições suspensivas coberta por plano versionado, mas não como eventos de distrato tipados. |
| 7 | Intermediação locação | 🟡 | `rental`, `rental_charge_config`, `transfer` | **7.3 locação por temporada é gap** (não há modelo de "reserva"). |
| 8 | Administração recorrente | 🟡 | itens econômicos, allocations, `OwnerBalance` e `ManagedBill` | Reserva, aprovação, pagamento, estorno compensatório, cancelamento e conciliação manual implementados desde `RESERVED`; faltam agenda `scheduled/received/validated`, vínculo automático com `UtilityAccount` e configuração genérica dos modelos A–D. |
| 9 | Cobrança mensal | 🟡 | `charge.LineItem`, pagamento parcial alocado, `CalculateLateFees` | Cobrança itemizada fechada; Pix Automático e regra econômica de multa/juros são gaps. |
| 10 | Conta corrente do proprietário | 🟡 | `OwnerBalance`, movimentos imutáveis e compensatórios de `ManagedBill` em transfer + `owner_statement` | Bolsões e consumo/liberação/restauração de reserva implementados por repasse; falta subledger normalizado com lançamentos corridos. |
| 11 | Repasses | 🟡 | transfer allocation-aware, estados/history, baixa journal e owner statement | `OwnerTransfer.Process` baixa exatamente o disponível de `owner_payable` para `cash`, de forma atômica/idempotente; adiantamento e referência/conciliação bancária continuam ausentes. |
| 12 | Cauções e garantias | 🟡 | `security_deposit_balance.go` | Ciclo completo (rendimento, devolução, compensação) parcial; modalidades não-monetárias (fiança/seguro-fiança) sem modelo. |
| 13 | Distribuição de corretagem | 🟡 | `commission`, `payout_order`, `commission_resolver`; lote manual preserva residual explícito da imobiliária sem payable sintético | **13.4 clawback** tem `commission.Reverse`, mas sem "política de recuperação" (desconto em próxima comissão/parcelamento). |
| 14 | Planos de comissão | 🟡 | `commission.Rule`, `PlanHash` | `PlanHash` é *fingerprint*, não um objeto versionado com vigência/prioridade (v1/v2). |
| 15 | Parcerias | ✅ | `cross_company_handler`, `partner_royalty`, `payout_order` (`RecipientPartnerTenant`) | — |
| 16 | Royalties | 🟡 | `partner_royalty`, `cross_company` (royalty base) | **16.4 extrato de royalty é gap**. |
| 17 | Serviços adicionais | 🟡 | `charge` tipos `OTHER`/`UTILITY`/`MAINTENANCE` | Classificação principal×agente (17) não tipada. |
| 18 | Waterfall | 🟡 | `commission_resolver` (shares ordenadas), `payout_orchestration`, `partner_royalty` | Motor é específico de comissão; falta motor genérico de passos ordenados com mínimo/teto (18.3). |
| 19 | Ledger financeiro | 🟡 | `journal` append-only; recebimento alocado, contas administradas e repasse geram entradas rastreáveis | Subledgers ainda não estão normalizados como entidade; a baixa do repasse não possui vínculo com transação bancária/reconciliação. |
| 20 | Contas a receber | 🟡 | `charge` (PENDING/OVERDUE/PARTIALLY_PAID/PAID/CANCELLED/REVERSED) | Faltam `renegotiated`/`written_off` (RENEGOCIADO/BAIXADO). |
| 21 | Contas a pagar | 🟡 | `ManagedBill`, `payout_order`, `withdrawal`, `transaction` (despesa) | `ManagedBill` cobre `RESERVED→APPROVED→PAID→RECONCILED` e reversão `PAID/RECONCILED→APPROVED`; faltam estados anteriores e `withdrawal`/`payout_order` não têm estágio de conciliação. |
| 22 | Conciliação bancária | ⚪ | `ManagedBill` concilia manualmente o lançamento exato; `reconciliation_service` é dry-run | **Sem conciliação bancária** (FIN-E2E-35): não há importação OFX/CSV, matching automático ou webhook. |
| 23 | Estornos/devoluções/ajustes | 🟡 | `charge.Reverse`, `transaction.Reverse`/`TypeEstorno`, `journal.Reverse`, `ManagedBill.ReversePayment` | Conta administrada possui tentativa e movimento compensatório; "ajuste" e "devolução" como eventos genéricos distintos continuam parciais. |
| 24 | Inadimplência | 🟡 | `collection`, `reminder_rule`, `delinquency_service`, `charge.CalculateLateFees` | **24.1 acordo/renegociação é gap** (não há vínculo dívida→acordo). |
| 25 | Manutenção/despesas | ✅ | `maintenance_*_handler`, `inspection_deductions`, `utility_account`, `transfer.DeductionDetails` | — |
| 26 | Reajustes/renovações/rescisões | 🟡 | `rental_charge_config` (readjustment), `contract_termination_*` | Índices (IGP-M/IPCA/…) configuráveis?; revisão judicial/revisional não tipada. |
| 27 | Competência × caixa | 🟡 | `journal` (política competência/caixa documentada) | Separação em relatórios parcial. |
| 28 | Principal versus agente | ⚪ | — | Dados brutos preservados, mas sem atributo explícito de classificação. |
| 29 | Plano de contas gerencial | 🟡 | `journal.Account` (plano mínimo) | Sem hierarquia `account_code` nem "classe 6" de terceiros tipada. |
| 30 | DRE/fluxo/posição | 🟡 | DRE usa somente allocations `revenue`; caixa usa recebimento bruto | Posição de terceiros completa e fechamento de competência ainda são parciais. |
| 31 | Fiscal/tributário/Reforma | 🟡 | `fiscal`, `dimob` | **NFS-e (31.3) gap** (P1-05); **split payment/tributo parametrizado (31.2/31.4) gap**. |
| 32 | DIMOB | ✅ | `dimob.go` + `dimob_test.go` | — |
| 33 | PLD/COAF | ⚪ | — | Sem módulo dedicado de alertas/comunicação. |
| 34 | LGPD | 🟡 | `pkg/gdpr/anonymize`, `pkg/pii`, `pkg/auth` | Retenção/segurança de dados financeiros parcial. |
| 35 | Governança/segregação | ✅ | `pkg/auth` roles + `permission_catalog`, approval gate (P1-06), `audit` | — |
| 36 | Perfis/alçadas | 🟡 | `pkg/auth` roles, `toca-deal` approval policy | **36.2 alçada por valor** (faixas R$) não implementada no financeiro. |
| 37 | Modelo de dados | 🟡 | `ManagedBill` relacional; `Charge.LineItem`, `PaymentEntry.Allocations`, `OwnerBalance`, `journal.Leg` rastreável | A obrigação administrada foi normalizada; itens/allocations/balance ainda são JSONB e `Settlement`/`Adjustment` seguem ausentes. |
| 38 | Máquinas de estado | 🟡 | estados em `managed_bill`/`charge`/`commission`/`transfer`/`payout_order` | `ManagedBill` preserva tentativas e reabre `APPROVED` após estorno, mas começa em `RESERVED`; estados anteriores da agenda, comissão completa e recebível `renegotiated/written_off` continuam gaps. |
| 39 | Integrações financeiras | ⚪ | exportação contábil parcial (`financial_report`) | Banco, PSP, NFS-e: não implementados. |
| 40 | Automação operacional | 🟡 | `charge_issuance_handler`, `reminder_rule`, geração idempotente | Bloqueios automáticos (40.2) parciais. |
| 41 | Relatórios | 🟡 | owner statement exibe bolsões; DRE/caixa separam receita e recebimento | Registros legados têm cobertura parcial explicitada. |
| 42 | Indicadores | 🟡 | `financial_report_service`, `payout_order` totals, `pkg/metrics/business` | Sem fórmula formal para todos os KPIs citados. |
| 43 | Rotina diária/semanal/mensal | ⚪ | — | Depende de conciliação/importação automática (gap 22). |
| 44 | Fechamento mensal | ⚪ | — | **Período fechado/congelamento (44.1) não implementado.** |
| 45 | Cenários completos | 🟡 | testes de consistência (FIN-COM-*) | Cenários caução/acordo não cobertos. |
| 46 | Exceções | 🟡 | — | Parcial. |
| 47 | Antipadrões | ➖ | — | Referência; majoritariamente respeitada no código (imutabilidade, versionamento, sem royalty hardcoded). |
| 48 | Arquitetura recomendada | 🟡 | decomposição por domínio existente | Motor de regras genérico (48.1) ausente. |
| 49–52 | Roadmap/checklist/glossário/referências | ➖ | — | Referência. |
| 53–54 | Caso integrado e baseline | 🟡 | caso-guia + contrato de aceite e roadmap incremental | Recebimento, contas administradas, reversão de pagamento e baixa contábil do repasse estão materializados; itemização no demonstrativo, credor/vencimento por item, agenda anterior a `RESERVED` e conciliação bancária permanecem no roadmap. |

## 4. Mapeamento do modelo de dados (seção 37) × entidades atuais

| Entidade do compêndio | Implementação atual | Ação |
|---|---|---|
| `Receivable` | `charge.Charge` | Alinhar estados (`renegotiated`/`written_off`). |
| `ChargeItem` | `charge.LineItem` com ID, titular, modo e versão de regra | Implementado em JSONB; normalizar/constraint em etapa posterior. |
| `Allocation` | `PaymentEntry.Allocations`, refletida no `journal.Leg` | Implementado em JSONB com conservação em centavos; normalização pendente. |
| `Payment` | `charge.PaymentEntry` com `allocation_method` | OK para cobrança itemizada e parcial. |
| `Payable` / `Payout` | `payout_order.PayoutOrder` + `withdrawal` | Unificar/renomear conceitualmente. |
| `Commission` / `CommissionPlan` | `commission.Commission` + `commission.Rule` + `PlanHash` | Adicionar versionamento com vigência (v1/v2). |
| `Partnership` / `RoyaltyRule` | `partner_royalty` + `cross_company` | OK, sem extrato. |
| `LedgerEntry` | `journal.Entry` | OK (imutável/balanceado). |
| `BankAccount` / `BankTransaction` | ausente | Criar quando gateway/conciliação entrarem. |
| `Reconciliation` | `reconciliation_service` (sem agregado) | Promover a agregado ao implementar conciliação automática. |
| `FiscalDocument` | `fiscal` | Adicionar NFS-e. |
| `OwnerStatement` | `owner_statement` (JSON/PDF) com cobertura de bolsões | OK no recorte; ledger corrido permanece futuro. |
| `ManagedBill` | `managed_bill.ManagedBill` + tabela `financial.managed_bills` | Implementado desde `RESERVED`, com lifecycle, tentativas de pagamento append-only, CAS, RLS, evidência, journal e reversão compensatória; agenda anterior é futura. |
| `Settlement` / `Adjustment` | reversão via `Reverse` | Sem entidades próprias. |

## 5. Plano de fechamento de gaps (priorizado)

### Fase 0 — Correção documental — concluída

- **F0.1 concluída:** seção 53 confirmada e usada como aceite.
- **F0.2 concluída:** seção 54 registra implementação e próximos recortes.

### Fase 1 — Dimensão de titularidade econômica (seções 2.2, 8, 9, 10, 37)

Alinhar o modelo existente ao princípio "todo valor tem dono econômico" sem reescrever o `journal`:

- **F1.1 implementada:** itens carregam ID, titular, modo e versão de regra; API/UI preservam e exibem os campos.
- **F1.2 implementada no recorte JSONB:** pagamento parcial gera allocations determinísticas e balanceadas; journal e DRE consomem a mesma composição.
- **F1.3 parcial:** journal possui `reconciliation_date`; competência uniforme e conexão ao fluxo bancário continuam futuras.
- **F1.4 implementada por repasse:** `OwnerBalance` separa total/reservado/bloqueado/disponível; normalização em subledger corrido permanece futura.
- **F1.5 implementada:** `ManagedBill` materializa a reserva por item, exige
  aprovação segregada, consome/libera o reservado por movimento imutável,
  contabiliza o pagamento e concilia o lançamento exato. O estorno arquiva a
  tentativa, inverte o journal, recompõe total+reservado e reabre `APPROVED`
  para nova tentativa sem duplicar efeitos. A agenda anterior a `RESERVED`
  permanece futura.
- **F1.6 implementada:** processar o repasse baixa exatamente o disponível de
  `owner_payable` para `cash` na mesma transação do status, com identidade
  determinística, retry estrito e rastreabilidade por `transfer_id`.

### Fase 2 — Regras versionadas e waterfall genérico (seções 2.5, 14, 18, 48)

- **F2.1** Generalizar o motor de regras para `AdministrationFeeRule`, `RepasseRule`, `PenaltyRule`, `TaxRule`, `RoyaltyRule` com `vigência`, `prioridade` e `versão` (hoje só comissão via `PlanHash`).
- **F2.2** Implementar waterfall como lista ordenada de passos (seção 18.3) reutilizando `commission_resolver` como primeiro consumidor.
- **F2.3** Alçada por valor (seção 36.2) com dupla aprovação acima do teto, combinada à matriz de perfis existente.

### Fase 3 — Cobertura de ciclo de vida (seções 12, 13, 20, 24, 44)

- **F3.1** Estados `renegotiated`/`written_off` no recebível + entidade de acordo (24.1).
- **F3.2** Política de recuperação de clawback (13.4): desconto em próxima comissão, parcelamento, cobrança direta, perdão.
- **F3.3** Repasse antecipado/adiantamento (11.4) como flag/evento próprio.
- **F3.4** Período fechado (44.1): congelamento de competência + reabertura com permissão especial.

### Fase 4 — Pagamento, cobrança e conciliação externa (seções 9.5, 22, 39, 40)

Este bloco **depende de decisão de produto/infraestrutura** (escolha de PSP/gateway e de banco) e desbloqueia a emissão de cobrança, hoje inexistente:

- **F4.1** Escolher PSP autorizado e modelar `BankAccount`/`BankTransaction`/`Reconciliation` como agregados.
- **F4.2** Emissão de cobrança (Pix Cobrança/boleto) + webhook de confirmação + idempotência por `endToEndId`/`txid`.
- **F4.3** Conciliação automática (matching por `endToEndId`/`txid`/valor/data) substituindo o fluxo manual `FIN-E2E-35`.
- **F4.4** Pix Automático (9.5) como modalidade de disparo da cobrança recorrente.

### Fase 5 — Compliance e fiscal (seções 31, 33, 34)

- **F5.1** Emissão NFS-e por município (pendência P1-05).
- **F5.2** Componente de tributo parametrizado por lançamento, preparando o *split payment* (31.4).
- **F5.3** Módulo PLD/COAF (33): registro de operações, indicadores de alerta e calendário de comunicação (janeiro).

## 6. Relação com o backlog existente

| Gap | Vinculado a |
|---|---|
| NFS-e (31.3) | `TODO.md` **P1-05** |
| Conciliação/gateway (22/39) | `FIN-E2E-35` (decisão de fluxo manual) — este plano propõe revisão na Fase 4 |
| Consistência financeira ponta a ponta | `TODO.md` **P1-17** (FIN-COM-01…15, já concluído) |
| Alçadas | `TODO.md` **P1-06** (approval gate, concluído) — falta alçada por valor |

## 7. Limites dos recortes implementados

- `ManagedBill` começa em `RESERVED`; configuração, recebimento/validação da
  fatura e vínculo automático com `UtilityAccount` ainda não fazem parte do
  lifecycle.
- A reversão de pagamento de `ManagedBill` é manual e exige referência, motivo,
  permissão de alta confiança e ator diferente do pagador. Ela não representa
  refund de PSP nem confirmação automática por extrato bancário.
- `charge_item_id` permanece dentro do JSONB da Charge; o hook valida a
  identidade na mesma transação, mas ainda não existe FK relacional para o item.
- `creditor` e `due_date` do `ManagedBill` usam, por enquanto, a descrição do
  item e o vencimento da Charge; não há vínculo automático com uma fatura de
  `UtilityAccount`.
- A baixa de `OwnerTransfer.Process` confirma manualmente a saída, mas ainda não
  carrega referência bancária, comprovante ou conciliação externa; transfers
  legados já processados sem journal e transfers sem `OwnerBalance`
  allocation-aware exigem backfill explícito.
- `OwnerStatement` incorpora linhas de `ManagedBill` (componente/credor/valor/
  vencimento/status + total) e totais derivados do journal (revenue,
  owner_payable, accounts_receivable, cash — débito positivo, crédito negativo)
  via `GenerateMonthly`, e expõe o saldo corrente allocation-aware em
  `GET /owner-statements/:ownerLeadId/balance` (widget de saldo do
  proprietário). O subledger normalizado com lançamentos corridos e a
  conciliação externa permanecem futuros.
- Não houve backfill/classificação silenciosa de pagamentos legados.
- Multa/juros acima dos itens exigem regra econômica explícita antes da alocação.
- Definição de PSP/gateway continua dependente de decisão de produto/infraestrutura.

## 8. Aceite dos recortes FIN-E2E-37/38/39/40

Para aluguel de R$ 5.000, condomínio de R$ 700, IPTU de R$ 300 e administração
de 8%, um pagamento de R$ 6.000 deve produzir: receita R$ 400; owner payable
R$ 5.600; reservado R$ 1.000; disponível/repasse R$ 4.600. Pagamentos 40/60,
retry e resíduos de centavo devem conservar exatamente a soma. A DRE deve
mostrar R$ 400 e o fluxo de caixa R$ 6.000. A interface deve preservar os
metadados numa edição e identificar qualquer pagamento legado sem allocation.
Ao pagar a conta de condomínio de R$ 700, o saldo deve passar de
`total/reservado/disponível = 5600/1000/4600` para `4900/300/4600`; retry da
cobrança não pode restaurar a reserva, e `PAID` só vira `RECONCILED` com uma
referência explícita aplicada ao lançamento de pagamento correspondente.
Após pagar os R$ 1.000 de contas administradas e processar o repasse de
R$ 4.600, a obrigação `owner_payable` deve zerar e o caixa líquido do fluxo deve
ser R$ 400; retry ou concorrência não podem criar uma segunda transição, entrada
ou publicação. Falha/conflito no journal ou outbox deve manter o repasse
`APPROVED`; ausência de cobertura allocation-aware ou valor não positivo também
deve falhar antes da baixa.
