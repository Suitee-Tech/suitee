# Wave 1A — navegação acessível e títulos de rota

Data: 21/10/2026. Complemento do [diagnóstico de UX](2026-10-21-consistencia-qualidade-ux.md)
e da [Onda 0](2026-10-21-onda-0-implementacao.md).

Escopo: **P2-02** (skip link, título por rota e drawer mobile) e as duas pendências
diretamente ligadas da Onda 0 (navegação interna de Configurações e remoção de item de
checklist). Nenhuma tela foi redesenhada e nenhuma rota ou permissão foi alterada.

---

## Entregas

| Item | Mudança | Arquivos |
| --- | --- | --- |
| Skip link | “Ir para o conteúdo” é o primeiro foco do admin e leva ao `<main id="admin-content" tabIndex={-1}>`, com indicador de foco visível | `apps/admin/Layout.tsx` |
| Título por rota | Componente `RouteTitle` sincroniza `document.title`; mapa cobre admin, portal, rotas dinâmicas, financeiro e 404 | `shared/components/RouteTitle.tsx`, `shared/lib/documentTitle.ts`, `AdminRoot`, `PortalRoot` |
| Drawer mobile | Hambúrguer nomeado com `aria-expanded`/`aria-controls`; ao abrir, foco vai ao botão “Fechar menu”; Tab/Shift+Tab ficam presos no menu; Escape fecha e devolve o foco; sidebar fechada fica `inert`/`aria-hidden`; conteúdo fica inerte enquanto o menu está aberto | `apps/admin/Layout.tsx` |
| Configurações | `useBlocker` impede navegação para outra rota com edições pendentes e abre “Sair sem salvar?”; cancelar permanece, confirmar navega | `shared/pages/Settings.tsx` |
| Checklist da esteira | Remover item deixa de ser imediato e passa pelo `ConfirmDialog` existente; erro mantém o diálogo aberto | `features/esteira/components/esteira/DocumentationTab.tsx` |

### Regras que ficaram explícitas

- A sidebar fechada no mobile **não participa da ordem de tabulação** (`inert`); antes o
  primeiro Tab caía em links fora da tela.
- O foco do menu é preso entre o primeiro e o último controle; o último Tab volta ao
  “Fechar menu”, e Shift+Tab no primeiro vai ao último.
- Ao fechar por Escape, overlay ou navegação, o foco volta ao hambúrguer quando ele ainda
  está visível. Ao passar para desktop, o drawer fecha e a sidebar vira permanente.
- O skip link usa `z-[60]`: acima da sidebar e do header, abaixo da camada de diálogo — a
  escala de camadas (`layers.test.tsx`) continua válida.
- Títulos dinâmicos usam contexto (“Detalhes do lead”, “Detalhes do imóvel”), sem inventar
  nome de registro que o shell ainda não carregou.
- O bloqueio de Configurações usa `useBlocker` do data router; o `beforeunload` existente
  continua cobrindo recarga e fechamento de aba.

---

## Validação

| Verificação | Resultado |
| --- | --- |
| `pnpm lint` | Passou |
| `vitest run` completo | **283 arquivos / 2.181 testes** passaram |
| `documentTitle.test.ts` | Rotas administrativas, dinâmicas, portal, financeiro, 404 e sufixo |
| `RouteTitle.test.tsx` | Título inicial e troca de rota |
| `Settings.tabs.test.tsx` | Troca de aba + navegação bloqueada, cancelar e sair |
| `playwright` — navegação | 3 cenários: título por rota, skip link e drawer (foco, trap, Escape, retorno, `inert`) |
| `playwright` — regressões da Onda 0 | 5 cenários: estados de Leads e geometria de Imóveis |
| `pnpm build:ci` | Passou; **310,7 KiB gzip** iniciais, 91 chunks, limite agregado de 400 KiB |

Não houve deploy nesta etapa. A release de beta continua na SHA `790dc4d2` até uma nova
promoção.

## O que foi preservado

- Todos os links, grupos, permissões e o comportamento de recolher/expandir a sidebar.
- A navegação por rotas e o botão voltar das telas; o bloqueio só interfere quando há
  alterações não salvas em Configurações.
- O salvamento por aba e o `beforeunload` da Onda 0.
- O fluxo de substituir/limpar checklist, que já usava o mesmo `ConfirmDialog`; a remoção
  individual agora usa o mesmo caminho.

## Próximos incrementos

1. **P2-06 — copy**: lint de acentuação/jargão e correção das strings de Configurações,
   ErrorFallback, Audit Trail e formulários.
2. **P2-03 — formulários**: labels/erros/obrigatoriedade em Configurações e depois em
   Leads/Financeiro.
3. **P2-04 — contraste/white-label**: foreground de status e `--primary-text` no tema claro.
4. **P2-01 — PageHeader**: contrato compartilhado e migração das 10 telas principais.

A validação autenticada do beta foi informada como concluída pelo responsável antes desta
onda; ela não foi reproduzida por esta auditoria.
