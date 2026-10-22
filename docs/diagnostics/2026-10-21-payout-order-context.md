# Ordens de pagamento — contexto de venda × locação

Data: 21/10/2026. Correção de copy no financeiro/Payouts, mantendo a regra de
negócio confirmada: **a comissão de venda é liberada pelo recebimento da venda,
embora outro caixa possa complementar a cobertura**.

---

## Problema

Uma comissão de venda aparecia como “Aguardando aluguéis” e “Cobertura pelos
aluguéis recebidos”. A tela não recebe uma base explícita de cobertura e assumia
aluguel para qualquer ordem com funding pendente.

## Solução

Novo helper `payoutOrderContext.ts` deriva a origem/cobertura e concentra os
rótulos usados pela lista, filtro, detalhe, checkbox e card de cobertura.

### Regra de inferência (fallback enquanto o backend não expõe `funding_basis`)

| Sinais | Origem | Copy de cobertura |
| --- | --- | --- |
| `deal_id` sem `reference_month` | Comissão de venda | Recebimento da venda; outro caixa pode complementar |
| `reference_month` ou `source_type=charge` | Comissão de locação | Aluguéis recebidos (copy preservada) |
| `royalty_settlement` | Royalty | Cobertura neutra |
| `manual` sem negócio/competência | Ordem manual | Aguardando cobertura (neutra) |
| Ambíguo | Desconhecida | Caixa recebido (nunca “aluguéis”) |

O caso de venda passa a mostrar **“Aguardando recebimento da venda”** e
“Cobertura pelo recebimento da venda”. Quando o caixa vier de outra fonte, a
própria copy diz que outro caixa pode complementar — sem chamar a comissão de
locação.

### Lista e filtro

- Filtro `DRAFT` deixa de dizer “Aguardando recursos” e passa a “Aguardando
  cobertura” (neutro, porque o filtro mistura origens).
- A célula de status usa o contexto da ordem: venda, locação ou neutro.
- A coluna “Origem” mostra “Comissão de venda”, “Comissão de locação”,
  “Liquidação de royalty” ou “Ordem manual” em vez de `manual`/`charge`.
- O checkbox desabilitado explica a pendência certa (“recebimento da venda” ×
  “cobertura por aluguéis”).

### Detalhe

- Subtítulo e badge usam o mesmo rótulo da lista.
- Título/descrição do card, métricas, estado vazio e aviso de bloqueio são
  contextuais.
- Para venda, nenhum texto afirma “aluguéis”.
- Locação mantém a copy e os hints existentes.

### Rodapé

`FinancialActionPanel` ganhou `showCancel`. Quando a ação primária já é
“Fechar”, o “Cancelar” genérico não é renderizado — elimina a duplicidade
“Cancelar ordem / Cancelar / Fechar”. A ação destrutiva “Cancelar ordem”
continua visível e confirmada em diálogo.

## Validação

| Verificação | Resultado |
| --- | --- |
| Testes do helper | venda, locação, manual e royalty |
| Teste do detalhe | comissão de venda sem “aluguéis” + um único “Fechar” |
| Vitest completo | **290 arquivos / 2.229 testes** |
| `pnpm lint` | Passou; inclui `lint:text-floor` |
| `pnpm build:ci` | Passou; **311,2 KiB gzip**, 91 chunks |

Nenhuma ação foi removida. O backend não foi alterado; quando expuser
`funding_basis`/`origin_kind`, o helper passa a preferir o campo explícito.
O beta continua na release `e25cb297`.

## Deploy em beta — 21/10/2026

| Item | Resultado |
| --- | --- |
| Release promovida | `f7f02586326c63a5bd394f389d3aa3225f7aa2fa` |
| Rollback validado | `e25cb297` (affordance do menu) |
| Migrations | 0 pendentes |
| Imagens | 25 por digest |
| Smoke do pipeline | gateway 200, core via gateway 200, frontend 200 |
| `env.js` | `VITE_APP_VERSION=f7f02586...-beta` |
| Build no Docker | 312,0 KiB gzip, 91 chunks |
| Bundle publicado | “Aguardando recebimento da venda”, “Cobertura pelo recebimento da venda” e “Aguardando cobertura” no chunk de Payouts |
| Smoke público | `/login` 200, título “Entrar · suitee”, sem erros |

## Alternância de visualização e contraste — 21/10/2026

A listagem simples não tinha caminho de volta para a visão padrão, e os chips de
filtro usavam `secondary`/cinza claro — o selecionado quase não se distinguia do
disponível.

- Novo `PayoutViewSwitcher` nas duas páginas, com **Padrão** e **Listagem
  simples** no mesmo grupo segmentado. O modo atual usa `bg-primary` com texto
  branco, sombra e `aria-current="page"`; o inativo fica branco com borda.
- O caminho agora é bidirecional (`/financeiro/payouts` ↔
  `/financeiro/payouts-lista`) e testado em unitário e Playwright.
- Filtros das duas visões usam **primary cheio quando ativos** e card/borda
  quando inativos, com `aria-pressed`.
- Checkboxes das ordens ganharam `accent-primary`, tamanho e opacidade de
  desabilitado explícitos.

Validação: Vitest **291 arquivos / 2.231 testes**; Playwright **5 cenários**;
`pnpm build:ci` **311,3 KiB gzip**.

### Deploy do switcher — 21/10/2026

| Item | Resultado |
| --- | --- |
| Release promovida | `bd2eba37b8a34868c10302eb592edbde8439b1e7` |
| Rollback validado | `f7f02586` (copy contextual) |
| Migrations | 0 pendentes |
| Imagens | 25 por digest |
| Smoke do pipeline | gateway 200, core via gateway 200, frontend 200 |
| `env.js` | `VITE_APP_VERSION=bd2eba37...-beta` |
| Build no Docker | 312,0 KiB gzip, 91 chunks |
| Bundle publicado | “Padrão” e “Listagem simples” no chunk do switcher; “Aguardando cobertura” no chunk da tabela |
| Smoke público | `/login` 200, título “Entrar · suitee”, sem erros |
