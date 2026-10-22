# P2-05 — tabelas responsivas em 8 telas

Data: 21/10/2026. Incremento da [Wave 2](2026-10-21-consistencia-qualidade-ux.md),
depois da [Onda 0](2026-10-21-onda-0-implementacao.md) e das ondas P2-01…P2-04.

Escopo: adotar `ResponsiveTable` em 8 tabelas de produto, com cards no mobile e
caption/scope no desktop.

---

## Componente

`src/shared/ui/responsive-table.tsx` já existia sem consumidores. Esta onda:

- adiciona `caption`/`ariaLabel` (caption `sr-only`, tabela nomeada);
- mantém `scope="col"` em todas as colunas;
- usa a tabela como fallback quando `matchMedia` não existe (SSR/jsdom), em vez
  de renderizar cards silenciosamente;
- mantém os cards automáticos/`mobileCard` e a ação “Abrir”.

Testes: `responsive-table.test.tsx` cobre caption/scope, cards sem tabela e
conteúdo preservado.

## Telas migradas

| # | Tela / tabela |
| --- | --- |
| 1 | Financeiro → Contas de consumo (`ContasSection`) |
| 2 | Fiscal → Informes de rendimentos (`FiscalReports`) |
| 3 | Financeiro → Impostos retidos (`ImpostosRetidosTab`) |
| 4 | Assinatura → pagamentos (`Subscription`) |
| 5 | Configurações → Grupos (`GroupsSection`) |
| 6 | Configurações → Notificações (`NotificationsTab`) |
| 7 | Financeiro → Ordens de pagamento (`PayoutOrderTable`) |
| 8 | Financeiro → Adiantamentos (`AdiantamentosTab`) |

As ações existentes foram preservadas nas células de ações/cards: editar/excluir
grupo, toggles de canal, detalhar ordem, cancelar adiantamento, baixar imposto,
abrir informe e comprovante de assinatura.

## Tabelas agrupadas

O `ResponsiveTable` ganhou `groups`:

- desktop: um `<tbody>` por grupo, com `<th scope="colgroup">` e `colSpan`;
- mobile: uma seção por grupo com heading e cards;
- o teste cobre cabeçalho de grupo e grupos no layout de cards.

Com isso, **Cobranças** e **Repasses** também foram migrados, preservando as
ações de baixa/editar/detalhar/aprovar/processar e os links de auditoria.

## O que ficou fora

- Tabelas analíticas de Relatórios e as tabelas internas de esteira/portal ficam
  para a próxima adoção incremental.

---

## Validação

| Verificação | Resultado |
| --- | --- |
| `pnpm lint` | Passou; 11 testes de tooling; design system sem regressão |
| `tsc --build --force --noEmit` | Passou |
| Vitest completo | **288 arquivos / 2.220 testes** passaram |
| Testes do componente | caption/scope, cards mobile e grupos (desktop/cards) |
| `pnpm build:ci` | Passou; **310,9 KiB gzip**, 91 chunks |


## Deploy em beta — 21/10/2026

| Item | Resultado |
| --- | --- |
| Release promovida | `825d935aeff40f13e33e88a0b828a4ed90f60c67` |
| Rollback validado | `b0c2733c` (P2-01) |
| Migrations | 0 pendentes no preflight e no verify |
| Imagens | 25 por digest no manifesto |
| Rollout | 15 serviços trocados com gêmeo pronto; infraestrutura reconciliada |
| Smoke do pipeline | gateway 200, core via gateway 200, frontend 200 |
| `current-sha` remoto | Igual à release |
| `env.js` | `VITE_APP_VERSION=825d935a...-beta` |
| Build no Docker | 311,6 KiB gzip iniciais, 91 chunks |
| Bundle publicado | captions de Contas, Fiscal, Adiantamentos, Ordens de pagamento e Assinatura presentes; `Tentar novamente` do PageState no chunk principal |
| Smoke público | `/login` 200, título “Entrar · suitee”, sem erros de console |

## Deploy em beta — 21/10/2026 (tabelas agrupadas)

| Item | Resultado |
| --- | --- |
| Release promovida | `e73b1eac36c5daaf1ab2b230311b672d8aa0f914` |
| Rollback validado | `825d935a` (primeira leva do P2-05/P2-07) |
| Migrations | 0 pendentes |
| Imagens | 25 por digest |
| Smoke do pipeline | gateway 200, core via gateway 200, frontend 200 |
| `env.js` | `VITE_APP_VERSION=e73b1eac...-beta` |
| Build no Docker | 311,6 KiB gzip, 91 chunks |
| Bundle publicado | caption “Repasses a proprietários” no chunk de Repasses; suporte a grupos no `ResponsiveTable` |
| Smoke público | `/login` 200, título “Entrar · suitee”, sem erros |
