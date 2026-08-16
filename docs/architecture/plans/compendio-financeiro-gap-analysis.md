# Gap Analysis: Compêndio Financeiro para Imobiliárias × Implementação Atual

> **Status:** análise + plano de fechamento de gaps. Não é código implementado; confirme o estado canônico em `docs/TODO.md` e no código (`toca-financial`) antes de executar.
>
> **Referência:** [compendio_financeiro_imobiliarias.md](../../product/compendio_financeiro_imobiliarias.md) (v1.2, 16/08/2026).
>
> **Data da análise:** 16 de agosto de 2026.

## 1. Sumário executivo

O compêndio (53 seções) é uma **referência de arquitetura financeira/operacional** de imobiliária, não uma lista de tarefas. O serviço [`toca-financial`](../../../toca-financial) já implementa uma fração substancial do modelo — partidas dobradas imutáveis (`journal`), cobrança por itens com pagamento parcial (`charge`), repasse ao proprietário (`transfer`), ordens de pagamento a terceiros (`payout_order`), comissões versionadas por `PlanHash` (`commission`/`commission_resolver`), parcerias/royalties (`partner_royalty`/`cross_company`), inadimplência (`collection`/`reminder_rule`), DIMOB e demonstrativos (`owner_statement`/`informe`).

Os gaps concentram-se em **quatro blocos**:

1. **Dimensão de titularidade econômica ausente.** O princípio central (seção 2.2, "todo valor tem um dono econômico") não possui uma entidade/coluna tipada de `economic_owner_id` + `Allocation` (seção 37). Hoje a destinação é implícita entre contas do `journal`, `charge.LineItem` e `transfer.Deduction`.
2. **Camada de pagamento/cobrança externa ausente** (confirmado pelo usuário). Não há emissão de cobrança (boleto/Pix), gateway, webhook, importação de extrato nem conciliação automática — decisão `FIN-E2E-35` (fluxo manual). Isso cobre as seções 9.5 (Pix Automático), 22 (conciliação), 39 (integrações) e 40.
3. **Motor de regras genérico ausente.** Existe resolução de comissão por `PlanHash`, mas não um motor versionado com vigência/prioridade/versão para `AdministrationFeeRule`, `RepasseRule`, `PenaltyRule`, `TaxRule` e `RoyaltyRule` (seções 2.5 e 48.1).
4. **Governança/compliance faltantes.** Sem alçada por valor (36.2), período fechado (44.1), módulo COAF/PLD (33), emissão NFS-e (31.3, pendência P1-05) e componente de tributo para *split payment* (31.4).

### Defeito documental detectado

- **Seção 53 ausente.** O sumário (linha 82), a nota de revisão v1.2 (linha 18) e a seção 37.4 (linha 3060) referenciam "Estudo de caso integrado de ponta a ponta (seção 53)", mas o corpo do documento vai da seção 52 direto para a "Conclusão". A seção 53 não existe.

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
| 3 | Receita × dinheiro de terceiros | 🟡 | `journal` contas `owner_payable`, `commission_payable`, `revenue` | Sem `economic_owner_id` explícito por alocação. |
| 4 | Participantes | 🟡 | `OwnerID`, `TenantPartyID`, `BrokerID`, `PropertyID`, plano `multi-parties.md` | Múltiplos coproprietários e espólio ainda são parciais. |
| 5 | Estrutura econômica | ➖ | — | Conceitual. |
| 6 | Intermediação compra/venda | ✅ | `commission`, `commission_resolver` (PlanHash), `sale_billing_plan`, `cross_company` | Exigibilidade fracionada/condições suspensivas coberta por plano versionado, mas não como eventos de distrato tipados. |
| 7 | Intermediação locação | 🟡 | `rental`, `rental_charge_config`, `transfer` | **7.3 locação por temporada é gap** (não há modelo de "reserva"). |
| 8 | Administração recorrente | 🟡 | `transfer` (taxa), `utility_account` (contas administradas), `rental_charge_config` | Modelos A–D (responsável econômico × pagador × origem do recurso) não têm representação tipada; a "reserva no subledger do proprietário" (10.1.1) é parcial via `security_deposit_balance`. |
| 9 | Cobrança mensal | 🟡 | `charge.LineItem`, pagamento parcial, `CalculateLateFees` | **9.5 Pix Automático é gap** (gateway não implementado). |
| 10 | Conta corrente do proprietário | 🟡 | `transfer`, `owner_statement` (PDF) | Subsaldo "disponível × reservado × bloqueado" (10.1.1) não é um subledger de bolsões. |
| 11 | Repasses | ✅ | `transfer` (PENDING→APPROVED→PROCESSED + history), `payout_order`, `owner_statement` | **11.4 repasse antecipado (adiantamento)** sem flag própria. |
| 12 | Cauções e garantias | 🟡 | `security_deposit_balance.go` | Ciclo completo (rendimento, devolução, compensação) parcial; modalidades não-monetárias (fiança/seguro-fiança) sem modelo. |
| 13 | Distribuição de corretagem | 🟡 | `commission`, `payout_order`, `commission_resolver` | **13.4 clawback** tem `commission.Reverse`, mas sem "política de recuperação" (desconto em próxima comissão/parcelamento). |
| 14 | Planos de comissão | 🟡 | `commission.Rule`, `PlanHash` | `PlanHash` é *fingerprint*, não um objeto versionado com vigência/prioridade (v1/v2). |
| 15 | Parcerias | ✅ | `cross_company_handler`, `partner_royalty`, `payout_order` (`RecipientPartnerTenant`) | — |
| 16 | Royalties | 🟡 | `partner_royalty`, `cross_company` (royalty base) | **16.4 extrato de royalty é gap**. |
| 17 | Serviços adicionais | 🟡 | `charge` tipos `OTHER`/`UTILITY`/`MAINTENANCE` | Classificação principal×agente (17) não tipada. |
| 18 | Waterfall | 🟡 | `commission_resolver` (shares ordenadas), `payout_orchestration`, `partner_royalty` | Motor é específico de comissão; falta motor genérico de passos ordenados com mínimo/teto (18.3). |
| 19 | Ledger financeiro | ✅ | `journal` (partidas dobradas, imutável, balanceado, reversão) | Subledgers (19.3) não unificados como entidade. |
| 20 | Contas a receber | 🟡 | `charge` (PENDING/OVERDUE/PARTIALLY_PAID/PAID/CANCELLED/REVERSED) | Faltam `renegotiated`/`written_off` (RENEGOCIADO/BAIXADO). |
| 21 | Contas a pagar | 🟡 | `payout_order`, `withdrawal`, `transaction` (despesa) | Fluxo "GERADO→VALIDADO→…→CONCILIADO" parcial; `withdrawal`/`payout_order` não têm estágio de conciliação. |
| 22 | Conciliação bancária | ⚪ | `reconciliation_service` (dry-run, FIN-COM-15) | **Manual apenas** (FIN-E2E-35): sem importação OFX/CSV, matching automático, webhook. |
| 23 | Estornos/devoluções/ajustes | 🟡 | `charge.Reverse`, `transaction.Reverse`/`TypeEstorno`, `journal.Reverse` | "Ajuste" e "devolução" como eventos distintos parcial. |
| 24 | Inadimplência | 🟡 | `collection`, `reminder_rule`, `delinquency_service`, `charge.CalculateLateFees` | **24.1 acordo/renegociação é gap** (não há vínculo dívida→acordo). |
| 25 | Manutenção/despesas | ✅ | `maintenance_*_handler`, `inspection_deductions`, `utility_account`, `transfer.DeductionDetails` | — |
| 26 | Reajustes/renovações/rescisões | 🟡 | `rental_charge_config` (readjustment), `contract_termination_*` | Índices (IGP-M/IPCA/…) configuráveis?; revisão judicial/revisional não tipada. |
| 27 | Competência × caixa | 🟡 | `journal` (política competência/caixa documentada) | Separação em relatórios parcial. |
| 28 | Principal versus agente | ⚪ | — | Dados brutos preservados, mas sem atributo explícito de classificação. |
| 29 | Plano de contas gerencial | 🟡 | `journal.Account` (plano mínimo) | Sem hierarquia `account_code` nem "classe 6" de terceiros tipada. |
| 30 | DRE/fluxo/posição | 🟡 | `financial_report_service`, `reports`, `payout_order` totals | "Posição de terceiros" (30.3) parcial. |
| 31 | Fiscal/tributário/Reforma | 🟡 | `fiscal`, `dimob` | **NFS-e (31.3) gap** (P1-05); **split payment/tributo parametrizado (31.2/31.4) gap**. |
| 32 | DIMOB | ✅ | `dimob.go` + `dimob_test.go` | — |
| 33 | PLD/COAF | ⚪ | — | Sem módulo dedicado de alertas/comunicação. |
| 34 | LGPD | 🟡 | `pkg/gdpr/anonymize`, `pkg/pii`, `pkg/auth` | Retenção/segurança de dados financeiros parcial. |
| 35 | Governança/segregação | ✅ | `pkg/auth` roles + `permission_catalog`, approval gate (P1-06), `audit` | — |
| 36 | Perfis/alçadas | 🟡 | `pkg/auth` roles, `toca-deal` approval policy | **36.2 alçada por valor** (faixas R$) não implementada no financeiro. |
| 37 | Modelo de dados | 🟡 | entidades equivalentes (ver seção 4) | Sem `Allocation`/`economic_owner_id`/`settlement_mode` tipados; `Payable`/`Payout`/`Settlement`/`Adjustment` não são entidades próprias. |
| 38 | Máquinas de estado | 🟡 | estados em `charge`/`commission`/`transfer`/`payout_order` | Estados divergem do compêndio (ex.: comissão sem `estimated/accrued/eligible/scheduled`; recebível sem `renegotiated/written_off`). |
| 39 | Integrações financeiras | ⚪ | exportação contábil parcial (`financial_report`) | Banco, PSP, NFS-e: não implementados. |
| 40 | Automação operacional | 🟡 | `charge_issuance_handler`, `reminder_rule`, geração idempotente | Bloqueios automáticos (40.2) parciais. |
| 41 | Relatórios | 🟡 | `owner_statement`, `informe`, `financial_report`, `reports` | — |
| 42 | Indicadores | 🟡 | `financial_report_service`, `payout_order` totals, `pkg/metrics/business` | Sem fórmula formal para todos os KPIs citados. |
| 43 | Rotina diária/semanal/mensal | ⚪ | — | Depende de conciliação/importação automática (gap 22). |
| 44 | Fechamento mensal | ⚪ | — | **Período fechado/congelamento (44.1) não implementado.** |
| 45 | Cenários completos | 🟡 | testes de consistência (FIN-COM-*) | Cenários caução/acordo não cobertos. |
| 46 | Exceções | 🟡 | — | Parcial. |
| 47 | Antipadrões | ➖ | — | Referência; majoritariamente respeitada no código (imutabilidade, versionamento, sem royalty hardcoded). |
| 48 | Arquitetura recomendada | 🟡 | decomposição por domínio existente | Motor de regras genérico (48.1) ausente. |
| 49–52 | Roadmap/checklist/glossário/referências | ➖ | — | Referência. |
| 53 | Estudo de caso integrado | ⚪ | **seção ausente no documento** | Defeito documental — precisa ser redigida ou ter referências removidas. |

## 4. Mapeamento do modelo de dados (seção 37) × entidades atuais

| Entidade do compêndio | Implementação atual | Ação |
|---|---|---|
| `Receivable` | `charge.Charge` | Alinhar estados (`renegotiated`/`written_off`). |
| `ChargeItem` | `charge.LineItem` | Adicionar `economic_owner_id` e `settlement_mode`. |
| `Allocation` | implícito em `journal.Leg` + `transfer.Deduction` | Criar entidade/coluna tipada com `allocation_type` + `beneficiary_party_id` + `rule_version_id`. |
| `Payment` | `charge.PaymentEntry` | OK. |
| `Payable` / `Payout` | `payout_order.PayoutOrder` + `withdrawal` | Unificar/renomear conceitualmente. |
| `Commission` / `CommissionPlan` | `commission.Commission` + `commission.Rule` + `PlanHash` | Adicionar versionamento com vigência (v1/v2). |
| `Partnership` / `RoyaltyRule` | `partner_royalty` + `cross_company` | OK, sem extrato. |
| `LedgerEntry` | `journal.Entry` | OK (imutável/balanceado). |
| `BankAccount` / `BankTransaction` | ausente | Criar quando gateway/conciliação entrarem. |
| `Reconciliation` | `reconciliation_service` (sem agregado) | Promover a agregado ao implementar conciliação automática. |
| `FiscalDocument` | `fiscal` | Adicionar NFS-e. |
| `OwnerStatement` | `owner_statement` (PDF) | OK. |
| `Settlement` / `Adjustment` | reversão via `Reverse` | Sem entidades próprias. |

## 5. Plano de fechamento de gaps (priorizado)

### Fase 0 — Correção documental (baixo esforço, alto valor)

- **F0.1** Redigir a seção 53 ("Estudo de caso integrado de ponta a ponta") usando o caso-guia já definido em 37.4 (Rua das Palmeiras 245; Marisa/Pedro/Rafael; aluguel R$ 5.000; administração 8%; condomínio R$ 700; IPTU R$ 300), do fechamento do negócio ao DRE/DIMOB. Alternativa: remover as referências a ela na nota de revisão, sumário e 37.4.
- **F0.2** Corrigir referências cruzadas de seção caso a numeração mude.

### Fase 1 — Dimensão de titularidade econômica (seções 2.2, 8, 9, 10, 37)

Alinhar o modelo existente ao princípio "todo valor tem dono econômico" sem reescrever o `journal`:

- **F1.1** Adicionar `economic_owner_id` e `settlement_mode` (`liquidacao_direta`/`reembolso`/`compensacao`/`arrecadacao`) a `charge.LineItem`.
- **F1.2** Materializar `Allocation` como coluna/tabela tipada (origem `payment_id` → `charge_item_id`), com `allocation_type` e `beneficiary_party_id`, alimentada a partir do waterfall de comissão/repasse.
- **F1.3** Adicionar `competence_date`/`reconciliation_date` aos lançamentos que ainda não os têm.
- **F1.4** Subsaldos da conta do proprietário (disponível × reservado × bloqueado) como subledger de bolsões, no lugar da reserva implícita.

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

## 7. Fora de escopo desta análise

- Implementação de código (este documento é análise + plano).
- Redigir a seção 53 ausente (listada como F0.1, aguardando decisão de redigir vs. remover referências).
- Definição de PSP/gateway (Fase 4 exige decisão de produto/infraestrutura).
