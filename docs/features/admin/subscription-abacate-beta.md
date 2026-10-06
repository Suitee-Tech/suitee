# Assinaturas AbacatePay — preparação de beta

O catálogo é definido no backend em `toca-financial/internal/services/plan_catalog.go`. Os preços atuais são Starter R$ 497/mês (R$ 4.771,20/ano) e Pro R$ 987/mês (R$ 9.475,20/ano); o valor anual cobra 12 meses com desconto de 20% em uma única cobrança. Enterprise permanece sob proposta.

No primeiro acesso autenticado da equipe, quando o controle de acesso está habilitado, a imobiliária recebe **15 dias de Pro sem cartão**. O grant é salvo em `trial_granted_at`, `trial_ends_at` e `trial_plan` na assinatura da própria imobiliária; uma atualização concorrente não pode renovar o prazo. O trial começa ao abrir o app, não ao pagar nem ao escolher um plano. A janela termina na data registrada, sem depender de um job.

O trial é concedido uma vez por imobiliária. Se a equipe iniciar uma assinatura antes do fim, o checkout recebe somente os dias que restam (`-tN`), mantendo a primeira cobrança para o fim do período já concedido. Depois do trial, novas contratações usam `-t0` e cobram no checkout. Período pago remanescente também é respeitado; acima dos 90 dias que o provedor aceita adiar, a contratação espera e informa a data.

O catálogo declara as funcionalidades autorizadas pelo servidor. Starter inclui CRM, portfólio, locação, financeiro, agenda, contratos e documentos; Pro acrescenta portal do cliente, assinatura digital, relatórios, inteligência e MCP. O endpoint `GET /api/v1/platform-subscription/access` calcula esse entitlement usando o tenant validado pela autenticação. `subscription_enabled` indica se há checkout disponível e `access_control_enabled` indica se as funcionalidades e gravações são aplicadas pelo gateway. Após o trial ou período pago, gravações ficam bloqueadas e leituras permanecem disponíveis para consulta e recuperação dos dados. A página de assinatura e as rotas de sessão/permissão continuam acessíveis para permitir upgrade.

A página `/assinatura` usa plano, consumo completo e pagamentos persistidos. `module:admin` permite consulta; `settings:manage_general` permite contratar, alterar e cancelar. O tenant vem exclusivamente da autenticação. A tabela da assinatura e os pagamentos são somente leitura para usuários Supabase; as gravações usam o pool de serviço após autorização no backend.

A interface vende o plano, não o provedor: o indicador do menu lateral conta o estado — teste com os dias restantes, plano ativo com o que está liberado, upgrade quando existe plano acima, regularização quando a cobrança falha — em vez de repetir a venda do mesmo plano; funcionalidades premium aparecem destacadas nos pontos de uso e levam ao upgrade. O nome da AbacatePay aparece apenas no aviso de sandbox e nos comprovantes. O cartão de cada plano mostra preço, ciclo, economia anual e o que libera. Quando o uso passa de 80% de um recurso, a página sugere o próximo plano com os novos limites e permite agendar o upgrade ali mesmo. Depois de um pagamento confirmado, um destaque mostra o que acaba de ser liberado e desaparece quando o administrador começa a usar. O cancelamento abre um fluxo próprio com período de acesso, dados preservados, motivo e oferta de retenção antes de confirmar.

O Gateway aplica a regra de escrita depois da expiração e gates de feature nas APIs de relatório, IA/MCP, convite ao portal e ações de assinatura digital. O envio de um convite ao portal e o botão de assinatura digital mostram o caminho para o Pro; a rota de relatórios também apresenta uma tela de upgrade. O acesso dos clientes ao portal e a consulta de envelopes existentes continuam disponíveis para não interromper negócios ou assinaturas em andamento. Os limites numéricos continuam visíveis e impedem downgrade para um plano que não cubra o uso atual; bloquear novos leads, imóveis ou membros exige uma regra de quota própria.

O controle é desligado por padrão fora do beta e só é aplicado quando `PLATFORM_ACCESS_CONTROL_ENABLED=true` **e** `PLATFORM_SUBSCRIPTIONS_ENABLED=true`. No beta ambos são habilitados por padrão. Ao ativar o rollout em tenants sem registro de assinatura, o primeiro acesso também inicia o trial de 15 dias.

## Contrato e fluxo

- `GET /api/v1/platform-subscription`: estado, catálogo, consumo completo, últimos 100 pagamentos e ambiente.
- `GET /api/v1/platform-subscription/access`: entitlement efetivo e funcionalidades liberadas; a primeira consulta de equipe inicia o trial quando a política está ativa.
- `GET /api/v1/platform-subscription/payments/:id/receipt`: comprovante em PDF de um pagamento confirmado, restrito à própria imobiliária (pagamento de outro cliente responde 404).
- `POST /api/v1/platform-subscription/checkout`: `{ "tier": "starter", "cycle": "MONTHLY" }`; ciclos `MONTHLY` e `ANNUALLY`. Cria checkout ou agenda mudança na assinatura ativa.
- `POST /api/v1/platform-subscription/change/cancel`: desfaz a alteração agendada, mantendo a cobrança do plano vigente. O provedor substitui a atualização pendente, então não sobra intenção perdida.
- `POST /api/v1/platform-subscription/payment-method`: inicia a troca de cartão criando uma nova assinatura (ver limitação abaixo).
- `POST /api/v1/platform-subscription/cancel`: cancela renovação ou encerra checkout pendente. Aceita `{ "reason": "<código>" }` opcional, validado contra a lista do backend (`too_expensive`, `missing_features`, `not_using`, `switching`, `other`); o motivo fica registrado na assinatura.
- `POST /webhooks/abacatepay`: público no gateway, exige `webhookSecret` e `X-Webhook-Signature` HMAC-SHA256/base64 sobre corpo original, usando a chave pública documentada pelo provedor. Allowlist de IP/CIDR é opcional e respeita proxies confiáveis.

Eventos tratados: `subscription.trial_started`, `subscription.completed`, `subscription.renewed`, `subscription.payment_failed`, `subscription.cancelled`. O início do teste não cobra nada e o payload do evento não traz o período (chega como `status: ACTIVE`, sem `trialDays`/`trialEndsAt`): a janela do teste é lida do registro da assinatura no provedor, que responde `trialDays` e `trialEndsAt`. Sem essa janela o evento é recusado. A cobrança confirmada chega como `APPROVED` (o exemplo publicado mostra `PAID`); os dois são aceitos. Conflito no webhook responde 503 para preservar a reentrega, porque o provedor não repete 4xx e a deduplicação por `id` de evento torna a repetição inofensiva. IDs `bill_...` de checkout e `subs_...` de assinatura são mantidos separadamente. O redirect do navegador nunca ativa a assinatura. Em um upgrade, os benefícios e limites maiores são liberados imediatamente para todos os membros do tenant assim que a mudança agendada no provedor é confirmada; a cobrança do novo plano começa na próxima renovação. Em um downgrade, todos mantêm os benefícios atuais até o fim do período já pago, e o plano menor passa a valer na renovação. Cancelamento é irreversível no provedor; a aplicação preserva o período pago. Renovação usa 3 retentativas, com 1 dia de intervalo.

A referência local de checkout é confirmada antes da chamada externa. Uma resposta perdida é recuperada pelo `externalId`; outro checkout não é criado automaticamente. A API v2 sinaliza recurso inexistente com HTTP 400 e erro textual (`Billing not found`, `Subscription not found`), não com 404: a ausência é lida do corpo da resposta, senão uma referência só local viraria erro de servidor. Quando o provedor nunca recebeu a operação, uma nova tentativa depois de 1 minuto refaz o checkout com a mesma referência; antes disso a resposta é 503, para não arriscar uma segunda cobrança sobre uma chamada em andamento. Encerrar a intenção pendente continua disponível pelo cancelamento. O estado, a deduplicação dos eventos e o pagamento são confirmados na mesma transação, com lock por imobiliária. Falhas transitórias retornam 503 para permitir reentrega pelo AbacatePay.

Comprovantes: o provedor não expõe recibo das cobranças de assinatura (nas cobranças de cartão ele envia `receiptUrl: null`), então o comprovante é emitido pela plataforma, no mesmo padrão do recibo de cobrança do financeiro — cliente, plano, ciclo, valor, data, forma de pagamento e o `id` da cobrança no provedor, com aviso de documento sem valor fiscal e de sandbox quando for o caso. Quando o provedor manda um `receiptUrl` próprio (válido apenas no host oficial), ele aparece no PDF e como link secundário no histórico.

Esses comprovantes são recibos do provedor, não documentos fiscais. Um comprovante fora do host oficial é descartado sem impedir a ativação: o pagamento confirmado prevalece sobre o link de exibição. Cobranças e repasses imobiliários continuam em seu fluxo financeiro existente. Disputas, reembolsos e cobranças por transação não estão incluídos nesta integração de assinatura.

## Downgrade e forma de pagamento

O downgrade usa o mesmo endpoint de mudança, mas só reduz benefícios no fim do período atual, na próxima renovação. O fluxo mostra quanto cada limite encolhe, o que deixa de estar incluído e quanto o cliente usa hoje. Se o uso atual não cabe no plano escolhido, a própria página bloqueia a escolha e diz o que reduzir; o backend recusa a operação de qualquer forma, como defesa em profundidade. A alteração agendada pode ser desfeita a qualquer momento antes de valer. Um upgrade libera os benefícios maiores a todos os membros assim que é confirmado, mesmo no meio do ciclo; o valor novo só entra na cobrança da próxima renovação.

A forma de pagamento é limitada pelo provedor e a interface diz isso em vez de prometer o que não acontece: **a AbacatePay tokeniza o cartão no checkout e não expõe API para substituí-lo** em uma assinatura existente. O que existe:

- A assinatura mostra o cartão em uso (bandeira e final, vindos do `payerInformation` do evento de cobrança) e a data e o valor da próxima cobrança.
- Trocar o cartão significa **criar uma nova assinatura**: a atual é encerrada no provedor e o cliente informa o novo cartão no checkout. Como todo plano pago tem 15 dias grátis, nada é cobrado na troca — a primeira cobrança no cartão novo acontece no fim do novo teste.
- A troca está disponível sempre que existe cartão em uso, **inclusive durante o teste e durante um período já pago**: a nova assinatura não cobra de novo pelo que o cliente já tem. A primeira cobrança no cartão novo é adiada para o fim do teste em andamento ou do período pago — o `trialDays` do produto expressa exatamente esse intervalo, e a assinatura cancelada volta a valer na troca.
- A única espera é quando o período já pago é longo demais para ser adiado: o provedor aceita no máximo 90 dias de adiamento, então um plano anual em andamento informa a data em que a troca passa a valer.
- Quando uma cobrança falha (`PAST_DUE`), a troca aparece em destaque: é exatamente o caso em que o cartão precisa ser substituído, e as retentativas do provedor continuam até o cancelamento automático.
- Sem assinatura ainda, o painel explica que o cartão é informado no checkout, em vez de oferecer um botão que não teria o que trocar.

## Configuração

O arquivo `.env.beta` já fornece `PAYMENT_GATEWAY_API_KEY`, `ABACATEPAY_WEBHOOK_SECRET`, `PUBLIC_FRONTEND_URL` e `PUBLIC_API_URL`. As chaves permanecem fora do repositório e do frontend.

O override `docker-compose.beta.yml` liga `PLATFORM_SUBSCRIPTIONS_ENABLED` e `PLATFORM_ACCESS_CONTROL_ENABLED` por padrão e força `ABACATEPAY_DEV_MODE=true`. Produção mantém ambos desligados por padrão. Para um rollout controlado, habilite os dois juntos; desligar `PLATFORM_ACCESS_CONTROL_ENABLED` interrompe os gates sem apagar assinaturas/trials, e desligar `PLATFORM_SUBSCRIPTIONS_ENABLED` também impede que o access control inicie trials ou bloqueie recursos. O backend desabilita checkout quando a configuração essencial está ausente ou inconsistente.

Produtos de sandbox e webhook de beta foram cadastrados em 03/10/2026. O catálogo Pro foi reprecificado em 06/10/2026 (R$ 987,00/mês e R$ 9.475,20/ano, 20% sobre 12 mensalidades, economia de R$ 2.368,80): os produtos `suitee-pro-monthly-98700-t15` e `suitee-pro-annually-947520-t15` foram criados no sandbox e o checkout de cada produto do catálogo foi validado sem pagamento. Os produtos antigos (229700/2205120, inclusive as variantes de teste t4/t14) permanecem ativos de propósito: é por eles que as assinaturas já contratadas renovam, e o backend reconhece esse valor em eventos atrasados sem voltar a oferecê-lo em novas contratações. Endpoint: `https://api-beta.suitee.com.br/webhooks/abacatepay`. Existe também um webhook anterior chamado Suitee Beta apontando para `api.suitee.com.br/api/v1/webhooks/abacatepay`; ele foi preservado. O script identifica endpoints adicionais sem revelar secrets.

Verifique o catálogo e o webhook, sem alterações:

```bash
python3 scripts/billing/prepare-abacate-beta.py --env-file .env.beta
```

O script valida preço, ciclo e período de teste de cada produto, ignora ofertas antigas sem teste (apenas reportando como `legacy_products`) e substitui um webhook do mesmo endpoint que não assine todos os eventos, para não haver entrega duplicada.

Para provisionar recursos faltantes no sandbox:

```bash
python3 scripts/billing/prepare-abacate-beta.py --env-file .env.beta --apply
```

O script recusa respostas com recursos de produção, verifica preços/ciclos e suporta paginação. A opção `--smoke` cria, recupera pelo externalId e encerra um checkout de **cada produto do catálogo** no sandbox, sem efetuar pagamento — assim uma tabela de preços nova é confirmada no provedor, não só o primeiro item da lista. Não instala dependências.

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
