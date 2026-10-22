# P2-08 — menu financeiro e rótulos de tela

Data: 21/10/2026. Incremento da [Wave 2](2026-10-21-consistencia-qualidade-ux.md),
depois do [P2-05](2026-10-21-p2-05-tabelas-responsivas.md) e do
[P2-07](2026-10-21-p2-07-page-state.md).

Escopo: reduzir a altura do grupo Financeiro (12 itens), alinhar rótulo do menu,
`<h1>` e `document.title` e remover nomes que não correspondiam ao destino.

---

## Entregas

| Item | Mudança |
| --- | --- |
| Grupo Financeiro | Colapsável no sidebar, com contador de 12 destinos, `aria-expanded`/`aria-controls` e abertura automática quando a rota ativa pertence ao grupo |
| Sidebar recolhido | Com a sidebar em modo ícone, os itens continuam visíveis (não há como expandir um grupo sem rótulos) |
| “Operações” | Passa a **“Lançamentos”**, igual ao `<h1>` e ao título da rota |
| “Recuperação” | Passa a **“Inadimplência”**; a tela ganhou `PageHeader` com `<h1>` “Inadimplência” |
| “Locação” | Passa a **“Contratos de locação”**, igual ao título da rota; o `<h1>` da lista também mudou |
| Painel | O dashboard troca o `<h1>` “Olá, {nome}” por **“Painel”** e mantém a saudação na linha de contexto (nome · empresa · data) |
| Permissões | O filtro por permissão continua no grupo e nos itens; o teste unitário cobre o caso de corretor |

### Acessibilidade

- O gatilho do grupo é um `<button>` com `aria-expanded` e `aria-controls` apontando
  para o container dos itens.
- O grupo abre automaticamente na rota ativa, mas uma escolha explícita do usuário
  vence o auto-open (fechou, fica fechado).
- O título do grupo funciona como resumo; os itens mantêm `NavLink` e `aria-current`.

---

## Validação

| Verificação | Resultado |
| --- | --- |
| `pnpm lint` | Passou; 11 testes de tooling; design system sem regressão |
| `tsc --build --force --noEmit` | Passou |
| Vitest completo | **289 arquivos / 2.223 testes** passaram |
| `nav.test.ts` | Rótulos alinhados, grupo colapsável com 12 itens e filtro de permissão |
| Playwright — navegação | **4 cenários** passaram; o novo recolhe/expande o Financeiro e verifica `aria-expanded` |
| `pnpm build:ci` | Passou; **311,1 KiB gzip**, 91 chunks |

### Correção de fixture

Os testes de vencimento usavam `toISOString()` (UTC) para “hoje/ontem”; depois das
21h em America/Sao_Paulo o dia UTC já era o seguinte e os rótulos “Vence hoje/ontem”
falhavam. As fixtures passaram a montar a data no calendário local, que é a regra
que a tela usa. Não é uma mudança de comportamento do produto.

Não houve deploy nesta etapa. O beta continua na release `de337613`.

## Deploy em beta — 21/10/2026

| Item | Resultado |
| --- | --- |
| Release promovida | `d5503d98cc2fea713f08925b0b940b635509dd58` |
| Rollback validado | `de337613` (normalização de erros) |
| Migrations | 0 pendentes |
| Imagens | 25 por digest |
| Smoke do pipeline | gateway 200, core via gateway 200, frontend 200 |
| `env.js` | `VITE_APP_VERSION=d5503d98...-beta` |
| Build no Docker | 311,8 KiB gzip, 91 chunks |
| Bundle publicado | “Contratos de locação”, “Inadimplência”, “Lançamentos” e “Painel” presentes no chunk principal |
| Smoke público | `/login` 200, título “Entrar · suitee”, sem erros |

## Refinamento do affordance — 21/10/2026

O primeiro deploy deixava o grupo apenas como um cabeçalho de texto com um
chevron pequeno; na prática parecia um rótulo de seção, não um controle.

- O cabeçalho virou um **cartão clicável** com borda/fundo (`bg-card`/`bg-muted`),
  sombra sutil e estado de hover.
- O chevron ganhou um quadrado com borda à esquerda, reforçando “abre”.
- O contador `12` passou a conviver com a ação explícita **“Mostrar”/“Ocultar”**.
- `aria-label` e `title` dizem “Expandir/Recolher Financeiro (12 itens)”.
- `focus-visible:ring` garante o foco de teclado.

Validação: Vitest **289 arquivos / 2.223 testes**; Playwright de navegação
**4 cenários**; `pnpm build:ci` **311,2 KiB gzip**. O beta ainda executa
`beaf9b9d`; este refinamento é o próximo candidato a release.

### Deploy do refinamento — 21/10/2026

| Item | Resultado |
| --- | --- |
| Release promovida | `e25cb297faa4da5f57b0e949129b4c5c0b0af733` |
| Rollback validado | `beaf9b9d` (P3) |
| Migrations | 0 pendentes |
| Imagens | 25 por digest |
| Smoke do pipeline | gateway 200, core via gateway 200, frontend 200 |
| `env.js` | `VITE_APP_VERSION=e25cb297...-beta` |
| Build no Docker | 312,0 KiB gzip, 91 chunks |
| Bundle publicado | “Mostrar”, “Ocultar”, “Expandir” e “Recolher” presentes no chunk principal |
| Smoke público | `/login` 200, título “Entrar · suitee”, sem erros |
