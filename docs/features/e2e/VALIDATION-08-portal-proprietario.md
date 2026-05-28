# Validação — Jornada 08 (Portal Proprietário)

Data: 2026-05-28
Versão: 1.1 (atualizado com o estado atual)

Documento de auditoria comparando o BDD esperado em
[08-portal-proprietario.feature](./08-portal-proprietario.feature) com a implementação
real do **frontend** (`PortalMenu`, `PortalProfile`, `PortalFinance`, `PortalImoveis`,
`PortalRentalDetails`) e **backend Go** (`toca-financial portal endpoints`, `toca-auth banking`).

> **Nota**: gaps já cobertos em auditorias anteriores não são repetidos.

## Resumo executivo

| Camada | Status | Notas |
|---|---|---|
| **`my_role` filtering** | ✅ ~95% | `owner/tenant/both` funciona via lead lookup |
| **PortalImoveis (owner view)** | ✅ ~100% | Filtra corretamente, badge status, dados completos |
| **PortalRentalDetails (owner view)** | ✅ ~95% | Subtítulo adapta, 3 cartões navegação OK |
| **PortalRentals dual-role** | ✅ ~100% | 2 seções separadas (inquilino/proprietário) |
| **PortalFinance (cobranças/recibos)** | ✅ ~90% | Cobranças do inquilino + recibo PDF por charge |
| **Meus Repasses (UI)** | ✅ ~90% | Tela dedicada “Repasses Recebidos” para owner (PortalFinance → PortalRepassesView) |
| **Endpoint `/client-portal/transfers`** | ✅ ~100% | Listagem portal por `account_id` (LGPD guard) + recibo PDF |
| **Isolamento de transfers por `account_id`** | ✅ ~100% | Portal valida `account_id → lead_ids` antes de devolver dados/PDF |
| **Informe de Rendimentos** | ✅ ~85% | Menu habilitado + tela + endpoints `/client-portal/informes` e PDF |
| **Dados bancários no perfil** | ❌ 0% | PortalProfile ainda não permite editar `banking` |
| **Variação A (parceiro investidor)** | ❌ 0% | Sem dashboard de KPIs portfolio |

**Veredito**: J08 tem **base sólida e agora cobre o ciclo financeiro do proprietário** (repasses, demonstrativo mensal e informe anual), com **guard por `account_id`** no backend. O principal gap restante é **dados bancários no perfil** (PIX/conta) e a **variação A (investidor)**.

---

## Gaps por severidade

### 🔴 ALTA — Bloqueia experiência financeira do owner ou tem risco

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| A1 | **PortalProfile sem campos bancários** | Frontend | 13 | Adicionar seção "Dados Bancários" (PIX/conta) e UX de validação/pendência |
| A2 | **Backend do portal não expõe update de `banking`** | Backend (toca-auth) | 13 | Estender schema + handler para persistir `banking` no perfil do usuário |
| A3 | **Variação A — parceiro investidor sem dashboard KPIs** | Frontend + Backend | Var. A | Endpoint + UI de KPIs de portfólio (receita, inadimplência, vacância) |
| A4 | **Extrato de pagamentos** indisponível | Frontend | Financeiro | Item existe no menu mas está desabilitado; definir escopo e implementar |

### 🟡 MÉDIA

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| M1 | Dashboard owner sem widgets específicos (lista de imóveis, último repasse) | Frontend | 2 | Adicionar widgets para perfil owner: "Próximo repasse", "Inadimplência da carteira" |
| M2 | PortalFinance **não lê query param `rental_id`** | Frontend ([PortalFinance.tsx](toka/src/app/pages/PortalFinance.tsx)) | 5 | Usar `useSearchParams` para filtrar por `rental_id` quando vier do PortalRentalDetails |
| M3 | Notificação de repasse não validada na lista | Frontend ([PortalNotifications.tsx](toka/src/app/pages/PortalNotifications.tsx)) | 7 | Adicionar badge "Financeiro" para `type="transfer_processed"`. Hoje depende do backend enviar `type` correto (gap A7) |
| M4 | Evento `rental.termination_requested` ausente | Backend | 12 | Gap herdado J04 A5 (endpoint não existe). Quando criar, publicar evento + notificar owner |
| M5 | Endpoint de KPIs portfolio ausente | Backend | Var. A | `GET /client-portal/portfolio/kpis` retornando receita total, inadimplência, vacância |

### 🟢 BAIXA

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| B1 | Dual role sem middleware para separar fluxos | Backend | Var. B | Frontend já separa visualmente; backend não precisa middleware específico |
| B2 | Sem confirmação visual após atualizar dados bancários | Frontend | 13 | Toast e badge "Pendente validação" enquanto admin não confirma |

---

## Auditoria detalhada por etapa

### Etapa 1 — Login OTP ✅ (Gap herdado J07)

### Etapa 2 — Dashboard do proprietário ⚠️

- **Frontend**: [PortalDashboard.tsx:50](toka/src/app/pages/PortalDashboard.tsx) — `ROLE_LABELS` mostra "Proprietário".
- **Gap (M1)**: Sem widgets específicos para owner (receita mensal, repasse próximo, inadimplência da carteira).

### Etapa 3 — Meus Imóveis ✅

- **Frontend**: [PortalImoveis.tsx](toka/src/app/pages/PortalImoveis.tsx):
  - ✅ Filtro `my_role === "owner" || my_role === "both"` (linha 34)
  - ✅ Título "Meus Imóveis"
  - ✅ Card com ícone Building2, ID curto, "Locação ativa desde {data}", status badge
  - ✅ Status labels: ACTIVE→"Locado", ENDED→"Encerrado", RESCINDED→"Rescindido"
  - ✅ Aluguel mensal exibido

### Etapa 4 — Detalhe da locação como proprietário ✅

- **Frontend**: [PortalRentalDetails.tsx](toka/src/app/pages/PortalRentalDetails.tsx):
  - ✅ Subtítulo adapta (linha 97): "Inquilino e proprietário" / "Você é o inquilino" / "Você é o proprietário"
  - ✅ `RentalSummaryCard` com 4 campos (Aluguel, Início, Fim previsto, Imóvel)
  - ✅ 3 cartões de navegação: Cobranças (Wallet), Manutenção (Wrench), Negócio (Building2)
- **Backend**: `getMyRentals()` em [portal_rental_handler.go](toca-financial/internal/api/v1/handlers/portal_rental_handler.go) com filtragem cross-account via lead lookup ✅.

### Etapa 5 — Acompanhar pagamentos ✅⚠️

- **Frontend**: [PortalFinance.tsx](toka/src/app/pages/PortalFinance.tsx) — filtros "Em aberto/Pagos/Todos" funcionam e recibo PDF fica disponível quando `status=PAID`.
- **Backend**: endpoints do portal para cobranças/recibos existem em `toca-financial`:
  - `GET /api/v1/client-portal/charges` (listagem por `account_id`)
  - `GET /api/v1/client-portal/charges/:id/receipt` (PDF com guard LGPD)
- **Gap (M2)**: Não lê query param `rental_id` (URL `/portal/finance?rental_id=...`).

### Etapa 6 — Receber repasse mensal 🔴

### Etapa 6 — Receber repasse mensal ✅

- **Frontend**:
  - ✅ Tela dedicada: `PortalRepassesView` (renderizada quando `my_role === "owner"` via `PortalFinance`)
  - ✅ Download do comprovante: `GET /api/v1/client-portal/transfers/:id/receipt`
  - ✅ Demonstrativo mensal consolidado: `GET /api/v1/client-portal/owner-statements?year=YYYY&month=M&format=pdf`
- **Backend**:
  - ✅ Endpoints portal: `GET /api/v1/client-portal/transfers`, `/:id`, `/:id/receipt`
  - ✅ Guard LGPD: resolução `account_id → lead_ids` antes de listar/devolver PDF

### Etapa 7 — Notificação push de repasse ✅⚠️

- **Frontend**: [PortalNotifications.tsx](toka/src/app/pages/PortalNotifications.tsx) renderiza notificações genéricas.
- **Backend**:
  - ✅ `transfer.processed` é publicado no `Process()` do serviço de transfers (best-effort) e registra audit do before/after de status.
- **Gap (M3)**: Frontend ainda pode precisar de padronização/UX de badge/tipo de notificação.

### Etapa 8 — Abrir chamado para imóvel vago ✅ (Gap herdado J06/J07)

### Etapa 9 — Mensagens ✅ (Gap herdado J06/J07)

### Etapas 10-11 — Informe de Rendimentos anual ❌

### Etapas 10-11 — Informe de Rendimentos anual ✅⚠️

- **Frontend**: item habilitado no menu e tela dedicada em [PortalInformeRendimentos.tsx](toka/src/app/pages/PortalInformeRendimentos.tsx).
- **Backend**: `GET /api/v1/client-portal/informes` + `GET /api/v1/client-portal/informes/:id/pdf` com guard por `account_id`.
- **Gap**: validar em produção/staging o conteúdo do PDF (layout fiscal + campos esperados) e se a geração anual está operacionalizada.

### Etapa 12 — Notificação aviso de saída ⚠️

- **Gap (M4)**: Evento `rental.termination_requested` não publicado (gap herdado J04 A5 — endpoint terminate-request não existe).

### Etapa 13 — Atualizar dados bancários ❌

- **Frontend**: [PortalProfile.tsx](toka/src/app/pages/PortalProfile.tsx) edita nome, telefone, endereço, notificações. **Sem campos bancários**.
- **Backend**: [toca-auth UpdateProfile](toca-auth/internal/api/v1/handlers/settings_handler.go) aceita schema `User` mas sem campo `banking`.
- **Gap (A8 + A9) CRÍTICO**: End-to-end ausente.
- **Gap (B2)**: Sem flag de "Pendente validação" após mudança (recomendação BDD).

### Variação A — Parceiro investidor com 5+ imóveis ❌

- **Gap (A10 + M5)**: Sem dashboard agregado de KPIs (receita total, inadimplência, vacância).

### Variação B — Dual role ✅

- **Frontend**: [PortalRentals.tsx:50-100](toka/src/app/pages/PortalRentals.tsx) renderiza 2 seções separadas.
- **Backend**: `my_role` correto via lead lookup.

---

## Pontos positivos

### Frontend
- ✅ `PortalImoveis` filtra `my_role` corretamente
- ✅ `PortalRentalDetails` subtítulo adaptativo (3 variações)
- ✅ `PortalRentals` mostra 2 seções para dual role
- ✅ `transferService.downloadReceipt` existe
- ✅ Interface `OwnerTransfer` bem definida

### Backend
- ✅ `getMyRentals()` filtra cross-account via lead lookup
- ✅ Lead → account_id matching funciona
- ✅ JWT contém `functional_role=cliente` e `account_id` para isolamento

---

## Comparação cross-jornada

| Aspecto | J01 | J02 | J03 | J04 | J05 | J06 | J07 | **J08** |
|---|---|---|---|---|---|---|---|---|
| Frontend ~ % | 70% | 70% | 75% | 40% | 80% | 75% | 96% | **60%** |
| Backend ~ % | 67% | 60% | 80% | 75% | 60% | 80% | 80% | **50%** |
| Bugs/Risk de segurança | (audit) | — | — | — | (2 bugs) | (CORS) | (PII risk) | **🔴 isolamento transfers** |
| Maturidade | médio | médio | back > front | back > front | médio | bom | excelente | **frontend ok, backend incompleto** |

A J08 é a **menos madura no backend** entre as auditadas. Frontend tem boa cobertura de visualização, mas o backend dos endpoints específicos do owner (transfers, income report, banking) está faltando ou tem risco de privacy.

---

## Plano de correção sugerido

### Sprint 0 — Segurança (1 dia)

1. **A1 + A11** 🔴: Adicionar validação `owner_lead.account_id == JWT.account_id` em `GetByID` e `Receipt` de transfers. **Risco LGPD imediato.**

### Sprint 1 — Endpoints portal owner (1-2 semanas)

2. **A2**: Criar `GET /client-portal/transfers` filtrando por `owner_lead.account_id`.
3. **A6**: Criar `GET /client-portal/charges` específico para portal.
4. **A7**: Publicar evento `transfer.processed` em `transferService.Process()` + handler que notifica owner.
5. **A3**: Adicionar seção "Meus Repasses" em PortalFinance.

### Sprint 2 — Dados bancários (1 semana)

6. **A9**: Estender schema `accounts.metadata.individual.banking` + handler `UpdateProfile`.
7. **A8**: Adicionar seção "Dados Bancários" em PortalProfile.
8. **B2**: Toast + badge "Pendente validação".

### Sprint 3 — Informe de Rendimentos (2-3 semanas)

9. **A4**: Habilitar item "Declaração para IR" em PortalMenu + rota `/portal/informe`.
10. **A5**: Implementar `GenerateInformes` real (agregação por owner + IRRF + PDF) + endpoint `GET /client-portal/income-report?year=X`.

### Sprint 4 — Refinamentos e dashboard portfolio (1-2 semanas)

11. **M1**: Widgets owner-specific no dashboard.
12. **M2**: PortalFinance lê `rental_id` via query param.
13. **M3**: Badge "Financeiro" para notificações de repasse.
14. **A10 + M5**: Endpoint KPIs + dashboard parceiro investidor.

---

## Próximos passos sugeridos

1. Priorizar **dados bancários no perfil** (owner precisa manter PIX/conta atualizados).
2. Completar o “Extrato de pagamentos” (definir escopo e implementar).
3. Validar e2e em staging/prod: recibos (charges/transfers), demonstrativo mensal e informe anual.

---

## Anexos

- BDD: [08-portal-proprietario.feature](./08-portal-proprietario.feature)
- Auditorias anteriores: [VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md) a [VALIDATION-07](./VALIDATION-07-portal-cliente.md)
- Frontend PortalMenu: [toka/src/app/pages/PortalMenu.tsx](../../toka/src/app/pages/PortalMenu.tsx)
- Frontend PortalProfile: [toka/src/app/pages/PortalProfile.tsx](../../toka/src/app/pages/PortalProfile.tsx)
- Frontend PortalFinance: [toka/src/app/pages/PortalFinance.tsx](../../toka/src/app/pages/PortalFinance.tsx)
- Frontend PortalImoveis: [toka/src/app/pages/PortalImoveis.tsx](../../toka/src/app/pages/PortalImoveis.tsx)
- Frontend PortalRentalDetails: [toka/src/app/pages/PortalRentalDetails.tsx](../../toka/src/app/pages/PortalRentalDetails.tsx)
- Backend portal_rental_handler: [toca-financial/internal/api/v1/handlers/portal_rental_handler.go](../../toca-financial/internal/api/v1/handlers/portal_rental_handler.go)
- Backend transfer_handler: [toca-financial/internal/api/v1/handlers/transfer_handler.go](../../toca-financial/internal/api/v1/handlers/transfer_handler.go)
- Backend fiscal_service (informe placeholder): [toca-financial/internal/service/fiscal_service.go](../../toca-financial/internal/service/fiscal_service.go)
- Backend toca-auth settings: [toca-auth/internal/api/v1/handlers/settings_handler.go](../../toca-auth/internal/api/v1/handlers/settings_handler.go)
