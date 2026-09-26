# Diagnóstico de consistência, código, UX e design system

Data: 26/09/2026. Referência do código: `867568db`. Avaliação por amostragem orientada a risco, com inventário do frontend, inspeção dos consumidores, build e testes locais. Não representa homologação completa do produto nem do ambiente publicado.

**Parecer:** a aplicação tem uma base técnica estruturada e proteções importantes, mas ainda há funcionalidades que anunciam sucesso sem executar a operação, risco de gravação de defaults após falha de carregamento e aplicação desigual dos padrões. Priorizar a confiança nos resultados, depois consolidar componentes, UX e verificações contra regressões. Não há evidência suficiente nesta avaliação para recomendar uma reescrita.

| Dimensão | Diagnóstico | Confiança e limite |
| --- | --- | --- |
| Arquitetura | Separação entre aplicações, features e compartilhados; manutenção ainda concentrada em telas extensas | Alta para estrutura inspecionada; não houve análise exaustiva de todos os serviços |
| Qualidade de código | Tipagem estrita e CI existentes; escapes de tipagem, verificação de fronteiras incompleta e componentes grandes | Alta para os pontos citados |
| Design system | Tokens e primitivas consistentes na base, adoção incompleta nos consumidores e documentação divergente | Alta por inspeção; aparência de todas as telas não foi homologada |
| UX e acessibilidade | Shell do portal padronizado; confirmação destrutiva, foco de modais e linguagem acessível ainda variam | Achados de código confirmados; navegação interna completa pendente |
| Funcionalidades | Há testes e contratos compartilhados para fluxos importantes; configurações ainda anunciam ações sem executá-las, além de limitações de busca | Achados de configuração confirmados no código; não equivale a provar todas as jornadas ponta a ponta |
| Desempenho | Build aprovado, mas carregamento inicial pesado e orçamento fragmentado por arquivo | Medido no build; sem medição de latência real ou Web Vitals |

**O que está funcionando como base e deve ser preservado**

- `src/shared/ui` fornece Button com estado de carregamento, Dialog/Sheet baseados em Radix, estados vazios e componentes de apresentação. `src/shared/tokens` e os CSS de tema fornecem cores semânticas, tipografia, raios e elevação.
- O portal tem `PortalPage`, `PortalPageHeader`, retorno e testes de invariantes do shell. A regressão focada desses componentes passou nesta avaliação.
- Os coletores de páginas e a leitura financeira têm proteções contra resultados parciais e respostas obsoletas. Há testes focados passando; isso não demonstra snapshot transacional entre páginas.
- CRM e portal já utilizam `pkg/propertymatch`. A antiga ausência de algoritmo compartilhado não deve ser reaberta como se ainda fosse o estado atual. Os candidatos ainda vêm de consultas distintas; paridade de ranking com o mesmo universo deve fazer parte da matriz de aceite.
- Chamados administrativos já renderizam anexos dos comentários (`src/shared/pages/Chamados.tsx:266`). O antigo achado de ausência de renderização não se aplica diretamente ao checkout atual.
- NFS-e aparece como “Em breve” (`src/shared/pages/FiscalReports.tsx:278`). Isso explicita o limite funcional; não é comprovação de integração fiscal. O recibo identifica “CUPOM NÃO FISCAL”.
- O CI declara testes backend, baselines de cobertura por módulo, invariantes de repositório, integração PostgreSQL e 14 specs determinísticas de UI. Existência de configuração não equivale a execução bem-sucedida nesta auditoria.

**Inventário mensurado**

Varredura lexical em 611 arquivos `.ts/.tsx` de `toka/src`, excluindo `src/app` e arquivos com `.test.`/`.spec.` no nome. Exclusão de `app` evita contar novamente a camada de compatibilidade: foram identificados 400 arquivos curtos com reexports nessa árvore. Os indicadores abaixo são sinais de manutenção, não contagens automáticas de defeitos.

| Indicador | Resultado | Interpretação |
| --- | --- | --- |
| Arquivos com mais de 1.000 linhas | 21 | Exigem decomposição por responsabilidade, sem limite arbitrário como único objetivo |
| Classes de paleta fixa pesquisadas | 65 ocorrências / 14 arquivos | Padrões `bg/text/border` com slate, emerald, amber, rose, red, blue e purple; não cobre todas as cores possíveis |
| Tipografia `text-[Npx]` | 454 ocorrências / 116 arquivos | Há tokens equivalentes já disponíveis; exceções precisam de justificativa |
| Tags `<button>` nativas | 411 ocorrências / 135 arquivos | Inventário para revisar adesão; botão nativo não é defeito por si só |
| Palavra `any` | 818 ocorrências / 156 arquivos | Busca lexical inclui comentários e textos; não é contagem AST de tipos `any` |
| `window.confirm` | 14 ocorrências / 7 arquivos | Confirmações fora do componente compartilhado |
| JS inicial via imports estáticos do manifest | 94 chunks / 944,0 KiB gzip | Soma comprimida por arquivo; não inclui CSS, imagens, fontes ou chunks exclusivamente dinâmicos |

Exemplos de concentração: `Finance.tsx` 2.677 linhas; `Reports.tsx` 2.105; `Messages.tsx` 2.053; `DocumentsTab.tsx` 2.011; `LeadRoulette.tsx` 1.978. Tamanho não prova bug, mas amplia o custo de validar mudanças que misturam dados, permissões, cálculo e apresentação.

**Achados e ações recomendadas**

P1: tratar na próxima entrega por risco de operação/diagnóstico. P2: consolidar nas próximas iterações. P3: acabamento e governança. Não foi identificado um P0 nesta amostra; isso não certifica ausência de problemas críticos fora dela.

| ID | Prioridade | Achado e evidência | Impacto | Ação e critério de aceite |
| --- | --- | --- | --- | --- |
| FUNC-02 | P1 | `Settings/GeneralTab.tsx:67` anuncia exportação iniciada e e-mail futuro, mas o handler só dispara toast. `Settings/NotificationsTab.tsx:66` anuncia envio de teste, também só com toast. Ambos estão ligados a botões habilitados | O produto confirma trabalho que não foi solicitado a nenhum serviço; o usuário espera arquivo ou mensagem que não foi gerado por essas ações | Implementar a operação real com confirmação do servidor ou apresentar indisponibilidade explícita antes do clique, como já ocorre com NFS-e. Aceite: sucesso somente após aceite real; erro não anuncia envio; nenhuma promessa de e-mail sem job correspondente |
| FUNC-03 | P1 | `Settings/GeneralTab.tsx:25` carrega dois conjuntos com `Promise.all` e trata falha apenas com `console.error`; o formulário mantém defaults, e `save` em `:42` envia todos os campos. `NotificationsTab.tsx:22` apresenta padrão semelhante | Se a leitura falhar e o usuário alterar/salvar um campo após recuperação do servidor, pode substituir preferências existentes pelos defaults não carregados | Modelar loading/error/ready, retry e estado parcial; bloquear gravação de seções que não foram carregadas. Aceite: falha em uma leitura não aparece como configuração válida e não permite sobrescrita por defaults; preservar alterações ao recuperar |
| UX-01 | P1 | Admin apaga mensagem diretamente em `Messages.tsx:913`, chamado pelo menu em `:2028`; portal exige `window.confirm` em `PortalMessages.tsx:300` | A mesma ação destrutiva oferece proteção diferente conforme o perfil; admin pode disparar exclusão por clique acidental | Usar confirmação compartilhada nos dois consumidores. Cancelar não chama a API; confirmar chama uma vez; erro preserva contexto; teste cobre os dois perfis. Não presumir recuperação da mensagem sem contrato explícito de desfazer |
| QA-01 | P2 | `GeneralTab.m12.test.tsx:15` faz mock de `../../../services/settings.service`, enquanto o componente usa `../../services/settings.service`. O log reproduziu XMLHttpRequest real para `localhost:8080/api/v1/company-settings` com Network Error | O teste passa verificando 2FA, mas não isola a leitura de configurações; resultado e ruído dependem do ambiente | Corrigir o alvo do mock e bloquear rede inesperada em testes de componente. Aceite: requisição não declarada falha o teste; cenários de sucesso/erro são controlados e exercitam os estados de FUNC-03 |
| UX-02 | P2 | `ChargeReceiptModal.tsx:87` só instala listener de Escape; declara `aria-modal` em `:121`, mas não implementa foco inicial, contenção de Tab nem restauração. O comentário afirma que há gestão de foco | Teclado pode continuar operando elementos atrás do modal; semântica acessível diverge do comportamento | Reutilizar a primitiva de diálogo ou implementar o contrato completo, preservando impressão. Aceite: foco entra, Tab/Shift+Tab ficam no modal, Escape fecha e devolve ao acionador; impressão mantém apenas o demonstrativo |
| DS-01 | P2 | `PayoutOrderTable.tsx:219` usa `bg-emerald-100/text-emerald-700`, azul, âmbar e vermelho diretamente; coexistem tokens semânticos | Estados financeiros escapam ao tema e passam a exigir manutenção duplicada | Migrar os status para Badge/tokens e testar claro/escuro. Separar estilos de impressão, onde papel branco e tinta escura podem ser intencionais, das regras da interface |
| DS-02 | P2 | 454 usos de tamanho em pixels coexistem com `text-micro`, `text-caption`, `text-label` e `text-title` em `styles/theme.css:131` | Hierarquia e densidade variam e ficam caras de ajustar globalmente | Definir escala operacional de telas, formulários, tabelas e chat; migrar primeiro os fluxos principais. Aceite por inventário de exceções e inspeção em larguras pequenas, zoom e conteúdo longo |
| UX-03 | P2 | 14 confirmações nativas, enquanto `ConfirmDialog` já existe; usos em locações, inspeção, equipe e portal | Texto, hierarquia dos botões, pending e feedback de erro variam entre módulos | Padronizar confirmação por categoria: destrutiva, financeira e reversível. Centralizar estado pendente e impedir envio duplo. Não substituir em lote sem revisar a regra da operação |
| CODE-01 | P2 | `check-feature-boundaries.mjs:47` analisa `src/`, `./`, `../`, mas ignora `@/`; a sonda da função real retornou bloqueio para relativo e liberação para `@/app/context/AuthContext` | A regra arquitetural pode ser contornada usando um alias configurado e válido | Resolver aliases/caminhos antes da validação e testar imports estáticos, dinâmicos e reexports. Aceite: a mesma dependência proibida falha qualquer que seja a grafia |
| CODE-02 | P2 | 21 arquivos grandes; `package.json` define lint como tipos + fronteiras, sem verificação de hooks/acessibilidade JSX; `tsconfig.app.json` desliga `noUnusedLocals` e `noUnusedParameters` | Regras de negócio, estado e apresentação permanecem fortemente acoplados; o lint cobre uma parte do risco | Extrair regras puras, consultas e componentes por fluxo, começando em Finance e Messages. Adicionar regras de hooks/JSX com baseline e impedir novas violações; reduzir `any` nos contratos de dados antes de perseguir contagem global |
| PERF-01 | P2 | O build soma 944,0 KiB gzip de JS inicial. `editor` (~389,9 KiB) e `pdf` (~123,8 KiB) são imports estáticos diretos do entry no manifest. `check-bundle-budget.mjs:45` verifica limite de 500 KiB por chunk | Mesmo sem violação individual, o usuário carrega um conjunto grande para iniciar a aplicação | Investigar imports que antecipam editor/PDF; carregar por funcionalidade. Acrescentar orçamento agregado e por rota. Meta inicial proposta: reduzir pelo menos 30% a soma atual, com medição no mesmo ambiente, sem piorar abertura do editor |
| FUNC-01 | P2 | `Documents.tsx:80` limita a coleção a 1.000; busca e facetas são calculadas localmente (`:282`), com aviso de truncamento (`:624`) | Documento antigo pode existir no servidor e não ser encontrado pela busca da central. O aviso torna o limite visível, mas não resolve a busca | Busca/facetas/paginação no servidor com filtros coerentes. Aceite: documento além do milésimo é encontrado, contadores representam o mesmo filtro e paginação não duplica itens |
| FUNC-04 | P2 | `Settings/NotificationsTab.tsx:13` inicializa os três canais globais como ligados; a leitura atualiza `channels`, frequência e horários, mas não recalcula os globais | Após recarga, o resumo global pode mostrar canal ligado mesmo quando todos os eventos persistidos estão desligados | Derivar globais da coleção, com estado misto explícito. Aceite: fixtures com todos ligados, todos desligados e mistura permanecem coerentes após salvar e recarregar |
| QA-02 | P2 | 14 specs de CI são classificadas como UI com APIs interceptadas e 5 como full-stack. Não foram encontrados `toHaveScreenshot` ou axe nessa suíte. Baselines backend permitem 0% em portal/MCP e 3,5% em AI | Há proteção funcional, mas não um bloqueio abrangente de regressão visual/acessível; pisos de cobertura oferecem pouca proteção em alguns módulos | Manter testes determinísticos, adicionar comparação visual e auditoria acessível nas jornadas críticas, e elevar pisos após medir cobertura real. Os pisos configurados não são a cobertura atual; 0% de piso não significa ausência de testes |
| DOC-01 | P3 | A especificação de março aponta `src/components/ui` e `tailwind.config.ts`; implementação está em `shared/ui` e Tailwind v4 CSS. README de tokens anuncia zero classes fixas, contrariando a varredura atual | Novas implementações recebem orientação divergente e o progresso parece maior que o estado real | Publicar uma fonte canônica versionada com exemplos e exceções; substituir “100%” por inventário reproduzível e data. Os caminhos `app` que são reexports não devem ser classificados como implementações duplicadas |
| A11Y-01 | P3 | `dialog.tsx:72` e `sheet.tsx:90` anunciam “Close”; `pagination.tsx:112` anuncia “More pages”. Campo opcional de `ConfirmDialog.tsx:145` tem label separado sem `htmlFor/id`. `ResponsiveTable` oferece clique em linha/cartão sem equivalente de teclado | Idioma acessível inconsistente e lacunas nas APIs compartilhadas | Traduzir rótulos; associar campo, erro e descrição; tornar a ação de linha um link/botão acessível. O campo opcional e o uso clicável de ResponsiveTable são dívida da API: não foi estabelecida uma jornada ativa que os utilize |

Referências de caminhos na tabela são relativas a `toka/src/shared/`, exceto quando o prefixo já é explícito. `PortalMessages.tsx` está em `toka/src/apps/portal/pages/`; scripts ficam em `toka/scripts/`.

**Plano de ação com entregas verificáveis**

Estimativa indicativa para uma dupla frontend/full-stack com apoio parcial de design/QA; ajustar após isolar QA-01. Dias úteis não representam compromisso de prazo nem soma linear quando existem frentes independentes.

| Etapa | Janela sugerida | Entrega | Responsável sugerido | Dependência | Aceite para encerrar |
| --- | --- | --- | --- | --- | --- |
| 0 — Corrigir confiança funcional | 2–4 dias | FUNC-02/03/04 e QA-01: remover sucesso fictício, proteger configurações após falha e isolar testes; validar no Node fixado | Full-stack + QA | Contrato das ações efetivamente disponíveis | Sucesso ligado a operação real; erro de leitura não permite sobrescrita; canais globais coerentes; suíte termina sem rede inesperada |
| 1 — Segurança da interação | 2–4 dias | UX-01/02/03: exclusão uniforme, foco do recibo e confirmações críticas | Frontend + design | Etapa 0 para regressão final | Cancelar sem escrita; confirmar uma vez; erros recuperáveis; teclado/foco e comportamento consistente em admin/portal |
| 2 — Padrão executável | 3–5 dias | DS-01/02, A11Y-01 e DOC-01: catálogo operacional, status, tipografia, rótulos e exceções | Design system + frontend | Definir padrões antes da migração | Claro/escuro e marca alternativa; 360/768/1440 px; zoom 200%; nenhum corte de CTA; novas telas sem desvios não justificados |
| 3 — Dados e desempenho | 4–7 dias | FUNC-01 e PERF-01: busca completa da central e orçamento inicial agregado | Full-stack | Contrato de busca e baseline do manifest | Documento além do limite encontrado; filtros/contadores coerentes; JS inicial reduzido com abertura de editor/PDF preservada |
| 4 — Manutenção contínua | 1–2 sprints incrementais | CODE-01/02 e QA-02: regras de fronteiras corretas, decomposição e regressões visuais/acessíveis | Engenharia + QA | Etapas anteriores como referência de comportamento | Alias proibido rejeitado; nenhuma regra de negócio alterada incidentalmente; testes de fluxo preservados e cobertura medida por domínio |

Não iniciar por uma substituição geral de classes ou por fragmentar todos os arquivos grandes. Primeiro estabelecer os comportamentos esperados e componentes de referência, depois migrar fluxo a fluxo.

**Matriz mínima de homologação funcional e UX**

| Jornada | Perfis e estados necessários | Evidência esperada |
| --- | --- | --- |
| Lead → imóvel → visita | Corretor e cliente; sem preferência, sem oferta, conflito e retry | Mesmo contrato de ranking quando o universo é igual; horário e status persistem nos dois lados; conflito explicável |
| Negociação → contrato → assinatura | Operador autorizado, cliente e perfil sem permissão; rascunho, revisão, falha e tentativa antiga | Documento salvo é o revisado; envio explícito; evento antigo não modifica tentativa atual; falha permite recuperação segura |
| Cobrança → recebimento → comissão → repasse | Financeiro e cliente; parcial, vencido, cancelado e estornado | Comprovante/autor/data/histórico; soma econômica consistente; receitas próprias separadas de valores de terceiros; filtro e exportação concordam |
| Chat | Admin e portal; vazio, offline/erro, reenvio, edição e exclusão | Identidade correta; mensagem não duplicada; exclusão padronizada; anexos e foco preservados |
| Documentos/chamados | Operador e cliente; anexos, muitas páginas, erro parcial e acesso negado | Busca encontra itens antigos; anexos públicos disponíveis aos perfis corretos; erro difere de coleção vazia |
| Configurações e notificações | Administrador; carregamento falho/parcial, canal desligado, exportação indisponível e recuperação | Não salva defaults por engano; globais refletem canais; exportação/teste só confirmam operações executadas |
| Navegação e formulários | Teclado, touch, zoom; claro/escuro e marca alternativa | Voltar previsível; menu não cobre conteúdo; foco visível; validação associada ao campo; loading não permite envio repetido |

Operações financeiras internas precisam ser verificadas como registros de operações externas. Estados internos não constituem prova de liquidação bancária ou autorização fiscal. A homologação dessas integrações exige evidência específica quando estiverem no escopo do produto.

**Validações desta execução**

| Verificação | Resultado |
| --- | --- |
| Graphify query + conferência nas fontes | Executado; usado como orientação, não como prova isolada |
| `tsc --build --noEmit` | Passou |
| Fronteiras `--all` | Passou com a lacuna de alias reproduzida e documentada em CODE-01 |
| Classificação E2E | Passou: 14 specs críticas, 0 diferidas, 5 full-stack; não foram executadas nesta avaliação |
| Verificador de documentação | Falhou porque `docs/architecture/generated/routes-events.md` está desatualizado. Nenhum código de rotas/eventos foi alterado nesta avaliação; inventário não foi regenerado para ocultar a pendência |
| `vite build` | Passou em 19,47 s; advertência de chunks grandes |
| Budget de bundle existente | Passou: 94 chunks, até 500 KiB gzip por chunk; agregado medido em 944,0 KiB |
| Vitest focado | 7 arquivos / 103 testes passaram: shell portal, mensagens, contraste, coletor, agenda e composição de recibo |
| Vitest completo | Segunda execução com reporter verbose: 200 arquivos / 1.459 testes passaram, sem skips reportados, em 253,97 s. Primeira tentativa interrompida sem resumo final; causa não isolada. Houve requisição HTTP não isolada no teste de GeneralTab, mesmo com resultado verde |
| Go | Passaram `pkg/propertymatch`, `toca-crm/internal/service`, `toca-calendar/internal/services`, `toca-deal/internal/services`; primeiros dois resultados reutilizaram cache. Execução de deal exigiu permitir servidores HTTP locais de fixture fora do sandbox |
| Navegador local | Houve leitura inicial do estado acessível da esteira. Aba de auditoria foi ao login e a aba original também passou a mostrar login; inspeção visual efetiva limitada ao login. Causa da perda de autenticação não foi diagnosticada |
| Ambiente | Node local 26.3.1, diferente do 24.18.0 fixado no projeto; Go 1.26.3. Repetir a validação final no runtime fixado |

Não foram executados: suíte completa de todos os módulos Go, migrations/integração real PostgreSQL, leitor de tela, dispositivos físicos, Safari, homologação de assinatura, banco, fiscal, produção ou E2E full-stack. Testes unitários/fixtures aprovados não substituem essas provas. Nenhum código funcional da aplicação foi alterado.

Logs e métricas desta auditoria: [evidence/2026-09-26-consistencia](evidence/2026-09-26-consistencia/).


Implementação posterior: [correções, validação e pendências](2026-09-26-implementacao-consistencia.md).
