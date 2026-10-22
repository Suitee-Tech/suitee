# Editor de modelos — UX do painel de variáveis

Data: 22/10/2026. Implementação do diagnóstico do painel de variáveis e da
interação com o documento.

## Entregas

| Área | Mudança |
| --- | --- |
| Cabeçalho | Título e descrição em duas linhas, título com toda a largura, `aria-label`, tooltip e foco visível. A descrição deixou de sumir em telas menores |
| Status | Um único resumo com plural correto (“1 variável identificada”); acabaram os badges duplicados “1 identificadas / No Documento 1 / Identificadas (1)” |
| Busca | `aria-label`, limpar, contagem de resultados na aba, destaque do trecho e atalho `/`; `Esc` limpa |
| Data | O construtor “Calcular data ou vencimento” só aparece sem busca ou quando o termo se relaciona a data; continua completo |
| Abas | `tablist`/`tab`/`tabpanel`, `aria-selected`, `aria-controls`, navegação por setas e contagem |
| Categorias | Acordeão com contagem, cabeçalho sticky e “Pessoas” aberta por padrão; busca expande os resultados |
| Copiar | Ação explícita sempre visível, além do clique no card; botão `Copiar código` distinto e toast orientando colar |
| Objetos/listas | Campos aninhados com copiar individual e exemplo arrastável preservado |
| Fixadas/Recentes | Persistidos em `localStorage`, com seções próprias antes do catálogo |
| Localizar | Variável identificada pode ser localizada/selecionada no documento |
| Mobile | Gaveta de variáveis com barra de abrir/fechar, altura de 55vh e recolhimento automático ao copiar |
| Desktop | Painel redimensionável (280–440 px), largura persistida, botão de recolher e botão flutuante para reabrir |
| Acessibilidade | Cards sem botão dentro de botão, foco visível, input rotulado, status `aria-live` e região `aside` nomeada |

## Funcionalidades preservadas

Re-scan, abas, clique para copiar, drag-and-drop, cálculo de datas, mapear,
alterar, localizar, importar DOCX, tela cheia e salvar continuam disponíveis.
O construtor de data e o catálogo completo não foram removidos; as categorias
apenas começam recolhidas para reduzir a densidade e o custo de renderização.

## Validação

| Verificação | Resultado |
| --- | --- |
| Vitest completo | **292 arquivos / 2.236 testes** |
| Testes novos | plural/status, busca contextual, destaque, abas acessíveis, fixar/recente |
| `pnpm lint` | Passou, incluindo piso de texto |
| `tsc --build --force` | Passou |
| `pnpm build:ci` | 311,0 KiB gzip, 91 chunks |

O beta será atualizado primeiro; produção permanece na release `43fe5fb0`.

## Deploy em beta

| Item | Resultado |
| --- | --- |
| Release | `e475c89828801b8460c2dd2ab6e5ba4cabf999ff` |
| Rollback | `43fe5fb03961f7da7d8c580ce2aca6cedeed9e7d` |
| Migrations | 0 pendentes |
| Imagens | 25 por digest |
| Smoke | gateway 200, core 200, frontend 200, webhook 403 (handler) |
| `env.js` | `VITE_APP_VERSION=e475c898...-beta` |
| Build | 311,8 KiB gzip, 90 chunks |
| Bundle | “Como usar as variáveis”, “Recentes” e “Calcular data ou vencimento” presentes |

Produção permanece em `43fe5fb0`; a validação visual é no beta.

## Ajuste de tipografia das abas — 22/10/2026

As abas `SISTEMA`/`NO DOCUMENTO` usavam `text-caption` (11 px) com caixa alta e
tracking, e “NO DOCUMENTO” quebrava em duas linhas em painéis estreitos. Passaram
a usar `text-micro` (10 px), caixa sentença (“Sistema”, “No documento”), peso
semibold e padding vertical menor; `whitespace-nowrap` impede a quebra e o
contador foi alinhado ao novo tamanho.

Validação: Vitest focado do painel **5 testes**; `pnpm lint` e `pnpm build:ci`
passaram. Deploy beta: `e994fdd8be174016d00083804e27b106a8f6e413` (rollback `e475c898`).
Build: 311,0 KiB gzip; `text-micro` e os rótulos das abas presentes no chunk
`ContractTemplates`. Smoke beta 200 e webhook 403 esperado.

### Segundo ajuste tipográfico — 22/10/2026

Mesmo a 10 px, as abas em caixa alta e bold ainda pareciam grandes ao lado do
conteúdo. O ajuste final:

- caixa sentença: **Sistema** / **No documento**;
- `font-semibold` em vez de `font-bold`;
- `tracking-normal` e `py-1.5`;
- `text-micro` (10 px) mantido, sem quebra.

Release beta: `0724d5aeede7a4a27680ceae8652d1bc3e77cb58` (rollback
`e994fdd8`); build 311,8 KiB gzip.
