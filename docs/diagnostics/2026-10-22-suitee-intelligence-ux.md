# Suitee Intelligence — consistência visual e UX

Data: 22/10/2026. Implementação da proposta de UX do painel de inteligência,
mantendo streaming, histórico, ferramentas, ações e sugestões.

## Entregas

| Área | Mudança |
| --- | --- |
| Cabeçalho | Status curto “Conectada/Desconectada”, contagem de ferramentas secundária, marca menor e uma única animação de status |
| Mobile | Ações em alvos de 32 px, título truncável, status sem caixa alta e sem quebra desnecessária |
| Leitura | Conversa centralizada em `max-w-3xl`; composer alinhado à mesma largura |
| Estado vazio | Welcome/sugestões só aparecem quando `messages.length === 0`; nunca depois de uma resposta ou histórico |
| Tipografia | Títulos, parágrafos, listas e código do Markdown com hierarquia explícita, usando tokens |
| Tabelas Markdown | Desktop mantém a tabela; mobile vira cards “rótulo: valor”, com caption acessível |
| Resultados JSON | Colunas traduzidas (`Título`, `Nome`, `Status`, `Cadastro`), paths internos ocultos e ação “Abrir” |
| Status | Badges de status localizados (`Pendente`, `Pago` etc.) e cores por tokens |
| IDs | UUIDs truncados com valor completo no `title`; paths não aparecem como texto |
| ActionCard | Rótulos conhecidos traduzidos; schema bruto continua disponível em “Editar” |
| Ferramentas | Nome amigável no badge, sem `snake_case` |
| Acessibilidade | `role="log"`, `aria-live`, `aria-busy`, `inert` no painel fechado e captions |
| Design system | Removidos `text-[11px]`, `emerald-*`, `rgb(...)` e bordas de status cruas |

## O que foi preservado

- Histórico, nova conversa, expandir/fechar.
- Streaming, parar geração, retry e mensagens de erro.
- Sugestões contextuais e ferramentas da tela.
- Comandos `/`, Enter/Shift+Enter e atalhos.
- Tabelas, links, cópia, navegação por `open_path`.
- Action cards, confirmação e execução.
- Blocos `suitee_cards`, Markdown e conteúdo bruto em “Editar”.

## Limites conhecidos

- Uma tabela Markdown pode conter um path interno em texto literal; o
  `JsonTable` oculta os paths estruturados. A correção definitiva é o backend
  devolver `suitee_cards`/campos semânticos em vez de `path`.
- Evidências continuam no corpo; o colapso automático exigiria um contrato
  estruturado da resposta.
- A tabela mobile em cards é gerada a partir do Markdown; tabelas muito
  irregulares podem perder alinhamento, mas não conteúdo.
- O painel continua sem e2e visual autenticado; os novos componentes de tabela
  têm testes unitários.

## Validação

| Verificação | Resultado |
| --- | --- |
| Vitest completo | **295 arquivos / 2.243 testes** |
| Testes novos | tabela Markdown responsiva, caption e JsonTable localizado/sem paths |
| `pnpm lint` | Passou |
| `pnpm build:ci` | 311,0 KiB gzip |
| Deploy | pendente no beta |

Produção permanece em `cc7358a1`; o beta será atualizado primeiro.

## Deploy em beta

| Item | Resultado |
| --- | --- |
| Release | `ff6253d1d5ce407682361b931d0dd6b321b5b57f` |
| Rollback | `cc7358a1` |
| Migrations | 0 pendentes |
| Imagens | 25 por digest |
| Smoke | gateway 200, core 200, frontend 200, webhook 403 esperado |
| `env.js` | `VITE_APP_VERSION=ff6253d1...-beta` |
| Build | 311,7 KiB gzip, 90 chunks |
| Chunk AIChat | contém “Conectada”, “Título”, “Resultados da consulta”, “Tabela da resposta” e `overflow-x-auto` |

Produção permanece em `cc7358a1`; a validação é no beta.

## Correção de abertura do painel — 22/10/2026

A abertura no desktop usava um painel `absolute` dentro do flex, enquanto o
`aside` reservava a largura. Em combinação com a transição de 700 ms, o
conteúdo podia aparecer deslocado/cortado na captura.

- Desktop: painel entra no **fluxo flex** (`md:static`), sem overlay sobre a
  largura reservada;
- Mobile: continua `fixed` em tela cheia;
- Transição reduzida de 700 ms para **300 ms**;
- E2E novo em 1722×962 e 390×844 valida cabeçalho, composer, fechamento e
  ausência de overflow da página.

### Deploy da correção de layout — 22/10/2026

- Release beta: `3a3a959eaec42bbf3ad1334d41842273d5126f2d`.
- Rollback: `ff6253d1`.
- `env.js` em beta confirma a release; `current-sha` e `previous-sha`
  confirmados no host.
- A conexão SSH caiu após o rolling update, mas a release já estava promovida;
  smoke público respondeu 200.

### Painel como overlay fixo — 22/10/2026

A versão em fluxo flex ainda podia ser afetada pelo scroll/foco do conteúdo
quando o painel abria em rotas longas. O painel passou a ser um **overlay
fixed**, abaixo do header (`top-16`), com altura explícita até o fim da tela:

- não reserva largura no flex nem desloca o conteúdo da página;
- não participa do scroll do documento;
- desktop: 400/600 px à direita;
- mobile: tela cheia;
- header e composer ficam sempre dentro do viewport.

### Deploy do overlay fixo — 22/10/2026

- Release beta: `4cf059eeb995c32490e64df396aac9a5fe5d8f18`.
- Rollback: `3a3a959e`.
- `env.js` e `current-sha` confirmados no beta; HTML 200.
- E2E de layout em 1722×962 e 390×844 passou antes do deploy.

## Produção — 22/10/2026

| Item | Resultado |
| --- | --- |
| Release | `99c19d260ed4074ed1576d3e134f5bdbb6810f1e` |
| Rollback | `cc7358a1` |
| Migrations | 0 pendentes; ledger reconciliado |
| Imagens | 25 por digest |
| Smoke | gateway/core/core-via-gateway 200; webhook 403 esperado |
| `env.js` | `VITE_APP_VERSION=99c19d26...-prod` |
| Build | 311,8 KiB gzip |
| AIChat chunk | contém painel fixo, “Conectada”, “Título”, “Tabela da resposta” e “Resultados da consulta” |

O pacote publicado inclui cabeçalho compacto, largura de leitura, estado vazio
corrigido, tabelas responsivas, resultados localizados, acessibilidade e o
painel em overlay fixo abaixo do header.

## Correção de tabelas e links — 22/10/2026

### Tabelas no mobile

As células customizadas do ReactMarkdown (`td`/`th` eram componentes de
função) não eram reconhecidas pelo parser de cards; o desktop aparecia, mas os
cards mobile ficavam vazios. O parser agora preserva todos os filhos das linhas.

- Tabelas usam **container query**: em painel estreito (<700 px) viram cards;
  em conteúdo largo continuam tabela.
- O painel de 400 px mostra cards completos no mobile e no desktop.
- Tabelas largas deixaram de usar `min-w` fixo no painel.

### Links das ferramentas

Novo `normalizeAiPath` centraliza aliases legados antes da navegação:

- `/properties/:id` → `/imoveis/:id`
- `/transfers/:id` → `/financeiro/repasses`
- `/deals/:id` → `/esteira/deals/:id`
- `/contracts` → `/contratos`, `/documents` → `/documentos`
- `/finance/*`, `/messages`, `/calendar`, `/charges`, `/reports` etc.

Aplicado em links Markdown, `ResultCards`, `JsonTable` e ações de navegação.
URLs absolutas de `*.suitee.com.br` são convertidas para navegação interna;
links externos são preservados. O prompt do `toca-ai` também passou a listar as
rotas canônicas e proibir os equivalentes em inglês.

### Validação

- Vitest: **296 arquivos / 2.246 testes**.
- `normalizeAiPath`: 2 testes; tabela Markdown e JsonTable com aliases.
- Teste de fumaça E2E com SSE realista: cards mobile com conteúdo e link
  `/properties/...` resolvendo para `/imoveis/...` (capturas locais).
- `toca-ai`: `go test ./internal/services` passou.
- `pnpm lint` e build: passaram; **311,0 KiB gzip**.

Beta será atualizado primeiro; produção permanece em `99c19d26` até validação.

### Deploy das tabelas e links — 22/10/2026

- Release beta: `86e28ec42026d23727358d7f3072383d2befbb3e`.
- Rollback: `4cf059ee`.
- `env.js` e `current-sha` confirmados; HTML 200.
- CSS contém container queries (`@container`, `700px`); chunk AIChat contém
  `/properties` como alias normalizado, `/imoveis`, “Tabela da resposta” e
  “Resultados da consulta”.
- Produção permanece em `99c19d26` até validação no beta.

## Produção — tabelas e links — 22/10/2026

| Item | Resultado |
| --- | --- |
| Release | `59c0b647b0636443170d06ad12fc051efd230e2e` |
| Rollback | `99c19d26` |
| Migrations | 0 pendentes; ledger reconciliado |
| Imagens | 25 por digest |
| Smoke | frontend 200, gateway/core 200, webhook 403 esperado |
| `env.js` | `VITE_APP_VERSION=59c0b647...-prod` |
| CSS | container query `700px` presente |
| AIChat | alias `/properties`, rota `/imoveis` e “Tabela da resposta” presentes |

Inclui a correção dos cards mobile (células customizadas), tabelas por
container query, normalização central de rotas e orientação de rotas canônicas
no `toca-ai`.
