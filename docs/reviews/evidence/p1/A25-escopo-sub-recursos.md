# P1/A25 — escopo por corretor em sub-recursos do negócio

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A25.
**Data:** 2026-09-19.
**Módulo tocado:** `toca-deal` (serviços de negócio/contrato, handlers de
negócio/contrato/documento e o helper de escopo).

## O que estava aberto

Os handlers de sub-recurso do negócio só filtravam por **tenant** — nenhum
aplicava `scopedBrokerID` (usado por 30+ endpoints vizinhos) nem `canAccessDeal`.
Com as permissões que o `corretor` tem:

| Rota | Permissão exigida | Efeito do furo |
| --- | --- | --- |
| `POST /deals/:id/reconcile-signers` | `deals:write` | corretor força ressincronização de signatários do negócio de outro corretor |
| `GET /deals/:id/contracts` | `contracts:read` | lê contratos de clientes de outro corretor |
| `GET /contracts/:id` | `contracts:read` | idem, por id |
| `GET /contracts/:id/documents` | `documents:read` | lê documentos do contrato de outro corretor |

Os outros dois caminhos citados no achado já estavam cobertos: `accept-counter-offer`
exige `deals:approve` (A24) e o `POST /deals/:id/appointments` do portal passa por
`findMyDeal` (vínculo da parte).

## Correção

1. **Uma definição só de escopo** — `callerBrokerScope(c)`
   (`handlers/broker_scope.go`): perfil `admin`/`owner`/`manager` não tem recorte;
   qualquer outro papel é recortado pelo próprio account id. `DealHandler.scopedBrokerID`
   passou a usá-la (sem mudança de comportamento), e os handlers de contrato e
   documento deixaram de reimplementar a decisão.
2. **`DealService.ReconcileSigners(ctx, tenantID, dealID, brokerID)`** resolve o
   negócio com `getDealByScope` **antes** de qualquer efeito; fora de escopo →
   `ErrDealNotInScope` → **404** no handler (não confirma a existência do negócio).
3. **`ContractService.ListContractsByDeal(ctx, tenantID, dealID, brokerID)`** valida
   o negócio com `dealInBrokerScope` antes de listar.
4. **`ContractService.GetContract(ctx, tenantID, id, brokerID)`** valida o negócio
   **do contrato**; fora de escopo devolve o mesmo `"contract not found"` do caso
   inexistente. A rota interna (`GetByIDInternal`) passa escopo vazio — ali a
   identidade já é do serviço, com o tenant resolvido pela credencial.
5. **`ContractService.ContractInBrokerScope`** + `DocumentHandler.WithContractScope`:
   `GET /contracts/:id/documents` valida o escopo pelo vínculo contrato→negócio
   (o `DocumentService` não conhece negócios; quem conhece é o `ContractService`,
   já injetado nas rotas). `GetSignedFile` e `PreviewTerminationFee` — que leem o
   mesmo contrato — receberam o mesmo recorte.

`brokerID` vazio (perfil privilegiado ou chamador interno) não recorta: é o mesmo
contrato dos endpoints vizinhos. Contrato **sem** negócio vinculado (dado legado)
não é recortado — não há negócio para comparar e negar quebraria a leitura de
registros antigos.

## Testes

`toca-deal/internal/services/deal_subresource_scope_a25_test.go`. O dublê de
negócio é **fail-closed no escopo** (`GetByIDScoped` só devolve para o corretor
dono ou participante) — os dublês lenientes usados em outros testes devolvem o
negócio para qualquer account e por isso **esconderiam** exatamente o furo do A25.

| Teste | O que trava |
| --- | --- |
| `TestContractService_ListContractsByDeal_RespectsBrokerScope` | sem recorte e corretor dono listam; corretor estranho recebe `ErrDealNotInScope` e **zero** contratos |
| `TestContractService_GetContract_RespectsBrokerScope` | corretor estranho recebe `contract not found` (mesma resposta do inexistente) |
| `TestContractService_ContractInBrokerScope` | validador usado pelos documentos: dono passa, estranho e contrato inexistente são barrados |
| `TestContractService_ContractWithoutDealIsNotScoped` | contrato legado sem negócio continua legível |
| `TestDealService_ReconcileSigners_RespectsBrokerScope` | corretor estranho é negado **e o sincronizador não roda**; dono e sem-recorte ressincronizam |

## Prova por mutação

Log cru: `docs/reviews/evidence/p1/A25-mutation-escopo.txt`.

| Mutação | Resultado |
| --- | --- |
| `ReconcileSigners` volta a ressincronizar sem escopo | FALHA — `corretor estranho deveria receber ErrDealNotInScope, veio <nil>` |
| leitura de contratos volta a ser só tenant-scoped | FALHA — `veio err=<nil> (contratos=1)` e `corretor estranho deveria receber 'contract not found', veio <nil>` |

## Suíte

`toca-deal`: 6 pacotes `ok`, 0 falhas.

## Observação

O escopo por corretor no toca-deal depende de `GetByIDScoped` (repositório) e do
perfil do chamador; **não** substitui as permissões de catálogo — as duas camadas
seguem valendo (permissão de rota + escopo de dado), como nos demais endpoints.
