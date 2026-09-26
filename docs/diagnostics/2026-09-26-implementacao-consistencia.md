# Implementação da consistência — 26/09/2026

Complemento do [diagnóstico](2026-09-26-consistencia-qualidade-ux.md). O diagnóstico
registra o estado anterior; os resultados abaixo correspondem às correções locais.

## Entregas

| Achado | Correção | Situação |
| --- | --- | --- |
| FUNC-02 | Exportação/importação completa e notificação de teste aparecem como indisponíveis; nenhum sucesso fictício | Corrigido |
| FUNC-03 | Configurações gerais e notificações só permitem edição/gravação após leitura completa; erro persistente com tentativa novamente; remount por usuário/empresa | Corrigido nos dois fluxos auditados |
| FUNC-04 | Globais de notificação derivados dos canais persistidos, incluindo estado parcial e lista vazia | Corrigido |
| QA-01 | Mock de GeneralTab aponta para o serviço realmente importado | Corrigido; suíte completa terminou |
| UX-01/03 | Exclusão no chat admin/portal usa confirmação compartilhada; 14 confirmações nativas migradas em equipe, locações e vistoria | Corrigido; nenhuma ocorrência de `window.confirm` em código de produto |
| UX-02 | Recibo usa Dialog compartilhado, contém foco, fecha por Escape e devolve foco ao acionador | Teste de teclado aprovado; impressão física ainda não homologada |
| FUNC-01 | Paginação completa e validada substitui corte em mil documentos; falha de página não vira lista parcial/vazio; busca contextual e facetas preservadas | Corrigida a incompletude; busca/facetas no servidor continuam como evolução de escala |
| PERF-01 | Removido agrupamento manual que colocava editor/PDF no carregamento inicial; assistente carregado na primeira abertura, mantendo instância ao fechar; orçamento agregado de 400 KiB gzip | Corrigido e medido pelo manifest |
| CODE-01 | Verificador AST cobre `@/`, imports de efeito colateral, reexports, import dinâmico literal e require | Corrigido com testes positivos/negativos |
| CODE-02 | ESLint com hooks/JSX acessível integrado ao lint; hooks condicionais corrigidos em PortalFinance e ClientContextDrawer | Regras de hooks sem exceções; decomposição de arquivos grandes pendente |
| DS-01/02 | Status de recibo/repasse/documentos e tipografia das superfícies alteradas usam tokens; contraste do diálogo e do botão warning escuro corrigido | Migração parcial; dívida inventariada por arquivo |
| A11Y-01 | Campo de confirmação associado ao label/erro, controles de Settings nomeados, toggles com estado, tabela com abertura por teclado, rótulos básicos em português | Corrigido nesse escopo; outros controles permanecem na baseline |
| DOC-01 | Catálogo operacional em shared/tokens, README legado convertido em referência, documentação do tema corrigida, inventário rotas/eventos regenerado | Corrigido |
| QA-02 | Axe e geometria em três cenários, snapshots revisados do diálogo, regressões de falha/retry/cancelamento/envio duplicado | Cobertura inicial entregue; matriz completa ainda pendente |

As confirmações aguardam a operação assíncrona, bloqueiam envio repetido e mostram
erro sem fechar. Nos lembretes em lote, a tentativa seguinte reenvia apenas os
itens que falharam durante aquela confirmação. Falha ao atualizar a lista de
equipe depois de uma remoção não dispara uma segunda remoção.

## Validação

- Vitest completo: **203 arquivos / 1.470 testes**, 228,41 s, sem falhas.
- Validação final dos componentes alterados: **6 arquivos / 25 testes** passaram, incluindo chat do portal, foco do recibo, configurações, confirmações e tabela.
- TypeScript, fronteiras, qualidade JSX/hooks, design system e **3 testes dos
  verificadores** passaram executando os mesmos comandos que compõem `pnpm lint`.
- Build de produção passou. JS inicial: **344,4 KiB gzip**, antes **944,0 KiB**
  (redução de **63,5%**). Limite agregado: **400 KiB**; limite individual mantido
  em 500 KiB. Chunks assíncronos grandes ainda geram aviso do bundler.
- Playwright isolado: **3 cenários** de configurações em 360 px/claro,
  768 px/escuro e 1440 px/marca roxa, com falha de leitura, recuperação,
  bloqueio de gravação, confirmação, Escape, retorno de foco e nenhuma escrita.
  Axe sem violações no diálogo desses cenários. Comparação visual repetida
  sem atualizar as imagens após revisão.
- Documentação: 198 Markdown, 619 rotas, 136 vínculos de eventos.
- Graphify atualizado por extração AST, sem chamadas de modelo.

Ambiente desta execução: macOS, Node 26.3.1. O projeto fixa Node 24.18.0; a
repetição nesse runtime continua pendente. `pnpm lint` pelo launcher local
encerrou com `fetch failed`; seus comandos internos foram executados diretamente
e passaram. Testes de navegador usam apenas fixtures/servidores isolados.
Não houve alteração de backend, banco, deploy, envio real de notificações ou
homologação de integrações externas. Editor/PDF foram compilados, mas sua jornada
com contratos e arquivos reais não foi revalidada no navegador.

## Regras para continuidade

`pnpm lint` agora agrega types, boundaries, quality, design e testes de tooling.
A baseline de qualidade contém **489 ocorrências** legadas de acessibilidade e
dependências de hooks, com limite por arquivo/regra. Violação de ordem de hooks
falha sempre. A baseline visual contém **250 ocorrências de cores de paleta** e
**406 tamanhos de fonte arbitrários**. O scanner de cores cobre mais famílias que
o diagnóstico inicial; os números não são comparáveis diretamente. A contagem
inclui exceções que precisam ser revisadas, como impressão. Não elevar baselines
para esconder regressões.

`pnpm test:e2e:ci` executa os novos testes funcionais/axe/geometria e anexa imagens.
`pnpm test:e2e:visual` compara pixels com as baselines revisadas de macOS/Chromium.
Para ativar comparação de pixels no CI Linux, gerar e revisar baselines nesse
ambiente; não reutilizar imagens de outra plataforma como se fossem equivalentes.

Próximas entregas, em ordem:

1. Migrar os controles com dívida de acessibilidade por jornada, começando pelos
   formulários de configurações e ações de chat restantes; reduzir baselines.
2. Ampliar os cenários de navegador para notificações, exclusão admin/portal,
   recibo impresso, zoom 200%, leitor de tela e editor/PDF com fixtures completas.
3. Mover busca/facetas de documentos para contrato de servidor com cursor estável,
   preservando pesquisa por cliente/imóvel. A coleta atual usa offset e detecta
   páginas ausentes/repetidas e mudança de total, mas não produz snapshot atômico.
4. Decompor telas grandes por comportamento, mantendo testes de fluxo. A extração
   dos hooks de carregamento/confirmação é o primeiro passo, não o encerramento
   dessa dívida.

Evidências: `docs/diagnostics/evidence/2026-09-26-implementacao/` e snapshots em
`toka/e2e/settings-consistency.spec.ts-snapshots/`.

## Continuidade — configurações e ações de chat

Segunda entrega, após a implementação inicial:

- Notificações: categorias podem ser recolhidas de forma independente, com
  `aria-expanded` e vínculo ao conteúdo. Cabeçalhos dos canais e campos do horário
  silencioso têm nomes acessíveis. A grade e os horários se adaptam a telas
  estreitas, e as ações de canal têm área de clique e foco visível maiores.
- Aparência: seis controles associados aos seus rótulos; seletores de cor e
  estilo de navegação anunciam o estado selecionado. Títulos de grupos/prévia
  deixaram de ser labels sem controle.
- Chat administrativo e portal: menu de mensagem usa o Dialog compartilhado,
  contém foco, fecha com Escape e restaura o acionador. Responder/editar levam ao
  compositor. Cancelar uma exclusão volta ao menu; falha mantém confirmação;
  sucesso fecha os dois diálogos. No admin, os botões aparecem ao receber foco
  e a cópia só anuncia sucesso depois da confirmação da área de transferência.
- Admin: busca de participante e seletor de emoji têm nome/foco explícitos;
  efeitos usam dependências completas. A leitura de membros descarta respostas
  de uma empresa anterior e limpa os dados ao mudar o contexto.
- Contraste: descrição dos canais desligados corrigida. Tokens de ação
  destrutiva e status crítico claro escurecidos após o axe detectar contraste
  insuficiente no menu de exclusão e no botão de confirmação.

Validações desta segunda entrega:

- **28 testes em 5 arquivos**: configurações gerais/notificações, aparência,
  portal e apresentação de mensagens.
- **10 testes de navegador** com APIs locais simuladas: menu e exclusão nos
  chats admin/portal em 360/1440 px; configurações gerais e persistência de
  notificações em 360/claro, 768/escuro e 1440/marca alternativa. Cobrem
  cancelamento sem DELETE, falha seguida de retry, foco, recarga com preferências
  preservadas e axe nos menus/diálogos/região de notificações.
- TypeScript, ESLint dos quatro consumidores, fronteiras, regras do design
  system e classificação das specs passaram. Baseline reduzida de **489 para
  468 ocorrências**, sem novos débitos ou desativação de regras.
- Build de produção e orçamento agregado revalidados. O relatório da suíte
  completa acima pertence à primeira entrega; nesta rodada foram executados
  os testes focados e de navegador descritos aqui.

A cobertura de acessibilidade ainda não representa certificação da aplicação
inteira. Permanecem as demais telas com dívida na baseline, impressão real,
editor/PDF, leitor de tela, runtime Node fixado e busca de documentos no servidor.
Não houve alteração de APIs, banco, envio real de mensagens ou deploy.

Evidências: `docs/diagnostics/evidence/2026-09-26-continuidade/`.
