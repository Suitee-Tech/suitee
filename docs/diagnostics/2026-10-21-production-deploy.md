# Deploy de produção — 21/10/2026

Primeira publicação em produção de toda a onda de UX (Onda 0, P2-01…P2-08 e
P3), incluindo a correção de copy de Ordens de pagamento.

| Item | Resultado |
| --- | --- |
| Release promovida | `189358f91c0bb104298287d40657f863c3427392` |
| SHA anterior / rollback | `9851b1980477218cd02da98c6218ae77b2a09f77` |
| Migrations | 0 pendentes no preflight e no verify; ledger reconciliado |
| Imagens | 25 por digest no manifesto |
| Rollout | 15 serviços trocados com gêmeo pronto; frontend canônico recriado |
| Smoke do pipeline | gateway 200, core via gateway 200, frontend 200 |
| `current-sha` remoto | Igual à release |
| `previous-sha` remoto | Igual ao SHA anterior |
| `env.js` | `VITE_APP_VERSION=189358f9...-prod` |
| Build no Docker | 312,0 KiB gzip, 91 chunks |
| Smoke público | `/login` 200, título “Entrar · suitee”, sem erros de console |

## Verificação do bundle em produção

- “Contratos de locação” e “Tentar novamente” no chunk principal.
- “Padrão” e “Listagem simples” no chunk `PayoutViewSwitcher`.
- “Aguardando recebimento da venda” e “Cobertura pelo recebimento da venda” no
  chunk `PayoutOrderTablePage`.

## Conteúdo publicado

- Contratos de página (`PageHeader`), formulários e estados de carregamento.
- Contraste claro/escuro e foco.
- Tabelas responsivas, incluindo Cobranças e Repasses agrupados.
- `PageState` e normalização de erros de API.
- Menu Financeiro colapsável com affordance explícita.
- Rótulos de menu alinhados e piso de texto de 11 px.
- Ordens de pagamento com copy de venda × locação e alternância de visualização
  com contraste.

Produção não teve alteração de backend nem de schema nesta release; o banco
remoto já estava atualizado.
