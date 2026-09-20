# P1 / A3 — o tenant de uma rota interna deixa de ser escolhido pelo chamador

Data: 2026-09-19. Escopo: `pkg/auth` (mecanismo), `pkg/clients` (encaminhamento do
JWT), `toca-signature` (adoção de referência), `.env.example` e composes.

## O problema

As rotas internas (`/api/v1/<serviço>/internal/*`) tinham duas fraquezas somadas:

1. **credencial única compartilhada** — `INTERNAL_API_KEY` é a mesma para ~10
   serviços, sem vínculo com tenant algum;
2. **tenant vindo do chamador** — os handlers liam `?tenant_id=` (toca-signature,
   toca-ops, toca-calendar, toca-comm, toca-financial, toca-crm).

Com isso, quem tivesse a chave (ou qualquer serviço comprometido) lia/criava dados
de **qualquer tenant** informando o id desejado. O P0/C10 já havia tirado essas
rotas da borda pública; faltava o vínculo do tenant à credencial.

## O mecanismo (novo em `pkg/auth/service_identity.go`)

| Peça | Papel |
|---|---|
| `ServiceKeyRegistry` / `ParseServiceKeyRegistry` | interpreta `INTERNAL_SERVICE_KEYS="nome:chave[:tenantA\|tenantB],..."`; entradas malformadas são descartadas com log (env torta degrada para o modelo legado, nunca para "tudo liberado") |
| `ResolveServiceIdentity` | resolve a chave apresentada: nomeada (com allowlist) ou a `INTERNAL_API_KEY` como identidade `legacy` |
| `RequireInternalKey` | passou a registrar a identidade resolvida no contexto (service, allowlist, legacy) — habilita o resolver mesmo nas rotas que mantêm o middleware antigo |
| `InternalOrUserMiddleware` | aceita **chave interna** (worker/serviço) **ou JWT de usuário** e marca qual autenticou |
| `ResolveTenantForInternalRequest(c, requested)` | decide o tenant efetivo: JWT ⇒ o do TOKEN (pedir outro = 403); serviço ⇒ obrigatório e dentro da allowlist |
| `ReloadServiceKeyRegistry` | releitura do ambiente (testes/ops) |

`pkg/clients.BaseClient.Do` passou a encaminhar `Authorization: Bearer <jwt>` quando
o contexto da chamada é de usuário. É **inerte** para rotas que só exigem a chave
interna — nenhum destino muda de comportamento sem adotar
`InternalOrUserMiddleware`. Conferi que todos os consumidores de `BaseClient` são
serviços irmãos (`*_SERVICE_URL`); os clientes de provedores externos (Zenvia,
WhatsApp Business) usam HTTP próprio, então o token do usuário nunca sai do
domínio interno.

## Adoção de referência (`toca-signature`)

- Grupo `/api/v1/signature/internal` → `auth.InternalOrUserMiddleware(...)`.
- As três rotas (`GET/POST /envelopes/by-contract/:contractId`,
  `POST .../refresh-signed-url`) resolvem o tenant com o helper `internalTenant(c)`,
  que mapeia `ErrInternalCrossTenant`→403, `ErrInternalTenantRequired`→422 e os
  demais→401.

## Evidência

**Testes do mecanismo** (`pkg/auth/service_identity_test.go`, 10 casos): resolução
de chave nomeada + allowlist; entradas malformadas ignoradas sem derrubar as
válidas; token manda no tenant; pedir outro tenant nega; token sem tenant nega;
serviço sem tenant explícito nega; allowlist do serviço é aplicada; rota sem
middleware interno nega (fail-closed); chave compartilhada continua valendo como
`legacy` (migração não quebra a frota).

**Testes de regressão** (`toca-signature/internal/api/v1/handlers/internal_tenant_p1_test.go`,
caminho HTTP real): sem identidade → 401/403; credencial restrita a `tenant-a`
pedindo `tenant-vitima` → 403 **e o repositório nem é consultado**; token de
`tenant-do-token` pedindo `tenant-vitima` → 403; serviço sem tenant → validação.

**Verificação por mutação** (`A3-mutation.txt`) — restaurando
`tenantID := c.Query("tenant_id")`:
```
--- FAIL: TestInternalRoute_ServiceCredentialCannotPickForeignTenant
    VAZAMENTO CROSS-TENANT: credencial restrita a tenant-a pediu tenant-vitima e recebeu 200
    (tenant consultado: "tenant-vitima"): {"data":{"id":"env-1","tenant_id":"tenant-vitima",...}}
--- FAIL: TestInternalRoute_UserTokenTenantWins
    VAZAMENTO CROSS-TENANT: token de tenant-do-token pediu tenant-vitima e recebeu 200
--- CORREÇÃO RESTAURADA --- ok
```
Na primeira tentativa a mutação só aparecia como `panic` (repo nil no teste) — os
testes ganharam um repositório inerte justamente para a evidência mostrar o
vazamento na asserção, e não um panic incidental.

**Configuração**: `INTERNAL_SERVICE_KEYS` documentada no `.env.example` e propagada
aos 27 serviços que já recebem `INTERNAL_API_KEY` (13 no dev, 14 no prod) com
default vazio — a migração é preencher a variável, sem mexer em compose.
`make check-compose` ok.

**Suítes**: `pkg` (todos os pacotes) e `toca-signature` (4 pacotes) verdes.

## Pendências deste item
- Adoção nos demais serviços com rotas internas que leem tenant: `toca-ops`,
  `toca-calendar`, `toca-comm` (em andamento, mesmo padrão), e ainda
  `toca-financial` (`charge_postgres.go` filtra sem predicado de tenant na
  consulta interna) e `toca-crm` (`/crm/internal/leads/:id` valida o tenant e o
  ignora).
- A `INTERNAL_API_KEY` continua funcionando como identidade `legacy` sem
  restrição. Enquanto ela existir, o ganho vem do encaminhamento do JWT (que
  cobre as chamadas originadas por usuário). Migrar a frota para chaves nomeadas
  é a etapa seguinte, e cada uso da chave legada já sai em log com
  `event=auth.internal_legacy_key`.
