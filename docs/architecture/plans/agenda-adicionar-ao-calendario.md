# Plano: adicionar compromissos da agenda ao calendário

> **Status:** implementada em 03/10/2026; o que foi entregue e o que ficou fora está no fim do documento.

**Objetivo:** permitir que clientes e equipe baixem um evento `.ics` nos momentos em que o horário já está marcado, usando o padrão iCalendar aceito por Apple Calendar, Google Calendar e Outlook.

## Estado atual observado

- A equipe cria e edita compromissos em `toka/src/shared/pages/Calendar.tsx`. Depois de salvar, a tela abre o painel `EventDetail`, que já reúne título, data, horário, local, status e ações do compromisso. É o ponto principal para o CTA interno.
- No portal, `AppointmentPickerDialog` registra um pedido de horário. `toca-deal/internal/services/deal_portal_service.go` cria esse compromisso com status `Pendente`; a tela informa que o corretor ainda precisa confirmar. Esse pedido não deve gerar um evento local no calendário do cliente.
- `toca-calendar` publica `appointment.created` após persistir o compromisso. `toca-comm` envia e-mail ao cliente quando há `customer_account_id`, com CTA para abrir o portal. O consumidor atual não filtra por status: assim, pedidos `Pendente` também recebem a copy “Compromisso agendado”.
- E-mails de atualização já são enviados para `Confirmado`, `Reagendado` e `Cancelado` ao cliente vinculado e ao corretor responsável. O layout do e-mail tem um único botão e o envio atual contém HTML, sem anexo iCalendar. Preferências, deduplicação e presença podem suprimir o envio.
- Os horários são armazenados como data e hora civil. O arquivo deve usar o fuso configurado para a imobiliária, seguindo a configuração já usada nos fluxos de agenda.

## Decisões de produto

1. Gerar `.ics` para compromissos futuros com horário de início e término e status `Agendado`, `Confirmado` ou `Reagendado`.
2. Não oferecer `.ics` para pedido `Pendente`, cancelado, concluído ou vencido. O pedido continua com a mensagem de que aguarda confirmação; após a confirmação, o cliente recebe o evento para adicionar.
3. Usar `METHOD:PUBLISH`, sem participantes `ATTENDEE` e sem botões RSVP. O objetivo desta entrega é baixar/adicionar uma cópia do evento, não criar um convite com aceite, recusa ou sincronização bidirecional.
4. Reagendamentos geram um novo arquivo para o mesmo `UID`. Arquivos já importados não são atualizados de forma garantida por todos os calendários; a mensagem deve orientar a pessoa a substituir o compromisso anterior. Cancelamentos mantêm o aviso e o link para o portal, sem CTA para adicionar evento.
5. Manter o público atual dos e-mails: cliente vinculado ao portal. O CTA interno da agenda atende a equipe; esta entrega não cria um novo e-mail de criação para o corretor.

## Pontos de CTA

### Agenda da equipe

Adicionar **“Adicionar ao calendário (.ics)”** no painel `EventDetail` de `toka/src/shared/pages/Calendar.tsx`. O salvamento já seleciona o compromisso recém-criado e abre esse painel, então o mesmo CTA atende criação e consulta posterior. Após edição, o CTA baixa os dados mais recentes. Compromissos particulares continuam disponíveis apenas para quem já pode vê-los na agenda.

### Portal do cliente

- Adicionar o CTA nos cartões de compromissos marcados de `PortalDealDetail.tsx` e na visita marcada apresentada pela jornada do `PortalDashboard.tsx`.
- Exibir o botão apenas quando o compromisso cumprir os status e datas elegíveis. Atualizar a apresentação após confirmação ou reagendamento para que o CTA baixe o horário atual.
- Manter os formulários de solicitação de visita em `PortalBuscar`, `PortalImovelDetail`, `PortalDashboard` e `PortalDealDetail` sem CTA de calendário na confirmação de envio do pedido. O sucesso ali significa “solicitação enviada”, não “visita confirmada”.

### E-mail

- Para `appointment.created` elegível, trocar ou complementar o botão atual **“Ver no portal”** por **“Adicionar ao calendário”**, apontando para o download do `.ics`. Manter o portal como link secundário.
- Para criação `Pendente`, corrigir assunto e corpo para “solicitação recebida / aguardando confirmação” e não incluir CTA de calendário.
- Em `appointment.updated`, incluir o download atualizado quando o status passar a `Confirmado` ou `Reagendado`, ou quando data/horário de um compromisso elegível mudar. Para `Cancelado`, manter apenas a comunicação de cancelamento e o link do portal.

## Desenho técnico proposto

1. **Gerador e download canônicos:** implementar a serialização iCalendar no backend e disponibilizar um endpoint de download para um único compromisso. Chamadas do app exigem autenticação, escopo do tenant e permissão de leitura da agenda. O e-mail usa uma URL assinada, limitada ao compromisso e ao tenant, com validade até 30 dias após o fim do evento. A URL retorna somente os campos necessários ao calendário.
2. **Conteúdo do arquivo:** `VCALENDAR` versão 2.0 e um `VEVENT`; `UID` estável por compromisso; `DTSTAMP` em UTC; `DTSTART`/`DTEND` com `TZID` e regras do fuso (incluindo mudanças de horário); `SUMMARY`, `LOCATION` quando apropriado e `STATUS:CONFIRMED`. Respeitar CRLF, escape de vírgula, ponto e vírgula, barra invertida e quebras de linha, além do limite de dobra de linhas do RFC 5545. Servir como `text/calendar; charset=utf-8; method=PUBLISH` e download com nome de arquivo seguro.
3. **Link no evento:** incluir a URL assinada no evento de criação e no contrato tipado de atualização consumido por `toca-comm`. Ela deve ser produzida no serviço de agenda, que conhece a identidade do compromisso; a comunicação só insere o link no e-mail. O endpoint e o e-mail usam o mesmo gerador e projeção de dados.
4. **Privacidade:** não incluir notas internas, telefone, e-mail, nomes de participantes ou descrição livre. Para e-mail do cliente, incluir endereço do imóvel somente quando ele já estiver visível para aquele cliente; caso contrário, usar local neutro ou omitir. Validar novamente tenant e status ao baixar, sem confiar em IDs ou campos enviados pelo frontend.
5. **Download no frontend:** criar uma função compartilhada para solicitar o arquivo autenticado, baixar como `.ics` e apresentar falha recuperável sem remover o compromisso da tela. Usar rótulo acessível e explicar que o arquivo pode ser aberto no aplicativo de calendário.
6. **E-mail transacional:** adicionar a CTA ao template do `EmailNotifier` para agenda. Preservar opt-out, deduplicação por evento, preferências e gates atuais de entrega. Corrigir o tratamento de `Pendente` para que a comunicação não anuncie como marcado um horário que ainda depende do corretor.

## Etapas de implementação

1. Definir o critério de elegibilidade e corrigir copy/condição do e-mail `appointment.created` para separar `Pendente` de horário marcado.
2. Implementar o gerador RFC 5545, a projeção segura, o endpoint autenticado e a URL assinada do e-mail, usando o fuso do tenant.
3. Propagar o link nos eventos de criação e atualização e adicionar o CTA no e-mail de criação, confirmação e reagendamento.
4. Adicionar os CTAs no painel de detalhes da agenda interna e nos compromissos marcados do portal; manter os pedidos pendentes sem CTA.
5. Validar formatos e caracteres especiais, fuso e mudança de horário, autorização entre tenants, expiração da URL, redelivery/deduplicação de e-mail, e estados pendente/confirmado/reagendado/cancelado. Importar arquivos de exemplo no Apple Calendar, Google Calendar e Outlook.

## Critérios de aceite

- Um compromisso elegível pode ser adicionado ao calendário a partir do painel da agenda, do portal e do e-mail.
- Pedidos pendentes nunca aparecem como evento confirmado nem recebem CTA `.ics`; a confirmação posterior passa a oferecer o arquivo.
- O arquivo abre com a data, início, término, fuso e local corretos, sem vazar notas internas ou dados de terceiros.
- Um reagendamento gera conteúdo atualizado com o mesmo `UID`; cancelamento não apresenta botão para adicionar novamente.
- A URL de e-mail não permite acessar compromissos de outro tenant e deixa de funcionar depois do prazo definido.
- Falha no download não impede a consulta, edição ou cancelamento do compromisso no produto.

## Limite da primeira versão

O `.ics` é uma cópia pontual. Depois de importar, alterações e cancelamentos no Suitee não sincronizam automaticamente com a cópia do usuário. Convites com `METHOD:REQUEST`, lista de convidados, RSVP e envio de cancelamento iTIP podem ser avaliados separadamente se o produto passar a exigir confirmação dentro de Apple, Google ou Outlook.

## Implementação (03/10/2026)

Realizada com as decisões abaixo; o que ficou fora está registrado no fim.

- **Gerador canônico:** `pkg/icalendar` (compartilhado entre agenda e portal) serializa o RFC 5545: CRLF, escape de vírgula/ponto e vírgula/barra invertida, dobra em 75 octetos sem partir caractere UTF-8, `METHOD:PUBLISH`, `UID` estável por compromisso, `DTSTAMP` em UTC, `DTSTART`/`DTEND` com `TZID`, `SEQUENCE:0` e um `VTIMEZONE` com as transições reais do fuso (um único `STANDARD` onde não há horário de verão — o caso do Brasil desde 2019).
- **Elegibilidade única:** status `Agendado`, `Confirmado` ou `Reagendado`, com data, início e término, e início no futuro. Vale para a agenda, para o link do e-mail e para o portal; pedido `Pendente`, cancelado, concluído ou passado não gera arquivo em nenhuma superfície.
- **Rota autenticada:** `GET /api/v1/appointments/:id/calendar.ics` (permissão `deals:read`), revalidando o tenant a cada leitura.
- **Link assinado do e-mail:** `GET /api/v1/calendar/public/appointments/:id/calendar.ics?token=...`, HMAC-SHA256 sobre `tenant|validade`, com prazo de 30 dias após o fim do compromisso. Segredo em `CALENDAR_LINK_SECRET` (fallback `INTERNAL_API_KEY`) e base em `PUBLIC_API_URL`; sem os dois o assinador fica inerte e o e-mail sai sem o CTA. O tenant do token é revalidado contra o compromisso, e o link não é cacheado na borda (o `?token=` já marca a resposta como privada).
- **Portal:** `GET /api/v1/client-portal/deals/:id/appointments/:appointmentId/calendar.ics`, com a mesma autorização do resto do portal (o negócio precisa ser do cliente e o compromisso estar no escopo dos leads dele) e projeção própria — título, janela e o imóvel que o cartão já mostra.
- **Privacidade:** a projeção não leva descrição, notas, telefone, e-mail nem participantes. O imóvel entra como local porque já aparece no cartão e no painel.
- **E-mail:** o botão do arquivo é o convite principal quando existe (`Adicionar ao calendário`), com o portal como link secundário; sem arquivo, o portal segue sendo o botão. Criação com status `Pendente` passou a ter assunto e corpo de "solicitação recebida, aguardando confirmação", sem CTA de calendário. Os gates (opt-out, presença, cooldown, deduplicação) não foram alterados.
- **Interface:** `AddToCalendarButton` compartilhado decide a elegibilidade e baixa o arquivo como blob autenticado (link direto não levaria o token da sessão), com aviso recuperável quando falha — o compromisso continua na tela.

### Validação em beta (03/10/2026)

Com um compromisso real criado pela API da agenda, 16 verificações passaram: download autenticado (200, `text/calendar`, `attachment` com nome seguro), arquivo em CRLF começando e terminando em `VCALENDAR`, `TZID:America/Sao_Paulo` com `TZOFFSETTO:-0300`, horário civil preservado (`20261007T140000` → `20261007T150000`), sem `ATTENDEE`, sem `DESCRIPTION` e sem `METHOD:REQUEST`; link assinado entregando o arquivo com token válido e recusando token adulterado, de outra imobiliária e vencido (404 em todos); e pedido pendente recusado com 409.

Dois defeitos reais apareceram só aí, os dois invisíveis nos testes locais:

1. **Assinador inerte**: `PUBLIC_API_URL` chegava vazio no container porque a alteração do compose se perdeu antes do commit — nenhum link era emitido e o download assinado respondia 404 para qualquer token. Reaplicado com âncora verificada no bloco do serviço, e o compose agora falha cedo se a URL pública não estiver configurada.
2. **Leitura sem claims**: o caminho do link respondia 500 mesmo com token válido — sem sessão não há claims de tenant no contexto, e a leitura no pool do app depende delas: a linha existe, mas fica invisível. O link passou a ler pelo pool de serviço, com o tenant da assinatura comparado ao do compromisso antes de responder.

### Fora desta entrega

- `METHOD:REQUEST`, `ATTENDEE`, RSVP e cancelamento iTIP continuam fora: o arquivo é cópia pontual, sem sincronização depois de importado.
- O painel mostra o CTA a partir dos dados do compromisso; o portal recebe o seu próprio arquivo pelo endpoint do cliente.
- Importação real em Apple Calendar, Google Calendar e Outlook não é automatizável aqui: a validação cobriu o conteúdo do arquivo (fuso, dobra, escape, DST) e o download ponta a ponta em beta.
