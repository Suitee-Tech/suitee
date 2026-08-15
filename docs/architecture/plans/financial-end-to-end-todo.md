# TODO — consistência financeira ponta a ponta

Última atualização: 2026-08-13

> **Status:** contenção P0 implementada e validada; gate full-stack permanece aberto.
>
> FIN-E2E-16 a FIN-E2E-24 agora possuem testes de regressão e provas em
> PostgreSQL real. Isso remove o bloqueio P0 de pagamentos, caixa, tenant,
> lote manual, cobrança e relatórios, mas não encerra os itens P1 do plano
> financeiro nem substitui o cenário full-stack com RabbitMQ e todos os
> serviços. O relatório/reconciliador pode voltar a ser usado como gate dry-run.

Este checklist acompanha a correção dos fluxos de captação, intermediação,
administração de locação, parcerias, royalties, descontos e liquidações.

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
| FIN-COM-01 | P1 | Criar resolução canônica do plano de comissão | Em andamento | default, override e regras resultam no mesmo plano no preview e na assinatura |
| FIN-COM-02 | P1 | Tornar configuração de percentual e distribuição atômicas | A fazer | save único; soma efetiva 100%; imobiliária explícita; zero preservado |
| FIN-COM-03 | P1 | Unificar preview e materialização financeira | Em andamento | teste de paridade compara todas as pernas e valores |
| FIN-COM-04 | P1 | Reconciliar `Commission` e transaction no inbox | Em andamento | uma obrigação aparece e soma uma única vez |
| FIN-COM-05 | P1 | Corrigir baixa por origem | Em andamento | pagar charge não paga comissão nem outra parcela |
| FIN-COM-06 | P1 | Unificar lifecycle `Commission` ↔ `PayoutOrder` | A fazer | aprovar, pagar, deduzir, cancelar e estornar convergem atomicamente |
| FIN-COM-07 | P1 | Fechar idempotência da assinatura e do payout | A fazer | reexecução interna/externa conserva exatamente um conjunto financeiro |
| FIN-COM-08 | P1 | Tornar pipeline de assinatura transacional e recuperável | A fazer | DB real no chain; payout com retry/outbox; nenhuma falha é só warning |
| FIN-COM-09 | P1 | Remover beneficiários sintéticos | A fazer | assinatura bloqueada até todo papel ativo ter recebedor real |
| FIN-COM-10 | P1 | Resolver semântica de `Party.SharePct` | A fazer | participação societária não gera comissão extra sem regra explícita |
| FIN-COM-11 | P1 | Fechar idempotência/atomicidade do plano de venda | A fazer | unique por contrato e retry recompõe cobranças ausentes |
| FIN-COM-12 | P2 | Integrar criação manual às regras | A fazer | valores derivados/validados, chave idempotente e escrita atômica |
| FIN-COM-13 | P2 | Paginar inbox e KPIs no servidor | A fazer | totais não dependem dos primeiros 200/500 registros |
| FIN-COM-14 | P1 | Reconciliar dados existentes | A fazer | relatório dry-run detecta duplicidade, órfãos, excesso e subalocação |
| FIN-COM-15 | P1 | Criar cenário full-stack de comissão | A fazer | settings → preview → sign → commission → ledger → payout → baixa |

## Lacunas novas — auditoria 2026-08-07

Os itens abaixo complementam os `FIN-COM-*`. Eles registram falhas ponta a ponta
que não estavam explícitas no plano anterior e devem ser executados antes do
gate final.

| ID | Prioridade | Entrega | Estado | Aceite principal |
|---|---|---|---|---|
| FIN-E2E-16 | P0 | Corrigir criação inicial de `RentalChargeConfig` | Implementado e validado em PG | `ErrNoRows` vira `(nil,nil)`; unique tenant/contrato; oito criações concorrentes observam uma linha canônica |
| FIN-E2E-17 | P0 | Unificar aplicação de pagamentos | Implementado e validado em PG | `/pay`, reconciliação manual e invoice usam `ChargeService.MarkPaidIdempotent`; charge, invoice e outbox compartilham a transação |
| FIN-E2E-18 | P0 | Tornar recebimentos parciais cumulativos e append-only | Implementado e testado | cada payment é preservado; retry não duplica; soma alocada fecha saldo/status sem overwrite |
| FIN-E2E-19 | P0 | Derivar repasse somente do caixa recebido | Implementado e testado | transfer não nasce antes da quitação e seu gross vem do caixa pago da charge de origem |
| FIN-E2E-20 | P0 | Fechar atomicidade do split cross-company | Implementado e testado | split conserva 100%; falha em qualquer perna aborta a transação privilegiada antes do commit |
| FIN-E2E-21 | P0 | Isolar `Transaction` por tenant | Implementado e validado em PG | get/update/reverse/delete filtram tenant; teste real prova invisibilidade e ausência de mutação cross-tenant |
| FIN-E2E-22 | P0 | Corrigir lote manual de receita e comissões | Implementado e validado em PG | uma chave identifica o comando completo; postings e commissions são atômicos, correlacionados, quantizados e idempotentes |
| FIN-E2E-23 | P0 | Reparar lifecycle de cobrança/collection | Implementado e testado | primeiro caso nasce em `ErrNoRows`; baixa resolve dívida; rescisão preserva vencido/parcial e só cancela futuro PENDING |
| FIN-E2E-24 | P0 | Congelar e corrigir relatórios/reconciliador | Implementado e validado em PG | status legado/canônico, parciais, sinais, estornos e summary corretos; qualquer erro SQL falha fechado |
| FIN-E2E-25 | P1 | Canonizar status e migrar legado | Implementado e testado | um enum persistido em backend/frontend/SQL; `PAID` e legado reconciliados por migration |
| FIN-E2E-26 | P1 | Persistir plano financeiro imutável em centavos | Implementado e testado | preview e execução usam o mesmo snapshot, inclusive cross-company, royalty, retenção e residual |
| FIN-E2E-27 | P1 | Definir uma única autoridade de emissão RENT | Implementado e testado | `POST /rental-charge-configs` só cria config; `generate-charges` é a única materialização; geração idempotente por `source_event_id` com repair de pernas ausentes |
| FIN-E2E-28 | P1 | Versionar a policy de pró-rata e encargos | Implementado e testado | regra 30/360 ou actual/actual, primeiro/último mês, bundled, timezone e rounding cobertos em 28/29/30/31 dias |
| FIN-E2E-29 | P1 | Fechar plano e parcelamento de venda | Implementado e testado | unique tenant/contrato e source determinístico no repo; retry recompõe pernas ausentes; recorrência mensal em meses de calendário (clamp de mês curto) |
| FIN-E2E-30 | P1 | Unificar lifecycle de royalty, payout e deduções | A fazer | aprovação/pagamento/cancelamento convergem; dedução não muda obrigação já congelada |
| FIN-E2E-31 | P1 | Tornar cascades recuperáveis | A fazer | transaction real ou saga/outbox + repair job; nenhum `BestEffort` fica apenas em audit |
| FIN-E2E-32 | P1 | Corrigir contrato JSON RENT frontend/backend | A fazer | DTO snake_case explícito e contract test Go/TypeScript sem `undefined`/`NaN` |
| FIN-E2E-33 | P1 | Definir ledger contábil e política de caixa/competência | A fazer | journal balanceado e imutável, reversão estruturada e relatórios com definição documentada |
| FIN-E2E-34 | P2 | Fechar segurança e contabilidade de saques | A fazer | saldo/reserva, débito no journal, chave idempotente imutável e settlement ref separado |
| FIN-E2E-35 | P2 | Decidir escopo de PSP/conciliação bancária | A fazer | produto assume fluxo manual com texto correto ou implementa webhook/extrato/matching/refund |
| FIN-E2E-36 | P2 | Criar gate de saúde do Graphify | Em andamento | update no HEAD, nós financeiros atuais presentes e consultas de caminho sem pontes espúrias |

### Ordem de execução

1. **Contenção P0:** FIN-E2E-16 a 24; rotular relatórios e reconciliação como não confiáveis até o aceite.
2. **Plano monetário único:** FIN-COM-01 a 05 + FIN-E2E-25, 26 e 28.
3. **Materialização recuperável:** FIN-COM-06 a 11 + FIN-E2E-27, 29, 30 e 31.
4. **Fundação contábil e operação:** FIN-COM-12 a 14 + FIN-E2E-32 a 35.
5. **Gate de encerramento:** FIN-COM-15 + FIN-E2E-36, com cenário full-stack em Postgres/Rabbit reais.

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
