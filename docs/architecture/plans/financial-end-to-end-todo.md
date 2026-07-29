# TODO — consistência financeira ponta a ponta

Última atualização: 2026-07-29

> **Status:** concluído.

Este checklist acompanha a correção dos fluxos de captação, intermediação,
administração de locação, parcerias, royalties, descontos e liquidações.

## Invariantes de aceite

- [x] Uma origem econômica gera uma única obrigação financeira.
- [x] Todo split conserva 100% da base distribuível, salvo residual explícito da imobiliária.
- [x] Prévia e materialização usam as mesmas taxas, datas e regras.
- [x] Toda obrigação identifica origem, beneficiário, pagador e competência.
- [x] Descontos nunca produzem cobrança ou repasse líquido negativo.
- [x] Custos do proprietário reduzem o repasse; custos da imobiliária viram despesa própria.
- [x] Liquidação de `Commission`, `PartnerRoyalty` e `PayoutOrder` ocorre no mesmo marco.

## Execução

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

- Testes unitários de conservação monetária e limites.
- Testes de idempotência para assinatura, conversão e pagamento.
- Testes de parceria em ambas as direções.
- Testes de prévia versus materialização para locação.
- Testes de responsabilidade `TENANT`, `OWNER` e `AGENCY`.

## Validação executada

- `go test ./...` em `toca-core`, `toca-deal` e `toca-financial`.
- `npm test -- --run` e `npm run build` no frontend.
- Rebuild local via Docker Compose dos serviços alterados.
- `go test ./...` em `pkg`, `gateway` e `toca-financial` após as correções operacionais.
- Build Vite e build Docker do frontend com minificação local de baixo consumo.
- Smoke autenticado com HTTP 200 em `transactions`, `commissions`, `charges`,
  `charges/overdue`, `rentals`, `fiscal/calendar`, `fiscal/reports` e `fiscal/dimob`.
- `EXPLAIN` confirmou todos os índices arbitrais de idempotência sem inserir dados.
