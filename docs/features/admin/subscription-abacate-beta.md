# Assinaturas AbacatePay — preparação de beta

O catálogo é definido no backend em `toca-financial/internal/services/plan_catalog.go`. Valores seguem a oferta existente: Starter R$ 497/mês, Pro R$ 2.297/mês; anual cobra 12 meses com desconto de 20% em uma única cobrança. Enterprise permanece sob proposta. Não há promessa de teste grátis sem cartão: esta entrega utiliza checkout recorrente com cartão, sem trial configurado.

A página `/assinatura` usa plano, consumo completo e pagamentos persistidos. `module:admin` permite consulta; `settings:manage_general` permite contratar, alterar e cancelar. O tenant vem exclusivamente da autenticação. A tabela da assinatura e os pagamentos são somente leitura para usuários Supabase; as gravações usam o pool de serviço após autorização no backend.

Beta preserva o comportamento de acesso existente: não bloqueia operações da imobiliária por falta de assinatura. Os limites exibidos acompanham consumo real e impedem mudança para um plano abaixo do uso atual. Eles não são uma barreira de criação de leads/imóveis/membros nesta fase. A migração antiga da assinatura já estabelecia esse funcionamento; habilitar bloqueio de acesso para todos os serviços exige uma política comercial de trial, carência e tenants legados.

## Contrato e fluxo

- `GET /api/v1/platform-subscription`: estado, catálogo, consumo completo, últimos 100 pagamentos e ambiente.
- `POST /api/v1/platform-subscription/checkout`: `{ "tier": "starter", "cycle": "MONTHLY" }`; ciclos `MONTHLY` e `ANNUALLY`. Cria checkout ou agenda mudança na assinatura ativa.
- `POST /api/v1/platform-subscription/cancel`: cancela renovação ou encerra checkout pendente.
- `POST /webhooks/abacatepay`: público no gateway, exige `webhookSecret` e `X-Webhook-Signature` HMAC-SHA256/base64 sobre corpo original, usando a chave pública documentada pelo provedor. Allowlist de IP/CIDR é opcional e respeita proxies confiáveis.

Eventos tratados: `subscription.completed`, `subscription.renewed`, `subscription.payment_failed`, `subscription.cancelled`. IDs `bill_...` de checkout e `subs_...` de assinatura são mantidos separadamente. O redirect do navegador nunca ativa a assinatura. Alterações de plano passam a valer na próxima renovação confirmada, conforme o contrato v2. Cancelamento é irreversível no provedor; a aplicação preserva o período pago. Renovação usa 3 retentativas, com 1 dia de intervalo.

A referência local de checkout é confirmada antes da chamada externa. Uma resposta perdida é recuperada pelo `externalId`; outro checkout não é criado automaticamente. Se o provedor nunca recebeu a operação, o administrador pode encerrar a intenção depois de 1 minuto e de uma consulta confirmar que não existe checkout remoto. O estado, a deduplicação dos eventos e o pagamento são confirmados na mesma transação, com lock por imobiliária. Falhas transitórias retornam 503 para permitir reentrega pelo AbacatePay.

Comprovantes são recibos do provedor, não documentos fiscais. Cobranças e repasses imobiliários continuam em seu fluxo financeiro existente. Disputas, reembolsos e cobranças por transação não estão incluídos nesta integração de assinatura.

## Configuração

O arquivo `.env.beta` já fornece `PAYMENT_GATEWAY_API_KEY`, `ABACATEPAY_WEBHOOK_SECRET`, `PUBLIC_FRONTEND_URL` e `PUBLIC_API_URL`. As chaves permanecem fora do repositório e do frontend.

O override `docker-compose.beta.yml` liga `PLATFORM_SUBSCRIPTIONS_ENABLED` por padrão e força `ABACATEPAY_DEV_MODE=true`. Produção mantém a integração desligada por padrão. Use `PLATFORM_SUBSCRIPTIONS_ENABLED=false` no arquivo de ambiente para desativar operações sem apagar os registros. O backend desabilita checkout quando a configuração essencial está ausente ou inconsistente.

Produtos de sandbox e webhook de beta foram cadastrados em 03/10/2026. Endpoint: `https://api-beta.suitee.com.br/webhooks/abacatepay`. Existe também um webhook anterior chamado Suitee Beta apontando para `api.suitee.com.br/api/v1/webhooks/abacatepay`; ele foi preservado. O script identifica endpoints adicionais sem revelar secrets.

Verifique o catálogo e o webhook, sem alterações:

```bash
python3 scripts/billing/prepare-abacate-beta.py --env-file .env.beta
```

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
