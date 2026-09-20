# P1/A12 — manutenção move dinheiro sem permissão financeira

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A12.
**Data:** 2026-09-19.
**Módulo tocado:** `toca-ops` (handler e router de manutenção).

## O que estava aberto

`CreateMaintenanceRequest` e `UpdateMaintenanceRequest` aceitam
`estimated_cost`/`actual_cost`, `payer_role`
(`tenant|owner|shared`) e `billing_target`
(`next_charge|next_transfer|standalone`). Esses campos não são metadados: o
`toca-ops` publica `maintenance.requested` / `maintenance.completed` e o
`toca-financial` converte o custo em **cobrança do inquilino** ou **dedução no
repasse do proprietário** (`maintenance_event_handler.go` — só age quando
`payer_role != ""` e `estimated_cost > 0`; `maintenance_completed_handler.go`
reconcilia o valor real contra o estimado, gerando crédito ou desconto).

As rotas de manutenção não exigiam permissão nenhuma: qualquer autenticado
não-`cliente` (inclusive `corretor`, `marketing` e `auditor`, documentados como
sem escrita financeira) definia o valor e o destino do dinheiro.

## Correção

Duas coisas foram separadas, porque são decisões diferentes:

- **editar chamado** é operação de manutenção (`tickets:write`);
- **dar destino financeiro ao custo** é operação financeira
  (`charges:write` ou `finance:write` — admin/financeiro no catálogo).

O gate ficou **no efeito**, não na rota (senão um `gestor` não conseguiria abrir
um chamado):

| Ação | Efeito financeiro? | Permissão |
| --- | --- | --- |
| `POST /maintenance` sem custo/política | não | — (só autenticado não-`cliente`) |
| `POST /maintenance` com `estimated_cost`/`payer_role`/`billing_target`/`advanced_by` | sim | `charges:write` ou `finance:write` |
| `PUT /maintenance/:id` só com texto/atribuição | não | — |
| `PUT /maintenance/:id` com `estimated_cost`/`actual_cost`/`payer_role`/`billing_target`/`advanced_by` | sim (define o valor a reconciliar) | idem |
| `PATCH /maintenance/:id/status` para concluído em chamado **sem** política de custo | não | — |
| `PATCH /maintenance/:id/status` para concluído em chamado **com** política de custo | sim (`maintenance.completed` reconcilia) | idem |

Detalhes de implementação (`toca-ops/internal/handlers/maintenance_handler.go`):

- `MaintenanceHandler.WithPermissionProvider(...)` (mesmo padrão do
  `WithPermissionProvider` do `toca-crm`) recebe o
  `auth.NewCorePermissionProvider` já criado no router;
- `requireBillingAuthority` usa `auth.HasPermission` — que é **fail-closed**: sem
  provider, sem papel funcional ou sem o mapa do tenant, nega;
- `isCompletedStatus` normaliza caixa e acento (`Concluído` é o valor do domínio;
  `concluido` aparece em payloads legados);
- a rota interna do portal (`POST /ops/internal/maintenance-tickets`) passa pelo
  mesmo gate: o contrato do cliente (`clients.CreateMaintenanceTicketRequest`) não
  tem campos de cobrança, e se alguém os enviar a identidade de serviço
  (`functional_role="service"`) não tem a permissão — a requisição é recusada.

## Testes

`toca-ops/internal/handlers/maintenance_billing_permission_p1_test.go` — router
real (`handlers.SetupRouter`) e provider real
(`auth.NewCorePermissionProvider`) alimentado por um toca-core dublê, o mesmo
harness de `router_inspection_permission_test.go`:

| Teste | O que trava |
| --- | --- |
| `TestMaintenanceBilling_OperatorWithoutFinancialPermissionCannotBill` | `gestor` (matriz sem permissão financeira) → 403 **e o repositório não é tocado** |
| `TestMaintenanceBilling_FinancialRoleCanBill` | `financeiro` → 201 e custo/política chegam ao repositório |
| `TestMaintenanceBilling_OperationalTicketDoesNotRequireFinancialPermission` | chamado sem custo continua funcionando para quem edita chamado |
| `TestMaintenanceBilling_UpdateCostRequiresFinancialPermission` | texto passa; `actual_cost` sem permissão → 403 e sem escrita |
| `TestMaintenanceBilling_CompletingBilledTicketRequiresFinancialPermission` | conclusão com custo → 403; sem custo → 200 |
| `TestMaintenanceBilling_NoGrantedPermissionDeniesBilling` | fail-closed com mapa vazio |
| `TestMaintenanceBilling_InternalServiceCallerCannotBill` | identidade de serviço não cria chamado com cobrança |

## Prova por mutação

Log cru: `docs/reviews/evidence/p1/A12-mutation.txt`. Com os três gates
desligados (comportamento antigo), **cinco** testes falham, todos com a evidência
do dinheiro movido:

- `gestor` cria chamado com `estimated_cost=850` e `payer_role=tenant` → **201**;
- `gestor` grava `actual_cost=1200` → **200**;
- `gestor` conclui chamado com custo → **200** com `Concluído`;
- mapa de permissões vazio → chamado com cobrança **201**;
- identidade de serviço → chamado com `estimated_cost=9999` **201**.

## Suíte

`toca-ops`: 4 pacotes `ok`, 0 falhas.

## Observações

- O gate cobre `charges:write` **ou** `finance:write` porque o destino do custo
  pode ser cobrança (`next_charge`/`standalone`) ou repasse
  (`next_transfer`); hoje os dois defaults são admin/financeiro. Se o produto
  quiser separar os dois caminhos, o ponto de decisão é único
  (`requireBillingAuthority`).
- A guarda de rota de manutenção (`tickets:write`/`tickets:read`) **não** entrou
  aqui: é o item A8, que precisa conciliar antes a permissão declarada nas rotas
  do cliente (a tela `/manutencao` está liberada por `rentals:inspect`, que
  inclui `corretor`, enquanto `tickets:write` não inclui).
