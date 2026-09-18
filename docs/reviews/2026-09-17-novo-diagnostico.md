# Novo diagnóstico da aplicação — 17/09/2026

**Estado histórico:** diagnóstico local concluído. Os achados abaixo foram posteriormente tratados na [rodada de correções](2026-09-17-correcao-novo-diagnostico.md). Base: `1164b7d2` mais as alterações ainda não commitadas das etapas anteriores. Esta revisão avalia o código atual, sem confundi-lo com o estado publicado.

As melhorias de interação da agenda/portal passaram novamente nos seis cenários de navegador desktop/mobile. Na conclusão deste diagnóstico, a prioridade seguinte era a integridade das transições e gravações: os três problemas P1 descritos abaixo foram tratados na rodada de correções posterior.

## Escopo e evidência

Graphify foi consultado para orientar as relações; as conclusões foram verificadas no código. Foram executadas sondas temporárias com os serviços/handlers reais e repositórios/respostas HTTP sintéticos. Elas reproduziram interleavings e eventos obsoletos de forma determinística, sem banco remoto, webhook real ou alteração de dados da aplicação em uso.

Os [logs das reproduções](evidence/2026-09-17-diagnostic-probes.txt) foram preservados. **PASS nas sondas significa que o comportamento incorreto foi reproduzido**, pois suas asserções verificavam o defeito observado. Os arquivos temporários foram removidos; nenhuma correção de produto foi implementada neste diagnóstico.

## Prioridades

| Ordem | Prioridade | Problema | Evidência |
| --- | --- | --- | --- |
| 1 | P1 | Eventos de assinatura concluída podem alterar tentativa atual e estados terminais | Reproduzido em serviço/subscriber com fixtures |
| 2 | P1 | Atualização parcial da agenda apaga edição concorrente de outro campo | Reproduzido no handler HTTP com interleaving de repositório |
| 3 | P1 | Agenda grava antes do CRM; conflito deixa compromisso sem vínculo e retry pode divergir | Reproduzido no serviço CRM com agenda sintética |
| 4 | P2 | Remoção de imóvel é ignorada; escolha de negócio não participa do payload de gravação | Remoção reproduzida em HTTP; negócio confirmado no código |
| 5 | P2 | Paginação da agenda aceita total variável e publica coleção inconsistente | Reproduzido com duas páginas HTTP sintéticas |

### 1. Estender proteção aos eventos de assinatura concluída

[NewSignerSignedHandler](../../toca-deal/internal/services/signature_subscribers.go#L78) não repassa `external_envelope_id` ao serviço, embora o [contrato do evento](../../pkg/events/contracts/signature_events.go#L62) o forneça. [MarkSignerSignedExternally](../../toca-deal/internal/services/contract_service.go#L1044) grava no signatário atual sem validar tentativa/estado/versionamento da transição.

[MarkSignedExternally](../../toca-deal/internal/services/contract_service.go#L1341) só interrompe o caminho de gravação quando o contrato já é `SIGNED` para o mesmo envelope. Nos demais casos, atribui `SIGNED` e substitui o envelope, sem verificar se o evento pertence à tentativa ativa.

**Reprodução:** envelope antigo substituiu o atual, marcou contrato como assinado e publicou `ContractSignedEvent`. Um evento individual do envelope antigo marcou o signatário atual e promoveu o contrato para `PARTIALLY_SIGNED`. Eventos de conclusão sobre `ACTIVE`, `TERMINATED` e `EXPIRED` mudaram cada um para `SIGNED` e publicaram novo evento. Isso comprova a regressão no serviço; não demonstra criação duplicada de obrigações financeiras, pois os consumidores têm suas próprias regras/idempotência.

A proteção recente para recusa/expiração continua passando nos testes; ela não cobre esses dois eventos de sucesso.

**Correção recomendada:** exigir correlação com a tentativa ativa nos dois handlers, definir transições permitidas e aplicar guarda de versão/estado na mesma transação da gravação/outbox. Redelivery válido deve recuperar projeções sem regredir o contrato nem reaplicar a transição financeira.

**Aceite:** eventos antigos, sem correlação ou recebidos após término/ativação não alteram contrato, documentos ou signatários. Evento válido e seu retry mantêm um resultado único; concorrência com cancelamento/regeneração é testada.

### 2. Preservar edições concorrentes dentro da agenda

O [handler](../../toca-calendar/internal/handlers/appointment_handler.go#L197) lê o compromisso inteiro e aplica os campos recebidos sobre essa cópia. O [serviço](../../toca-calendar/internal/services/appointment_service.go#L103) relê o registro, mas continua gravando a cópia anterior. O [UPDATE PostgreSQL](../../toca-calendar/internal/repositories/appointment_postgres.go#L51) substitui todo o `metadata`, sem condição de versão.

**Reprodução:** entre a leitura do handler e a do serviço, outro operador mudou o título. Uma requisição que enviava somente `{"status":"Confirmado"}` retornou HTTP 200 e restaurou o título antigo. O teste usa um interleaving controlado; concorrência real em PostgreSQL não foi executada nesta revisão. A falta de guarda também está confirmada no SQL.

A reserva atômica de horário entregue anteriormente protege sobreposição entre compromissos; não preserva campos de duas edições do mesmo compromisso.

**Correção recomendada:** representar explicitamente o patch e aplicá-lo à versão corrente dentro da transação, com versão esperada para campos conflitantes. Retornar 409 para conflito efetivo e preservar alterações em campos independentes.

**Aceite:** confirmação concorrente com mudança de título preserva ambos; duas mudanças concorrentes no mesmo horário/status têm resultado definido e conflito visível; a proteção de sobreposição permanece válida.

### 3. Reconciliar gravações de visita entre CRM e agenda

[RequestLeadVisit](../../toca-crm/internal/service/lead_visit_service.go#L188) cria/atualiza a agenda antes de [persistir a visita no CRM](../../toca-crm/internal/service/lead_visit_service.go#L204). Se o CAS rejeitar mudança de vínculo/corretor, a agenda já foi alterada e não há compensação/reconciliação durável nessa operação.

Além disso, o UUID de recuperação omite horário final e observação. [CreateIdempotent](../../toca-calendar/internal/services/appointment_service.go#L70) reutiliza o compromisso por identidade e devolve o registro existente; o CRM constrói a próxima visita usando o payload pedido, em vez dos valores devolvidos pela agenda.

**Reprodução:** mudança de corretor durante a criação fez a solicitação retornar conflito. A agenda manteve um compromisso e o CRM ficou sem `VisitRequest`. Depois de restabelecer o vínculo, uma tentativa para o mesmo início, com fim alterado de 15h para 16h e nova observação, retornou sucesso: CRM registrou 16h e agenda conservou 15h e a observação anterior.

**Correção recomendada:** persistir intenção/operação recuperável e reconciliar seu resultado entre serviços. Retorno idempotente deve validar o payload ou atualizar o compromisso de forma segura; o CRM deve confirmar o estado efetivamente gravado. Não resolver apenas com UUID novo por payload, pois isso pode transformar retries em compromissos duplicados.

**Aceite:** falha/confirmação perdida após a gravação não deixa compromisso sem vínculo permanentemente; retries idênticos são únicos; retries com alterações têm resultado explícito e agenda/portal exibem os mesmos valores; troca de corretor concorrente não deixa reserva atribuída incorretamente.

### 4. Alinhar controles de vínculo ao contrato de gravação

**Remover imóvel:** [o formulário limpa `propertyId`](../../toka/src/shared/pages/Calendar.tsx#L1332), mas [o handler ignora strings vazias](../../toca-calendar/internal/handlers/appointment_handler.go#L232). A normalização [também usa fallback por valor truthy](../../toka/src/shared/context/CalendarContext.tsx#L113), o que impediria representar uma remoção válida mesmo após mudar o backend.

**Reprodução:** `{"property_id":"","property":""}` retornou HTTP 200 mantendo o imóvel e seu rótulo anteriores.

**Selecionar negócio:** [o formulário grava `contractId`](../../toka/src/shared/pages/Calendar.tsx#L1337), mas os [DTOs](../../toka/src/shared/services/calendar.service.ts#L69), [mapeamento de atualização](../../toka/src/shared/context/CalendarContext.tsx#L129) e [criação](../../toka/src/shared/context/CalendarContext.tsx#L230) não enviam `deal_id`. A normalização pode manter `contractId` pelo fallback local, fazendo o vínculo parecer salvo até a releitura. Essa parte foi confirmada no código, sem reprodução de navegador nesta execução.

**Correção recomendada:** distinguir campo ausente de remoção explícita e mapear o vínculo de negócio nos consumidores suportados. Validar regras para visitas originadas no portal antes de permitir remover/trocar seus vínculos; os vínculos protegidos não devem ser liberados indiscriminadamente.

**Aceite:** imóvel removido de compromisso editável permanece removido após recarregar; negócio permitido fica persistido após recarga; vínculo obrigatório do portal gera validação clara quando a alteração é inválida.

### 5. Aplicar guardas consistentes à paginação da agenda

[calendarService.getAll](../../toka/src/shared/services/calendar.service.ts#L151) aceita o total de cada página como novo limite da coleção. Não rejeita total instável como o [coletor compartilhado](../../toka/src/shared/services/collectPages.ts), nem permite abortar a coleta entre páginas.

**Reprodução:** primeira página de uma lista de 200 trouxe IDs 0–99. Foram simuladas remoções dos IDs 0–98; a lista atual passou a 101 registros (99–199), e a página com offset 100 devolveu somente o ID 199. O método retornou 101 registros como sucesso, incluindo o ID 0 removido e omitindo o ID 100 ainda existente.

**Correção recomendada:** compartilhar os guardas de coleção completa/total estável e cancelamento; para consistência real entre páginas, evoluir ordenação/cursor ou marca de versão no servidor. Os guardas do cliente detectam alguns conflitos, sem garantir snapshot quando a contagem é preservada.

**Aceite:** mudança de total rejeita a coleção e permite tentar novamente; não há publicação silenciosa da lista misturada. Uma coleta abandonada para ao mudar de escopo/sair da tela. Contagens e solicitações visíveis refletem a coleção validada.

## Qualidade de código — P3

O recorte atual de TypeScript de produção, excluindo testes/specs/declarações, mantém **17 arquivos acima de 1.000 linhas e 334 ocorrências de `as any`**. Finance tem 2.677 linhas; Reports, 2.096; Messages, 2.053. São indicadores de manutenção, não defeitos funcionais por si só.

A primeira extração deve acompanhar os problemas acima: patch/versionamento da agenda, DTOs/vínculos, operação recuperável de visita e transições de assinatura. Depois, decompor páginas por fluxo e leitura/mutação, preservando os contratos já verificados. O build continua emitindo os avisos conhecidos de CSS, configuração Vite e tamanho de chunks; não houve medição nova de desempenho em dispositivo real.

## O que foi revalidado agora

- Chromium desktop/mobile: **6 cenários passaram** em build local novo, com APIs sintéticas e sem requisições externas registradas pela contenção.
- Regressões frontend focadas: **11 testes existentes passaram**, além das sondas de paginação que reproduziram a fragilidade.
- Testes existentes de recusa/expiração ignorando eventos antigos/estados finais passaram; os novos eventos problemáticos estão detalhados acima.
- Validação dos handlers da agenda para gravação inválida continua retornando 400 nos quatro recortes público/interno e criação/edição.
- TypeScript, fronteiras de features e classificação E2E passaram.

A suíte inteira, banco PostgreSQL real, stack Docker completa, provedor externo, produção, aparelho real e leitor de tela não foram revalidados nesta execução. As provas anteriores continuam documentadas, com seu escopo e data, na [execução das melhorias](2026-09-16-execucao-melhorias.md) e na [preparação local](2026-09-17-preparacao-local-release.md).

## Ordem recomendada de implementação

Assinatura concluída → patch/versionamento da agenda → reconciliação CRM/agenda e retry → vínculos do formulário → paginação. Refatoração acompanha cada correção. Publicação continua fora do escopo atual; o worktree ainda precisa ser revisado/consolidado em commit antes do fluxo de release.

Nenhum código de produto foi modificado neste diagnóstico. O grafo existente foi consultado; não foi necessário regenerar AST de código inalterado. A documentação e os logs de evidência foram atualizados.

## Implementação posterior ao diagnóstico

As cinco prioridades do diagnóstico foram tratadas na [rodada de correções de 17/09/2026](2026-09-17-correcao-novo-diagnostico.md), com comportamento, recuperação e evidências separados das validações históricas acima.
