# TODO — consistência financeira ponta a ponta

Última atualização: 2026-08-22

> **Status:** trilha `FIN-COM-01` a `FIN-COM-15` e `FIN-E2E-16` a `FIN-E2E-40`
> implementadas e testadas nos níveis declarados abaixo. O gate full-stack de
> 2026-08-15 cobre a linha de base até `FIN-E2E-36` e foi executado contra
> Supabase local, RabbitMQ e todos os serviços: a jornada
> `contract-financial.spec.ts` (settings → preview → sign → commission → ledger →
> payout → baixa) passou 3/3, com materialização observada nas tabelas financeiras
> e consumo confirmado do evento `deal.contract.signed` pelo `toca-financial` via
> RabbitMQ (dedup por `(consumer, message_id)`).
>
> Em 2026-08-20, `FIN-E2E-37` fechou o recorte de titularidade econômica da
> locação: item → payment allocation → journal → owner balance → transfer →
> DRE. A validação desta rodada cobre a suíte Go, testes focados de interface e
> invariantes locais; não substitui uma nova jornada full-stack HTTP/RabbitMQ.
>
> Na mesma data, `FIN-E2E-38` materializou os itens reservados como
> `ManagedBill`: lifecycle versionado, pagamento/baixa contábil, conciliação
> manual, cancelamento com liberação de reserva e UI operacional. A migração
> foi aplicada no Supabase local e o teste PostgreSQL real provou isolamento por
> tenant, unicidade, CAS, imutabilidade e rollback; a jornada full-stack do novo
> recorte ainda está pendente.
>
> Em 2026-08-22, `FIN-E2E-39` fechou a baixa do repasse: o CAS de
> `OwnerTransfer.Process` e o journal `owner_payable → cash` compartilham a
> mesma transação, usam identidade determinística e convergem em retry ou
> concorrência. O outbox produtivo participa do mesmo commit e transfers sem
> cobertura allocation-aware falham fechado. O teste PostgreSQL real comprovou
> o caso-guia, rollback e limpeza exata das fixtures; a jornada full-stack dos
> recortes novos continua pendente.
>
> Ainda em 2026-08-22, `FIN-E2E-40` fechou o estorno pós-pagamento de
> `ManagedBill`: a tentativa anterior vira snapshot append-only, o journal
> exato é revertido e total+reservado do proprietário são recompostos na mesma
> transação. A conta volta a `APPROVED` para aceitar nova referência, com CAS,
> retry estrito, segregação pagador/estornador e ação de alta confiança na UI.
> O código, as migrations e as suítes locais estão verdes nos níveis sem banco;
> a aplicação local das migrations incrementais `20260822124000`,
> `20260822125000` e `20260822126000` e a repetição da prova PostgreSQL após o
> hardening do journal permanecem como gate explícito.
>
> FIN-E2E-16 a FIN-E2E-24 possuem testes de regressão e provas em PostgreSQL
> real. Isso remove o bloqueio P0 de pagamentos, caixa, tenant, lote manual,
> cobrança e relatórios. O relatório/reconciliador pode voltar a ser usado
> como gate dry-run.

Este checklist acompanha a correção dos fluxos de captação, intermediação,
administração de locação, parcerias, royalties, descontos e liquidações. As
caixas abaixo são guardrails permanentes de revisão, não indicadores de estado
do backlog.

Diagnóstico que fundamenta esta revisão:
[`financial-end-to-end-diagnostic-2026-08-07.md`](financial-end-to-end-diagnostic-2026-08-07.md).

## Invariantes de aceite

- [ ] Uma origem econômica gera uma única obrigação financeira.
- [ ] Todo split conserva 100% da base distribuível, salvo residual explícito da imobiliária.
- [ ] Prévia e materialização usam as mesmas taxas, datas e regras.
- [ ] Toda obrigação identifica origem, beneficiário, pagador e competência.
- [ ] Descontos nunca produzem cobrança ou repasse líquido negativo.
- [ ] Custos do proprietário reduzem o repasse; custos da imobiliária viram despesa própria.
- [ ] Liquidação de `Commission`, `PartnerRoyalty` e `PayoutOrder` ocorre no mesmo marco.
- [ ] Todo recebimento é append-only, acumulável e alocado a uma obrigação explícita.
- [ ] Repasse ao proprietário nunca excede o caixa recebido e alocado ao contrato/mês.
- [ ] Toda leitura e mutação por ID exige o `tenant_id` na consulta.
- [ ] Pró-rata, arredondamento, competência e timezone são políticas versionadas e únicas.
- [ ] Relatório ou reconciliação com consulta incompleta falha fechado, nunca "verde".
- [ ] Pagar/cancelar uma conta administrada consome/libera exatamente a reserva
      correspondente e retry da cobrança não restaura o valor movimentado.
- [ ] Estornar um pagamento de conta administrada inverte exatamente seu
      journal, recompõe total+reservado uma vez e preserva a tentativa anterior.

## Fluxo canônico desejado

1. `TenantFinancialSettings` define o percentual total padrão por tipo de negócio.
2. `CommissionRule` define como os 100% da comissão são distribuídos por papel.
3. Overrides do deal substituem explicitamente os defaults, sem valores mágicos.
4. Um único `ResolvedCommissionPlan` valida e congela base, percentual total,
   beneficiários reais, percentuais, valores em centavos, residual da imobiliária
   e versão das regras.
5. Preview e `contract.signed` consomem exatamente o mesmo plano resolvido.
6. Cada item do plano gera uma única obrigação `Commission`; a transaction é
   somente o espelho contábil referenciado, não uma segunda obrigação.
7. `PayoutOrder` usa o valor líquido e compartilha o ciclo de vida da obrigação.
8. A inbox reconcilia obrigação e ledger antes de calcular quantidade e totais.
9. Baixa, cancelamento, estorno e retry são idempotentes por origem econômica.

## Invariantes de implementação

- Percentual omitido é diferente de percentual explicitamente configurado como zero.
- A distribuição efetiva sempre soma 100%; residual da imobiliária é explícito.
- Nenhum payout pode apontar para `default:<role>` ou outro beneficiário sintético.
- Prévia e materialização devem produzir o mesmo hash do plano financeiro.
- Uma cobrança liquida apenas sua própria perna contábil.
- `Commission`, transaction vinculada e `PayoutOrder` não podem divergir de status.
- Reentrega do mesmo fato de negócio não cria novo plano, obrigação ou cobrança.
- Falha posterior não confirma parcialmente etapas anteriores sem reconciliação durável.
- Valores monetários persistidos são normalizados em centavos.

## Execução atual — rodada de consistência 2026-08-06

| ID | Prioridade | Entrega | Estado | Aceite principal |
|---|---|---|---|---|
| FIN-COM-01 | P1 | Criar resolução canônica do plano de comissão | Implementado e testado | `ResolveCommissionPlan`/`ResolveCommissionPercentage` puros e compartilhados por preview e `contract.signed`; default/override/regras convergem no mesmo plano |
| FIN-COM-02 | P1 | Tornar configuração de percentual e distribuição atômicas | Implementado e testado | `TenantFinancialConfigurationService.SaveCommissionConfig` + `CommissionRulesService.Update`: save único, soma 100%, imobiliária explícita, zero preservado |
| FIN-COM-03 | P1 | Unificar preview e materialização financeira | Implementado e testado | `financial_parity_test.go` compara PlanHash, valores e pernas entre preview e materialização (SALE/RENT) |
| FIN-COM-04 | P1 | Reconciliar `Commission` e transaction no inbox | Implementado e testado | `PlanHash` vincula `Commission` ↔ `Transaction` ao plano; inbox reconcilia uma obrigação uma única vez |
| FIN-COM-05 | P1 | Corrigir baixa por origem | Implementado e testado | gate de transfer paga apenas a própria perna após quitação total (`transfer_payment_gate_test.go`); comissão não é paga pela baixa da charge |
| FIN-COM-06 | P1 | Unificar lifecycle `Commission` ↔ `PayoutOrder` | Implementado e testado | `PayoutOrderService` cascateia approve/pay/cancel para a `Commission` vinculada; testes de consistência dedicados |
| FIN-COM-07 | P1 | Fechar idempotência da assinatura e do payout | Implementado e testado | `financial_idempotency_test.go`: double-delivery do `contract.signed` e payout conservam exatamente um conjunto financeiro |
| FIN-COM-08 | P1 | Tornar pipeline de assinatura transacional e recuperável | Implementado e testado | chain roda em transação real (`WithDB`/`RunInTx`); nenhum `BestEffort`; outbox/redelivery recompõe; sem warning-only |
| FIN-COM-09 | P1 | Remover beneficiários sintéticos | Implementado e testado | `BrokerCommissionHandler` não emite transação/Commission sintética sem participante real |
| FIN-COM-10 | P1 | Resolver semântica de `Party.SharePct` | Implementado e testado | `Party.SharePct` é participação societária (repasse), não comissão; comissão vem só de `broker_participations` |
| FIN-COM-11 | P1 | Fechar idempotência/atomicidade do plano de venda | Implementado e testado | `source_event_id` + unique por contrato; retry recompõe cobranças ausentes (`sale_billing_plan_*_test.go`) |
| FIN-COM-12 | P2 | Integrar criação manual às regras | Implementado e testado | criação manual valida/deriva valores com `Idempotency-Key` e escrita atômica (`collection_*`, `transaction_handler`) |
| FIN-COM-13 | P2 | Paginar inbox e KPIs no servidor | Implementado e testado | `PayoutOrderTotals` agregado server-side, independente da paginação (`payout_order_postgres.go`) |
| FIN-COM-14 | P1 | Reconciliar dados existentes | Implementado e testado | `ReconciliationService` dry-run detecta duplicidade, órfãos, excesso e subalocação; erros SQL falham fechado |
| FIN-COM-15 | P1 | Criar cenário full-stack de comissão | Implementado e testado | `TestParity_FullStack_CommissionLifecycle` percorre settings → preview → sign → commission → ledger → payout → baixa; integração PG real é env-gated |

## Registro histórico — auditoria 2026-08-07

Os itens abaixo complementaram os `FIN-COM-*` ao registrar falhas ponta a ponta
que não estavam explícitas no plano anterior. A tabela preserva o ledger da
execução e o nível de validação alcançado por cada entrega; o novo gate
full-stack de `FIN-E2E-37/38/39` continua separado.

| ID | Prioridade | Entrega | Estado | Aceite principal |
|---|---|---|---|---|
| FIN-E2E-16 | P0 | Corrigir criação inicial de `RentalChargeConfig` | Implementado e validado em PG | `ErrNoRows` vira `(nil,nil)`; unique tenant/contrato; oito criações concorrentes observam uma linha canônica |
| FIN-E2E-17 | P0 | Unificar aplicação de pagamentos | Implementado e validado em PG | `/pay`, reconciliação manual e invoice usam `ChargeService.MarkPaidIdempotent`; charge, invoice e outbox compartilham a transação |
| FIN-E2E-18 | P0 | Tornar recebimentos parciais cumulativos e append-only | Implementado e testado | cada payment é preservado; retry não duplica; soma alocada fecha saldo/status sem overwrite |
| FIN-E2E-19 | P0 | Derivar repasse somente do caixa recebido e alocado | Implementado e testado | transfer não nasce antes da quitação; allocations separam aluguel disponível, taxa e encargos reservados; legado mantém fallback explícito |
| FIN-E2E-20 | P0 | Fechar atomicidade do split cross-company | Implementado e testado | split conserva 100%; falha em qualquer perna aborta a transação privilegiada antes do commit |
| FIN-E2E-21 | P0 | Isolar `Transaction` por tenant | Implementado e validado em PG | get/update/reverse/delete filtram tenant; teste real prova invisibilidade e ausência de mutação cross-tenant |
| FIN-E2E-22 | P0 | Corrigir lote manual de receita e comissões | Implementado e validado em PG | uma chave identifica o comando completo; postings e commissions são atômicos, correlacionados, quantizados e idempotentes; residual explícito da imobiliária fecha 100% sem criar payable sintético |
| FIN-E2E-23 | P0 | Reparar lifecycle de cobrança/collection | Implementado e testado | primeiro caso nasce em `ErrNoRows`; baixa resolve dívida; rescisão preserva vencido/parcial e só cancela futuro PENDING |
| FIN-E2E-24 | P0 | Congelar e corrigir relatórios/reconciliador | Implementado e validado em PG | status legado/canônico, parciais, sinais, estornos e summary corretos; qualquer erro SQL falha fechado |
| FIN-E2E-25 | P1 | Canonizar status e migrar legado | Implementado e testado | um enum persistido em backend/frontend/SQL; `PAID` e legado reconciliados por migration |
| FIN-E2E-26 | P1 | Persistir plano financeiro imutável em centavos | Implementado e testado | preview e execução usam o mesmo snapshot, inclusive cross-company, royalty, retenção e residual |
| FIN-E2E-27 | P1 | Definir uma única autoridade de emissão RENT | Implementado e testado | `POST /rental-charge-configs` só cria config; `generate-charges` é a única materialização; geração idempotente por `source_event_id` com repair de pernas ausentes |
| FIN-E2E-28 | P1 | Versionar a policy de pró-rata e encargos | Implementado e testado | regra 30/360 ou actual/actual, primeiro/último mês, bundled, timezone e rounding cobertos em 28/29/30/31 dias |
| FIN-E2E-29 | P1 | Fechar plano e parcelamento de venda | Implementado e testado | unique tenant/contrato e source determinístico no repo; retry recompõe pernas ausentes; recorrência mensal em meses de calendário (clamp de mês curto) |
| FIN-E2E-30 | P1 | Unificar lifecycle de royalty, payout e deduções | Implementado e testado | aprovação/pagamento/cancelamento convergem; dedução não muda obrigação já congelada |
| FIN-E2E-31 | P1 | Tornar cascades recuperáveis | Implementado e testado | transaction real ou saga/outbox + repair job; nenhum `BestEffort` fica apenas em audit |
| FIN-E2E-32 | P1 | Corrigir contrato JSON RENT frontend/backend | Implementado e testado | DTO snake_case explícito e contract test Go/TypeScript sem `undefined`/`NaN` |
| FIN-E2E-33 | P1 | Definir ledger contábil e política de caixa/competência | Implementado e testado | domínio `journal` de dupla entrada balanceado e append-only; reversão estruturada; `BrokerCommissionHandler` emite comissão como despesa ↔ a pagar; política caixa/competência documentada |
| FIN-E2E-34 | P2 | Fechar segurança e contabilidade de saques | Implementado e testado | saldo disponível derivado da `equity` do journal; approve reserva (equity↔withdrawal_payable), settle baixa caixa (withdrawal_payable↔cash), cancelar aprovado libera reserva; `ExternalID` imutável com `SettlementRef` separado; advisory lock por tenant; testes de domínio e serviço passam |
| FIN-E2E-35 | P2 | Decidir escopo de PSP/conciliação bancária | Decidido | fluxo manual fixado como decisão de produto; sem webhook/extrato/matching/refund; texto/docs corrigidos para não prometerem emissão/conciliação bancária automática |
| FIN-E2E-36 | P2 | Criar gate de saúde do Graphify | Implementado e testado | `graphify update .` executado após o recorte financeiro; nós e relações correspondentes presentes, sem fixar contagens voláteis no documento |
| FIN-E2E-37 | P0 | Aplicar titularidade econômica ao recebimento de locação | Implementado e testado | IDs/regras estáveis; payments parciais conservam centavos; journal e DRE usam allocations; owner balance reserva liquidação direta; caso 5000+700+300/8% libera 4600 |
| FIN-E2E-38 | P1 | Materializar e liquidar contas administradas do proprietário | Implementado e validado local/PG | `ManagedBill` tenant-safe/CAS/RLS; `RESERVED→APPROVED→PAID→RECONCILED`; four-eyes; pagamento consome total+reservado, cancelamento libera reservado; journal e retry preservam o caso-guia; teste PostgreSQL cobre tenant, unicidade, CAS, imutabilidade e rollback |
| FIN-E2E-39 | P0 | Contabilizar a liquidação do repasse ao proprietário | Implementado e validado em PG | `OwnerTransfer.Process` faz CAS + `Dr owner_payable / Cr cash` + outbox na mesma tx; exige valor positivo e disponível com cobertura allocation-aware, trace por transfer, source determinístico, retry/concorrência sem duplicação e legado incompleto falha sem backfill |
| FIN-E2E-40 | P0 | Estornar pagamento de conta administrada sem apagar a tentativa | Implementado; prova PG final pendente | `PAID/RECONCILED→APPROVED`; snapshot append-only; journal espelhado + `restore_reserved` atômicos; nova tentativa usa outra referência; exatamente um espelho por `(tenant, reversal_of)` no commit; CAS, tenant, retry, UoW e segregação pagador/estornador falham fechado; falta aplicar `20260822124000`/`20260822125000`/`20260822126000` localmente e repetir os testes PostgreSQL |

### Marcos e gates

1. **Contenção P0:** FIN-E2E-16 a 24; rotular relatórios e reconciliação como não confiáveis até o aceite.
2. **Plano monetário único:** FIN-COM-01 a 05 + FIN-E2E-25, 26 e 28.
3. **Materialização recuperável:** FIN-COM-06 a 11 + FIN-E2E-27, 29, 30 e 31.
4. **Fundação contábil e operação:** FIN-COM-12 a 14 + FIN-E2E-32 a 35.
5. **Gate histórico até FIN-E2E-36:** FIN-COM-15 + FIN-E2E-36, com cenário
   full-stack em Postgres/Rabbit reais, executado em 15/08/2026.
6. **Contas administradas e repasse:** FIN-E2E-37 e 38, implementados em
   20/08/2026, e FIN-E2E-39/40, implementados em 22/08/2026, da alocação
   econômica ao consumo/reversão da reserva e à baixa contábil do valor
   disponível.
7. **Gate pendente dos novos recortes:** executar FIN-E2E-37/38/39/40 juntos em uma
   jornada HTTP/RabbitMQ com fixtures isoladas e remoção exata dos IDs criados.

## Histórico concluído antes da reabertura

| ID | Prioridade | Entrega | Estado |
|---|---|---|---|
| FIN-01 | P0 | Remover comissão legada duplicada de `deal.converted` | Concluído |
| FIN-02 | P0 | Criar payout por corretor a partir das commissions da assinatura | Concluído |
| FIN-03 | P0 | Conservar o split entre imobiliária captadora e de fechamento | Concluído |
| FIN-04 | P0 | Direcionar royalty ao franqueador real | Concluído |
| FIN-05 | P1 | Propagar participantes da captação para o deal | Concluído |
| FIN-06 | P1 | Suportar captador, co-captador, visitador, atendente e imobiliária | Concluído |
| FIN-07 | P1 | Usar `admin_fee_pct` e `default_due_day` igualmente na prévia e execução | Concluído |
| FIN-08 | P1 | Expor taxa de administração nas configurações financeiras | Concluído |
| FIN-09 | P1 | Encaminhar despesas de proprietário para deduções do repasse | Concluído |
| FIN-10 | P1 | Modelar responsabilidade da imobiliária em contas de consumo | Concluído |
| FIN-11 | P1 | Impedir cobranças e repasses líquidos negativos | Concluído |
| FIN-12 | P1 | Cobrir colisões entre eventos e reconciliação com testes | Concluído |
| FIN-13 | P0 | Evitar autodeadlock do advisory lock com pool de uma conexão | Concluído |
| FIN-14 | P0 | Padronizar timeout como 504, propagar request ID e usar readiness real | Concluído |
| FIN-15 | P0 | Criar schema fiscal ausente e corrigir persistência de NFS-e/DIMOB | Concluído |
| FIN-16 | P1 | Listar vencidos por data incluindo pendentes e parcialmente pagos | Concluído |
| FIN-17 | P1 | Alinhar idempotência aos índices únicos parciais do PostgreSQL | Concluído |
| FIN-18 | P1 | Reduzir retries do front em 503/504 e garantir rebuild Docker local | Concluído |

## Evidências esperadas

- Testes unitários de conservação monetária e limites, inclusive arredondamento.
- Testes de idempotência para assinatura, payout, criação manual e pagamento.
- Teste de prévia versus materialização para venda e locação.
- Teste integrado com regra omitida, override, percentual zero e residual.
- Teste de uma obrigação econômica no inbox, sem dupla contagem do ledger.
- Testes de responsabilidade `TENANT`, `OWNER`, `BROKER` e `AGENCY`.
- Relatório de reconciliação dry-run antes de qualquer correção de dados.

## Evidência desta rodada

- 2026-08-22: hardening de FIN-E2E-22 — distribuição manual com residual da
  imobiliária. O formulário remove linhas `retained`/`imobiliaria` da seleção de
  beneficiários, calcula o pool dos corretores em centavos e envia o restante
  como `commission_retention` no mesmo comando e na mesma tentativa idempotente.
  O backend exige, para lotes com receita, que corretores + retenção fechem
  100%, valida o maior-resto por participante e o contrato comum, inclui a
  retenção no fingerprint v2 e rejeita agência como `Commission` ou espelho
  `comissao`. O caso 30% + 50% + 20% e os limites de precisão/zero centavo estão
  cobertos. `go test -count=1 ./...`, `go vet ./...`, 33 testes Vitest focados e
  o build Vite de produção passaram; a integração PostgreSQL permanece
  condicionada a `TOCA_TEST_DATABASE_URI` nesta validação final, e não houve
  jornada E2E pela interface.
- 2026-08-22: FIN-E2E-40 — estorno pós-pagamento de conta administrada.
  `PAID` ou `RECONCILED` volta a `APPROVED` sem apagar a tentativa: o agregado
  arquiva referências, atores, datas e conciliação, o journal original vira
  `REVERSED`, uma entrada espelhada `POSTED` é criada e o movimento
  `restore_reserved` recompõe total+reservado na mesma transação. Retry exato
  não duplica efeitos; referência divergente, ator igual ao pagador, tenant
  incorreto, journal incoerente e sequência econômica inválida falham fechado.
  A primeira prova PostgreSQL real do ciclo passou antes do hardening final do
  journal, incluindo rollback forçado, nova tentativa e limpeza residual zero
  dos UUIDs exatos. Depois da aplicação local de `20260822123000`, uma execução
  ampla expôs divergência de timestamp no repositório e a particularidade de o
  papel `postgres` local possuir `BYPASSRLS` sem ser superusuário. O timestamp
  foi corrigido e `20260822124000` limita a limpeza de fixtures a
  superusuário/`BYPASSRLS` com GUC local à transação, mas a autorização para
  aplicar essa migration foi recusada nesta rodada. A revisão independente
  também identificou que IDs de comando diferentes poderiam criar dois
  espelhos para o mesmo original; `20260822125000` fecha o caso com índice
  único por `(tenant_id, reversal_of)`. Foi adicionado um teste PostgreSQL
  concorrente que exige exatamente um sucesso e uma rejeição; sua execução faz
  parte do gate pendente. A revisão seguinte fechou os demais limites em
  `20260822126000`: constraint diferida de exatamente um espelho no commit,
  validação de pernas/`int64`, timestamp row/JSON único, witness que não aceita
  cadeia de reversão como pagamento original e bloqueio de `TRUNCATE`. A
  limpeza de fixture agora exige papel privilegiado, txid corrente e whitelist
  de UUIDs exatos. O serviço também falha fechado sem UoW e retry compara
  autoria e timestamp. A aplicação das três migrations incrementais e a
  repetição PostgreSQL pós-hardening ainda não são declaradas verdes.
  `go test ./...`, `go vet ./...`, o checker RLS (78 migrations), 8 testes
  Vitest do painel e o build Vite de produção passaram. Isso ainda não é uma
  jornada HTTP/RabbitMQ dos recortes novos nem refund/conciliação bancária
  automática.
- 2026-08-22: FIN-E2E-39 — baixa contábil do repasse ao proprietário.
  `OwnerTransfer.Process` valida que o líquido allocation-aware é exatamente o
  disponível em centavos, persiste `PROCESSED` e cria o lançamento canônico
  `débito owner_payable ↔ crédito cash` na mesma transação. As duas pernas
  carregam `transfer_id` e beneficiário; `operation_id` é o transfer e o
  `source_event_id` é determinístico por tenant/transfer. Retry exato não
  repete histórico/auditoria/evento; transfer sem `OwnerBalance` allocation-aware
  ou legado processado sem journal falha sem backfill. O evento produtivo usa o
  outbox na mesma transação: uma falha forçada também reverte status e journal,
  e o retry posterior conclui uma única vez. Testes focados de domínio,
  services e handlers passaram. No
  PostgreSQL do Supabase local,
  `TestOwnerTransferSettlementPostgresAtomicIdempotentAndBalanced` comprovou:
  R$ 5.600 de obrigação menos R$ 1.000 de contas e R$ 4.600 de repasse = zero;
  caixa líquido R$ 400; conflito no journal ou no outbox reverte o status;
  duas chamadas concorrentes geram uma transição/entrada/evento; a limpeza
  residual terminou em zero. A suíte completa `go test ./...` e `go vet ./...` do
  `toca-financial` também passaram. Isso ainda não é uma jornada HTTP/RabbitMQ
  nem conciliação bancária.
- 2026-08-20: FIN-E2E-38 — contas administradas do proprietário. Itens de
  `liquidacao_direta`/`compensacao` pagos e alocados materializam um
  `ManagedBill` normalizado e idempotente. O lifecycle usa CAS, histórico
  append-only e segregação aprovador/pagador; pagar debita `owner_payable`,
  credita `cash` e consome total+reservado, cancelar antes da saída libera só
  o reservado e conciliar marca o lançamento exato. Movimentos imutáveis no
  `OwnerTransfer` impedem que retry da cobrança restaure reservas consumidas.
  O painel separa obrigação efetiva de `UtilityAccount` e omite bolsões quando
  `coverage_complete=false`. Testes unitários/focados e checker RLS passaram;
  a migração foi aplicada no Supabase local e
  `TestManagedBillPostgresTenantScopeCASAndTransactionReuse` passou contra o
  PostgreSQL real, cobrindo tenant, unicidade, CAS, campos econômicos/marcos de
  lifecycle imutáveis, evidência append-only e rollback. A suíte completa Go,
  `go vet`, o checker RLS e 13 testes Vitest dos quatro componentes financeiros
  também passaram. Isso é integração local verificável, não uma jornada
  full-stack HTTP/RabbitMQ dos recortes 37/38/39. O checker de fronteiras do
  frontend passou; o typecheck global permanece vermelho por erros preexistentes
  fora dos arquivos do recorte, sem erro reportado nos módulos de
  `ManagedBill`.
- 2026-08-15: gate final full-stack com RabbitMQ real. Infra local (Supabase em
  `127.0.0.1:54322`, RabbitMQ/Redis/MinIO/Gotenberg/Jaeger e os 11 serviços
  `toca-*` via Compose, gateway em `127.0.0.1:18080`) saudável. A spec mutável
  `toka/e2e/contract-financial.spec.ts` rodou contra o gateway real com
  `E2E_MUTABLE_FINANCIAL=1 E2E_ISOLATED_DATABASE=1` e passou 3/3: (1) materializa
  um único `RentalChargeConfig` sem transfer antes do caixa; (2) recebimentos
  parciais append-only e exatamente uma transfer limitada ao caixa quitado
  (idempotência comprovada por `Idempotency-Key`); (3) ledger/transactions,
  DRE e reconciliação consistentes por tenant. O consumidor
  `toca-financial.deal.contract.signed` confirmou o processamento via RabbitMQ
  (`events.processed_events` com `consumer` + `message_id`), e o fanout do
  exchange entregou o mesmo `message_id` a `toca-ops`, `toca-crm` e `comm`. As
  tabelas financeiras materializaram o ciclo: `rental_charge_configs`, `charges`,
  `transactions`, `commissions`, `journal_entries` e `payout_orders`. Um bug de
  contrato foi corrigido durante o gate: `ReconciliationReport.Findings` era um
  slice `nil` serializado como `null` quando a reconciliação estava limpa,
  quebrando o contrato `findings: []` esperado pelo cliente; a inicialização com
  `make([]report.ReconciliationFinding, 0)` restaura o shape de array vazio.
- 2026-08-15: FIN-COM-01 a FIN-COM-15 — auditoria de fechamento. Os itens da
  rodada original de consistência já estavam implementados no código com
  anotações explícitas `FIN-COM-XX` e testes dedicados, mas o estado no plano
  ainda os marcava como "Em andamento"/"A fazer". Auditoria confirmou cada item
  contra o source e atualizou o estado para "Implementado e testado":
  resolução canônica (`commission_resolver.go`), configuração atômica
  (`tenant_financial_configuration_service.go` + `commission_rules_service.go`),
  paridade preview/materialização (`financial_parity_test.go`), reconciliação
  por `PlanHash` no inbox, gate de baixa por origem (`transfer_payment_gate_test.go`),
  lifecycle `Commission`↔`PayoutOrder` (`payout_order_service.go`), idempotência
  de assinatura/payout (`financial_idempotency_test.go`), pipeline transacional
  (`main.go` FIN-COM-08), sem beneficiários sintéticos e sem comissão extra por
  `Party.SharePct` (`broker_commission_handler.go`), idempotência do plano de
  venda (`sale_billing_plan.go`), criação manual idempotente (`collection_*`,
  `transaction_handler.go`), totais server-side (`payout_order_postgres.go`),
  reconciliação dry-run (`reconciliation_service.go`) e cenário full-stack
  (`financial_parity_test.go`). `go test -count=1 ./internal/services/
  ./internal/repositories/ ./internal/handlers/` passou.
- 2026-08-15: FIN-E2E-36 — gate de saúde do Graphify. `graphify update .`
  rodou no HEAD e reconstruiu o grafo (18.128 nós / 42.346 arestas / 996
  comunidades). Os nós financeiros do saque estão presentes
  (`WithdrawalService`, `JournalService`, `.AccountBalance()`,
  `.reserveEntry()`, `.settleEntry()`, `.releaseEntry()`, `.availableEquity()`,
  `TestWithdrawalService_*`, `TestMarkSettledManually_*`). Consultas de caminho
  com os IDs inequívocos confirmaram arestas apenas `EXTRACTED`, sem pontes
  espúrias: `WithdrawalService --references--> JournalService` (1 hop);
  `WithdrawalService --references--> JournalService --method--> .AccountBalance()`
  (2 hops); `WithdrawalService --method--> .reserveEntry()/.settleEntry()/
  .releaseEntry()/.availableEquity()` (1 hop cada); e
  `.availableEquity() --> WithdrawalService --> JournalService -->
  .AccountBalance()` (3 hops, todo `EXTRACTED`). A ambiguidade de `AccountBalance`
  no `graphify path` é só matching de label (5 nós homônimos em domínio/repo/
  service/fakes); desambiguada por ID, a topologia é correta.
- 2026-08-15: FIN-E2E-35 — escopo de PSP/conciliação bancária decidido. Não há
  integração PSP/bancária no código (sem webhook, importação OFX/CSV, matching ou
  refund); saque (`withdrawal.go`) e repasse já assumem liquidação manual fora da
  plataforma. Decisão registrada: o produto assume fluxo manual. Corrigidos os
  textos que prometiam automatização — `docs/features/financeiro/README.md`
  (integração "Bancos/boleto/Pix" marcada como não implementada; conciliação
  bancária e estorno movidos para "Fora de escopo"),
  `docs/features/financeiro/financial-overview.feature` (aba "Conciliação"
  anotada como não implementada) e `docs/architecture/integracao-eventos.md`
  (`charge.paid` não cita mais webhook PSP como origem).
- 2026-08-15: FIN-E2E-34 — segurança e contabilidade de saques. O saldo disponível
  para saque passa a derivar da conta `equity` do journal (migração completa). O
  `WithdrawalService` foi integrado ao ledger: `Approve` serializa por tenant com
  `pg_advisory_xact_lock` e reserva (débito `equity` ↔ crédito `withdrawal_payable`),
  rejeitando com `ErrInsufficientBalance` quando `amount > -AccountBalance(equity)`;
  `Settle` baixa caixa (débito `withdrawal_payable` ↔ crédito `cash`); `Cancel`
  de aprovado libera a reserva (débito `withdrawal_payable` ↔ crédito `equity`).
  A chave idempotente `ExternalID` tornou-se imutável e o settlement ref migrou
  para `SettlementRef` (`MarkSettledManually` não sobrescreve mais `ExternalID`).
  Os repositórios de withdrawal tornaram-se tx-aware (`QueryRow/Exec/Query`) para
  participar da mesma transação do journal. `go build ./...` e `go test ./...`
  passaram em `toca-financial`, incluindo os novos testes de domínio
  (`withdrawal_test.go`) e de serviço (`withdrawal_service_test.go`).
- 2026-08-15: FIN-E2E-33 — ledger contábil de dupla entrada e política de
  caixa/competência. Criado o domínio `internal/domain/journal` com contas canônicas
  (`cash`, `accounts_receivable`, `commission_payable`, `owner_payable`,
  `withdrawal_payable`, `revenue`, `commission_expense`, `expense`), pernas
  `debit`/`credit`, invariante de soma zero (`validateBalance`/`Balanced`),
  `Entry.Reverse` espelhando pernas com `ReversalOf`, `MarkReversed` restrito à
  transição `POSTED → REVERSED` e `AccountBalance`/`IsZeroReports`. A persistência
  (`journal_postgres.go` + migration `20260815130000_create_journal_entries.sql`)
  é append-only: `CREATE` idempotente por `(tenant_id, source_event_id)` com
  `ON CONFLICT DO NOTHING` e `UpdateStatus` via optimistic lock sobre
  `metadata->>'updated_at'`; não há update/delete do conteúdo econômico, apenas a
  transição de status. `JournalService` valida `Balanced`/`POSTED` antes de criar e
  implementa reversão atômica (`RunInTx`) e idempotente por
  `events.DeriveNotificationID("journal.reversal", ...)`. O
  `BrokerCommissionHandler` ganhou `WithJournalService` (degradação a nil preserva os
  testes legados) e passou a emitir um lançamento balanceado por corretor
  (débito `commission_expense` ↔ crédito `commission_payable`), integrado na cadeia
  de `event_handler` via `newJournalServiceForHandler`. Política de caixa/competência:
  cada lançamento registra a competência econômica (`Date`); a liquidação de caixa é
  lançamento separado que move `cash` contra a conta transitória
  (`accounts_receivable`/`commission_payable`), e relatórios de caixa filtram apenas
  pernas cuja conta é `cash`. `go build ./...` e `go test ./...` passaram em
  `toca-financial` (domínio `journal`, `JournalService` e o novo teste
  `TestBrokerCommissionHandler_SALE_emitsBalancedJournalEntries` incluídos).
- 2026-08-15: FIN-E2E-32 — contrato JSON RENT frontend/backend. O backend Go já
  serializava `RentalChargeConfig` e `Rental` em snake_case, mas o DTO TypeScript
  (`toka/src/shared/rentals/types.ts`) estava incompleto e forçava `(cfg as any)`
  para acessar `bundled_items`. O DTO foi expandido para espelhar o JSON (`pro_rata_policy`,
  `base_monthly_amount`, `adjustments`, `monthly_product_revision`, `bundled_items`,
  `monthly_value_cents`), a definição duplicada de `BundledItem` no service foi
  reexportada de um único lugar e o cast `as any` foi removido do `BillingPlanWizard`.
  Foram adicionados testes de shape exato em Go (`rental_charge_config_test.go`,
  `rental_test.go`) e em TypeScript (`types.test.ts`, 5 casos) que verificam keyset
  snake_case e ausência de `undefined`/`NaN`. `go test ./...` passou em
  `toca-financial`; `vitest run src/shared/rentals/types.test.ts` passou (5/5) e
  `tsc --noEmit` não reportou erros nos arquivos alterados.
- 2026-08-15: FIN-E2E-31 — cascades recuperáveis. O pipeline `contract.signed` já
  rodava em transação SQL real (`WithDB` + `RunInServiceContext`), então o tipo
  legado `BestEffortError`/`AsBestEffort` foi removido e os dois últimos pontos
  que o retornavam (`createRentalAggregate` e `persistCommissionEntities`)
  passaram a falhar fechado. Nenhuma falha fica apenas em audit: uma escrita que
  falha reverte toda a obrigação e a entrega é retried via redelivery do evento.
  `persistPartyCommissions` (morto e também best-effort) foi removido. `go build ./...`
  e `go test ./...` passaram em `toca-financial`.
- 2026-08-15: FIN-E2E-30 — congelamento de dedução por status. `Commission.AddDeduction`,
  `RemoveDeduction` e `RemoveDeductionByID` passaram a recusar mutação quando a
  obrigação saiu de `PENDING` (`ErrDeductionFrozen`), fechando o único buraco que
  permitia alterar uma comissão standalone já aprovada/paga; o caminho atômico
  (Postgres) e o fallback compartilham a mesma guarda de domínio. `go build ./...`
  e `go test ./...` passaram em `toca-financial`.
- 2026-08-07: diagnóstico Graphify no snapshot de 16.653 nós/38.358 arestas;
  o grafo estava dois commits atrás e não continha nós atuais como
  `ResolveCommissionPlan`, por isso todas as conclusões foram confirmadas no source.
- 2026-08-07: `graphify update .` concluiu no commit `ed08dde3` com 16.923 nós e
  39.023 arestas. Os nós atuais foram incorporados, mas queries de caminho ainda
  usaram símbolos genéricos/testes; FIN-E2E-36 permanece em andamento.
- 2026-08-07: auditoria ponta a ponta registrou P0 em criação de configuração
  RENT, repasse/pró-rata, split cross-company, isolamento de transaction,
  caminhos de baixa e confiabilidade de report/reconciliation.
- 2026-08-07: `go test ./...` passou em `toca-financial`; os testes dirigidos de
  assinatura passaram em `toca-deal`. A suíte completa de `toca-deal` foi
  bloqueada apenas pelo sandbox ao abrir listener IPv6 em um teste `httptest`.

- 2026-08-06: auditoria estática refeita no código atual com consulta Graphify e
  rastreamento manual entre settings, deal, evento, financial e frontend.
- 2026-08-06: o caminho Graphify entre `FinancialPreviewService` e
  `BrokerCommissionHandler` encontrou apenas uma ponte indireta por auditoria,
  confirmando que não existia um resolver compartilhado entre prévia e execução.
- 2026-08-06: testes direcionados existentes passaram em `toca-financial`,
  `toca-deal` e na biblioteca frontend de lançamentos; as lacunas integradas
  desta tabela ainda não estavam cobertas.
- 2026-08-06: FIN-COM-01, 03, 04 e 05 iniciados em frentes isoladas.

## Evidência histórica anterior

- `go test ./...` em `toca-core`, `toca-deal` e `toca-financial`.
- `npm test -- --run` e `npm run build` no frontend.
- Rebuild local via Docker Compose dos serviços alterados.
- `go test ./...` em `pkg`, `gateway` e `toca-financial` após as correções operacionais.
- Build Vite e build Docker do frontend com minificação local de baixo consumo.
- Smoke autenticado com HTTP 200 em `transactions`, `commissions`, `charges`,
  `charges/overdue`, `rentals`, `fiscal/calendar`, `fiscal/reports` e `fiscal/dimob`.
- `EXPLAIN` confirmou todos os índices arbitrais de idempotência sem inserir dados.
