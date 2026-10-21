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

## Deploy em beta — 21/10/2026

| Item | Resultado |
| --- | --- |
| Release promovida | `69794acbf73efd6ad7971e2af2b883f8e575f495` |
| Rollback validado | `60c6719e` (P2-03c) |
| Migrations | 0 pendentes no preflight e no verify |
| Imagens | 25 por digest no manifesto |
| Rollout | 15 serviços trocados com gêmeo pronto; infraestrutura reconciliada |
| Smoke do pipeline | gateway 200, core via gateway 200, frontend 200 |
| `current-sha` remoto | Igual à release |
| `env.js` | `VITE_APP_VERSION=69794acb...-beta` |
| Build no Docker | 311,5 KiB gzip iniciais, 91 chunks |
| Bundle publicado | chunk `BillingPlanWizard` contém “Valor total da venda”, “Estrutura do recebimento”, `aria-pressed` e `aria-required` |
| Smoke público | `/login` 200, título “Entrar · suitee”, sem erros de console |

As jornadas de plano financeiro/comissão foram cobertas pelos testes Vitest;
não foram repetidas com contrato real nesta promoção.

## Próximo passo

1. **P2-04 — contraste/white-label**: foreground de status e `--primary-text`
   no tema claro.
2. **P2-01 — PageHeader** compartilhado.
3. Auditoria final dos modais restantes de Financeiro/Inadimplência.
