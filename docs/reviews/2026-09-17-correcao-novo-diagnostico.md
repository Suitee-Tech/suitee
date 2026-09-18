# Correções do diagnóstico de 17/09/2026

Esta execução implementa as cinco prioridades do [novo diagnóstico](2026-09-17-novo-diagnostico.md). O escopo continua sendo preparação e validação local. Não houve publicação, aplicação de migrações remotas nem alteração da stack usada pelo desenvolvedor.

## Mudanças e comportamento

| Prioridade | Correção | Comportamento resultante |
| --- | --- | --- |
| P1 — assinatura concluída | Correlação por envelope, estados permitidos e revisão otimista; CAS transacional junto à projeção do negócio e ao outbox quando PostgreSQL/RabbitMQ estão configurados | Eventos de uma tentativa anterior ou sem correlação não assinam a tentativa atual. Contratos ativos, encerrados, expirados ou devolvidos a rascunho mantêm seu estado. Redelivery mantém a evidência original; a conclusão já aplicada recupera a projeção sem republicar o evento. |
| P1 — edição concorrente da agenda | Revisão observada no formulário (`expected_updated_at`), comparação no serviço e condição atômica na gravação PostgreSQL | Outra edição entre leitura e gravação produz 409; a edição concorrente é preservada. A interface mantém os dados do formulário e consulta o estado atual. A reserva de corretor/dia e a validação de sobreposição continuam na mesma transação. |
| P1 — visita entre CRM e agenda | Intenção durável em `crm.leads.metadata.visit_operation`, UUID do compromisso reservado antes do HTTP, lease com token, recuperação periódica e compensação | Falha ou reinício não perde o vínculo planejado. Retry recupera a mesma operação. Troca de cliente/corretor ou alteração da visita impede sobrescrita; um compromisso novo conflitante é cancelado, preservando seu histórico. CRM recebe os valores efetivamente devolvidos pela agenda. |
| P2 — vínculos do formulário | `dealId` nos DTOs de criação/edição; `deal_id` no handler; ponteiros para distinguir imóvel omitido de remoção explícita; normalização sem restaurar vínculo removido | Selecionar um negócio persiste o vínculo. Remover um imóvel limpa ID e apresentação. Cliente, lead e negócio de uma visita originada do portal continuam protegidos no serviço. |
| P2 — paginação | Coletor compartilhado, total estável, rejeição de repetidos/incompletos, cancelamento de requisições e desempate por ID na ordenação PostgreSQL | Mudança de total rejeita a coleção inteira e permite repetir a leitura. Troca de escopo/desmontagem aborta a coleta, inclusive a reconciliação após erro de edição. |

A agenda rejeita uma revisão obsoleta, incluindo mudanças em campos distintos. Não tenta adivinhar qual edição deve prevalecer. Consumidores da API que editam uma cópia previamente carregada devem enviar `expected_updated_at`; as rotas continuam aceitando consumidores antigos, mantendo o guard na janela de leitura/gravação do servidor.

## Operação e recuperação de visitas

A intenção usa o JSONB já existente, sem mudança de schema. Atualizações completas do lead preservam `visit_operation` e `visit_request`; somente o patch especializado modifica esses campos. A conclusão limpa a intenção e grava a visita em um único patch condicionado por sequência/timestamp.

O worker inicia junto ao CRM, respeita seu contexto de shutdown e consulta até 100 intenções elegíveis a cada 30 segundos. A execução usa lease de dois minutos e token trocado por CAS; uma execução antiga não pode concluir a intenção de outro executor. A consulta usa o pool de serviço, e cada lead é recarregado e tratado no seu tenant. Erro de rede libera a lease para retry. Reinício abrupto aguarda a expiração da lease antes de retomar.

Quando uma criação já chegou à agenda antes da perda de resposta, a recuperação consulta seu UUID reservado e adota os campos canônicos, inclusive alterações posteriores do corretor, sem descartar a intenção nem criar outro compromisso.

Na edição de um compromisso existente, a intenção preserva a revisão observada da agenda. Uma resposta perdida é recuperada pelo estado canônico quando ele já corresponde à intenção. Uma edição posterior feita na agenda recebe precedência: o retry obsoleto falha com conflito, sem restaurar os horários antigos. Retry com outro conteúdo primeiro resolve a operação anterior e exige nova tentativa explícita quando o conteúdo difere.

A compensação cancela somente o compromisso recém-criado pela operação inválida. Compromissos existentes mantêm o vínculo e são lidos da agenda como fonte canônica. Falha na compensação mantém a intenção para recuperação posterior.

## Validação

- Regressão dos serviços de contratos, agenda, CRM e cliente HTTP: passou.
- PostgreSQL descartável: reserva concorrente, revisão de agenda, CAS de lead com sequência e fallback por timestamp, preservação da intenção e consulta do worker passaram. A escrita transacional do contrato foi validada com rollback da atualização e de um registro de evento de prova; esse teste não depende de um provedor externo.
- Frontend focado: 14 testes passaram, cobrindo DTOs, remoção de vínculos, revisão, coleção completa, total instável, cancelamento e rollback de edição.
- Chromium desktop/mobile: 6 cenários passaram em build novo com APIs sintéticas, incluindo teclado/foco, erro 500 e recuperação da tentativa.
- TypeScript, classificação E2E e fronteiras de features: passaram.
- Suíte completa frontend: 154 arquivos e 983 testes passaram, sem falhas ou testes ignorados; relatório JSON preservado.
- Stack Docker efêmera com a versão final: solicitação portal → agenda → portal, isolamento entre clientes/imobiliárias, retry sem duplicação, confirmação, reagendamento e cancelamento passaram. A prova HTTP de revisão obsoleta retornou 409 e preservou o título recente; persistência após reinício de CRM/calendário passou. O runner encerrou seus containers/volumes/imagens locais.
- Graphify AST final: 21.084 nós, 49.861 arestas e 1.125 comunidades; consulta das relações de recuperação e CAS confirmada. HTML não regenerado pelo limite de 5.000 nós; 30 fontes de dados/JSON sem nós continuam reportadas pelo extrator. Não houve chamadas a modelos externos.
- Documentação: 139 Markdown, 619 rotas, 136 vínculos de eventos e 198 links legados no baseline validados.

O coletor e a ordenação estável não fornecem snapshot entre páginas. Uma substituição concorrente que preserve a contagem ainda exige cursor/snapshot versionado no servidor para ser detectada. Esta rodada elimina os truncamentos e totais instáveis reproduzidos no diagnóstico.

Provedor externo de assinatura, produção, Safari/aparelho real e leitor de tela continuam fora da evidência desta execução. A stack da aplicação em uso não foi reiniciada; ela necessita do fluxo de release posterior para receber as alterações.

Os [resultados consolidados](evidence/2026-09-17-correcao-diagnostico.txt) registram os testes e seus escopos. Os três testes PostgreSQL que ficam condicionados a variáveis de ambiente na regressão comum foram executados separadamente, sem skip, nos bancos descartáveis.
