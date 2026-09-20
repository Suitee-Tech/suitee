# P1/A20 — token do portal (`base64(tenantID:dealID)`) removido

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A20.
**Data:** 2026-09-19.
**Módulos tocados:** `toca-deal` (rotas + handlers) e `gateway` (borda).

## O que estava aberto

Três rotas públicas por token em `toca-deal`
(`deal_handler_portal_public.go:18-32, 138-148`):

```
GET   /api/v1/portal/:token
GET   /api/v1/portal/:token/checklist
PATCH /api/v1/portal/:token/checklist/:itemId/upload
```

`decodePortalToken` = `base64` + `split(":")`, **sem HMAC e sem expiração**; o
tenant vinha do **token** (não do JWT) e a leitura do negócio era
`GetByID(tenantID, dealID, "")` — sem escopo de corretor. A única barreira era o
claim `email` do JWT coincidir com um `deal.Signers[].Email`. O gateway proxia
`/api/v1/portal/*path`, então a superfície era alcançável pela internet (atrás de
um JWT válido).

O token não é um segredo: quem conhece o par `(tenant, deal)` o forja, a
existência do negócio é confirmável para UUIDs arbitrários e a caixa postal
compartilhada (ou um claim de e-mail comprometido) abre o negócio, o checklist e
a **mutação de upload**.

## Decisão: remover (não assinar)

O A20 oferecia dois caminhos — HMAC/TTL ou remoção. A remoção é a correta aqui
porque:

1. **Nada consome a superfície.** O frontend não chama `/portal/:token` (o
   `usePortalChannels`/`portalApi` usam `/client-portal/*`), os e-mails do portal
   apontam para `/portal/login`, e as rotas já vinham marcadas com
   `X-Deprecated: true`.
2. **A capacidade já existe na superfície autenticada**, com autorização melhor:
   `/api/v1/client-portal/deals/:id`, `/deals/:id/checklist`,
   `/checklist/:itemId/download`, `/checklist/:itemId/upload`,
   `/checklist/:itemId/party-fields` — tenant do token do Supabase e vínculo do
   cliente com o negócio verificado por `findMyDeal` (A3/A19).
3. Assinar o token criaria uma **nova** credencial de longa duração para um
   consumidor que não existe — mais superfície, não menos.

## O que foi feito

- Removido o grupo `portal` e as três rotas em
  `toca-deal/internal/api/v1/routes/routes.go`, com o registro da decisão no
  lugar.
- Removido `toca-deal/internal/api/v1/handlers/deal_handler_portal_public.go`
  (handlers + `decodePortalToken` + `checkPortalAccess`). O swagger do serviço
  não referenciava essas rotas (verificado: 0 ocorrências de `portal/{token}`).
- **Borda com denylist de caminho retirado**
  (`gateway/internal/middleware/internal_paths.go`): `/api/v1/portal/` responde
  404 com log `edge.blocked_retired_path`, mesmo que alguém volte a registrar a
  rota no serviço **ou** o proxy no gateway. Sem isso, um
  `r.Any("/api/v1/x/*path", proxy)` esquecido reabre a superfície em silêncio.

## Testes

| Teste | O que trava |
| --- | --- |
| `gateway` `TestRejectInternalPaths` (casos novos) | `/api/v1/portal/{token}`, `/api/v1/portal/token/checklist`, `/api/v1/portal` e a variante em maiúsculas → 404; `/api/v1/client-portal/deals/abc` segue passando |
| `toca-deal` suíte completa | o serviço compila e responde sem os handlers removidos |

Prova por mutação (`A20-mutation-portal-token.txt`): reintroduzindo
`portal.GET("/:token", ...)` no serviço e um proxy para `/api/v1/portal/*path` no
gateway, o teste de borda **passa** (404) — ou seja, a denylist é a barreira que
impede o retorno acidental da superfície.

## Suítes

| Módulo | Resultado |
| --- | --- |
| `gateway` | 3 pacotes `ok`, 0 falhas |
| `toca-deal` | 6 pacotes `ok`, 0 falhas |

## Observações

- O `POST /documents` e os demais caminhos do portal **não** foram tocados: o
  escopo do A20 era a credencial por token.
- Existe um consumidor teórico fora do repositório (link antigo já enviado a um
  cliente). O produto já havia marcado a superfície como depreciada e os e-mails
  passaram a apontar para o login do portal; o risco de um link antigo quebrar é
  aceito em troca de eliminar a credencial forjável — se aparecer demanda real, o
  caminho é reimplementar sobre a superfície autenticada, não ressuscitar o token.
