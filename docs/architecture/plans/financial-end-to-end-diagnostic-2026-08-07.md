# Diagnóstico financeiro ponta a ponta — 2026-08-07

Commit auditado: `ed08dde3` (`develop`)

> **Status:** diagnóstico concluído; correções de produto pendentes no TODO vinculado.

## Conclusão executiva

O fluxo financeiro ainda não fecha ponta a ponta com garantias de consistência.
Existem componentes úteis de idempotência, outbox, RLS e valores em centavos,
mas eles não formam uma única transação econômica entre assinatura, cobrança,
recebimento, comissão, royalty, repasse, payout, ledger e relatório.

Quatro riscos exigem correção imediata:

1. A primeira `RentalChargeConfig` falha no repositório real porque
   "não encontrado" vira erro, enquanto o serviço espera `(nil, nil)`.
2. A assinatura provisiona o primeiro repasse pelo aluguel cheio, embora a
   cobrança e a prévia usem pró-rata; pagamentos parciais também substituem,
   em vez de acumular, o valor recebido.
3. Uma falha parcial no split cross-company pode persistir a parcela da empresa
   captadora e ainda distribuir 100% da comissão aos corretores.
4. `GET /transactions/:id` consulta somente por `id`, sem impor o tenant no
   handler ou no repositório.

Além disso, os relatórios e o reconciliador atuais não são evidência segura de
correção: há mistura de status `PAID`/`Pago`, pagamentos parciais são agregados
incorretamente e o resumo da reconciliação permanece zero mesmo com achados.

## Método e diagnóstico do Graphify

A investigação começou pelo Graphify e depois confirmou cada ligação relevante
em código, migrations e testes. O binário `graphify` não está no `PATH`; foi
usado o módulo da venv do repositório.

| Sinal | Resultado | Consequência para esta auditoria |
|---|---|---|
| Snapshot inicial | 16.653 nós, 38.358 arestas, 904 comunidades; commit `9cb6427e`, 2 commits atrás | toda conclusão foi reconfirmada no source atual |
| Update final | 16.923 nós, 39.023 arestas, 913 comunidades; commit `ed08dde3` | o grafo ficou alinhado ao HEAD após a auditoria |
| Integridade estrutural | 0 nós não verificados; 0 arestas dangling, duplicadas, sem endpoint ou self-loop | o problema não é corrupção do arquivo do grafo |
| Cobertura | o snapshot inicial omitia `ResolveCommissionPlan` e o `ReconciliationService` financeiro; ambos entraram após o update | ausência era falha de frescor/incremental, não ausência no código |
| Ambiguidade | no grafo final, 10.894 labels únicas e 1.751 labels repetidas | consultas amplas misturam schema, frontend, testes e serviços |
| Caminhos | alguns caminhos entre deal e financial passam por símbolos genéricos ou testes | relações inferidas não foram tratadas como evidência suficiente |
| Navegação | não existe `graphify-out/wiki/index.md` | foi usado `GRAPH_REPORT.md` apenas para visão ampla |

O caminho útil confirmado pelo grafo foi
`ContractSignedEventPayload → ContractFinancialsInput → ChainedContractHandler`.
Depois do update, `ResolveCommissionPlan` e o reconciliador financeiro passaram
a existir no grafo. Mesmo assim, a query ampla retornou 605 nós e o menor caminho
`FinancialPreviewService → ResolveCommissionPlan` ainda atravessou `Record()` e
arestas inferidas; outro caminho até `ReconciliationService` passou por um teste.
Portanto, o diagnóstico Graphify final é: **snapshot atualizado e estrutura útil
para navegação, mas precisão semântica insuficiente para certificar sozinho o
fluxo financeiro**.

Fontes: [`GRAPH_REPORT.md`](../../../graphify-out/GRAPH_REPORT.md) e
`graphify-out/graph.json` (gerado localmente via Graphify).

## Fluxo efetivo

```mermaid
flowchart LR
    A["Contrato totalmente assinado"] --> B["Outbox do toca-deal"]
    B --> C["deal.contract.signed / RabbitMQ"]
    C --> D["ChargeIssuance"]
    D --> E["OwnerTransfer"]
    E --> F["CrossCompany"]
    F --> G["BrokerCommission"]
    G --> H["PayoutProvisioning"]
    D --> I["RentalChargeConfig ou SaleBillingPlan"]
    G --> J["Commission + Transaction"]
    H --> K["PayoutOrder"]
    L["Baixa manual da Charge"] --> M["Transfer + invoice.paid"]
    M --> N["Relatórios e reconciliação interna"]
```

### 1. Assinatura e evento

- Ao completar todas as assinaturas, `toca-deal` atualiza contrato, espelha os
  signatários e enfileira `deal.contract.signed` no mesmo transaction/outbox
  quando DB e Rabbit estão ligados. Retentativa do mesmo signatário não cria
  um novo fato econômico.
- O payload carrega valor, comissão, partes, proprietário, imóvel e
  participações de corretores.
- `toca-financial` consome o evento e executa, nesta ordem:
  `ChargeIssuance → OwnerTransfer → CrossCompany → BrokerCommission → Payout`.
- Em produção, a transação externa desta chain está deliberadamente desativada
  porque os repositórios ignoram `database.WithTx`. Erros `BestEffort` são
  auditados e absorvidos; a entrega pode ser confirmada após writes parciais.

Fontes: [`contract_service.go`](../../../toca-deal/internal/services/contract_service.go#L219),
[`deal_events.go`](../../../pkg/events/contracts/deal_events.go#L21),
[`chained_contract_handler.go`](../../../toca-financial/internal/services/chained_contract_handler.go#L18),
[`main.go`](../../../toca-financial/cmd/toca-financial/main.go#L191).

### 2. Locação, cobrança e pró-rata

Há duas autoridades concorrentes:

- O frontend cria a configuração e chama `CreateAndGenerateCharges` assim que
  o contrato é gerado, antes da assinatura.
- O evento assinado usa o modelo manual e tenta criar apenas configuração e
  agregado de locação, sem gerar cobranças.

No repositório Postgres, `GetByContractID` devolve erro para `sql.ErrNoRows`.
`CreateConfigOnly` e `CreateAndGenerateCharges` abortam nesse erro; por isso a
primeira configuração de um contrato não alcança o `INSERT`.

A fórmula atual é:

```text
dias = último dia real do mês - dia inicial + 1
pró-rata = floor(valor mensal em centavos × dias / 30)
```

O denominador é sempre 30, mas o numerador usa 28, 29, 30 ou 31 dias. Assim,
início no dia 1 cobra 28/30 em fevereiro e 31/30 em março. O último mês é sempre
integral, mesmo quando o contrato termina no meio do mês. Itens agrupados como
condomínio, IPTU e seguro são proporcionalizados pela mesma razão, sem policy
por tipo de encargo.

Fontes: [`ContractTab.tsx`](../../../toka/src/features/esteira/components/esteira/ContractTab.tsx#L447),
[`charge_issuance_handler.go`](../../../toca-financial/internal/services/charge_issuance_handler.go#L11),
[`rental_charge_config_postgres.go`](../../../toca-financial/internal/repositories/rental_charge_config_postgres.go#L39),
[`rental_charge_config_service.go`](../../../toca-financial/internal/services/rental_charge_config_service.go#L81),
[`rental_charge_config.go`](../../../toca-financial/internal/domain/rental_charge_config/rental_charge_config.go#L160).

### 3. Recebimento, repasse e inadimplência

- A assinatura cria `OwnerTransfer(PENDING)` para o primeiro mês usando o
  aluguel cheio, antes do recebimento.
- A prévia, porém, calcula esse repasse com o pró-rata.
- Na baixa, `EnsureMonthlyForChargePaid` encontra a mesma chave
  `(tenant, contract, reference_month)` e retorna o repasse existente sem
  recalcular. Exemplo: aluguel de R$ 1.000 iniciado em 10/abril, taxa de 10%:
  a cobrança/prévia indica R$ 700 bruto e R$ 630 líquido, mas o repasse já
  provisionado é R$ 1.000 bruto e R$ 900 líquido.
- `Charge.Pay` substitui `PaidAmount`; duas baixas parciais não acumulam caixa.
- `/charges/:id/reconcile-manual` executa hooks, transfer e evento; a rota
  `/charges/:id/pay` só altera a charge. Alterar a charge genericamente também
  pode atribuir `PAID` sem efeitos downstream.
- A inadimplência processa apenas `PENDING`, muda para `OVERDUE` e calcula os
  encargos uma vez; execuções futuras deixam de atualizar os juros diários.
- O primeiro collection case automático também falha pelo mesmo contrato
  incorreto de `ErrNoRows`, e o método que resolve collection após pagamento
  não possui chamador.
- A rescisão cancela todas as charges não pagas, inclusive `OVERDUE` e
  `PARTIALLY_PAID`, sem comparar a data efetiva da rescisão.

Fontes: [`owner_transfer_handler.go`](../../../toca-financial/internal/services/owner_transfer_handler.go#L30),
[`financial_preview_service.go`](../../../toca-financial/internal/services/financial_preview_service.go#L292),
[`transfer_service.go`](../../../toca-financial/internal/services/transfer_service.go#L64),
[`charge.go`](../../../toca-financial/internal/domain/charge/charge.go#L220),
[`charge_handler.go`](../../../toca-financial/internal/handlers/charge_handler.go#L459),
[`delinquency_service.go`](../../../toca-financial/internal/services/delinquency_service.go#L296),
[`contract_lifecycle_handler.go`](../../../toca-financial/internal/services/contract_lifecycle_handler.go#L172).

### 4. Venda e parcelamento

- O plano suporta entrada, parcelas, saldo, dação e troca, mas no
  `contract.signed` atual o draft vira somente `SaleBillingPlan`; nenhuma
  charge é criada.
- `CreateAndGenerateCharges` persiste o plano e depois insere cobranças uma a
  uma, sem atomicidade ou retomada de cronograma incompleto.
- O repositório só aplica idempotência se `SourceEventID` estiver preenchido,
  mas o serviço não o define. Não há unique de negócio por tenant/contrato.
  Concorrência pode criar dois planos UUID e, consequentemente, dois conjuntos
  de `source_event_id` de charge válidos.
- A recorrência padrão soma 30 dias, não meses de calendário; vencimentos
  derivam ao atravessar meses curtos. A tolerância de soma admite até um centavo
  por parcela, sem absorver deterministicamente o residual na última perna.

Fontes: [`charge_issuance_handler.go`](../../../toca-financial/internal/services/charge_issuance_handler.go#L129),
[`sale_billing_plan_service.go`](../../../toca-financial/internal/services/sale_billing_plan_service.go#L45),
[`sale_billing_plan_service.go`](../../../toca-financial/internal/services/sale_billing_plan_service.go#L244),
[`sale_billing_plan_postgres.go`](../../../toca-financial/internal/repositories/sale_billing_plan_postgres.go#L23).

### 5. Comissão, cross-company, royalty e payout

- `ResolvedCommissionPlan` é uma função pura reutilizada por preview e write
  side. Ela calcula `deal value × commission pct`, aplica percentual explícito
  ou regra por papel e exige distribuição de 100% ±0,02 quando há participantes.
- Cada share de corretor gera uma `Transaction` e uma `Commission(PENDING)`.
  A retenção da imobiliária existe apenas no plano. Valores ainda são
  `float64`; cada consumidor arredonda na sua borda.
- Zero explícito e percentual omitido são indistinguíveis. Regras só completam
  um participante existente com percentual zero; elas não criam o beneficiário.
- Sem participantes, a assinatura continua e a comissão é apenas adiada em
  audit, sem obrigação materializada.
- Cross-company grava primeiro a parcela da empresa proprietária, depois o
  royalty e só então reduz o percentual para os corretores. Se o royalty falha,
  o erro best-effort é absorvido antes da redução; a parcela já gravada pode
  coexistir com 100% distribuído aos corretores.
- `PartnerRoyalty` possui estados, mas não há propagação do pagamento/cancelamento
  da `PayoutOrder`; royalties podem permanecer `PENDING` permanentemente.
- A prévia não incorpora o ajuste cross-company, portanto seu `PlanHash` pode
  divergir da materialização justamente nesses negócios.

Fontes: [`commission_resolver.go`](../../../toca-financial/internal/services/commission_resolver.go#L16),
[`broker_commission_handler.go`](../../../toca-financial/internal/services/broker_commission_handler.go#L93),
[`cross_company_handler.go`](../../../toca-financial/internal/services/cross_company_handler.go#L61),
[`partner_royalty_service.go`](../../../toca-financial/internal/services/partner_royalty_service.go#L10),
[`payout_order_service.go`](../../../toca-financial/internal/services/payout_order_service.go#L91).

### 6. Ledger, faturas, status e reconciliação

`financial.transactions` é um registro mutável de lançamentos simples, não um
journal de dupla entrada: não há contas, pernas de débito/crédito ou invariante
de soma zero. Update, delete e reversão são read-modify-write; a reversão não é
atômica com o contra-lançamento.

Problemas confirmados:

- O backend aceita tanto `PENDING/PAID/...` quanto `Pendente/Pago/...`; o
  frontend envia português e partes do write side gravam inglês. Relatórios
  filtram lançamentos manuais e comissões apenas por `Pago`, omitindo `PAID`.
- `GET /transactions/:id` não exige `tenant_id` e o SQL consulta somente `id`.
- `invoice.paid` usa `invoice_id` como fallback para `charge_id`; uma fatura sem
  charge vinculada não encontra a cobrança e o downstream não é materializado.
- Não há integração ativa com PSP/banco, extrato, matching ou refund. A tela de
  "Conciliação Bancária" apenas muda manualmente a transaction para `Pago`.
- O reconciliador é um dry-run de integridade interna. Ele não incrementa
  `Errors`/`Warnings`; `TotalFindings` fica zero. A associação entre commission
  e transaction exige `broker_id` e `role`, mas o emissor não persiste esses
  campos. A query de cascade compara `PAID/CANCELLED` com `Paid/Cancelled`.
- Erros SQL em subconsultas de reconciliação são engolidos, permitindo relatório
  aparentemente verde e incompleto.
- No lançamento manual com vários repasses, o frontend reutiliza um único
  `source_event_id` para todas as linhas; o índice único colapsa as linhas.
- Saques não reservam saldo nem lançam débito contábil, e a liquidação pode
  sobrescrever a própria chave de idempotência pelo identificador externo.

Fontes: [`transaction.go`](../../../toca-financial/internal/domain/transaction/transaction.go#L22),
[`transaction_postgres.go`](../../../toca-financial/internal/repositories/transaction_postgres.go#L46),
[`financial_report_postgres.go`](../../../toca-financial/internal/repositories/financial_report_postgres.go#L120),
[`reconciliation_postgres.go`](../../../toca-financial/internal/repositories/reconciliation_postgres.go#L20),
[`event_handler.go`](../../../toca-financial/internal/services/event_handler.go#L352),
[`ConciliacaoSection.tsx`](../../../toka/src/shared/pages/Finance/ConciliacaoSection.tsx#L52),
[`withdrawal_service.go`](../../../toca-financial/internal/services/withdrawal_service.go#L27).

## Riscos priorizados

| Prioridade | Risco | Efeito possível |
|---|---|---|
| P0 | primeira config de aluguel não é criada | contrato assinado sem calendário financeiro |
| P0 | repasse cheio antes do caixa e baixa parcial não cumulativa | pagamento indevido ao proprietário e perda de recebimento |
| P0 | write parcial cross-company | comissão total superior à base econômica |
| P0 | transaction por ID sem tenant | exposição cross-tenant por ID conhecido |
| P0 | caminhos de baixa divergentes | mesma quitação produz efeitos contábeis diferentes |
| P0 | relatórios/reconciliação falsamente verdes | decisão operacional baseada em totais incorretos |
| P1 | ausência de atomicidade/saga reparável | estado parcial confirmado após falha |
| P1 | plano de venda sem unique/repair | parcelas duplicadas ou ausentes |
| P1 | status e dinheiro não canônicos | omissão, arredondamento e lifecycle divergentes |
| P1 | royalty, payout e Commission desacoplados | obrigações pagas em um agregado e pendentes em outro |

## Evidência de testes

- `go test ./...` em `toca-financial`: passou.
- Testes dirigidos de assinatura/participações em `toca-deal`: passaram.
- `go test ./...` em `toca-deal`: o único bloqueio observado foi o sandbox não
  permitir o listener IPv6 de um teste `httptest`; não foi falha funcional.

Os testes existentes cobrem bem state machines e happy paths com mocks, mas não
cobrem os repositórios Postgres de relatório/reconciliação, isolamento real por
tenant, falhas no meio de operações compostas, baixa parcial acumulada,
concorrência, primeiro `ErrNoRows`, paridade RENT charge/transfer ou calendário
de 28/29/31 dias.

## Próximos passos

O plano executável, com IDs, prioridades e critérios de aceite, está em
[`financial-end-to-end-todo.md`](financial-end-to-end-todo.md). Até os itens P0
serem concluídos, relatórios e reconciliação devem ser rotulados como não
confiáveis para fechamento financeiro.
