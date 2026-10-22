# Diagnóstico de consistência e qualidade de UX — 21/10/2026

Frontend avaliado: `toka` (React 19, Vite, Tailwind v4, Radix). Commit de referência:
`9851b198` (20/10/2026). Avaliação por amostragem orientada a risco: inventário estático,
leitura dos componentes compartilhados e das telas de maior uso, e inspeção no navegador
com API isolada em 390, 1024, 1280, 1440 e 1920 px, nos temas claro e escuro.
Fora de escopo: a landing page `suitee-lp` (superfície separada) e o backend.

Este documento não é homologação funcional nem certificação de acessibilidade. Ele
responde a uma pergunta específica: **a experiência é consistente e de qualidade suficiente
para o estágio do produto — e o que precisa mudar sem destruir o que já funciona?**

---

## Parecer executivo

**A fundação é boa; a execução é desigual.** O produto tem um design system real (tokens
semânticos, tema por tenant com contraste calculado, primitivas de diálogo, formulário,
botão e confirmação), um portal com shell exemplar e um build dentro do orçamento. O que
falha não é a base visual: é a **repetição de decisões de experiência em 60+ telas** —
cabeçalhos, estados, cópia, confirmações e navegação — sem um contrato executável que
obrigue cada tela a se comportar como as outras.

Três riscos justificam ação imediata: **perda silenciosa de edições em Configurações**,
**exclusões irreversíveis sem confirmação** e **falha de leitura que se disfarça de vazio
ou de zero**. Nenhum exige reescrita. Todos são corrigíveis com mudanças localizadas e
testes de aceite claros.

| Dimensão | Estado | Leitura |
| --- | --- | --- |
| Tokens, tema e identidade visual | **Forte** | Cores semânticas, tipografia e contraste por tema existem e são usados; dívida concentrada em 128 arquivos (cor ou tipografia) |
| Componentes compartilhados | **Forte na base, fraca na adoção** | `Button`, `fields`, `ConfirmDialog`, `dialog` e `FinancialActionPanel` são sólidos; `ResponsiveTable` tem **zero consumidores** |
| Estrutura de página e cabeçalhos | **Frágil** | 24 variações de classe para `<h1>`; admin sem cabeçalho compartilhado; quebra visual em 1024–1440 px |
| Configurações e formulários | **Frágil** | Labels visuais sem associação; troca de aba descarta edições; comissões aceitam defaults após falha |
| Estados de carga, vazio e erro | **Frágil** | Erro vira vazio em várias telas; 3 spinners concorrentes; skeletons existentes inalcançáveis |
| Navegação e arquitetura da informação | **Adequada no portal, frágil no admin** | 32 itens de menu, 13 visíveis a 900 px; “Locação” abre uma tela chamada “Contratos”; título do documento nunca muda |
| Microcopy | **Frágil** | Acentuação ausente em telas centrais, jargão em inglês, pontuação de toasts sem padrão |
| Acessibilidade | **Frágil** | 468 ocorrências legadas no lint; 261 labels sem associação; contraste de status abaixo de AA; menu mobile inacessível por teclado |
| Responsividade | **Adequada com rupturas** | Shell mobile funciona; KPIs empilham em 1 coluna; tabelas de 1.000 px; CTA cortado em 1280 |
| Desempenho percebido | **Forte** | 308,4 KiB gzip iniciais, 92 chunks, dentro do orçamento de 400 KiB; rotas lazy |

**Conclusão:** manter a base e a arquitetura; padronizar a camada de experiência com
contratos pequenos, verificáveis e aplicados por jornada. A recomendação não é “refazer o
frontend”, é **parar de recriar a mesma decisão em cada tela**.

**Resultado:** 5 achados P1, 8 P2 e 8 P3, com evidência de código ou de comportamento
para todos os P1.

---

## O que está funcionando e deve ser preservado

1. **Shell do portal do cliente** — `PortalPage`, `PortalPageHeader`, skip link, `<main>`
   focável, navegação inferior com `aria-current` e estados `Loading/Empty/Error`
   unificados em `PortalState`. É a referência interna de qualidade.
2. **Tema e contraste por tenant** — `ThemeContext` + `themeContrast.ts` escolhem
   `--primary`, `--primary-foreground` e `--primary-text` por contraste medido; modo escuro
   é tratado por tokens, não por remendos. O modo escuro inspecionado está coerente.
3. **Primitivas de interação** — `Button` com `loading`, `aria-busy` e `loadingText`;
   `ConfirmDialog` com trava de duplo envio, duplo confirm e erro inline; `fields.tsx` com
   `FormField`/`FormMessage`; diálogos Radix com trap, Escape e retorno de foco.
4. **Painel financeiro padronizado** — `FinancialActionPanel` concentra coleta de dados,
   rodapé fixo, erro com `role="alert"` e safe-area; `ConfirmDialog` fica reservado à
   confirmação crítica.
5. **Recuperação de erro de rota** — `RouteErrorFallback` recarrega em chunk obsoleto;
   `ErrorBoundary` reporta erro e permite tentar novamente.
6. **Orçamento e disciplina de build** — 308,4 KiB gzip iniciais (92 chunks), abaixo do
   limite agregado de 400 KiB; rotas e editor/PDF carregados sob demanda. O diagnóstico
   anterior media 944 KiB: a evolução é real e deve ser mantida.

---

## O que mudou desde o diagnóstico de 26/09

Verificado no código atual, não presumido:

| Item anterior | Situação em 21/10 |
| --- | --- |
| FUNC-02 (exportação/teste anunciando sucesso sem operação) | **Corrigido**: `UnavailableSetting` explícito em Geral e Notificações |
| UX-01/03 (exclusão de mensagem e `window.confirm`) | **Corrigido no escopo do chat**; porém restam 3 `confirm()` nativos sem `window.` (ver P1-02) |
| UX-02 (foco do recibo) | **Corrigido**: `ChargeReceiptModal` usa `Dialog` compartilhado |
| PERF-01 (JS inicial) | **Corrigido**: 944 → 308,4 KiB gzip |
| FUNC-01 (documentos limitados a 1.000) | **Corrigido**: `Documents.tsx:205` usa `collectPages` |
| FUNC-03 (configurações após falha) | **Parcial**: Geral/Notificações usam `useSettingsLoad`; **Comissões não** (P1-05) |
| CODE-02 (arquivos grandes) | **Pendente**: 23 arquivos acima de 1.000 linhas |

---

## Achados P1 — risco de perda, operação errada ou bloqueio

### P1-01 · Configurações descarta edições ao trocar de aba e o Salvar não dá retorno

**Evidência:** `toka/src/shared/pages/Settings.tsx:161-169` monta **apenas a aba ativa**
(o unmount perde o estado local). `:45-57` salva somente `tabRef.current`, que aponta para
a aba recém-montada. `:109-126` mantém o badge “Alteracoes nao salvas” e o botão habilitado.
Comportamento reproduzido no navegador (evidência em
`evidence/2026-10-21-ux/behavior-checks.txt`): editar “Nome Completo” → trocar para
“Empresa & Equipe” → clicar em Salvar → **0 requisições de escrita, nenhum toast**, e o
valor editado desaparece ao voltar para “Meu Perfil”.

**Impacto:** perda silenciosa de trabalho. O usuário acredita ter salvo porque o botão
estava habilitado; a edição já não existe. Em Configurações, isso inclui dados da empresa,
aparência e permissões.

**Aceite:** rascunhos por aba **ou** confirmação “descartar alterações?” ao trocar; Salvar
persiste todas as abas sujas (ou fica desabilitado quando a aba ativa não tem alteração);
teste editar → trocar → voltar e editar → trocar → salvar, com verificação de rede.

### P1-02 · Exclusões irreversíveis sem confirmação — e “Arquivar” executa DELETE

**Evidência:** `toka/src/features/esteira/pages/Esteira.tsx:492-498` dispara
`deleteDeal(deal.id)` no clique; `:692-700` mapeia **“Arquivar Negócio” para o mesmo
`onDelete`**. `EsteiraDealPipelineContext.tsx:144-153` só emite toast, depois do DELETE.
`toka/src/shared/pages/Documents.tsx:336-352` e `:789` excluem documento no clique, sem
confirmação. Restam `confirm()` nativos em `ContractTemplates.tsx:388` e `:596` e
`Regua.tsx:52`; o verificador de design só procura `window.confirm`
(`scripts/check-design-system.mjs:7`), por isso não os enxerga.

**Impacto:** um clique acidental em um card da esteira ou no ícone de lixeira apaga um
negócio ou documento. “Arquivar” sugere reversibilidade, mas executa exclusão. Nas telas
com `confirm()` nativo, a experiência quebra o padrão visual e não oferece estado pendente
nem erro contextual.

**Aceite:** toda ação destrutiva passa por `ConfirmDialog`/`useConfirmAction`; “arquivar”
vira soft-delete ou ação distinta; cancelar não faz requisição, confirmar faz exatamente
uma; o gate passa a detectar `confirm(` sem `window.` e `AlertDialog` usado como formulário.

### P1-03 · Falha de leitura vira vazio, zero ou “não encontrado”

**Evidência:** `toka/src/apps/admin/Leads.tsx:429-444` decide o estado vazio apenas por
`leads.length`; `LeadsContext.tsx:16-31` não expõe `loading/error`, e a busca só emite toast
(`:381`). Resultado: base cheia aparece como “Sua base de leads está vazia” no primeiro
carregamento e após 500/timeout, com CTA para criar lead (risco de duplicidade).
O padrão se repete: `PropertyDetails.tsx:259-272` transforma 500 em “Imóvel não encontrado”;
`ContractDetails.tsx:179-182` faz `setCharges([])` e exibe “Nenhuma cobrança emitida”;
`Dashboard.tsx:75-114` engole erro e imprime `0` em comissões; `Messages.tsx:546-559`
retorna `[]` e mostra conversa vazia; `Chamados.tsx:39-49` idem.

**Impacto:** o usuário conclui que não há dados e recria registros, ou toma decisão
financeira sobre um zero que é falha de rede. É o achado com maior potencial de dano
operacional depois da perda de edições.

**Aceite:** toda consulta tem quatro estados explícitos (`loading`, `error`, `empty`,
`success`); 404 → “não encontrado”, 5xx/timeout → erro com retry, vazio só após sucesso.
Teste com resposta atrasada e 500 em cada tela crítica (Leads, Imóveis, Contratos,
Cobranças, Mensagens, Chamados).

### P1-04 · Cabeçalho de Imóveis quebra em larguras de notebook e corta o CTA

**Evidência:** `toka/src/shared/pages/Properties.tsx:129-200` coloca título, busca, dois
segmentados e três ações na mesma linha flex, sem `min-w-0`/`flex-wrap` no bloco de título.
Medição no navegador: o `<h1>` tem **96 px de altura (3 linhas) e 91–111 px de largura** em
1024, 1280 e 1440 px; só em 1920 px volta a uma linha. Em 1280 px o botão “+ Novo Cadastro”
é **cortado na borda direita** da viewport.

![Cabeçalho de Imóveis em 1280 px: título em 3 linhas e CTA cortado](evidence/2026-10-21-ux/screenshots/properties-header-1280.png)

**Impacto:** o título mais importante da tela vira uma coluna ilegível e a ação primária
fica parcialmente inacessível — em resoluções comuns de notebook, não em um canto extremo.

**Aceite:** título em no máximo 2 linhas e CTA inteiro em 1024/1280/1440; sem overflow
horizontal; regressão visual nesses três viewports.

### P1-05 · Comissões: falha de leitura exibe defaults e o Salvar pode sobrescrever regras reais

**Evidência:** `toka/src/shared/pages/Settings/CommissionTab.tsx:59-67` faz
`get().catch(() => null)` e `get().catch(() => [])` com o comentário “Silently degrade”;
o formulário nasce com `DEFAULT_SETTINGS` e regras vazias. `:91-114` envia
`tenantFinancialSettingsService.update(...)` e `buildCommissionRulesPayload(rules)`.
`Settings.tsx:45-57` habilita o Salvar global após qualquer edição.

**Impacto:** um GET transitório falho mostra venda 6%, locação 100% e taxa 10% (valores padrão) e distribuição zerada; o operador
ajusta um campo e grava, substituindo as regras reais de comissão. É configuração
financeira, não preferência cosmética.

**Aceite:** comportamento *fail-closed* como `useSettingsLoad`/`PermissionsTab`: erro
persistente com retry, Salvar bloqueado enquanto a leitura não estiver completa; teste 500
no GET → nenhum PUT; retry carrega os valores reais.

---

## Achados P2 — consistência sistêmica

### P2-01 · Cada tela inventa seu cabeçalho, seu diálogo e seu painel

**Evidência:** 48 arquivos declaram `<h1>`, com **24 combinações de classe** diferentes
(`text-lg`, `text-xl`, `text-2xl`, `text-3xl`, `text-section`; com e sem `tracking-tight`,
`text-foreground`, `flex items-center gap-2`). Não existe `PageHeader` no admin; o portal
tem `PortalPageHeader`. Convive com **9 larguras de `DialogContent`** (`max-w-md` a
`max-w-6xl` e `max-w-[720px]`) e **três famílias de painel lateral**
(`FinancialActionPanel`, `ExpandableSidePanel`, `Sheet`). Exemplos de ruído na mesma tela:
Mensagens tem duas buscas empilhadas e dois botões “+” (`Messages/ChannelSidebar.tsx:120,130`); a lista
de Leads tem três CTAs equivalentes para criar lead (header global, header da página e
estado vazio).

**Impacto:** a sensação de produto único se perde; quem aprende uma tela não transfere o
aprendizado. Mudanças de estilo exigem tocar dezenas de arquivos.

**Aceite:** `PageHeader` compartilhado (título, subtítulo, ações, voltar opcional) adotado
nas 10 telas principais; 3 larguras canônicas de diálogo; uma família de painel por caso de
uso; uma única busca e uma única ação primária por tela.

### P2-02 · Navegação mobile inacessível por teclado; admin sem skip link e sem título de rota

**Evidência:** `Layout.tsx:141-147` esconde a sidebar só com `-translate-x-full`, sem
`inert`/`aria-hidden`; `:201-204` mantém 32 `NavLink` no DOM. O botão hambúrguer
(`:293-299`) não tem `aria-label`, `title` nem `aria-expanded`. O `<main>` (`:503`) não tem skip link antes dele.
Reproduzido: com o menu fechado em 390 px, o primeiro Tab entra em links em `x=-244`
(Painel, Leads, Roleta…); ao abrir, o foco continua no botão; Escape **não** fecha o menu.
Todas as rotas mantêm `document.title = "suitee - Gestão Imobiliária Inteligente"`
(0 ocorrências de `document.title` em `src`). O portal faz certo: skip link, `<main>`
focável e `aria-current` (`PortalLayout.tsx:11-19`).

**Impacto:** usuários de teclado/leitor de tela atravessam dezenas de links invisíveis antes
do conteúdo; não há como sair do menu pelo teclado; todas as abas do navegador têm o mesmo
nome (WCAG 2.4.1 e 2.4.2).

**Aceite:** menu fechado `inert`/`aria-hidden`; aberto com trap, Escape e retorno de foco;
hambúrguer nomeado e com `aria-expanded`; skip link no admin; título por rota.

### P2-03 · Formulários: rótulo, erro e obrigatoriedade são visuais, não acessíveis

**Evidência:** levantamento lexical em 449 `<label>`: 128 com `htmlFor`, 60 implícitos e
**261 sem associação**. A própria tela de Configurações usa `<label>` sem `htmlFor` e
`SettingsInput` sem `id` (`ProfileTab.tsx:251-252`); clicar no rótulo não foca o campo e o
leitor de tela anuncia “caixa de edição” sem nome. `fields.tsx:56-58` desenha o asterisco
de obrigatório sem `required`/`aria-required`. Erros de login não têm `role="alert"`
(`Login.tsx:615-620`). O baseline de lint registra 59 ocorrências — **subestima** o
problema porque só cobre parte dos padrões.

**Impacto:** formulários são o principal meio de operação do produto; sem nome e sem erro
anunciado, a experiência degrada para quem usa teclado ou leitor de tela, e o clique no
rótulo (hábito comum) não funciona.

**Aceite:** todo controle visível tem nome acessível; erro com `aria-describedby` e
`role="alert"`; obrigatório exposto; Configurações migrada para `fields.tsx`; teste com
`getByLabel` em todos os campos das telas críticas.

### P2-04 · Contraste de status e marca clara do tenant

**Evidência:** tokens em `styles/tailwind.css:133-134`; cálculo WCAG: branco sobre
`--status-ok` = **3,97:1** (abaixo de 4,5), branco sobre `--status-warning` = **2,14:1**,
`text-primary-200` sobre `--primary` = **≈2,6:1**. Usos reais: badge de compatibilidade
(`MatchedPropertiesCard.tsx:135-140`), botão “Aceitar Contraproposta”
(`ProposalTab.tsx:266`) e subtítulo do login do portal (`PortalLogin.tsx:112-119`).
Além disso, `--primary-text` só é aplicado no escuro (`.dark .text-primary`,
`dark-mode.css:355-357`): uma marca clara (ex.: amarelo) mantém `text-primary` igual a
`--primary` no tema claro, com contraste próximo de 1,4:1 sobre o card branco, em ~1.000 usos.

**Impacto:** texto pequeno de status e CTA fica ilegível para baixa visão; o white-label
falha justamente para marcas claras, um cenário comercial real.

**Aceite:** `--status-warning` sempre com `--status-warning-foreground` (6,79:1); escurecer
`--status-ok` ou usar foreground escuro; aplicar `--primary-text` também no claro; teste de
contraste por modo e por cor de marca, incluindo marcas claras.

### P2-05 · Tabelas não são responsivas na prática

**Evidência:** `shared/ui/responsive-table.tsx` existe, tem fallback de cards e `scope="col"`
— e **não tem nenhum consumidor**. Em contrapartida, 40 arquivos usam `<table>` cru; 35 são
telas/componentes de produto. `RentalListView.tsx:277` fixa `min-w-[1000px]` dentro de
`overflow-x-auto`; apenas 4 de 47 tabelas têm nome acessível e 18 de 253 `<th>` têm `scope`
(levantamento lexical). Em 390 px, a tabela de locação vira rolagem horizontal em vez de
cards.

**Impacto:** no celular, o usuário precisa arrastar horizontalmente para ler valores e
ações; a leitura por leitor de tela perde a relação coluna/valor.

**Aceite:** adotar `ResponsiveTable` (ou card mobile equivalente) nas 8 tabelas de maior
uso; `caption`/`aria-label` e `scope`; teste em 360/390 sem overflow de página.

### P2-06 · Microcopy sem acento, em inglês e sem padrão

**Evidência:** levantamento lexical encontrou 89 linhas candidatas com palavras portuguesas sem acento; as amostras confirmadas incluem telas
centrais: `Settings.tsx:52,103,105` (“Configuracoes”, “parametrizacoes”, “preferencias”),
`_constants.ts:40-45` (“Aparencia”, “Permissoes”, “Notificacoes”, “Integracoes”,
“Comissoes”), `ErrorFallback.tsx:28,51` (“Nao foi possivel carregar este conteudo”,
“Ocorreu um erro inesperado ao carregar esta pagina”), `AuditTrailPanel.tsx:76-82,296`
(“Imovel”, “Autenticacao”, “Historico”), `QualificationFormBuilder.tsx:260,274`
(“Formulario”, “padrao”), `TransactionEditModal.tsx:222,283,356` (“Descricao”,
“Manutencao”, “Salvar Alteracoes”). Mistura de idioma/jargão: “Audit Trail”, “offline”,
“tenant”, “payout”. Em 182 mensagens de sucesso únicas, a pontuação final varia (“ID
copiado” × “Cobrança criada com sucesso.”).

**Impacto:** a tela de erro global — o pior momento para parecer descuidado — é uma das
menos polidas; a inconsistência de acentuação reduz confiança e parece produto inacabado.

**Aceite:** corrigir as strings listadas; lint de copy com dicionário de palavras
sem acento e allowlist; padronizar pontuação e substituir jargão interno por linguagem de
negócio (“empresa”, “código”, “ordem de pagamento”).

### P2-07 · Estados de carga e feedback sem contrato

**Evidência:** três spinners concorrentes (`RouteLoading.tsx:3-7` com `h-screen` dentro do
`main`; `ProtectedRoute.tsx:48` com `bg-muted`; `Spinner` compartilhado) e 194 ocorrências de
`Loader2`. `CobrancasPage.tsx:162-164` mostra `<p>Carregando…</p>` e nunca chega ao
`SkeletonRow` já escrito (`CobrancasSection.tsx:457-458`); o mesmo em Repasses. Das cerca de 470
ocorrências de `toast.error`, apenas **29 chamadas em 16 arquivos** usam o normalizador
`notifyApiError`; 122 chamadas passam `err`/`message` adiante, muitas sem normalização. `RepassesSection.tsx:328-337` mostra
`toast.success` de lote mesmo quando itens falham. Estados vazios variam: Leads tem CTA,
Contratos não tem ação (`Contracts.tsx:195`), Documentos tem estado de erro e CTA de
limpar filtro — três gramáticas para o mesmo momento.

**Impacto:** o usuário não sabe se está carregando, se falhou ou se não há dados; erros
técnicos vazam (“Network Error”, timeout); lotes financeiros parecem concluídos quando não
estão.

**Aceite:** um único `PageState` (loading/empty/error) com retry; skeletons por layout
(remover gates textuais); erros normalizados com ação; lote só anuncia sucesso se todos os
itens concluírem; testes de 500/timeout em cada jornada.

### P2-08 · Arquitetura da informação e nomes de tela

**Evidência:** 32 itens de menu em 7 grupos (um sem título), **12 no grupo Financeiro**; a 900 px de altura
apenas 13 itens ficam visíveis — o grupo Financeiro começa no rodapé. “Locação” abre uma
tela cujo `<h1>` é **“Contratos”** (`RentalListView.tsx:98`), o mesmo título da rota
“Contratos” (`Contracts.tsx:143`). “Painel” abre “Olá, Ana”; “Operações” abre
“Lançamentos”; “Recuperação” abre “Gestão de Inadimplência”. Não há título de documento
por rota (ver P2-02).

**Impacto:** o usuário não encontra o financeiro sem rolar; dois destinos com o mesmo nome
são indistinguíveis no histórico e na busca; o rótulo do menu não confirma onde ele está.

**Aceite:** agrupar Financeiro em subseções ou colapsar; renomear “Locação” para “Contratos
de locação” (ou título correspondente); alinhar rótulo do menu, `<h1>` e `document.title`;
teste de navegação por teclado e por URL direta.

---

## Achados P3 — acabamento e dívida de manutenção

| ID | Achado | Evidência | Ação |
| --- | --- | --- | --- |
| P3-01 | Três CTAs equivalentes para criar lead na mesma tela | `Leads.tsx` header global + header da página + estado vazio | Uma ação primária por contexto; manter o atalho global |
| P3-02 | Ícone de alerta para “Leads Recentes” no dashboard | `Dashboard.tsx:381` (`AlertTriangle` com `text-status-warning`) | Usar ícone neutro/positivo; alerta só para risco |
| P3-03 | Quatro KPIs empilhados em 1 coluna no mobile | `dashboard-mobile.png` | Grade 2×2 em 390 px |
| P3-04 | Texto de 8–10 px em telas de operação | 153 usos de `text-[10px]`, 10 de `text-[9px]`, 1 de `text-[8px]`; tokens `text-micro`/`text-caption` já existem | Migrar para tokens; piso de 11 px em conteúdo operacional |
| P3-05 | Moeda com 0 e 2 casas na mesma jornada | `Dashboard.tsx:125-126` e `Esteira.tsx:136` (`maximumFractionDigits: 0`) × `format.ts:1-4` (2 casas) | Um formatador por contexto; centavos em financeiro |
| P3-06 | Status “offline”/“ao vivo” em inglês e minúsculas ao lado do título | `Esteira.tsx:168-169` | Copy de negócio: “Atualização em tempo real indisponível” |
| P3-07 | Duas buscas e dois “+” em Mensagens | `Messages/ChannelSidebar.tsx:120,130` | Uma busca com escopo explícito; um único criar |
| P3-08 | 23 arquivos acima de 1.000 linhas (topo: DocumentationTab 2.721, Finance 2.556, Messages 2.100, Reports 2.013, LeadRoulette 1.973) | `wc -l` em `src` | Extrair hooks de carga e subcomponentes por comportamento, com testes de fluxo |

---

## Plano de ação sem perder qualidade

A ordem abaixo é deliberada: primeiro **parar o dano**, depois **criar contrato**, só então
**migrar em escala**. Nenhuma etapa pressupõe reescrita ou troca de biblioteca.

### Onda 0 — parar o dano (1–2 dias)

| Entrega | Aceite | Dependência |
| --- | --- | --- |
| P1-01 rascunho/confirmação por aba em Configurações | Editar, trocar e salvar não perde dados; sem toast de sucesso sem escrita | Nenhuma |
| P1-02 confirmação em exclusões; separar “Arquivar” de DELETE | Cancelar = 0 requisições; confirmar = 1; lint pega `confirm(` | Nenhuma |
| P1-05 Comissões fail-closed | 500 no GET bloqueia Salvar; nenhum PUT com defaults | Padrão de `useSettingsLoad` |
| P1-03 estados explícitos em Leads/Imóveis/Contratos | 500/timeout nunca renderiza vazio; retry visível | Componente `PageState` |
| P1-04 corrigir header de Imóveis | 1024/1280/1440 sem corte; título ≤ 2 linhas | Nenhuma |

### Onda 1 — contrato de experiência (1 semana)

- `PageHeader` compartilhado e migração das 10 telas principais (P2-01).
- Skip link, título por rota, menu mobile com `inert`/trap/Escape e hambúrguer nomeado
  (P2-02).
- Labels/erros/obrigatório em Configurações e nos formulários de Leads/Financeiro (P2-03).
- Tokens de contraste corrigidos e `--primary-text` no claro (P2-04).
- Lint de copy e correção das strings de P2-06.

### Onda 2 — adoção e consistência (2–4 semanas)

- `ResponsiveTable`/cards nas 8 tabelas de maior uso (P2-05).
- `PageState` único, skeletons e normalização de erros (P2-07).
- Reorganização do menu Financeiro e alinhamento rótulo × `<h1>` × título (P2-08).
- Ajustes de P3 (CTAs duplicados, KPIs 2×2, 10 px, moeda, “offline”).

### Onda 3 — sustentação (contínuo)

- Decompor os 5 maiores arquivos por comportamento, mantendo testes de fluxo (P3-08).
- Reduzir as baselines de design/qualidade ao corrigir, sem elevá-las.
- Ampliar a matriz de browser: 360/390/768/1024/1280/1440, claro/escuro/marca clara,
  zoom 200%.

---

## Guardrails para a consistência não regredir

O projeto já tem *ratchets* melhores que a média (baseline por arquivo/regra, fronteiras de
feature, orçamento de bundle, classificação de E2E). O que falta é medir **comportamento de
experiência**, não só classes CSS:

1. **Lint de design** — incluir `confirm(` sem `window.`, `Dialog` usado como formulário,
   `AlertDialog` fora de confirmação e novos usos de paleta crua.
2. **Lint de copy** — dicionário de palavras sem acento em strings visíveis, jargão
   (`tenant`, `payout`, `ID` técnico) e pontuação de toast.
3. **Contrato de página** — toda rota admin importa `PageHeader` e define `document.title`;
   verificação por AST/teste, não por convenção.
4. **Teste de estados** — para cada consulta crítica, um teste com 500/timeout que exige
   erro + retry e proíbe vazio.
5. **Regressão visual** — snapshots de 8 telas em 360/1280/1440, claro/escuro, com revisão
   humana; o teste de 1280 teria pego P1-04.
6. **Axe por rota** — não só nos diálogos de Configurações; incluir navegação, formulários e
   tabelas.
7. **Baseline como dívida, não como certificado** — o número de 468 ocorrências é um piso
   de dívida conhecida; 261 labels sem associação mostram que o lint não cobre tudo.

---

## Validações desta execução

| Verificação | Resultado |
| --- | --- |
| Varredura estática em 710 arquivos `.ts/.tsx` (exclui `src/app` e testes) | Executada; números no corpo do relatório |
| Leitura de componentes compartilhados e ~20 telas | Executada |
| Navegador isolado (Chrome/Playwright, API mockada) | 1440/1280/1024/390, claro/escuro; telas: login, dashboard, leads, imóveis, contratos, documentos, esteira, locação, mensagens e configurações. Financeiro e Relatórios não renderizaram com o mock vazio; foram avaliados apenas por código |
| Título por rota | Confirmado: idêntico em `/leads` e `/imoveis` |
| Ordem de tabulação mobile | Confirmada: primeiro Tab em links a `x=-244` |
| Menu mobile: Escape e foco | Confirmado: não fecha e não move o foco |
| Configurações: troca de aba + Salvar | Confirmado: edição perdida, 0 escritas, sem toast |
| Cabeçalho de Imóveis | Medido: 96 px/3 linhas em 1024–1440; CTA cortado em 1280 |
| Suíte completa Vitest/Playwright | **Não executada** nesta auditoria |
| Backend real, banco, produção | **Não executados**; dados mockados |
| Leitor de tela, dispositivo físico, Safari, zoom 200% | **Não executados** |

Os dados mockados permitem avaliar shell, hierarquia, estados vazios e layout, mas não
densidade com dados reais, performance de listas grandes ou jornadas transacionais. Os
números de contraste foram calculados a partir dos tokens HSL do código; a validação final
deve ser feita no navegador com o tema e a marca do tenant.

---

## Evidências

- `evidence/2026-10-21-ux/behavior-checks.txt` — títulos, tabulação, menu mobile,
  configurações e medição do cabeçalho.
- `evidence/2026-10-21-ux/screenshots/properties-header-1280.png` — P1-04.
- `evidence/2026-10-21-ux/screenshots/settings-desktop.png` — P2-06 e P1-01.
- `evidence/2026-10-21-ux/screenshots/settings-mobile.png` — abas e cópia.
- `evidence/2026-10-21-ux/screenshots/dashboard-mobile.png` — P3-03.
- `evidence/2026-10-21-ux/screenshots/contracts-empty.png` — estado vazio sem ação.
- `evidence/2026-10-21-ux/screenshots/leads-dark.png` — referência de modo escuro
  consistente.

Diagnóstico anterior: [26/09/2026](2026-09-26-consistencia-qualidade-ux.md) ·
[implementação](2026-09-26-implementacao-consistencia.md).

Onda 0 executada: [implementação e validação](2026-10-21-onda-0-implementacao.md).

Wave 1A executada: [navegação acessível e títulos de rota](2026-10-21-wave-1a-navegacao.md).

P2-06 executado: [copy em pt-BR, acentuação e jargão](2026-10-21-p2-06-copy.md).

P2-03 executado: [labels, erros e obrigatoriedade nos formulários](2026-10-21-p2-03-formularios.md).

P2-04 executado: [contraste de status e marca clara](2026-10-21-p2-04-contraste.md).

P2-01 executado: [PageHeader compartilhado](2026-10-21-p2-01-page-header.md).

P2-05 executado: [tabelas responsivas](2026-10-21-p2-05-tabelas-responsivas.md).

P2-07 executado: [PageState, skeletons e erros](2026-10-21-p2-07-page-state.md).

P2-08 executado: [menu financeiro e rótulos de tela](2026-10-21-p2-08-menu-rotulos.md).

Ajustes P3 executados: [CTAs, KPIs e piso de texto](2026-10-21-p3-ajustes.md).

Correção de copy em Ordens de pagamento: [venda × locação](2026-10-21-payout-order-context.md).

P2-03b executado: [formulário de cobrança de Locação](2026-10-21-p2-03b-locacao.md).

P2-03c executado: [Locação e Financeiro com controles crus](2026-10-21-p2-03c-locacao-financeiro.md).

P2-03d executado: [BillingPlanWizard e Financeiro cru](2026-10-21-p2-03d-financeiro.md).
