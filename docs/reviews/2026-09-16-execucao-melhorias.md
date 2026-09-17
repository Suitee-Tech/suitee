# Execução das melhorias do review

**Status:** entrega dos itens 1–13 concluída no recorte documentado; item 14 com refatoração incremental entregue e evolução contínua. Jornadas HTTP de visita e financeiro passaram com serviços reais, assim como PostgreSQL, suíte frontend, build, documentação e Graphify. Nenhuma publicação realizada.

Base: [review de 16/09/2026](2026-09-16-estado-aplicacao-review.md), commit inicial `1164b7d2`. A execução mantém a ordem de prioridade do review. As verificações abaixo são desta implementação, separadas das verificações da revisão inicial.

## Itens 1–4

| Item | Implementação | Evidência de aceite |
| --- | --- | --- |
| 1 — vínculo para conversas | `EnsureDirectChannel` aplica a mesma autorização de cliente usada nas visitas antes de contactar comunicação. Handler retorna 403 para cliente sem vínculo e 404 para lead inexistente. | Testes com serviço HTTP de comunicação comprovam zero chamadas para cliente sem vínculo/sem conta e preservação dos participantes para proprietário e identidade alternativa por e-mail autenticado. Testes do handler comprovam 403/404. |
| 2 — tentativa de assinatura | Recusa/expiração incluem envelope externo; somente a tentativa correspondente e estados pendente/parcialmente assinado permitem desbloqueio. Antes de `envelope_started`, a tentativa é conferida no serviço de assinatura pelo envelope e pela data de criação em relação ao último envio. Nova tentativa limpa a correlação anterior. | Eventos de envelope antigo, sem correlação, com signatário desconhecido e em estados finais não alteram contrato/projeções. Indisponibilidade gera erro para retry. CAS impede sobrescrita concorrente. Redelivery recupera uma projeção que falhou após a recusa já persistida, sem regravar o contrato. |
| 3 — persistência das visitas | Solicitação, reagendamento, confirmação e cancelamento usam `Patch` apenas de `visit_request`, com versão e timestamp. Alterações em outros campos podem ser incorporadas por retry; visita/cliente/corretor concorrentes geram 409. A leitura e o retorno do Patch usam versões das colunas SQL. | Testes intercalam edição de nome/telefone durante a chamada ao calendário e preservam as duas alterações. Testes cobrem visita/corretor alterados e retry idêntico. PostgreSQL real comprova versão SQL, rejeição de versão antiga, preservação do telefone, reutilização da versão retornada, agência distinta e registro excluído, com e sem `updated_seq`. |
| 4 — detalhes da esteira | Removida a cópia local `latestDeals`. Detalhes e mutações observam o mesmo cache React Query; confirmação cancela leituras anteriores e revisões mais antigas não substituem dados mais novos. Comparação preserva precisão de nanossegundos dos timestamps Go. | Testes cobrem resposta persistida nos caches, atualização externa após edição local, resposta tardia e timestamps diferentes apenas em nanossegundos. |

Fontes e regressões:

- [Autorização das conversas](../../toca-crm/internal/service/lead_service.go), [regressões do serviço](../../toca-crm/internal/service/lead_channel_service_test.go) e [regressões HTTP](../../toca-crm/internal/api/v1/handlers/lead_channel_handler_test.go).
- [Correlação da assinatura](../../toca-deal/internal/services/signature_attempt.go), [subscribers](../../toca-deal/internal/services/signature_subscribers.go) e [regressões de tentativa/retry](../../toca-deal/internal/services/signature_attempt_test.go).
- [Persistência parcial da visita](../../toca-crm/internal/service/lead_visit_persistence.go), [repositório](../../toca-crm/internal/repository/lead_postgres.go), [regressões de intercalação](../../toca-crm/internal/service/lead_visit_concurrency_test.go) e [prova PostgreSQL](../../toca-crm/internal/repository/lead_postgres_integration_test.go).
- [Cache de negócios](../../toka/src/shared/context/DealsContext.tsx), [comparação de revisões](../../toka/src/shared/deals/revisions.ts), [consumidor de detalhes](../../toka/src/features/esteira/components/EsteiraDealDetails.tsx) e [regressões do cache](../../toka/src/shared/context/DealsContext.commission.test.tsx).

## Item 5 — CI com banco real

Adicionado [job `postgres-integration`](../../.github/workflows/ci.yml) com PostgreSQL 17 descartável e matriz CRM/contratos/calendário. O job executa testes selecionados com `-count=1`, guarda eventos JSON e exige um resultado `pass` para o teste esperado, sem qualquer `skip`. Isso também impede aprovação quando o seletor não encontra o teste.

Os três testes da matriz passaram localmente em bancos QA separados. A fixture do CRM recusa qualquer banco cujo nome não comece com `toca_review_qa_`; a de contratos usa o prefixo `toca_contract_regen_qa_`. Nenhum schema ou registro da aplicação foi modificado por essas provas. O YAML do CI foi validado localmente; a execução no GitHub Actions ainda não ocorreu.

O novo [job financeiro migrado](../../scripts/test-migrated-financial.sh) cria um projeto Supabase local próprio, aplica todas as migrations copiadas do repositório e exige as jornadas PostgreSQL de venda, locação e obrigações administradas. Essas três jornadas e a prova de RLS passaram localmente. A prova RLS usa `SET ROLE authenticated` e concede acesso ao schema privado somente na transação revertida do teste; as políticas são as instaladas pelas migrations.

A [stack de testes](../../scripts/test-stack.sh) agora inclui a jornada portal → agenda → portal pelo gateway real, com retry, confirmação, reagendamento, cancelamento e leitura após reiniciar CRM/calendário. A [jornada financeira HTTP](../../scripts/test-stack-fixture/financial.compose.yml) conecta contrato e financeiro por RabbitMQ ao banco migrado, verifica assinatura interna sintética, criação da obrigação pelo worker, recebimento manual, retry e leitura após reinício. A jornada financeira HTTP passou, incluindo geração da cobrança e comissão pelo worker, assinatura repetida sem duplicação, isolamento de agência no acesso à cobrança, recebimento repetido com um único pagamento e leitura após reinício. A jornada portal → agenda → portal passou pelo gateway real: retry sem duplicação (um único compromisso no SQL), cliente sem vínculo recusado, acesso direto à agenda recusado ao cliente, isolamento entre agências, confirmação com leitura imediata no portal, reagendamento e cancelamento. A leitura após reiniciar CRM/calendário também passou. O comando `make test-stack` terminou com exit 0 e limpou seu projeto descartável.

Os JWTs são emitidos por [fixture de autenticação](../../scripts/test-stack-fixture/main.go), sem endpoints de negócio simulados. As provas não exercitam login OTP/Supabase nem o provedor externo de assinatura. Dados e comprovante financeiro são sintéticos. Os containers financeiros QA usam modo debug e uma conexão privilegiada ao banco próprio; a prova de políticas RLS é executada separadamente com `SET ROLE authenticated`. Não equivale a homologação das credenciais/URIs de produção.

A primeira execução da stack encontrou um erro no [bootstrap PostgreSQL](../../scripts/postgres/init.sql): o índice de invoices referenciava `deleted_at` antes da criação da coluna. O bootstrap foi corrigido. A leitura da visita após confirmação revelou cache autenticado de 10 segundos no gateway: [middleware](../../gateway/internal/middleware/redis_cache.go) agora evita cache de requisições autenticadas, token em query e chave interna, com `private, no-store`; [regressões](../../gateway/internal/middleware/redis_cache_test.go) comprovam que Redis não é acessado nesses casos. A stack também aplica a migration de backoff do outbox. Checagens de saúde QA toleram inicialização mais lenta sob carga; configuração de produção permanece independente. RabbitMQ de teste utiliza dois schedulers.

## Item 6 — invariantes e preservação da agenda

[Validação no domínio](../../toca-calendar/internal/models/appointment/validation.go) exige data civil canônica, horários HH:MM, fim posterior ao início no mesmo dia e enums reconhecidos para novas entradas. Criação, criação idempotente e atualização aplicam a validação antes da persistência/eventos. Entradas administrativas e internas retornam 400; o cliente HTTP propaga esse resultado aos portais. O portal de negócios agora rejeita datas passadas/inválidas antes de contactar o calendário; a manutenção administrativa no domínio aceita datas históricas.

Enums legados inalterados podem ser mantidos. Frontend reconhece `Entrega`/`Em Andamento`, preserva valores desconhecidos recebidos, exibe seus rótulos e inclui uma opção para o valor legado no formulário. Edição da agenda envia somente campos alterados, evitando sobrescrever tipo/status ao mudar o título.

Regressões: [comandos e eventos](../../toca-calendar/internal/services/appointment_validation_test.go), [HTTP 400](../../toca-calendar/internal/handlers/appointment_handler_test.go), [datas do portal](../../toca-deal/internal/services/deal_portal_appointment_test.go) e [preservação no contexto frontend](../../toka/src/shared/context/CalendarContext.test.tsx). Testes Go e cinco testes do contexto passaram; TypeScript passou. A suíte frontend completa passou após estas alterações: 147 arquivos e 960 testes. A suíte final passou com os itens posteriores registrados abaixo.

## Item 7 — reserva transacional

O [repositório PostgreSQL](../../toca-calendar/internal/repositories/appointment_postgres.go) adquire um lock transacional por imobiliária/corretor/dia e consulta sobreposições na mesma transação da criação/atualização. Cancelamento libera o intervalo; reativação faz nova checagem. A [migration de índice](../../supabase/migrations/20260916180000_calendar_agent_day_reservations.sql) dá suporte à consulta, sem modificar registros existentes.

[Prova PostgreSQL](../../toca-calendar/internal/repositories/appointment_postgres_integration_test.go) passou em duas execuções consecutivas: oito criações simultâneas aceitam uma reserva; dois reagendamentos simultâneos aceitam um; intervalos adjacentes, outra imobiliária e outro corretor permanecem válidos; reativação não ocupa um intervalo já reservado. A garantia exige os caminhos de escrita deste repositório; não saneia sobreposições legadas nem protege SQL externo que ignore o protocolo de lock.

## Itens 8–9 — esteira completa e datas reais

[Leitura completa](../../toka/src/shared/deals/queries.ts) preserva o total da API e coleta todas as páginas antes de disponibilizar a lista à esteira e aos seletores da agenda. Falha numa página posterior ou mudança do total rejeita a leitura, com mensagem persistente e ação de tentar novamente; uma lista parcial não é publicada como completa. Query keys e invalidações contemplam o conjunto completo por agência. [Regressões](../../toka/src/shared/deals/queries.test.ts) cobrem 225 negócios, erro posterior, total instável e cancelamento da coleta.

[Filtros temporais](../../toka/src/features/esteira/utils/dealDateFilter.ts) usam `updated_at`, separado da data de apresentação. “Hoje” corresponde ao dia civil local apresentado no browser; “Últimos 7 dias” inclui hoje e os seis dias anteriores. Datas inválidas/ausentes não entram nesses recortes. [Regressões](../../toka/src/features/esteira/utils/dealDateFilter.test.ts) cobrem meia-noite, fim do dia e extremos do intervalo. Os onze testes focados de paginação/cache/datas passaram, assim como TypeScript.

Esta etapa garante completude da coleta; não fornece snapshot transacional entre páginas. Filtros e contagens permanecem no cliente. Paginação/filtros por servidor e cursor estável continuam evolução para carteiras maiores.

## Itens 10–11 — teclado e nomes acessíveis

[ExpandableSidePanel](../../toka/src/shared/components/ExpandableSidePanel.tsx) usa a primitiva Radix Dialog, com título acessível, contenção de foco e retorno ao acionador. Escape atua somente na camada superior; se expandida, primeiro recolhe essa camada. Atalho de expansão fica no conteúdo, sem listeners globais por instância. Os painéis da agenda têm nomes contextuais.

[Dois testes com o componente real](../../toka/src/shared/components/ExpandableSidePanel.test.tsx) passaram: Tab permanece no diálogo, fechamento retorna foco ao acionador e Escape num painel aninhado preserva seu pai. Não substituem inspeção visual/assistiva em browser publicado.

Assistente de IA, notificações e busca de manutenção recebem nomes explícitos. IA informa expansão, filtros de notificações informam seleção e o sino tem nome com ou sem contador. TypeScript e fronteiras de features passaram.

## Item 12 — falhas rastreáveis e alertas sem distorção

[Diagnósticos frontend](../../toka/src/shared/lib/errorDiagnostics.ts), [coletor no gateway](../../gateway/internal/handlers/client_errors.go) e [CORS](../../pkg/middleware/cors.go) correlacionam operação/código/release/request ID. Agenda mantém os valores digitados após falha; erro de renderização apresenta código de suporte e detalhes de exceção ficam restritos a desenvolvimento. Os dois clientes HTTP, portal e painel, participam da coleta.

Regressões verificam ausência de conteúdo de formulário, URLs, tokens e identidade; limites de corpo/campos; e código rastreável. [Guia operacional](../observability/frontend-errors.md) registra payload, consulta, limites e ordem de publicação.

[Regras 5xx](../observability/prometheus/alerts.yml) dividem pela taxa total real e excluem denominador zero. `promtool test rules` passou nos dez cenários de alertas rápidos/lentos com tráfego baixo, alto, falha total, serviço saudável e ocioso. Essa execução não prova que as regras foram recarregadas no Prometheus de produção.

## Itens 13–14 — visita clara e refatoração incremental

[PortalVisitActions](../../toka/src/apps/portal/components/PortalVisitActions.tsx) extrai apresentação e cancelamento do dashboard. Solicitação pendente usa estado de atenção e “Cancelar solicitação”; confirmada usa estado positivo; reagendada/em andamento usa informação; cancelada usa estado crítico e concluída neutro. Texto acompanha a cor.

Cancelamento de visita confirmada/reagendada/em andamento exige confirmação com imóvel, data/horário e efeito na agenda. “Manter visita” não envia requisição; falha mantém a confirmação aberta. [Quatro regressões](../../toka/src/apps/portal/components/PortalVisitActions.test.tsx) passaram, incluindo ausência de envio antes da confirmação.

O [mapeamento tipado da esteira](../../toka/src/features/esteira/utils/mapDealToEsteiraDeal.ts) foi extraído do hook; campos temporais e vínculos preservam seus contratos. Documento opcional do lead passa pelo DTO tipado e seu mapeador, removendo a coerção `as any` desse consumidor. As validações de calendário, datas e diagnósticos têm módulos próprios. Dois testes do mapeador passaram, incluindo precisão dos timestamps e vínculo ausente. A decomposição das páginas de financeiro/calendário/negócio continua gradual; esta entrega não pretende eliminar todas as coerções ou arquivos grandes.

## Verificações desta implementação

- `go test ./toca-crm/... ./toca-deal/... ./pkg/clients`: passou. Os testes de banco opcionais não configurados nessa execução continuam podendo ser pulados; as provas PostgreSQL obrigatórias foram executadas separadamente com suas variáveis configuradas.
- Regressões adicionais de assinatura/redelivery: passaram após a última alteração.
- PostgreSQL real: `TestLeadPostgresVisitCAS`, `TestContractRegenerationPostgres` e `TestAppointmentPostgresAtomicReservation` passaram sem skip. O calendário também executou a migration de índice real na fixture.
- Vitest completo, serial: **152 arquivos e 975 testes passaram** na suíte final. Depois dela, dois testes do novo mapeador e três testes da página de agenda passaram no recorte focado. Diagnósticos/transporte foram conferidos também em quatro testes focados, incluindo HTTP local sem `crypto.randomUUID` e preservação de header já definido.
- `tsc --build --noEmit`: passou.
- Verificação de fronteiras entre features: passou.
- Build e orçamento de bundle passaram também na imagem frontend final da stack, com os itens posteriores. Existem avisos de CSS, tamanho de chunks e `__dirname` no Vite, registrados como trabalho posterior.
- Validação documental passou: 136 Markdown, 619 rotas e 136 vínculos de eventos; 198 links legados permanecem no baseline.

## Graphify

Executado `graphify update .` usando o interpretador da `.venv`, com extração AST e sem chamadas a modelos externos. Foram atualizados `graph.json`, `GRAPH_REPORT.md` e manifest; documentos são mantidos aqui e a atualização AST não realiza extração semântica deles.

O comando informou arquivos de dados/JSON sem nós e não regenerou `graph.html` porque o grafo excede o limite de 5.000 nós. Portanto, a visualização HTML anterior não deve ser usada como prova de que o mapa visual acompanha esta implementação. A atualização final depois das últimas mudanças de código passou: 21.010 nós, 49.689 arestas e 1.135 comunidades; uma consulta encontrou os novos módulos de visita, filtro temporal, mapeamento e request ID.

## Limites e próximo passo

A proteção do item 3 preserva o CRM; a chamada ao calendário e a gravação do CRM ainda não constituem uma transação única. Conflitos detectados após a chamada exigem releitura/reconciliação. O item 7 protege a reserva dentro do calendário.

As alterações desta etapa ainda não foram publicadas nem revalidadas na aplicação Docker em execução ou contra o provedor externo de assinatura. Os testes de UI exercitam o cache observado pelos detalhes, sem edição de negócios reais no navegador.

Entrega local encerrada com as duas jornadas reais aprovadas. Próximas etapas operacionais: publicar por meio do fluxo normal do projeto, aplicar a migration e homologar teclado/mobile, provedor externo de assinatura e observabilidade no ambiente publicado. A decomposição das páginas continua incremental.

## Continuidade em 17/09/2026

O usuário definiu a próxima etapa como **somente preparação local**. A [homologação de UX e preparação de release](2026-09-17-preparacao-local-release.md) registra os cenários de navegador, correções de foco e alinhamento da CLI/gates. Publicação e migração remota permanecem fora do escopo autorizado desta etapa.

## Implementação posterior ao diagnóstico

As cinco prioridades do diagnóstico foram tratadas na [rodada de correções de 17/09/2026](2026-09-17-correcao-novo-diagnostico.md), com comportamento, recuperação e evidências separados das validações históricas acima.
