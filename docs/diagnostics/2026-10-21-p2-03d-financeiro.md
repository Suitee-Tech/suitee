# P2-03d — BillingPlanWizard e Financeiro cru

Data: 21/10/2026. Continuação do [P2-03](2026-10-21-p2-03-formularios.md),
[P2-03b](2026-10-21-p2-03b-locacao.md) e
[P2-03c](2026-10-21-p2-03c-locacao-financeiro.md).

Escopo: `BillingPlanWizard` (plano financeiro de venda) e o campo manual de
`NovaComissaoModal`. `ManagedBillsPanel`, `OperationsExplorer` e
`LancamentosFilters` foram auditados e já usavam `Field`/`htmlFor`; não foram
alterados.

---

## Entregas

| Área | Mudança |
| --- | --- |
| `BillingPlanWizard` — venda | Valor total, entrada, parcelas, valor por parcela e primeira cobrança com `id`/`htmlFor`; obrigatórios com `aria-required` |
| `BillingPlanWizard` — composição | Checkbox, descrição e valor de cada item com `aria-label` contextual; botão de remover nomeado |
| `BillingPlanWizard` — recebimento | Grupo “Estrutura do recebimento” com `aria-label` e botões À vista/Parcelado com `aria-pressed` |
| `BillingPlanWizard` — dação/troca/saldo | Descrições com `aria-label`; vencimento do saldo com label/`aria-required` |
| `NovaComissaoModal` | Negócio manual, corretor manual, papel e percentual com `id`/`htmlFor`/`aria-label` |

### Decisões

- A validação continua nos toasts existentes (`handleSaleSave` e
  `NovaComissaoModal`); `aria-required` é informativo e não troca a regra.
- A composição mensal é uma lista dinâmica: os nomes acessíveis incluem o
  índice (“Incluir item 1”, “Valor do item 1”) para não repetir “item” sem
  contexto.
- Nenhum payload, cálculo ou chamada de serviço foi alterado.

---

## Validação

| Verificação | Resultado |
| --- | --- |
| `pnpm lint` | Passou; 11 testes de tooling; design system sem regressão |
| `tsc --build --force --noEmit` | Passou |
| Vitest completo | **285 arquivos / 2.187 testes** passaram |
| Testes de formulário | `BillingPlanWizard` ganhou caso de label/obrigatoriedade/grupo; `NovaComissaoModal` mantém os seus |
| `pnpm build:ci` | Passou; **310,8 KiB gzip**, 91 chunks |

Não houve deploy nesta etapa. O beta continua na release `60c6719e` do P2-03c.

## Próximo passo

1. **P2-04 — contraste/white-label**: foreground de status e `--primary-text`
   no tema claro.
2. **P2-01 — PageHeader** compartilhado.
3. Auditoria final dos modais restantes de Financeiro/Inadimplência.
