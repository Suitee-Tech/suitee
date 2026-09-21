# Incidente: 403 na tela `Financeiro` do portal do cliente

**Data:** 2026-09-19 (relatado pelo usuário com screenshot + console do navegador).
**Sintoma:** `GET /api/v1/client-portal/deals/<id>/charges → 403 (Forbidden)`; o
cartão da tela mostra "Não foi possível carregar / Erro ao carregar dados
financeiros. Tente novamente.".
**Módulos tocados:** `pkg/clients`, `toca-deal` (serviço e handler do portal) —
mais uma invariante de CI nova (`scripts/check-internal-tenant-param`).

## 1. Causa raiz

O 403 não era autorização. A cadeia era:

```
navegador → gateway → toca-deal  GET /client-portal/deals/<deal>/charges
                       └─ GetMyDealCharges → financialClient.ListChargesByCustomer
                            GET /api/v1/financial/internal/deals/<deal>/charges?account_id=…&role=locatario
                                 ↑ SEM tenant_id
toca-financial  → auth.ResolveTenantForInternalRequest(c, "") → 400 (tenant required)
toca-deal       → response.Forbidden(c, err.Error())   ← any error became "access denied"
```

O log do `toca-financial` mostrou o 400 e o aviso de chave interna legada:

```
WARN auth.internal_legacy_key ... path=/api/v1/financial/internal/deals/<deal>/charges
GIN  400 | GET "/api/v1/financial/internal/deals/<deal>/charges?account_id=<acct>&role=locatario"
```

Três defeitos se somaram:

1. **Parâmetro ausente** — desde o endurecimento do **A3** (P1) a rota interna
   resolve o tenant pela credencial
   (`auth.ResolveTenantForInternalRequest`: chamada de serviço sem `tenant_id`
   explícito é 400). O cliente HTTP nunca passou a enviar o tenant; a chamada
   nasceu antes da regra.
2. **Handler que traduz tudo em 403** — `response.Forbidden(c, err.Error())`
   dizia "acesso negado" para falha de serviço de destino, e ainda devolvia o
   texto interno do upstream ao navegador.
3. **Ausência de invariante de CI** — nada travava "chamada a rota `/internal/`
   carrega o tenant", então a lacuna ficou invisível: os testes de integração do
   portal não cobrem essa rota e a revisão do A3 verificou o *servidor*, não cada
   *cliente*.

## 2. Correção

| Camada | Mudança |
| --- | --- |
| `pkg/clients/financial_client.go` | `ListChargesByCustomer(ctx, tenantID, dealID, accountID, role)` e `ListChargesByDeal(ctx, tenantID, dealID)` montam a query com `url.Values` (**escaping correto**, antes era `Sprintf` cru) e carregam `tenant_id`; tenant vazio devolve `ErrFinancialTenantRequired` **antes de sair da rede**. |
| `toca-deal/internal/services/deal_portal_service.go` | `GetMyDealCharges` passa `foundDeal.TenantID` (o tenant do próprio negócio, já resolvido por `findMyDeal`) e marca falha de destino com `ErrPortalUpstreamUnavailable`. `findMyDeal` passou a devolver o sentinel `ErrPortalAccessDenied` (mesma string histórica, agora comparável com `errors.Is`). Os caminhos de manutenção/chamados (ops) também marcam falha de destino. |
| `toca-deal/internal/api/v1/handlers/portal_error.go` *(novo)* | `respondPortalError`: acesso negado → **403** com mensagem estática; destino indisponível → **503** `upstream service unavailable`; resto → `response.InternalError` (sanitizado, M17). Aplicado aos **6** handlers de portal que faziam `Forbidden(c, err.Error())`. |
| `pkg/clients/calendar_client.go` | Achado pela invariante nova: `DeleteAppointment` chamava a rota interna **sem tenant** (código sem chamador — bomba-relógio). Assinatura passou a exigir `tenantID`. |
| `scripts/check-internal-tenant-param` *(novo)* + `make check` | Invariante: toda função de `pkg/clients` que monta caminho `/internal/` precisa carregar o tenant de forma verificável (query `tenant_id`, corpo tipado com `TenantID`, ou o tenant como parâmetro de path). Uma isenção justificada (`PushInAppNotification`, tenant dentro de `Data["tenant_id"]`). |

## 3. Testes que falham antes e passam depois

| Arquivo | O que trava |
| --- | --- |
| `pkg/clients/financial_client_a3_test.go` *(novo)* | o tenant vai na query junto de `account_id`/`role` e da chave interna; `ListChargesByDeal` idem; **sem tenant a chamada não sai da rede** (`ErrFinancialTenantRequired`) |
| `toca-deal/internal/services/deal_portal_charges_a3_test.go` *(novo)* | o serviço encaminha o **tenant do negócio**; falha do financeiro vira `ErrPortalUpstreamUnavailable` e **não** acesso negado; negócio de terceiro continua `ErrPortalAccessDenied` e **nem chama** o financeiro |
| `toca-deal/internal/api/v1/handlers/deal_handler_portal_charges_test.go` *(novo)* | mapeamento HTTP: **200** com cobranças; **503** quando o destino devolve 400 (o defeito exato), sem vazar `returned status`; **403** para negócio de terceiro |

Prova por mutação (`scripts/review/a3_portal_charges_mutations.py`, log
`incidente-portal-charges-mutations.txt`): **3/3 detectadas** — reintroduzir a
chamada sem `tenant_id` (M1), o serviço passando tenant vazio (M2) ou o handler
voltando a traduzir tudo em 403 (M3) derruba os testes correspondentes.

Invariante de CI provada por mutação
(`incidente-portal-charges-invariante.txt`): remover o `tenant_id` da query do
financeiro ou do `DELETE` do calendar faz o `check-internal-tenant-param` falhar;
restaurado, fica `ok (16 arquivos em pkg/clients)`.

## 4. Verificação de runtime (stack local)

`toca-deal` reconstruído. `scripts/review/incidente_portal_charges_probe.sh` cria
uma identidade descartável no Supabase local com o **mesmo `account_id` do
signatário locatário** do negócio do screenshot e chama a rota pela borda
(transcrição: `incidente-portal-charges-probe.txt`):

| Requisição | Antes | Depois |
| --- | --- | --- |
| `GET /client-portal/deals/<deal do cliente>/charges` | **403** (`deal not found or access denied`) | **200** `Charges retrieved successfully` (0 cobranças — o negócio realmente não tem cobranças; o tenant tem 33 em outros negócios) |
| `GET /client-portal/deals/<deal de terceiro>/charges` | 403 | **403** `deal not found or access denied` (acesso negado preservado) |

A conta de probe foi removida ao fim do script.

## 5. Verificação final

- `make check` ok — agora com `check-internal-tenant-param` no conjunto.
- Suítes: `pkg` 23 pacotes ok, `toca-deal` 6 ok, `toca-financial` 17 ok; 0 falhas.
- `toca-deal` e `toca-financial` `healthy` na stack local.

## 6. Continuações registradas

1. **`ListChargesByDeal` continua sem chamador** — assinatura já exige o tenant,
   então o primeiro uso não repete o defeito; vale remover se ninguém precisar.
2. **`PushInAppNotification`** é a única isenção da invariante: o tenant viaja
   dentro de `Data["tenant_id"]` e o destino fecha com 400 se faltar. Um tipo
   dedicado (`TenantID` no struct) eliminaria a isenção.
3. **Outras telas do portal** agora compartilham `respondPortalError`; a
   mensagem de destino é genérica (`upstream service unavailable`) porque a
   interface do portal não distingue qual módulo falhou — se o produto quiser
   orientar o cliente ("financeiro temporariamente indisponível"), o lugar é o
   helper, com o módulo no erro.
