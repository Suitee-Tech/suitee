# Assinaturas AbacatePay: evidências de preparação de beta

Validação em 03/10/2026, concluída em beta com a release `409d1b963064bd094236ca799f376470445a365d`. Instruções operacionais: [runbook de beta](../features/admin/subscription-abacate-beta.md).

## Verificações aprovadas

- `go test ./...` em `toca-financial`; testes dos handlers e proxy do gateway.
- Testes de concorrência com `-race` nos serviços, handlers e provider de assinatura: checkout único, recuperação de resposta perdida, transições e validação de eventos.
- Integração em PostgreSQL 14 descartável, com as migrations aplicadas: checkout, ativação, pagamento, reentrega e cancelamento. Provider HTTP simulado; `SET ROLE authenticated` verificou leitura do próprio tenant, isolamento entre tenants e proibição de editar assinatura ou forjar pagamento.
- Seis testes da interface de assinatura, TypeScript, quality, boundaries e design; build de produção e verificação de orçamento do bundle/ausência de secrets.
- `make check-compose`, checker de RLS das migrations e `git diff --check`.
- `make test-deployment`: testes dos scripts de release e rolling release; gate de migrations (33 cenários), deploy-environment (9) e deploy-hostinger (7). Esses testes usam infraestrutura simulada.
- Graphify atualizado por extração AST, conforme as instruções do projeto.

## API real de sandbox

As credenciais de `.env.beta` foram verificadas sem serem exibidas. Os quatro produtos recorrentes de Starter/Pro, mensal/anual, estão ativos em sandbox e com os valores esperados. O webhook v2 para `https://api-beta.suitee.com.br/webhooks/abacatepay` está cadastrado com os quatro eventos de assinatura.

O smoke criou um checkout recorrente com cartão, recuperou a mesma operação pelo `externalId` e excluiu o checkout. Nenhum pagamento foi realizado. O contrato de exclusão foi corrigido para enviar `id` na query, como exige a API real. O webhook anterior foi preservado e está identificado no runbook.

## Publicação em beta

O primeiro deploy foi recusado pelo gate de migrations: a versão nova precisa ser maior que a última aplicada, e beta já tinha `20261003220000`. A migração foi renomeada para `20261003230000_platform_subscription_billing.sql`, sem mudança de conteúdo, e o deploy seguinte (`510ea8a725510874343e6ed6a35cdb2d52b187d6`) passou: containers saudáveis, smoke de gateway/core/frontend aprovado e ledger reconciliado.

No banco de beta, `financial.platform_subscriptions`, `platform_subscription_events` e `platform_subscription_payments` existem com RLS habilitada e os três índices únicos da migração. Os produtos recorrentes de sandbox e o webhook v2 dos quatro eventos de assinatura seguem ativos.

## Achado real na API de sandbox

A primeira operação de checkout em beta falhou com 503 e a leitura seguinte devolveu 500. A causa: `GET /subscriptions/checkouts/get` responde **HTTP 400 com erro textual** (`Billing not found`) quando o checkout não existe — o mesmo para `Subscription not found`. O provedor tratava apenas 404 como ausência, então "não existe" era interpretado como indisponibilidade: a referência local ficava presa sem checkout remoto e a página não recuperava.

Correções aplicadas: ausência lida do corpo da resposta (404 ou erro textual `not found`); exclusão de checkout inexistente tratada como sucesso; nova tentativa após 1 minuto refaz o checkout em vez de exigir cancelamento manual; comprovante fora do host oficial é descartado sem impedir a ativação; `ErrNotFound` no cancelamento responde 409 com mensagem própria, não 500. Cada caso tem teste em `abacate_subscription_test.go` e `platform_subscription_service_test.go`.

## Segundo achado: evento pago descartado

Com o checkout pago por cartão de teste, o webhook real chegou ao endpoint público (IP do provedor, secret correto) e a assinatura **não** ativou. O corpo entregue foi capturado em um webhook temporário de diagnóstico: o pagamento chega como `"status":"APPROVED"`, enquanto o exemplo publicado na documentação mostra `"PAID"`. O serviço aceitava apenas `PAID`, então o evento era recusado.

O mesmo levantamento mostrou que a AbacatePay **não repete 4xx**: só 5xx, timeout, 408 e 429 geram nova tentativa (7 tentativas em ~18h). Como o handler respondia 409 para conflito, o pagamento era descartado definitivamente — um pagamento confirmado ficaria pendente para sempre.

Correções aplicadas: `APPROVED` e `PAID` são aceitos como cobrança capturada (`paidPaymentStatus`); conflito no webhook passa a responder 503, mantendo a reentrega disponível, porque a deduplicação por `id` de evento torna a repetição inofensiva. `ErrNotFound` continua respondendo 200: evento de outro produto da conta não é nosso.

## Terceiro achado: cancelamento reportado como erro

A jornada paga em beta ativou a assinatura pelo webhook real e registrou o pagamento. O cancelamento, porém, respondeu 409 embora o provedor já tivesse cancelado: `Cancel` exigia que a leitura seguinte já mostrasse `CANCELLED`, e as leituras do provedor ficam atrás das escritas — o endpoint de listagem mostrou uma assinatura cancelada como ativa. O administrador via erro em uma operação que havia funcionado.

Agora a resposta do cancelamento é a confirmação primária, e a releitura serve apenas de fallback; os testes cobrem leitura defasada, cancelamento realmente ineficaz e assinatura de produção em cliente de sandbox. O motivo local (`requested_by_admin`) também deixa de ser apagado pelo evento do provedor, que vem sem motivo.

## Quarto achado: o evento de teste não traz o período

O primeiro teste grátis em beta não ativou: o webhook respondeu 503 (retentável, pela correção anterior) e o estado ficou pendente. O corpo real de `subscription.trial_started`, capturado em um webhook temporário, mostra duas divergências em relação à documentação: `data.subscription.status` chega como `ACTIVE` (não `TRIALING`) e o payload **não** traz `trialDays` nem `trialEndsAt` — apenas um pagamento de `amount: 0`.

O registro da assinatura, esse sim, responde com `trialDays: 15` e `trialEndsAt` na API de consulta. A ativação do teste passou a exigir esse registro: lê a janela do provedor em vez de confiar no evento, confere ambiente, valor e ciclo, e não registra pagamento (a cobrança do teste é zero). Um payload sem janela de teste é recusado, e o teste cobre evento sem registro, registro sem data e conversão pela primeira cobrança.

## Teste grátis e cancelamento em beta

Depois das correções, a jornada foi executada de novo com um checkout novo pago por cartão de teste: **17 verificações, zero falhas**. O webhook autenticado ativou a assinatura em `TRIALING` com término em 18/10/2026, o plano contratado, nenhum pagamento registrado para ela, upgrade para Pro agendado com `subu_` real do provedor sem alterar o plano vigente, cancelamento aceito dentro do teste com motivo `missing_features` gravado no banco, e motivo fora da lista recusado com 400.

A interface foi percorrida no navegador com a sessão do administrador: o destaque de boas-vindas aparece ao voltar do pagamento com os recursos liberados, o aviso de teste mostra os dias restantes e a data da primeira cobrança, o cartão do plano ativo fica marcado, o Pro aparece como mais popular, o incentivo de upgrade surge a 100% de uso de usuários, e o fluxo de cancelamento abre com as consequências, o motivo e o botão específico do teste.

A jornada completa também foi feita pela interface, sem chamar a API à mão: o convite "Começar 15 dias grátis" do plano levou ao checkout hospedado, o pagamento com cartão de teste voltou para a página e o destaque de boas-vindas apareceu com o teste de 15 dias e a data da primeira cobrança. Antes disso, o estado cancelado foi conferido: depois de encerrar o teste, a página mostrava o plano sem indicação de cancelamento e mantinha os botões bloqueados, impedindo voltar a assinar pela interface. O cartão passou a exibir o estado real e a liberar a contratação quando não há período pago a cumprir.

Dois ajustes vieram dessa leitura: a contagem exibia "16 dias restantes" para um teste de 15 dias (arredondava a fração de 24 horas para cima) e o cancelamento, que leva alguns segundos, não dava sinal de progresso — ninguém deveria interromper uma ação destrutiva no meio por achar que travou.

## Downgrade e forma de pagamento

Os dois fluxos foram validados contra o provedor de sandbox. **Downgrade**: com Pro vigente, o pedido do Starter foi agendado com `subu_` real do provedor, o plano em vigor continuou sendo o maior e a reversão (`POST /change/cancel`) devolveu o estado sem alteração pendente; uma segunda reversão sem nada agendado responde 409. **Forma de pagamento**: a assinatura mostra o cartão em uso (bandeira e final vêm do `payerInformation` do evento de cobrança) e a próxima cobrança; a troca durante o teste criou um checkout novo no provedor, cancelou a assinatura anterior — confirmado depois, porque a leitura do provedor ainda respondia ACTIVE segundos após o cancelamento — e o pagamento no novo cartão reativou o Pro em teste com o cartão registrado.

Um defeito real apareceu nessa validação: a troca de cartão respondia 200 e gravava a referência do checkout, mas não criava o checkout no provedor, então o cliente ficava com uma intenção sem URL de pagamento. A criação do checkout passou a ser um caminho único, compartilhado com o checkout de plano, e o teste da troca exige um checkout pagável.

Sobre o limite do provedor: a AbacatePay tokeniza o cartão no checkout e não expõe API para substituí-lo em uma assinatura existente. A interface declara isso e oferece o caminho que existe (nova assinatura com o novo cartão), indisponível enquanto um período pago está correndo e liberado quando a cobrança falha.

## Período de teste concedido uma vez

O teste reiniciava a cada checkout: cancelar e voltar a assinar, ou trocar o cartão, criava outra assinatura com 15 dias grátis. O teste passou a ser concedido uma vez por imobiliária (`trial_granted_at`) e cada checkout recebe o que realmente cabe ao cliente.

A janela do teste mora no provedor, então o tempo do tenant de teste foi simulado no próprio registro dele — as regras em questão são sobre como o backend deriva o próximo checkout dessa janela:

- **Preservação**: com 4 dias restantes, a troca de cartão criou um checkout com `trial_days: 4` (não 15), apoiado em um produto criado sob demanda (`suitee-pro-monthly-229700-t4`), e o pagamento deixou a assinatura em teste **até 08/10/2026** — a data original, não 15 dias depois.
- **Fim do teste**: com a janela encerrada, o novo checkout veio com `trial_days: 0` e o produto `suitee-starter-monthly-49700-t0`, cujo `trialDays` é nulo no provedor: a contratação é cobrada na hora.

A interface deixou de prometer o que não existe: sem teste disponível, o cartão do plano diz "O período de teste já foi usado nesta conta: a cobrança é feita na contratação" e o botão convida a assinar em vez de começar dias grátis. Assinaturas criadas antes da regra são tratadas como já atendidas — cliente existente não é cliente novo.

## Comprovante de pagamento

O histórico mostrava "Indisponível" em todos os pagamentos porque o provedor não expõe recibo das cobranças de assinatura: nas cobranças de cartão ele envia `receiptUrl: null`, tanto no pagamento quanto no checkout — diferente do que faz em outras operações dele (só saques têm `receiptUrl` documentado).

O comprovante passou a ser emitido pela plataforma, no mesmo padrão do recibo de cobrança do financeiro, e validado em beta com pagamentos reais de sandbox: PDF de **uma página**, com cliente e CPF/CNPJ formatado, plano e ciclo, valor, data, forma de pagamento (bandeira e final vindos do `payerInformation` do evento) e o id da cobrança no provedor, além do aviso de documento sem valor fiscal e de sandbox. Pagamento de outra imobiliária responde 404, como se não existisse.

Dois defeitos apareceram na primeira emissão e foram corrigidos: o rodapé caía abaixo do limite de quebra de página do gerador, criando uma segunda página vazia, e o documento do cliente saía cru (`74684712000103`). A interface busca o PDF como blob — link direto não levaria o token da sessão — e o clique foi validado no navegador, com a requisição respondendo 200 no log do serviço.

## Alcance da troca de cartão

O fluxo ficava fora de alcance justamente quando o cliente mais precisa dele: o botão era escondido para assinatura cancelada e bloqueado durante um período já pago, e a regra de bloquear existia para não cobrar duas vezes pela mesma janela.

A causa foi resolvida na raiz: o checkout passou a **adiar** a primeira cobrança até o fim do que o cliente já tem — o restante do teste ou o período pago — usando o `trialDays` do produto, que é exatamente o mecanismo que o provedor oferece para isso. Com o adiamento, não há motivo para bloquear.

Validado em beta no cenário do relato (teste em andamento, com a janela vinda de um período já pago de ~31 dias): o painel mostrou o cartão em uso e o botão **habilitado**, o diálogo avisou que nada seria cobrado, a troca criou um checkout novo e, depois do pagamento, a assinatura voltou em teste **até 03/11/2026 — a mesma data de antes**, com o mesmo cartão registrado e **nenhum pagamento novo**. Também foi validado o caminho de voltar a assinar pelo cartão do plano: aceito, com 30 dias adiados e o período pago preservado no estado.

Só resta uma espera, e é técnica: o provedor aceita no máximo 90 dias de adiamento, então um plano anual em andamento informa a data em que a troca passa a valer. Sem assinatura ainda, o painel explica que o cartão é informado no checkout.

Uma nuance de vocabulário: uma janela adiada a partir de um período pago aparece como `TRIALING` na interface, porque é assim que o provedor reporta a assinatura que ainda não cobrou. Ela não é um novo teste grátis — é o tempo que o cliente já pagou.

## Limite conhecido desta entrega

Um evento perdido por 4xx não volta: a ativação depende do webhook e não há reconciliação ativa consultando o provedor. Com o conflito agora retentável, a janela de recuperação passa a ser a política de reentrega do provedor. Implementar reconciliação sob demanda (consultar assinatura por `externalId` ao atualizar a página) é o próximo passo natural, mas exige decidir como registrar um pagamento sem o `id` de cobrança do evento — por isso não entrou agora.

## Jornada completa em beta (sandbox)

Executada contra `https://api-beta.suitee.com.br` com sessão de administrador real do tenant de teste e checkout hospedado pago no navegador com o cartão de teste do provedor (`4242 4242 4242 4242`, dev mode): 16 verificações de contrato e 19 de ciclo de vida, **35 sem falha**.

- Catálogo, ambiente e consumo reais: `enabled`, `dev_mode`, Starter R$ 497, Pro R$ 2.297, anuais com 20%, Enterprise sob consulta e uso 9 leads / 3 imóveis / 5 usuários.
- Enterprise recusado no checkout (400); checkout criado no provedor com URL em `app.abacatepay.com`; a mesma leitura devolve o mesmo checkout (idempotência) e uma referência presa se reconstrói após 1 minuto.
- Webhook público recusou secret errado, assinatura inválida, assinatura ausente e requisição sem secret (401 em todos).
- Pagamento real → `subscription.completed` autenticado (IP do provedor) → assinatura `ACTIVE`, plano Starter mensal, `paid_through` 03/11/2026 e pagamento `card_...` registrado. O sandbox envia `receiptUrl: null`, então o comprovante aparece como indisponível em vez de link inventado.
- Reentrega do mesmo evento respondeu 200, sem duplicar pagamento e sem alterar o plano.
- Mudança para Pro anual agendada com `subu_...` real do provedor, plano vigente preservado.
- Cancelamento respondeu 200; estado final `CANCELLED`, motivo `requested_by_admin`, período pago preservado e mudança pendente limpa.
- A Data API do Supabase não expõe as tabelas de assinatura para escrita (404) nem aceita forjar pagamento (406); RLS habilitada nas três tabelas, confirmada no banco.

A página `/assinatura` foi aberta em navegador com a sessão do administrador e exibiu plano, status, período pago, consumo, catálogo e histórico reais, com o aviso de sandbox.

Os registros de teste desta própria validação foram removidos do banco de beta entre as execuções (linha da imobiliária de teste, criada minutos antes) e o webhook temporário de diagnóstico foi excluído no provedor. Nenhuma migração foi contornada: o schema entrou pelo pipeline e o que foi removido eram dados de teste, não evidência de cobrança real.

## Pendências de publicação

O Docker local estava indisponível; não há evidência de inicialização da stack completa localmente. Produção segue com `PLATFORM_SUBSCRIPTIONS_ENABLED=false`: habilitar exige chave e secret de produção, `ABACATEPAY_DEV_MODE=false` e decisão comercial de cobrança.

Beta conserva a política existente de acesso: consumo e limites aparecem na interface, contratação abaixo do uso atual é recusada, e não há bloqueio geral de criação de recursos ou de acesso por ausência de assinatura.
