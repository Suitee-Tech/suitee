# Tributos retidos a recolher (descontos na comissão)

Como a retenção de IRRF/INSS/ISS na comissão do corretor deixa de ser um valor
parado na contabilidade e passa a ser uma **obrigação da imobiliária** — com
competência, vencimento, comprovante de recolhimento e fechamento no razão.

## O problema que isto resolve

O plano de contas já previa "Tributos retidos a recolher" (2.1.05) e a liquidação
da comissão já creditava essa conta, separando o que é do corretor do que é do
fisco. Faltava o passivo **ter vida**: nada dizia quanto foi retido, de quem, em
que competência, até quando deve ser recolhido e quando foi pago. Na prática o
operador não tinha o que pagar, a imobiliária não tinha como provar o
recolhimento e o valor ficava esquecido na conta contábil.

## O fluxo

1. **Lançar o desconto na comissão** (Financeiro → Comissões → ação *Descontos*,
   ou Lançamentos → comissão → painel de detalhe). Tipos: `IRRF`, `INSS`, `ISS`,
   `OUTROS`. O desconto recalcula o líquido e reduz, na mesma transação, o valor
   da ordem de pagamento vinculada.
   - A janela é a comissão em `PENDING`, que é exatamente enquanto a ordem de
     pagamento aceita ajuste. Depois da aprovação da ordem o valor já está
     comprometido: para mudar, cancele/regenere a ordem (`docs/operations` do
     fluxo de regeração) e lance o desconto antes de aprovar de novo.
2. **A obrigação nasce sozinha**: cada desconto vira item de uma obrigação por
   `(tipo, competência)` — a competência é o mês do lançamento do desconto,
   carimbada uma única vez —, com vencimento padrão:
   - `IRRF` e `INSS`: dia **20 do mês seguinte**;
   - `ISS`: dia **10 do mês seguinte** (varia por município);
   - vencimento em fim de semana é **prorrogado para o dia útil seguinte**.
3. **Dar baixa no recolhimento** (Financeiro → Impostos retidos → *Dar baixa*):
   exige comprovante (DARF/GPS/guia municipal) e gera o lançamento contábil
   **débito em 2.1.05 / crédito em caixa**, idempotente por
   `tax_obligation.settled:<id>` — um retry não recolhe duas vezes.
4. **Remover o desconto** enquanto a obrigação está aberta desfaz o passivo
   (a obrigação sem itens se encerra). Depois do recolhimento a remoção é
   recusada: dinheiro recolhido exige estorno, não edição.

## Regras de dinheiro

- A obrigação é **derivada da comissão**: os itens apontam para o desconto que a
  originou, então `POST /financial/tax-obligations/recompute` reconstrói tudo a
  partir do estado atual das comissões. Uma falha de sincronização aparece no log
  como `tax_obligation.sync_failed` e é reparável — nunca exige digitação manual.
- Acrescentar/remover desconto é serializado na comissão (lock de linha) e a
  obrigação acompanha na mesma requisição.
- Comissão cancelada ou estornada **não apaga** uma obrigação já recolhida: o
  valor foi para o fisco e continua visível na lista.
- O `MonthlyTax` do DIMOB **não** é alimentado por aqui: o DIMOB declara o IRRF
  retido do **proprietário** na locação. Retenção sobre comissão de corretor é
  obligação da imobiliária (DIRF/EFD-Reinf) e vive nesta tela.

## Rotas

| Método | Rota | Permissão |
|---|---|---|
| GET | `/api/v1/financial/tax-obligations` | `finance:read` |
| GET | `/api/v1/financial/tax-obligations/:id` | `finance:read` |
| POST | `/api/v1/financial/tax-obligations/:id/settle` | `finance:write` |
| POST | `/api/v1/financial/tax-obligations/recompute` | `finance:write` |

Filtros da listagem: `status`, `kind`, `competence` (AAAA-MM), `overdue=true`,
`due_before=AAAA-MM-DD`, `limit`, `offset`. O `meta.totals` vem calculado no
servidor (independente da paginação) e traz `open_*`, `overdue_*`, `paid_*` e o
retrato por tipo.

## Código

- Domínio: `toca-financial/internal/domain/tax_obligation/` (agregação, vencimento
  por tipo, baixa com comprovante, remoção de itens).
- Serviço: `toca-financial/internal/services/tax_obligation_service.go`
  (derivação, baixa, recomputação, lançamento contábil).
- Repositório: `toca-financial/internal/repositories/tax_obligation_postgres.go`
  (tabela `financial.tax_obligations`, revisão por `updated_at`).
- Descontos na comissão: `toca-financial/internal/services/commission_service.go`
  (`AddDeduction`/`RemoveDeduction` → `syncTaxObligation`).
- Migração: `supabase/migrations/20261005160000_financial_tax_obligations.sql`.
