# TODO — consistência financeira ponta a ponta

Última atualização: 2026-08-06

> **Status:** reaberto — correção sistêmica em andamento.
>
> A auditoria de 2026-08-06 mostrou que os itens históricos abaixo corrigiram
> partes do fluxo, mas não garantiram as invariantes ponta a ponta. O estado
> anterior "concluído" não deve mais ser usado como evidência de consistência
> entre configuração, prévia, assinatura, obrigação, ledger, payout e inbox.

Este checklist acompanha a correção dos fluxos de captação, intermediação,
administração de locação, parcerias, royalties, descontos e liquidações.

## Invariantes de aceite

- [ ] Uma origem econômica gera uma única obrigação financeira.
- [ ] Todo split conserva 100% da base distribuível, salvo residual explícito da imobiliária.
- [ ] Prévia e materialização usam as mesmas taxas, datas e regras.
- [ ] Toda obrigação identifica origem, beneficiário, pagador e competência.
- [ ] Descontos nunca produzem cobrança ou repasse líquido negativo.
- [ ] Custos do proprietário reduzem o repasse; custos da imobiliária viram despesa própria.
- [ ] Liquidação de `Commission`, `PartnerRoyalty` e `PayoutOrder` ocorre no mesmo marco.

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

### Ordem de execução

1. **Fundação:** FIN-COM-01, 02 e 03.
2. **Correção monetária imediata:** FIN-COM-04, 05 e 06.
3. **Confiabilidade:** FIN-COM-07, 08, 09, 10 e 11.
4. **Operação e legado:** FIN-COM-12, 13 e 14.
5. **Gate de encerramento:** FIN-COM-15, atualização Graphify e evidência full-stack.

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
