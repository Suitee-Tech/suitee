# Review do estado atual da aplicação

Reavaliação posterior: [novo diagnóstico de 17/09/2026](2026-09-17-novo-diagnostico.md), com prioridades e reproduções sobre o código após as melhorias.

Execução: [acompanhamento das melhorias](2026-09-16-execucao-melhorias.md). Itens 1–13 implementados no recorte documentado, com jornadas HTTP de visita e financeiro aprovadas; item 14 com entrega incremental de refatoração. Publicação/homologação externa pendentes. Os achados abaixo preservam a análise da base inicial.

Data: 16/09/2026. Base analisada: commit `1164b7d2` (`feat: add client portal appointment management`), com árvore de trabalho limpa no início da revisão.

A aplicação já conecta fluxos importantes do portal e do painel, mas ainda apresenta riscos de autorização, perda de alterações concorrentes e divergência entre o estado persistido e o estado exibido. Recomendo resolver esses riscos primeiro e, em seguida, corrigir completude das listas, acessibilidade e diagnóstico de falhas.

## Escopo e grau de evidência

Análise de código orientada pelo Graphify, com revisão independente de backend, frontend e validação. Inspeção local no navegador de `/portal`, `/agenda`, `/imoveis` e `/manutencao`, em desktop, sem salvar dados ou alterar registros.

- **Reproduzido no navegador:** visita confirmada consistente entre portal e agenda; foco de teclado escapando do painel de detalhes da agenda; controles sem nome acessível.
- **Confirmado no código:** filtros temporais incompatíveis com os dados, paginação descartada, precedência permanente de estado local e conversão de valores válidos da agenda.
- **Risco identificado no código:** autorização incompleta, eventos de assinatura fora de ordem, concorrência e lacunas de integração. Esses cenários não foram explorados contra contas de outros clientes nem reproduzidos com carga concorrente ou webhooks externos.

Esta é uma revisão transversal dos caminhos inspecionados, não uma certificação completa de segurança, responsividade ou operação em produção. O problema anterior de nome/sobrenome não recebeu nova validação funcional nesta revisão.

## O que está funcionando e merece ser preservado

- Portal e agenda exibiram a mesma visita confirmada, com data e intervalo de horário coerentes.
- A integração de visitas já carrega vínculos com cliente, imóvel e corretor e possui tratamento de indisponibilidade/conflito.
- Há infraestrutura reutilizável: React Query, primitivas `Sheet`/`Dialog`, controle de versão em `Patch` do CRM e identificador de requisição no backend.
- Nesta revisão, `tsc --build --noEmit` e a verificação de fronteiras entre features passaram. A iteração anterior registrou 954 testes frontend, testes dos pacotes Go envolvidos e build aprovados; essa suíte completa não foi repetida para produzir este documento.
- Operações financeiras manuais e integrações fiscais/bancárias ainda indisponíveis devem continuar sendo apresentadas com seu alcance real. Ausência de liquidação automática não foi classificada como defeito.

## Prioridades

**P1:** risco de acesso indevido, integridade ou estado operacional incorreto. **P2:** funcionamento, acessibilidade e suporte. **P3:** redução sustentável do custo de evolução. A ordem dentro de cada faixa também representa a sequência recomendada.

| Ordem | Prioridade | Melhoria | Área | Execução |
| --- | --- | --- | --- | --- |
| 1 | P1 | Validar vínculo do cliente antes de criar conversa de um lead | Segurança | Implementado / testado |
| 2 | P1 | Impedir que eventos antigos de assinatura reabram contratos | Integridade | Implementado / testado |
| 3 | P1 | Preservar alterações concorrentes ao solicitar/atualizar visitas | CRM / agenda | Implementado / testado |
| 4 | P1 | Unificar o estado dos detalhes da esteira | UX / frontend | Implementado / testado |
| 5 | P1 | Validar jornadas com banco e serviços reais no CI | Qualidade | Implementado / jornadas reais passaram |
| 6 | P2 | Centralizar validação e alinhar tipos/status da agenda | Contratos de API | Implementado / testado |
| 7 | P2 | Garantir conflitos de horário de forma atômica | Agenda | PostgreSQL / jornada HTTP passaram |
| 8 | P2 | Exibir a esteira completa com paginação e contagens corretas | UX / dados | Implementado / testado |
| 9 | P2 | Corrigir os filtros Hoje e semana da esteira | UX | Implementado / testado |
| 10 | P2 | Corrigir foco, semântica e Escape dos painéis | Acessibilidade | Implementado / testado |
| 11 | P2 | Dar nomes acessíveis aos controles | Acessibilidade | Implementado |
| 12 | P2 | Corrigir alertas 5xx e correlacionar falhas frontend/backend | Operação | Implementado / testado |
| 13 | P2 | Diferenciar estados e tornar o cancelamento de visita claro | UX do portal | Implementado / testado |
| 14 | P3 | Decompor páginas e fortalecer tipos gradualmente | Manutenção | Entrega incremental |

## 1. Autorizar a conversa pelo vínculo com o lead — P1

**Evidência:** [EnsureDirectChannel](../../toca-crm/internal/service/lead_service.go#L127) busca o lead e inclui tanto a conta chamadora quanto a conta do lead nos participantes. Não valida ali se o lead pertence ao cliente. A [rota do portal](../../toca-crm/internal/api/v1/routes/routes.go#L226) exige perfil cliente, o que não equivale a comprovar esse vínculo.

**Impacto:** caso outro lead seja legível pelo contexto de banco/política da agência, um cliente pode criar uma conversa envolvendo o cliente daquele lead e seu corretor. A exploração depende desse alcance de leitura; não há prova de acesso ao histórico de uma conversa existente.

**Recomendação:** aplicar antes da chamada ao serviço de comunicação a mesma regra de vínculo usada nas visitas, incluindo apenas alternativas legítimas de identidade/email verificado. Não confiar somente em papel funcional ou isolamento por agência.

**Aceite:** cliente A usando lead B recebe 403 e nenhuma chamada de criação de canal; o proprietário legítimo e o fluxo autorizado de identidade alternativa continuam funcionando.

## 2. Correlacionar eventos de assinatura com a tentativa ativa — P1

**Evidência:** os handlers de [recusa](../../toca-deal/internal/services/signature_subscribers.go#L138) e [expiração](../../toca-deal/internal/services/signature_subscribers.go#L163) não passam o identificador do envelope para a transição. [HandleSignatureRefused](../../toca-deal/internal/services/contract_service.go#L1420) redefine o contrato como rascunho e limpa o bloqueio sem proteger uma tentativa posterior ou estado final.

**Impacto:** uma recusa/expiração atrasada de envelope anterior pode regredir contrato e projeções de documentos/signatários depois de reenvio ou assinatura concluída.

**Recomendação:** validar envelope/tentativa ativa, transições permitidas e versão do contrato; tornar eventos repetidos ou obsoletos inofensivos, com registro do motivo de descarte.

**Aceite:** recusa/expiração de envelope antigo, inclusive após `SIGNED`, não altera contrato, documentos ou esteira. Uma recusa válida da tentativa ativa continua produzindo a recuperação esperada.

## 3. Atualizar somente os dados da visita com proteção de concorrência — P1

**Evidência:** depois da chamada ao calendário, [lead_visit_service](../../toca-crm/internal/service/lead_visit_service.go#L203) persiste o objeto lead carregado anteriormente. O [Update do repositório](../../toca-crm/internal/repository/lead_postgres.go#L229) substitui todo o `metadata`, sem condição de versão. Já existe [Patch com versão esperada](../../toca-crm/internal/repository/lead_postgres.go#L258).

**Impacto:** uma edição de telefone, atribuição ou outro campo durante a chamada entre serviços pode ser sobrescrita pelo snapshot antigo do lead. O risco também merece cobertura nas transições posteriores da visita.

**Recomendação:** persistir `visit_request` por atualização parcial e controle de versão; garantir reconciliação segura quando calendário e CRM não concluem juntos.

**Aceite:** segurar a resposta do calendário, editar outro campo do lead e concluir a visita preserva ambas as alterações. Repetição da operação não duplica agendamento nem regrede uma transição mais nova.

## 4. Usar uma fonte de estado para detalhes da esteira — P1

**Evidência:** [EsteiraDealDetails](../../toka/src/features/esteira/components/EsteiraDealDetails.tsx#L63) prefere `latestDeals[id]` aos dados da query. O mapa recebe [snapshots de mutações locais](../../toka/src/shared/context/DealsContext.tsx#L145), sem acompanhar automaticamente refetches posteriores.

**Impacto:** após uma edição local, atualizações feitas por outro usuário, portal ou evento podem existir na API e no cache, mas continuar ocultas no painel, afetando decisões sobre proposta, documentos e assinatura.

**Recomendação:** manter o cache da query como fonte principal, com atualizações de mutação e comparação de versão para respostas tardias. Evitar uma segunda cópia persistente com precedência absoluta.

**Aceite:** editar localmente, atualizar o mesmo negócio por outra origem e refazer a leitura atualiza detalhes, badges e checklist sem recarregar a aplicação inteira.

## 5. Acrescentar prova de integração real no CI — P1

**Evidência:** o [CI](../../.github/workflows/ci.yml#L55) executa testes Go, mas testes de [financeiro](../../toca-financial/internal/repositories/managed_bill_postgres_integration_test.go#L21) e [regeneração de contrato](../../toca-deal/internal/repositories/contract_regeneration_integration_test.go#L19) são pulados sem suas variáveis de banco. O [Playwright de CI](../../toka/playwright.ci.config.ts#L16) usa APIs simuladas; o [teste de stack](../../scripts/test-stack.sh#L146) verifica prontidão, sem comprovar a jornada comercial.

**Impacto:** uma execução verde pode deixar passar SQL inválido, migração ausente, falha de imagem Docker ou contrato incompatível entre serviços.

**Recomendação:** criar job com PostgreSQL e dependências descartáveis, migrations e testes obrigatórios sem `Skip`. Manter os testes rápidos e adicionar poucas jornadas críticas reais.

**Aceite:** portal solicita visita → agenda confirma/reagenda → portal lê novo estado; contrato gera obrigação → recebimento manual persiste corretamente; isolamento entre agências, retry e leitura após reinício possuem evidência automatizada. Testes obrigatórios pulados devem falhar o job.

## 6. Validar a agenda no domínio e preservar seus valores — P2

**Evidência:** [AppointmentService](../../toca-calendar/internal/services/appointment_service.go#L36) não centraliza as invariantes de formato e intervalo; a entrada pelo [portal de negócios](../../toca-deal/internal/services/deal_portal_service.go#L597) tem validação mais fraca que a entrada pelo CRM. O backend admite [Entrega/EmAndamento](../../toca-calendar/internal/models/appointment/appointment.go#L16), mas o [normalizador frontend](../../toka/src/shared/context/CalendarContext.tsx#L98) transforma valores fora de sua lista em `Outro`/`Agendado`.

**Impacto:** caminhos diferentes podem admitir registros inválidos. Um compromisso válido pode mudar de tipo/status ao editar outro campo, pois o formulário envia o objeto normalizado.

**Recomendação:** validar data, horário, fim maior que início e enums no domínio do calendário; distinguir criação futura pelo cliente de manutenção administrativa de registros passados. Alinhar DTOs/enums e preservar explicitamente valores desconhecidos. Atualizar somente os campos alterados quando possível.

**Aceite:** dados inválidos recebem 400 em todas as entradas, sem persistência/evento. Carregar `Entrega`/`EmAndamento` e editar o título preserva tipo e status.

## 7. Tornar a reserva de horário atômica — P2

**Evidência:** a [consulta de conflitos e criação](../../toca-calendar/internal/services/appointment_service.go#L38) são operações separadas; o [INSERT](../../toca-calendar/internal/repositories/appointment_postgres.go#L29) não garante a exclusão de sobreposição.

**Impacto:** duas solicitações distintas simultâneas podem observar o mesmo intervalo livre. Idempotência de uma mesma requisição não resolve concorrência entre requisições diferentes.

**Recomendação:** implementar garantia transacional por corretor/agência e intervalo, por bloqueio apropriado ou restrição de banco compatível com o modelo.

**Aceite:** duas operações paralelas com sobreposição deixam apenas uma reserva e retornam conflito na outra; intervalos contíguos e compromissos cancelados seguem a regra de disponibilidade definida.

## 8. Preservar paginação, pesquisa e contagens da esteira — P2

**Evidência:** [DealsContext](../../toka/src/shared/context/DealsContext.tsx#L92) lê a primeira página de 100 itens; [fetchDealsList](../../toka/src/shared/deals/queries.ts#L11) devolve somente o array, descartando metadados que o [backend fornece](../../toca-deal/internal/api/v1/handlers/deal_handler.go#L413).

**Impacto:** negócios adicionais desaparecem de pesquisas/filtros locais e contagens podem parecer completas sem serem.

**Recomendação:** paginação e filtros no servidor, com metadados preservados e contagens por etapa independentes da página visível. Informar claramente quantidade carregada e total.

**Aceite:** com mais de 100 negócios, pesquisar um registro da página seguinte o encontra; contagens refletem o conjunto filtrado completo, e carregamento parcial é visível.

## 9. Comparar datas reais nos filtros da esteira — P2

**Evidência:** [useEsteiraDeals](../../toka/src/features/esteira/hooks/useEsteiraDeals.ts#L45) gera `dd/mm/aaaa`, enquanto o [filtro](../../toka/src/features/esteira/pages/Esteira.tsx#L123) compara textos como `Hoje`, `Ontem` e `dias`.

**Impacto:** negócios persistidos não satisfazem esses filtros, mesmo quando foram atualizados no período escolhido.

**Recomendação:** separar timestamp e texto de apresentação. Definir se o filtro usa criação ou atualização e comparar limites de dia/semana no fuso adotado pelo produto.

**Aceite:** registros do dia e da semana aparecem corretamente, incluindo limites de meia-noite; o rótulo explica o evento temporal filtrado.

## 10. Corrigir acessibilidade dos painéis laterais — P2

**Evidência:** [ExpandableSidePanel](../../toka/src/shared/components/ExpandableSidePanel.tsx#L125) não fornece semântica de diálogo nem gestão de foco; cada instância registra seu [listener global](../../toka/src/shared/components/ExpandableSidePanel.tsx#L81). No navegador, abrir detalhes da agenda e pressionar Tab moveu o foco para um dia do calendário ao fundo.

**Impacto:** teclado e leitor de tela podem operar elementos encobertos; painéis sobrepostos podem reagir ao mesmo Escape.

**Recomendação:** reutilizar `Sheet`/`Dialog`, preservando expansão. Definir título, foco inicial, contenção e retorno de foco; Escape deve afetar apenas a camada superior.

**Aceite:** foco entra no painel, permanece nele e retorna ao acionador ao fechar; Escape em painel aninhado fecha somente o painel superior. Exercitar o componente real no teste, sem substituí-lo por uma `div`.

## 11. Nomear controles e campos — P2

**Evidência:** [botão de IA](../../toka/src/apps/admin/Layout.tsx#L312), [notificações](../../toka/src/shared/components/NotificationBell.tsx#L213) e [busca de manutenção](../../toka/src/shared/pages/Maintenance.tsx#L415). A árvore de acessibilidade local confirmou controles sem nome; placeholder e tooltip visual não garantem nome acessível.

**Recomendação:** adicionar nomes acessíveis explícitos e labels de campos; informar estado expandido/pressionado quando aplicável e ocultar ícones decorativos da árvore.

**Aceite:** controles são encontrados por papel e nome compreensível; abrir notificações e pesquisar funciona com teclado e leitura assistiva, independentemente de haver contador de notificações.

## 12. Melhorar alertas e diagnóstico de falhas — P2

**Evidência:** as regras [rápida](../../docs/observability/prometheus/alerts.yml#L19) e [lenta](../../docs/observability/prometheus/alerts.yml#L34) dividem erros por uma taxa total limitada a no mínimo 1 requisição/segundo, distorcendo a proporção em baixo tráfego. [ErrorBoundary](../../toka/src/shared/components/ErrorBoundary.tsx#L25) e [cliente HTTP](../../toka/src/shared/services/api.ts#L217) registram principalmente no console; o [App](../../toka/src/app/App.tsx#L10) não configura coletor nesse boundary. O backend já oferece [request ID](../../pkg/middleware/request_id.go#L17).

**Impacto:** indisponibilidade em rotas pouco acessadas pode ficar subestimada; um relato de “erro 500 ao salvar” exige investigação manual sem ligação direta entre tela e log. A ativação dessas regras em produção não foi verificada.

**Recomendação:** corrigir a razão com proteção adequada para denominador zero e política separada de volume; testar regras com séries sintéticas. Correlacionar falhas do frontend com operação, release e request ID, oferecendo código de suporte e recuperação que preserve o formulário. Não registrar dados pessoais ou conteúdos de formulário.

**Aceite:** testes das regras cobrem baixo/alto tráfego, zero requisições e falha total. Um 500 ao salvar é rastreável até o backend pelo código exibido, sem perda dos valores digitados e sem informação sensível na telemetria.

## 13. Tornar estados e cancelamento de visita mais claros — P2

**Evidência:** o [badge do portal](../../toka/src/apps/portal/pages/PortalDashboard.tsx#L515) usa a mesma classe positiva para diferentes estados. A [ação de cancelar](../../toka/src/apps/portal/pages/PortalDashboard.tsx#L235) envia a solicitação diretamente.

**Recomendação de UX:** distinguir visualmente solicitação aguardando aprovação, confirmação, reagendamento e cancelamento, sempre com texto além da cor. Usar “Cancelar solicitação” antes da confirmação. Para visita já confirmada, apresentar uma confirmação contextual com imóvel, data e horário, explicando o efeito do cancelamento.

**Aceite:** pendente não parece confirmado; cancelado tem apresentação inequívoca. Cancelamento de visita confirmada só é enviado após a confirmação contextual, e o resultado aparece em portal e agenda.

## 14. Reduzir concentração de responsabilidades e coerções de tipo — P3

**Evidência:** [Finance](../../toka/src/shared/pages/Finance.tsx), [Calendar](../../toka/src/shared/pages/Calendar.tsx) e [PortalDealDetail](../../toka/src/apps/portal/pages/PortalDealDetail.tsx) excedem 1.500 linhas. O recorte de arquivos TypeScript de produção, excluindo testes e declarações, contém 17 arquivos acima de 1.000 linhas e 337 ocorrências de `as any`. São indicadores de custo de manutenção, não prova isolada de defeito.

**Recomendação:** extrair progressivamente componentes de fluxo, hooks de leitura/mutação e funções de domínio; substituir coerções primeiro nos contratos que já apresentaram divergências. Compartilhar validação/DTOs por contrato definido, evitando duplicação de regras entre portal e painel.

**Aceite:** cada extração preserva o comportamento existente, reduz o alcance das dependências e possui verificações voltadas ao risco do fluxo. Não realizar uma reescrita ampla para cumprir métricas de tamanho.

## Sequência de execução sugerida

1. **Integridade e acesso:** itens 1–3, acompanhados de testes de vínculo, eventos obsoletos e concorrência.
2. **Estado e cobertura:** itens 4–5, estabelecendo fonte de dados única e prova real das jornadas críticas.
3. **Agenda e esteira:** itens 6–9, alinhando domínio, concorrência, completude e filtros.
4. **UX e operação:** itens 10–13, com roteiro de teclado, estados de visita e rastreabilidade de falhas.
5. **Manutenção contínua:** item 14 junto das alterações anteriores, sem bloquear as correções por uma refatoração geral.

Nenhuma correção de produto, migração, publicação ou alteração de dados foi realizada durante a revisão inicial. O estado posterior da implementação está no acompanhamento vinculado no início deste documento. As novas provas com banco real e concorrência estão no acompanhamento. Homologação mobile, webhooks externos e configuração efetiva de produção continuam fora das verificações desta execução.
