# Proposta de UX — Aba Documentos da Esteira Digital

Pacote de proposta para reorganizar a aba **Documentos** do negócio sem remover nenhuma funcionalidade.

## Arquivos

| Arquivo | O que é |
|---|---|
| `proposta-ux-documentos.pdf` | Documento de proposta (18 páginas): diagnóstico, princípios, arquitetura, protótipo, especificação, mapa de funcionalidades, estados, plano e métricas. |
| `prototipo.html` | Protótipo navegável, autocontido. Abra no navegador. |
| `proposta.html` | Fonte HTML do PDF (para editar e regerar). |
| `assets/` | Captura original, captura anotada e screenshots do protótipo. |
| `screenshot.js`, `render_pdf.swift`, `pdf_pages.swift` | Ferramentas de build usadas para gerar screenshots e conferir o PDF. |

## Como navegar no protótipo

Abra `prototipo.html` no navegador. As interações funcionam com dados de exemplo (Lana del Rey, 7 documentos):

- **Filtros** — Todos, Pendentes, Rejeitados, Em análise, Aprovados + busca.
- **Acordeões** — clique no cabeçalho de Geral, Inquilino ou Proprietário.
- **Configurar pacotes** — abre a gaveta por escopo (aplicar, substituir, limpar).
- **Solicitar 4 documentos** — abre o lote com escopo e resumo; na parte, o botão “Solicitar 3/1” filtra a lista.
- **Menu “…” do item** — aprovar, rejeitar, solicitar, ver arquivo, remover.
- **Solicitar** em um item — abre a solicitação individual com campos avançados recolhidos.

## As três decisões da proposta

1. **A parte é o eixo.** O seletor duplicado e os três botões por parte saem do fluxo; a lista de partes concentra progresso, status e CTA.
2. **Configuração sob demanda.** Pacotes, picker e novo documento vão para uma gaveta; “Substituir” e “Limpar” viram links com confirmação de impacto.
3. **Status vira ação.** O resumo mostra 2/6, barra segmentada, chips filtráveis e o próximo passo; o badge da aba passa a contar pendências acionáveis.

## Preservação de funcionalidades

A seção 8 do PDF mapeia **24 funcionalidades** da aba atual para o novo componente, com o critério de aceite. Nenhuma ação foi removida; mudaram o lugar e o peso visual.

## Como regerar

```bash
# screenshots do protótipo (requer Playwright + Chrome)
node screenshot.js

# PDF (Chrome headless)
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --disable-gpu --no-pdf-header-footer \
  --allow-file-access-from-files --virtual-time-budget=12000 \
  --print-to-pdf="proposta-ux-documentos.pdf" "file://$(pwd)/proposta.html"
```

## Observação

Os dados do protótipo são fictícios e servem apenas para demonstrar a hierarquia. O protótipo não altera o app; a implementação depende das decisões da seção 11 e do plano da seção 10.
