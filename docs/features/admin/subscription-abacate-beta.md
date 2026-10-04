# Assinaturas AbacatePay — preparação de beta

O catálogo é definido no backend em `toca-financial/internal/services/plan_catalog.go`. Valores seguem a oferta existente: Starter R$ 497/mês, Pro R$ 2.297/mês; anual cobra 12 meses com desconto de 20% em uma única cobrança. Enterprise permanece sob proposta.

Todo plano pago inclui **15 dias grátis** (`TrialDays`), aplicados no produto do provedor (`trialDays`), não como promessa de interface. O checkout ainda pede cartão e o provedor não cobra nada no período: a assinatura fica `TRIALING` até a primeira cobrança, que ocorre no fim do teste. O período de teste faz parte da oferta, então entra no `externalId` do produto (`suitee-<tier>-<ciclo>-<valor>-tN`): um produto sem teste é outra oferta e nunca é reutilizado em silêncio.

**O teste é concedido uma vez por imobiliária**, não a cada checkout. O estado guarda `trial_granted_at` quando o teste começa, e cada checkout novo recebe o período que realmente cabe ao cliente:

- Sem teste ainda: os 15 dias cheios (`-t15`).
- Com teste em andamento (troca de cartão, nova contratação antes do fim): **os dias que restam**, arredondados para baixo em dias inteiros, o que mantém a mesma data de término do teste original. O produto correspondente é criado sob demanda (`-tN`).
- Com o teste já usado: nenhum dia (`-t0`), então a contratação é cobrada na hora.
- Com período já pago em andamento (inclusive assinatura cancelada antes do fim): a primeira cobrança é adiada para o fim desse período, então voltar a assinar ou trocar o cartão antes disso **não cobra de novo**. O limite é o do provedor: acima de 90 dias de adiamento (um plano anual em andamento), a contratação espera e informa a data.

Assinaturas criadas antes desta regra são tratadas como já atendidas: cliente existente não é cliente novo. A interface acompanha — o cartão do plano só promete dias grátis quando eles existem, diz quantos restam quando é o caso e avisa que a cobrança é imediata quando o teste acabou.

A página `/assinatura` usa plano, consumo completo e pagamentos persistidos. `module:admin` permite consulta; `settings:manage_general` permite contratar, alterar e cancelar. O tenant vem exclusivamente da autenticação. A tabela da assinatura e os pagamentos são somente leitura para usuários Supabase; as gravações usam o pool de serviço após autorização no backend.

A interface vende o plano, não o provedor: os convites falam em começar os 15 dias grátis ou fazer upgrade, e o nome da AbacatePay aparece apenas no aviso de sandbox e nos comprovantes. O cartão de cada plano mostra preço, ciclo, economia anual e o que ele libera. Quando o uso passa de 80% de um recurso, a página sugere o próximo plano com os novos limites e permite agendar o upgrade ali mesmo. Depois de um pagamento confirmado, um destaque mostra o que acaba de ser liberado e desaparece quando o administrador começa a usar. O cancelamento abre um fluxo próprio: o que muda e até quando há acesso, o que permanece salvo, o motivo escolhido e a oferta de um plano menor que ainda cobre o uso atual, tudo antes de confirmar.

Beta preserva o comportamento de acesso existente: não bloqueia operações da imobiliária por falta de assinatura. Os limites exibidos acompanham consumo real e impedem mudança para um plano abaixo do uso atual. Eles não são uma barreira de criação de leads/imóveis/membros nesta fase. A migração antiga da assinatura já estabelecia esse funcionamento; habilitar bloqueio de acesso para todos os serviços exige uma política comercial de trial, carência e tenants legados.

## Contrato e fluxo

- `GET /api/v1/platform-subscription`: estado, catálogo, consumo completo, últimos 100 pagamentos e ambiente.
- `GET /api/v1/platform-subscription/payments/:id/receipt`: comprovante em PDF de um pagamento confirmado, restrito à própria imobiliária (pagamento de outro cliente responde 404).
- `POST /api/v1/platform-subscription/checkout`: `{ "tier": "starter", "cycle": "MONTHLY" }`; ciclos `MONTHLY` e `ANNUALLY`. Cria checkout ou agenda mudança na assinatura ativa.
- `POST /api/v1/platform-subscription/change/cancel`: desfaz a alteração agendada, mantendo a cobrança do plano vigente. O provedor substitui a atualização pendente, então não sobra intenção perdida.
- `POST /api/v1/platform-subscription/payment-method`: inicia a troca de cartão criando uma nova assinatura (ver limitação abaixo).
- `POST /api/v1/platform-subscription/cancel`: cancela renovação ou encerra checkout pendente. Aceita `{ "reason": "<código>" }` opcional, validado contra a lista do backend (`too_expensive`, `missing_features`, `not_using`, `switching`, `other`); o motivo fica registrado na assinatura.
- `POST /webhooks/abacatepay`: público no gateway, exige `webhookSecret` e `X-Webhook-Signature` HMAC-SHA256/base64 sobre corpo original, usando a chave pública documentada pelo provedor. Allowlist de IP/CIDR é opcional e respeita proxies confiáveis.

Eventos tratados: `subscription.trial_started`, `subscription.completed`, `subscription.renewed`, `subscription.payment_failed`, `subscription.cancelled`. O início do teste não cobra nada e o payload do evento não traz o período (chega como `status: ACTIVE`, sem `trialDays`/`trialEndsAt`): a janela do teste é lida do registro da assinatura no provedor, que responde `trialDays` e `trialEndsAt`. Sem essa janela o evento é recusado. A cobrança confirmada chega como `APPROVED` (o exemplo publicado mostra `PAID`); os dois são aceitos. Conflito no webhook responde 503 para preservar a reentrega, porque o provedor não repete 4xx e a deduplicação por `id` de evento torna a repetição inofensiva. IDs `bill_...` de checkout e `subs_...` de assinatura são mantidos separadamente. O redirect do navegador nunca ativa a assinatura. Alterações de plano passam a valer na próxima renovação confirmada, conforme o contrato v2. Cancelamento é irreversível no provedor; a aplicação preserva o período pago. Renovação usa 3 retentativas, com 1 dia de intervalo.

A referência local de checkout é confirmada antes da chamada externa. Uma resposta perdida é recuperada pelo `externalId`; outro checkout não é criado automaticamente. A API v2 sinaliza recurso inexistente com HTTP 400 e erro textual (`Billing not found`, `Subscription not found`), não com 404: a ausência é lida do corpo da resposta, senão uma referência só local viraria erro de servidor. Quando o provedor nunca recebeu a operação, uma nova tentativa depois de 1 minuto refaz o checkout com a mesma referência; antes disso a resposta é 503, para não arriscar uma segunda cobrança sobre uma chamada em andamento. Encerrar a intenção pendente continua disponível pelo cancelamento. O estado, a deduplicação dos eventos e o pagamento são confirmados na mesma transação, com lock por imobiliária. Falhas transitórias retornam 503 para permitir reentrega pelo AbacatePay.

Comprovantes: o provedor não expõe recibo das cobranças de assinatura (nas cobranças de cartão ele envia `receiptUrl: null`), então o comprovante é emitido pela plataforma, no mesmo padrão do recibo de cobrança do financeiro — cliente, plano, ciclo, valor, data, forma de pagamento e o `id` da cobrança no provedor, com aviso de documento sem valor fiscal e de sandbox quando for o caso. Quando o provedor manda um `receiptUrl` próprio (válido apenas no host oficial), ele aparece no PDF e como link secundário no histórico.

Esses comprovantes são recibos do provedor, não documentos fiscais. Um comprovante fora do host oficial é descartado sem impedir a ativação: o pagamento confirmado prevalece sobre o link de exibição. Cobranças e repasses imobiliários continuam em seu fluxo financeiro existente. Disputas, reembolsos e cobranças por transação não estão incluídos nesta integração de assinatura.

## Downgrade e forma de pagamento

O downgrade usa o mesmo caminho do upgrade (mudança agendada para a próxima renovação), com um fluxo próprio: mostra quanto cada limite encolhe, o que deixa de estar incluído e quanto o cliente usa hoje. Se o uso atual não cabe no plano escolhido, a própria página bloqueia a escolha e diz o que reduzir; o backend recusa a operação de qualquer forma, como defesa em profundidade. A alteração agendada pode ser desfeita a qualquer momento antes de valer.

A forma de pagamento é limitada pelo provedor e a interface diz isso em vez de prometer o que não acontece: **a AbacatePay tokeniza o cartão no checkout e não expõe API para substituí-lo** em uma assinatura existente. O que existe:

- A assinatura mostra o cartão em uso (bandeira e final, vindos do `payerInformation` do evento de cobrança) e a data e o valor da próxima cobrança.
- Trocar o cartão significa **criar uma nova assinatura**: a atual é encerrada no provedor e o cliente informa o novo cartão no checkout. Como todo plano pago tem 15 dias grátis, nada é cobrado na troca — a primeira cobrança no cartão novo acontece no fim do novo teste.
- A troca está disponível sempre que existe cartão em uso, **inclusive durante o teste e durante um período já pago**: a nova assinatura não cobra de novo pelo que o cliente já tem. A primeira cobrança no cartão novo é adiada para o fim do teste em andamento ou do período pago — o `trialDays` do produto expressa exatamente esse intervalo, e a assinatura cancelada volta a valer na troca.
- A única espera é quando o período já pago é longo demais para ser adiado: o provedor aceita no máximo 90 dias de adiamento, então um plano anual em andamento informa a data em que a troca passa a valer.
- Quando uma cobrança falha (`PAST_DUE`), a troca aparece em destaque: é exatamente o caso em que o cartão precisa ser substituído, e as retentativas do provedor continuam até o cancelamento automático.
- Sem assinatura ainda, o painel explica que o cartão é informado no checkout, em vez de oferecer um botão que não teria o que trocar.

## Configuração

O arquivo `.env.beta` já fornece `PAYMENT_GATEWAY_API_KEY`, `ABACATEPAY_WEBHOOK_SECRET`, `PUBLIC_FRONTEND_URL` e `PUBLIC_API_URL`. As chaves permanecem fora do repositório e do frontend.

O override `docker-compose.beta.yml` liga `PLATFORM_SUBSCRIPTIONS_ENABLED` por padrão e força `ABACATEPAY_DEV_MODE=true`. Produção mantém a integração desligada por padrão. Use `PLATFORM_SUBSCRIPTIONS_ENABLED=false` no arquivo de ambiente para desativar operações sem apagar os registros. O backend desabilita checkout quando a configuração essencial está ausente ou inconsistente.

Produtos de sandbox e webhook de beta foram cadastrados em 03/10/2026. Endpoint: `https://api-beta.suitee.com.br/webhooks/abacatepay`. Existe também um webhook anterior chamado Suitee Beta apontando para `api.suitee.com.br/api/v1/webhooks/abacatepay`; ele foi preservado. O script identifica endpoints adicionais sem revelar secrets.

Verifique o catálogo e o webhook, sem alterações:

```bash
python3 scripts/billing/prepare-abacate-beta.py --env-file .env.beta
```

O script valida preço, ciclo e período de teste de cada produto, ignora ofertas antigas sem teste (apenas reportando como `legacy_products`) e substitui um webhook do mesmo endpoint que não assine todos os eventos, para não haver entrega duplicada.

Para provisionar recursos faltantes no sandbox:

```bash
python3 scripts/billing/prepare-abacate-beta.py --env-file .env.beta --apply
```

O script recusa respostas com recursos de produção, verifica preços/ciclos e suporta paginação. A opção `--smoke` cria, recupera pelo externalId e encerra um checkout sandbox sem efetuar pagamento; esse teste também passou na API real. Não instala dependências.

## Deploy

A migração nova é `20261003230000_platform_subscription_billing.sql`. Ela exige no máximo um registro de assinatura por tenant; duplicatas legadas interrompem o deploy para investigação, sem remover evidências. As migrações antigas não foram alteradas.

Depois de revisar e commitar a entrega, utilize o protocolo existente de release com SHA completa e aprovação de migração vinculada a ela:

```bash
release_sha=$(git rev-parse HEAD)
MIGRATION_APPROVAL_SHA="$release_sha" make deploy-beta IMAGE_TAG="$release_sha"
```

O comando exige checkout limpo, `HOSTINGER_BETA_HOST` configurado e o `.env.beta` administrado no host remoto. As credenciais locais não são copiadas pelo script de provisionamento; confirme as mesmas configurações no ambiente remoto. O pipeline preserva locks, checksums e verificação de migrations. Não execute SQL direto no banco remoto para contornar o gate.

Após deploy, confirme a página com administrador e perfil somente consulta; crie um checkout sandbox, pague com os dados de teste do provedor, confirme pagamento/recibo, reentregue o evento, agende mudança, simule falha/renovação e cancele. Inspecione erros do webhook se o pagamento permanecer pendente. O cadastro do webhook não comprova que o endpoint novo já está publicado.

## Validação reproduzível

```bash
cd toca-financial
go test ./...
go test -race ./internal/services ./internal/handlers -run PlatformSubscription -count=1
TOCA_SUBSCRIPTION_TEST_DATABASE_URI='<banco descartável com a migração aplicada>' go test ./internal/repositories -run PlatformSubscriptionPostgres -count=1
```

O teste PostgreSQL é destinado a banco descartável: cria fixtures de tenants e pagamentos e verifica que outra imobiliária não pode ler registros nem forjar pagamentos. Nunca aponte essa variável para beta/produção.

Frontend: teste `Subscription.test.tsx`, TypeScript, verificações de qualidade/design/boundaries e build. O teste de integração executa checkout → ativação → reentrega → cancelamento e isolamento RLS com API do provedor simulada. A preparação verifica recursos reais no sandbox; o pagamento com cartão e a jornada em beta dependem do deploy e não são substituídos pelos testes locais.

Referências oficiais: [modelo de assinaturas](https://docs.abacatepay.com/pages/subscriptions/reference), [mudança no próximo ciclo](https://docs.abacatepay.com/pages/subscriptions/change-plan), [autenticação de webhooks](https://docs.abacatepay.com/pages/webhooks/security).
