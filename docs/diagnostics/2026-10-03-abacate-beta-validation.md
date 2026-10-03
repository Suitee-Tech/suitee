# Assinaturas AbacatePay: evidências de preparação de beta

Validação em 03/10/2026, com alterações locais ainda sem commit/deploy. Instruções operacionais: [runbook de beta](../features/admin/subscription-abacate-beta.md).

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

## Pendências de publicação

O deploy remoto não foi executado e nenhuma migration foi aplicada em beta/produção. O Docker local estava indisponível; não há evidência de inicialização da stack completa. Após publicar o commit pelo pipeline existente, validar pagamento com cartão de teste no navegador e entrega do webhook no endpoint público de beta. O cadastro do webhook e o checkout sem pagamento não comprovam essa jornada.

Beta conserva a política existente de acesso: consumo e limites aparecem na interface, contratação abaixo do uso atual é recusada, e não há bloqueio geral de criação de recursos ou de acesso por ausência de assinatura.
