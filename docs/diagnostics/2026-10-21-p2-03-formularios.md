# P2-03 — labels, erros e obrigatoriedade nos formulários

Data: 21/10/2026. Quarto incremento da [Wave 1](2026-10-21-consistencia-qualidade-ux.md),
depois da [Onda 0](2026-10-21-onda-0-implementacao.md), da
[Wave 1A](2026-10-21-wave-1a-navegacao.md) e do [P2-06](2026-10-21-p2-06-copy.md).

Escopo desta entrega: primitivas de formulário, Configurações e o formulário de
criação de Lead. Os modais crus de Locação/Financeiro ficam identificados para o
próximo passo; os formulários que já usam `TextField`/`DateField`/`MoneyField`
receberam a melhoria pelas primitivas.

---

## Entregas

| Área | Mudança |
| --- | --- |
| `FormLabel` | marcador de obrigatório com `aria-hidden`, label associado ao controle |
| `FormControl` | `aria-required` propagado ao input; `aria-invalid`/`aria-describedby` continuam vindo do `FormMessage` |
| `FormMessage` | erro com `role="alert"` para ser anunciado, não só lido ao focar |
| Configurações — `FieldRow` | descrição com `id` e `aria-describedby`; obrigatório visível e no controle |
| Configurações — `SettingsInput` | `aria-label`, `aria-required`, `aria-invalid`, descrição + erro associados; erro com `role="alert"` |
| Configurações — `SettingsSelect` / `Toggle` | nome e descrição associados; erro do select anunciado |
| Empresa / Perfil / Portal | labels explícitos, `aria-label` onde o label visual não é `htmlFor`, obrigatoriedade e erros; modal de senha com labels, `autoComplete` e erro anunciado |
| Leads | nome, e-mail, telefone, orçamento, imóvel, status, origem e corretor com `id`/`htmlFor`, `aria-required`, `aria-invalid`, `aria-describedby` e erros `role="alert"` |

### Decisão importante: validação continua no zod

Os campos obrigatórios de Lead usam `aria-required`, **não** o atributo nativo
`required`. O formulário é validado por `react-hook-form` + `leadSchema`; colocar
`required` nativo faria o navegador bloquear o submit antes de o zod renderizar a
mensagem específica, mudando o comportamento existente. A regra de negócio não
foi alterada.

### O que foi preservado

- Mensagens e regras de validação existentes (nome com sobrenome, telefone com
  DDD, e-mail, CNPJ/CEP etc.).
- Todos os fluxos de salvar, cancelar, trocar aba e sair sem salvar.
- Nenhuma rota, permissão, chave de API ou payload foi alterado.
- O `*` visual continua; agora o asterisco é `aria-hidden` e a obrigatoriedade
  vai no controle via `aria-required`.

---

## Validação

| Verificação | Resultado |
| --- | --- |
| `pnpm lint` | Passou; **11 testes de tooling**; design system sem regressão |
| `tsc --build --force --noEmit` | Passou |
| Vitest completo | **284 arquivos / 2.184 testes** passaram |
| Testes novos | `_shared.test.tsx` (3) cobre label, descrição, obrigatório e erro de input/select/switch |
| Playwright — Configurações/Aparência | 9 cenários passaram |
| Playwright — Novo Lead | 22 cenários passaram, incluindo `aria-required`/`aria-invalid`/`aria-describedby` no erro de nome |
| `pnpm build:ci` | Passou; **310,7 KiB gzip**, 91 chunks |

### Correções de fixture encontradas no caminho

O cenário de falha 500 do Novo Lead usava `name: "Erro 500"`, que o schema
rejeita por conter números; passou a usar um nome válido. A expectativa de nome
curto foi alinhada à mensagem real (`Nome muito curto (mínimo 2 caracteres)`).
O mock de termos do Novo Lead foi atualizado para `2.0`. Nenhuma dessas
correções esconde falha de produto.

---

## O que fica para o próximo passo

1. **P2-03b — Locação/Financeiro crus**: `RentalCreateModals` ainda tem
   `<input>`/`<select>`/`<textarea>` com labels visuais sem associação e erros
   sem `role="alert"`; aplicar o mesmo contrato.
2. **P2-04 — contraste/white-label**: foreground de status e `--primary-text` no
   tema claro.
3. **P2-01 — PageHeader** compartilhado.

## Deploy em beta — 21/10/2026

| Item | Resultado |
| --- | --- |
| Release promovida | `9b4b27a8109a2a8c43535ff59516b58bed0affb1` |
| Rollback validado | `18ad2abe` (P2-06) |
| Migrations | 0 pendentes no preflight e no verify |
| Imagens | 25 por digest no manifesto |
| Rollout | 15 serviços trocados com gêmeo pronto; infraestrutura reconciliada |
| Smoke do pipeline | gateway 200, core via gateway 200, frontend 200 |
| `current-sha` remoto | Igual à release |
| `env.js` | `VITE_APP_VERSION=9b4b27a8...-beta` |
| Build no Docker | 311,5 KiB gzip iniciais, 91 chunks |
| Bundle publicado | chunks de Leads e Settings com `aria-required`, `aria-invalid` e `aria-describedby` |
| Smoke público | `/login` 200, título “Entrar · suitee”, sem erros de console |

As jornadas autenticadas de Configurações, Aparência e Novo Lead foram cobertas
pelos 31 cenários Playwright locais; não foram repetidas com sessão real nesta
promoção.
