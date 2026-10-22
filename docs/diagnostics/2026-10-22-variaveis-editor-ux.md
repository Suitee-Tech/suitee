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
