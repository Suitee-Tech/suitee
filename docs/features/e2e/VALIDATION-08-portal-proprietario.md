# Validação — Jornada 08 (Portal Proprietário)

Data: 2026-05-18
Versão: 1.0 (auditoria inicial)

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
| **PortalFinance (acompanhar pagtos)** | ✅ ~80% | Funciona; sem query param `rental_id` |
| **Meus Repasses (UI)** | ❌ 0% | **Sem seção/lista** para owner ver repasses recebidos |
| **Endpoint `/client-portal/transfers`** | ❌ 0% | **Não existe** — sem filtragem por account_id |
| **Isolamento de transfers por account_id** | 🔴 0% | **Vazamento entre owners do mesmo tenant** — handler não valida |
| **Informe de Rendimentos** | ❌ 0% | Menu desabilitado + backend placeholder (gap J02) |
| **Dados bancários no perfil** | ❌ 0% | PortalProfile sem campos banking + auth schema não suporta |
| **Variação A (parceiro investidor)** | ❌ 0% | Sem dashboard de KPIs portfolio |

**Veredito**: J08 tem **base sólida** (`my_role` filtering, listagens) **mas a experiência financeira do owner está ausente**. Owner consegue ver imóveis e acompanhar pagamentos do inquilino, mas **não consegue ver os repasses que recebeu, nem o informe anual, nem atualizar dados bancários**. Risco de segurança: transfers não isolados por account_id (vazamento).

---

## Gaps por severidade

### 🔴 ALTA — Bloqueia experiência financeira do owner ou tem risco

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| A1 | **Isolamento de transfers por `account_id` ausente** — vazamento entre owners do mesmo tenant | Backend (toca-financial) | 6 transversal | `GET /transfers/:id/receipt` filtra apenas por `tenantID`, não por `owner_lead.account_id`. Owner A pode baixar receipt de owner B (mesmo tenant). **RISCO LGPD/PRIVACY** |
| A2 | **Endpoint `GET /client-portal/transfers`** ausente | Backend (toca-financial) | 6 | Hoje só existe `GET /transfers` admin gated por `finance:read`. Criar endpoint portal filtrando por `owner_lead.account_id` da JWT |
| A3 | **"Meus Repasses" sem UI** no PortalFinance | Frontend | 6 | Adicionar seção/aba "Repasses Recebidos" com listagem cronológica (mês, valor bruto, taxa admin, IRRF, líquido, status, comprovante PDF) |
| A4 | **"Declaração para IR" desabilitada** em PortalMenu | Frontend ([PortalMenu.tsx:133](toka/src/app/pages/PortalMenu.tsx)) | 10-11 | Habilitar item + criar rota `/portal/informe-rendimentos` com 4 blocos do BDD |
| A5 | **Informe de Rendimentos placeholder** no backend | Backend (toca-financial) | 10-11 | Gap herdado J02 A8/A9. Hoje cria entry genérica `"Todos os proprietários"`. Implementar agregação por owner + cálculo IRRF + PDF + endpoint `GET /client-portal/income-report?year=X` |
| A6 | **Endpoint `GET /client-portal/charges`** com filtragem por owner ausente | Backend (toca-financial) | 5 | Hoje usa `GET /charges` admin. Criar endpoint portal filtrando por owner_lead ou tenant_lead (rentals do owner) |
| A7 | **`transfer.processed` event não publicado** | Backend (toca-financial) | 7 | `transferService.Process()` não dispara evento de domain. Sem notificação in-app/email ao owner |
| A8 | **PortalProfile sem campos bancários** | Frontend ([PortalProfile.tsx](toka/src/app/pages/PortalProfile.tsx)) | 13 | Adicionar seção "Dados Bancários" com banco_code, agência, conta, tipo, PIX |
| A9 | **Backend `PATCH /auth/me` não aceita campo `banking`** | Backend (toca-auth) | 13 | Estender schema `accounts.metadata.individual.banking` + handler `UpdateProfile` |
| A10 | **Variação A — parceiro investidor sem dashboard KPIs** | Frontend + Backend | Var. A | Sem endpoint `GET /client-portal/portfolio/kpis` (receita total, inadimplência, vacância) nem UI agregada |
| A11 | **Download receipt sem validação cross-account** | Backend ([transfer_handler.Receipt()](toca-financial/internal/api/v1/handlers/transfer_handler.go)) | 6 | Validar explicitamente que `transfer.owner_lead.account_id == JWT.account_id` antes de retornar |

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

- **Frontend**: [PortalFinance.tsx](toka/src/app/pages/PortalFinance.tsx) — filtros "Em aberto/Pagos/Todos" funcionam.
- **Gap (M2)**: Não lê query param `rental_id` (URL `/portal/finance?rental_id=...`).
- **Gap (A6)**: Backend não tem endpoint específico para portal owner (admin endpoint reutilizado).

### Etapa 6 — Receber repasse mensal 🔴

- **Frontend**:
  - ✅ `transferService.downloadReceipt(id)` existe ([transfer.service.ts](toka/src/app/services/transfer.service.ts))
  - ✅ Interface `OwnerTransfer` com campos `net_amount`, `processed_at`, etc.
  - ❌ **Gap (A3) CRÍTICO**: Sem seção/lista para owner ver repasses recebidos no PortalFinance.
- **Backend**:
  - ❌ **Gap (A2) CRÍTICO**: Endpoint `GET /client-portal/transfers` ausente.
  - 🔴 **Gap (A1) CRÍTICO PRIVACY**: Transfers não isolados por `account_id` — owner A pode baixar receipt de B no mesmo tenant.
  - **Gap (A11)**: Download receipt sem validação cross-account.

### Etapa 7 — Notificação push de repasse ❌

- **Frontend**: [PortalNotifications.tsx](toka/src/app/pages/PortalNotifications.tsx) renderiza notificações genéricas.
- **Backend**:
  - **Gap (A7) CRÍTICO**: `transferService.Process()` **não publica evento `transfer.processed`**. Sem trigger para notificação in-app/email.
- **Gap (M3)**: Frontend sem badge "Financeiro" hardcoded.

### Etapa 8 — Abrir chamado para imóvel vago ✅ (Gap herdado J06/J07)

### Etapa 9 — Mensagens ✅ (Gap herdado J06/J07)

### Etapas 10-11 — Informe de Rendimentos anual ❌

- **Frontend**: [PortalMenu.tsx:133](toka/src/app/pages/PortalMenu.tsx) item **desabilitado** (`disabled: true`).
- **Backend**: [fiscal_service.go `GenerateInformes()`](toca-financial/internal/service/fiscal_service.go) gera entry genérica `"Todos os proprietários"` sem agregação por owner. Gap herdado J02 A8/A9.
- **Gap (A4 + A5) CRÍTICO**: End-to-end ausente. Owner não consegue baixar informe anual.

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

1. **Sprint 0 imediato** — corrigir vazamento de transfers (LGPD risk).
2. **Continuar auditoria** das 2 jornadas restantes:
   - Jornada 09 (Multi-tenant workspaces) — isolamento por `tenant_id`
   - Jornada 10 (Auditoria + LGPD) — cobertura audit trail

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
