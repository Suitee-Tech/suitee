# P2-03c — Locação e Financeiro com controles crus

Data: 21/10/2026. Continuação do [P2-03](2026-10-21-p2-03-formularios.md) e do
[P2-03b](2026-10-21-p2-03b-locacao.md), depois da
[Onda 0](2026-10-21-onda-0-implementacao.md) e da
[Wave 1A](2026-10-21-wave-1a-navegacao.md).

Escopo: os formulários de Locação/Financeiro que ainda usavam `<input>`,
`<select>` e `<textarea>` nativos sem label associado — `ContractRentalTab`,
`UtilityAccountModal` e `UtilityChargeModal`. `ReadjustContractPanel` e os
painéis de inadimplência foram auditados e já tinham `htmlFor`/`id`; não foram
alterados.

---

## Entregas

| Arquivo | Mudança |
| --- | --- |
| `ContractRentalTab` | Tipo, responsável, fornecedor, conta, valor estimado e vencimento com `id`/`htmlFor`; fornecedor e valor com `aria-required` |
| `UtilityAccountModal` | Fornecedor, conta, item da composição, valor, vencimento, forma recorrente e observações associados; grupos de tipo/responsável/cobrança com `aria-pressed`; erro global com `role="alert"` |
| `UtilityChargeModal` | Competência, vencimento, valor e descrição associados; obrigatórios com `aria-required`; erro com `role="alert"` |

### Decisões

- Esses fluxos validam no submit e comunicam o erro por toast; a entrega não
  inventou validação por campo. O `aria-required` é informativo e não altera a
  regra existente.
- Os grupos de tipo/responsável/modo usam `aria-pressed` em vez de
  `role="radio"`: são botões de alternância e não implementam navegação por
  setas.
- Payloads, cálculos, toasts e chamadas de serviço não foram alterados.

---

## Validação

| Verificação | Resultado |
| --- | --- |
| `pnpm lint` | Passou; 11 testes de tooling; design system sem regressão |
| `tsc --build --force --noEmit` | Passou |
| Vitest completo | **285 arquivos / 2.186 testes** passaram |
| Testes de formulário | `UtilityAccountModal` ganhou caso de label/obrigatoriedade/grupos; `RentalCreateModals` mantém o caso do P2-03b |
| `pnpm build:ci` | Passou; **310,8 KiB gzip**, 91 chunks |

## Deploy em beta — 21/10/2026

| Item | Resultado |
| --- | --- |
| Release promovida | `60c6719e93250110903d4ec1549163a007be0d83` |
| Rollback validado | `d913f2df` (P2-03b) |
| Migrations | 0 pendentes no preflight e no verify |
| Imagens | 25 por digest no manifesto |
| Rollout | 15 serviços trocados com gêmeo pronto; infraestrutura reconciliada |
| Smoke do pipeline | gateway 200, core via gateway 200, frontend 200 |
| `current-sha` remoto | Igual à release |
| `env.js` | `VITE_APP_VERSION=60c6719e...-beta` |
| Build no Docker | 311,5 KiB gzip iniciais, 91 chunks |
| Bundle publicado | chunk `Rentals` com as labels de cobrança e `aria-pressed`/`aria-required`; chunk `UtilityAccountModal` com “Concessionária / fornecedor” e `aria-pressed`/`aria-required` |
| Smoke público | `/login` 200, título “Entrar · suitee”, sem erros de console |

As jornadas de Locação/Financeiro foram cobertas pelos testes Vitest; não foram
repetidas com contrato real nesta promoção.

## O que fica para o próximo passo

1. **BillingPlanWizard** e demais modais de Financeiro que ainda têm controles
   nativos com label visual sem associação.
2. **P2-04 — contraste/white-label**.
3. **P2-01 — PageHeader**.
