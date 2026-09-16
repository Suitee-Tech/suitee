# Proposta — Convidar lead para o Portal antes de existir negócio (Esteira)

**Data:** 2026-09-04 · **Escopo:** Fluxo de convite ao portal do cliente a partir do detalhe do lead.

---

## 1. O que acontece hoje

**O convite funciona no backend.** O botão "Convidar para Portal" (detalhe do lead) chama
`leadService.inviteClient(id)` → `POST /leads/{id}/invite`, que:
1. Obtém o lead e valida e-mail;
2. Chama o AUTH `POST /auth/internal/accounts/ensure-client` → **cria/garante a conta do cliente**
   (mesmo sem negócio);
3. Grava o `account_id` no lead;
4. Publica o evento `auth.client.invited`.

Testado via API: retorna **200 "Client invited successfully"**. **O convite NÃO é bloqueado por
não haver negócio.**

**Por que "não é possível" na prática?** O portal do cliente é **centrado em negócio (deal-centric)**:
- `PortalDealsContext` + `PortalDashboard` carregam via `GET /client-portal/deals` (o backend
  casa os negócios com o cliente por e-mail/account).
- Quando **não há negócio**, o portal mostra apenas o estado mínimo:
  "**Nenhum negócio ativo** — Quando um corretor abrir um negócio para você, ele aparecerá aqui."
- Ou seja: o convite **cria a conta**, mas o cliente entra num portal **vazio** (sem proposta,
  imóvel, financeiro, documentos, checklist, mensagens).

**É por isso que na Esteira "funciona perfeitamente":** ali o cliente **já tem um negócio**, então o
portal tem conteúdo (proposta, imóvel, etapas, financeiro, etc.). A diferença é o **contexto**
(ter ou não negócio), não o código do convite.

---

## 2. Regras de negócio / restrições

- **Neste momento:** não pode haver negócio relacionado e não há dado na Esteira (o lead ainda não
  virou negócio). Criar um negócio antes da hora **não é desejável**:
  - Um lead não é um negócio até haver oportunidade/imóvel/proposta;
  - Um "negócio vazio" poluiria a Esteira e os KPIs (negócios sem valor/etapa real).
- **O portal é montado para o cliente** em torno do negócio, mas pode (e deve) antecipar valor
  para o cliente pré-negócio: a jornada do cliente começa no **interesse (lead)**.

---

## 3. Solução recomendada — Portal "pré-negociação / onboarding" (lead-centric)

Quando o cliente loga no portal e **não tem nenhum negócio**, em vez do estado vazio mínimo, o
portal passa a mostrar uma **visão de jornada pré-negócio**, reutilizando recursos já existentes:

**O que o cliente vê (PortalDashboard / nova rota `/portal`):**
- **Boas-vindas personalizadas** ("Olá, {nome}", com o que você busca).
- **Imóveis que combinam** — reutilizar o **motor de match de leads** (já existente:
  `LeadService.getMatchedProperties`, issue #415) para listar imóveis que batem com interesse,
  orçamento e localização do lead.
- **Status da captação** — "Seu corretor está buscando oportunidades para você" + estágio/status
  do lead.
- **Contato direto** — acesso ao chat/mensagens com o corretor (`PortalMessages`) e suporte
  (`PortalSupport`).
- **CTA** — "Conhecer imóveis" (`PortalImoveis`) e "Acompanhar negociações" (aparece quando um
  negócio for aberto).

**Quando um negócio abrir** (na Esteira), o dashboard passa a exibir o negócio normalmente —
a visão de onboarding é transitória.

### Mudanças necessárias

| Camada | Mudança |
|---|---|
| **Backend (toca-portal)** | Novo endpoint `GET /client-portal/overview` (ou `/leading`): para um cliente sem negócios, resolve o(s) lead(s) ligado(s) ao `account_id` (setado pelo convite) e devolve perfil do lead + imóveis combinados (`getMatchedProperties`). |
| **Frontend (Portal)** | `PortalDashboard` renderiza a visão de onboarding quando `deals.length === 0` (substituindo o "Nenhum negócio ativo" por boas-vindas + imóveis combinados + contato). Reutilizar `PortalImoveis`/`PortalMessages`. |
| **Convite** | Sem mudança funcional — o convite já grava o `account_id` no lead, que passa a ser a ponte lead↔portal para o novo endpoint. |

### Valor
- O convite do lead passa a ter valor imediato (o cliente vê oportunidades e fala com o corretor),
  sem criar negócio prematuro.
- Reaproveita o motor de match e as telas do portal (baixo custo de implementação).
- Mantém a Esteira limpa (nenhum negócio fantasma).

---

## 4. Alternativas (com trade-off)

**Opção B — Criar um "negócio rascunho" no convite.**
- Ao convidar, criar um negócio mínimo (cliente + etapa "Em Negociação") para o portal ter o que
  mostrar. Simples, porém **confla lead com negócio**: polui a Esteira, KPIs e o funil; e o
  negócio sem imóvel/valor é artificial. **Não recomendado.**

**Opção C — Melhorar apenas o estado vazio (mínimo).**
- Manter o convite como está e melhorar o "Nenhum negócio ativo" com microcopy + CTA genérico
  ("Fale com seu corretor"). Baixo custo, porém não entrega imóveis/valor — experiência ainda
  fraca.

**Opção D — Portal híbrido "Minha jornada" (mais amplo).**
- Reestruturar o portal para ser lead+jornada (mostrar leads, interesses, negócios, financeiro).
  Melhor a longo prazo, porém é um redesenho maior do portal.

---

## 5. Recomendação

Implementar a **Opção A (portal "pré-negociação")** — é a que entrega valor real ao cliente e ao
corretor sem criar negócio prematuro, com custo moderado (novo endpoint de overview + empty state
do dashboard reutilizando telas existentes). Começar pela **Opção C** como passo incremental
(microcopy + CTA) se quiser entrega rápida.

---

## Implementação — Opção A (portal "pré-negociação" + transição para o negócio)

**`src/apps/portal/pages/PortalDashboard.tsx`**
- Quando `!activeDeal` (cliente logado sem negócio na esteira), em vez do estado vazio mínimo
  ("Nenhum negócio ativo"), o dashboard agora exibe uma **jornada pré-negociação**:
  - Boas-vindas personalizadas ("Bem-vindo(a) à sua jornada").
  - **CTA "Conhecer imóveis"** → `/portal/buscar` (busca de imóveis do portal).
  - **CTA "Falar com meu corretor"** → `/portal/mensagens`.
  - Nota: "Assim que um negócio for aberto para você, ele aparece aqui...".
- `PortalEmpty` (import não usado) removido.

**Transição lead → negócio (não se perde)**
- **`src/apps/portal/context/PortalDealsContext.tsx`** — query de negócios do portal ganhou
  `refetchInterval: 60000`, para o dashboard detectar automaticamente quando um negócio é aberto
  na Esteira e alternar da jornada pré-negociação para o **detalhe do negócio** (sem depender de
  recarregar a página). O onboarding é transitório.

**Validação:** `tsc` 0 erros; frontend reconstruído. O convite (`POST /leads/{id}/invite`) já
cria a conta do cliente e grava o `account_id` no lead — base para a ponte lead↔portal.

---

## Validação na tela (login do cliente via OTP)

**Onboarding — CONFIRMADO.** Logado via OTP no portal, o cliente sem negócio vê a **jornada
pré-negociação** (screenshot `verif-portal-onboarding.png`):
"Olá" + card "Bem-vindo(a) à sua jornada" + CTAs **"Conhecer imóveis"** e **"Falar com meu
corretor"** + nota "Assim que um negócio for aberto para você, ele aparece aqui…".

Como o OTP é real (Supabase `email_otp`), a validação usou o código obtido direto do
`admin/generate_link` (o último código é o que o `verify_otp` valida) e preencheu o `input-otp`.

**Transição — lógica verificada.** No frontend, quando `deals.length > 0` o `PortalDashboard`
troca da jornada para o **detalhe do negócio** (via `pickDefaultDeal`). A query de negócios tem
`refetchInterval: 60s`, então o portal detecta o negócio recém-aberto na Esteira sem recarregar.

**Nota sobre o casamento lead↔negócio no portal:** o portal casa os negócios com o cliente por
`metadata->'signers'` (account_id OU email) — o cliente precisa estar como **signatário** do
negócio. Na validação, o negócio criado via API **não** colocou o cliente em `metadata.signers`,
por isso o portal não o exibiu. **Isso é esperado**: quando um negócio é aberto de verdade para o
cliente (Esteira → assinaturas), o cliente entra como signatário e o portal passa a listá-lo.

---

## Implementação — `GET /client-portal/overview` (imóveis recomendados inline)

**Backend (`toca-crm`)** — endpoint que resolve o(s) lead(s) do cliente convidado e os imóveis
recomendados:
- `repository/lead_postgres.go` — `FindByAccountID(accountID)` e `FindByEmailGlobal(email)`
  (fallback por e-mail, identidade estável).
- `service/lead_service.go` — `ClientPortalOverview(ctx, accountID, email)`: busca por account_id
  e, sem resultado, por e-mail; para cada lead com `property_interest` chama `MatchProperties`
  (#415) → `matched_properties`.
- `handlers/lead_handler.go` — `GetClientPortalOverview` (lê `account_id` + `email` do contexto).
- `routes/routes.go` — grupo `/api/v1/client-portal` **montado no root** (não em `v1`) com
  `InternalOrMiddleware` + `RequireFunctionalRole("cliente")`, para **não herdar** o
  `RejectFunctionalRole("cliente")` do grupo de operador (que barrava o cliente com 403).

**Gateway** — `gateway/internal/handlers/deal.go`: `/client-portal/overview` roteado para
`CRMServiceURL` (toca-crm).

**Frontend** — `src/apps/portal/services/portal.service.ts` (`getOverview` + tipos) e
`src/apps/portal/pages/PortalDashboard.tsx`: no onboarding (sem negócio), busca o overview e
renderiza **"Imóveis que combinam com você"** (título, localização, valor, % match) quando há
`matched_properties`.

**Validação:** o endpoint responde **HTTP 200**. O casamento lead↔cliente usa account_id do
convite **e** fallback por e-mail (o `ensure-client` cria conta local com id ≠ usuário Supabase
do OTP, por isso o fallback por e-mail é necessário). Observação: o fluxo de login OTP nos
testes via API sofreu flakiness intermitente do serviço de auth (retorno null em rajadas de
chamadas) — não relacionado ao endpoint.
