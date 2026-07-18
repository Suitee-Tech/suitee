# Esteira digital multi-partes — plano de reestruturação

## Status

Este documento é um plano de reestruturação. O projeto atualmente usa Postgres (frequentemente Supabase Postgres) como banco; referências históricas ao banco anterior (ou paths `*/mongodb/*`) devem ser adaptadas para o layer Postgres/JSONB.

## Contexto

Hoje um `Deal` tem apenas um `CustomerID` e um `OwnerID` (singletons). A esteira digital precisa comportar múltiplas partes por transação:

- **Locação**: múltiplos inquilinos + múltiplos proprietários + fiadores/avalistas
- **Venda**: múltiplos compradores (cônjuges), múltiplos vendedores

Cada parte precisa de: solicitação de documentos, análise de crédito ("inteligência"), acesso ao portal e participação na assinatura do contrato. O sistema já tem a base: `Property.Owners[]` com percentual, `Deal.Signers[]` com roles (inclui `fiador`/`avalista`), e `Lead.ClientRole` (owner/buyer/tenant/guarantor). Falta promover `Signer` a entidade de primeira classe e estender os fluxos da esteira para operar por parte.

## Decisões confirmadas

1. **Modelagem**: estender `Signer` → `Party` (campo unificado `Deal.Parties[]`). Preserva roles e helpers existentes.
2. **Faseamento**: 6 PRs sequenciais, cada uma deploy-safe e reversível.
3. **Aceite de proposta**: só parties `is_primary=true` por role (primary tenant/buyer + primary owner). Fiador não aceita proposta comercial.
4. **Templates DOCX**: expor loops (`{#tenants}{name}{/tenants}`), lista concatenada (`tenants_names_list`), e sufixos numéricos até 5 (`tenant_name`, `tenant_2_name`, ...) para compat com templates legados.
5. **Retrocompat**: manter `Deal.OwnerID`/`CustomerID` como ponteiros legacy (= primary de cada role) e agregado `Deal.DueDiligence` como read-only (= worst-status das parties). Remover em release breaking futuro (fora de escopo).

## Fase 1 — Modelo + dual-write backend (toca-deal)

**Objetivo**: `Deal.Parties[]` existe, é populado em todo Create/Update, migração idempotente roda, nenhuma UI mudou.

### Arquivos a modificar

- [internal/domain/deal/deal.go](../../../toca/toca-deal/internal/domain/deal/deal.go) — adicionar `PartyRole`, `PartyKind`, struct `Party`, campo `Deal.Parties []Party`, helpers `AddParty/RemoveParty/SetPrimaryParty/PartiesByRole/PrimaryByRole`. Refatorar `AddSigner` para delegar a `AddParty` com role traduzida. Preservar assinaturas públicas.
- [internal/domain/deal/repository.go](../../../toca/toca-deal/internal/domain/deal/repository.go) — novas assinaturas `FindByPartyAccountID`, `FindByPartyEmail`, `FindByPartyLeadID`.
- [deal_postgres.go](file:///Users/macbookair/toca/toca-deal/internal/repository/deal_postgres.go) — implementar as queries novas e manter compatibilidade com os endpoints existentes.
- [internal/services/deal_service.go](../../../toca/toca-deal/internal/services/deal_service.go) — `Create`/`Update` populam `Parties[]` **e** `OwnerID`/`CustomerID` (derivados do primary). Leitura prefere `Parties[]`, com fallback sintetizado a partir de `OwnerID`/`CustomerID`/`Signers[]` para deals antigos.
- **Novo**: `cmd/migrate/backfill_parties.go` — script idempotente que para cada deal sem `Parties[]`, sintetiza a partir de `OwnerID` + `CustomerID` + `Signers[]` + `Property.Owners[]`.

### Struct Party (proposta)

```go
type Party struct {
    ID           string       `bson:"_id"`
    LeadID       string       `bson:"lead_id,omitempty"`
    AccountID    string       `bson:"account_id,omitempty"`
    Name, Email  string
    Phone        string       `bson:"phone,omitempty"`
    Document     string       `bson:"document,omitempty"` // CPF/CNPJ
    Kind         PartyKind    // person | company
    Role         PartyRole    // tenant | buyer | owner | guarantor | witness
    SharePct     float64      `bson:"share_pct,omitempty"`
    IsPrimary    bool         `bson:"is_primary"`
    SignStatus   SignerStatus `bson:"sign_status,omitempty"`
    SignedAt     *time.Time
    SignatureURL string
    DueDiligence *DueDiligence `bson:"due_diligence,omitempty"`
    CreatedAt, UpdatedAt time.Time
}
```

### Testes
- `internal/domain/deal/deal_test.go`: validação de role por tipo (venda rejeita `tenant`), promover/demover primary, remover o único primary (falha), cobertura dos helpers.
- `internal/services/deal_service_test.go`: dual-write consistente; migração idempotente não duplica; reads preferem `Parties[]`.

## Fase 2 — Endpoints de Party + Checklist escopado

**Objetivo**: CRUD de parties navegável via API, checklist com escopo por party.

### Mudanças

- [internal/api/handlers/deal_handler.go](../../../toca/toca-deal/internal/api/handlers/deal_handler.go):
  - `CreateDealRequest` ganha campo opcional `Parties []CreatePartyRequest` (nome, email, phone, document, kind, role, share_pct, is_primary, lead_id/account_id).
  - Novos handlers: `AddParty`, `RemoveParty`, `UpdatePartyRole`, `SetPrimaryParty`, `ListDealParties`.
- [internal/api/router.go](../../../toca/toca-deal/internal/api/router.go):
  - `POST /deals/:id/parties`
  - `PATCH /deals/:id/parties/:partyId`
  - `DELETE /deals/:id/parties/:partyId`
  - `POST /deals/:id/parties/:partyId/set-primary`
- **Checklist escopado**: adicionar `PartyID string` (opcional) em `ChecklistItem` (em [deal.go](../../../toca/toca-deal/internal/domain/deal/deal.go) onde está definido). Extender endpoint `solicit` para aceitar `party_id` no body — quando vazio, item é "do deal como um todo".
- Event consumer do CRM (em toca-crm) que escuta `deal.contract.signed`: iterar `event.Parties[]` em vez de só `customer_id` para chamar `Lead.ConvertToClient`.

## Fase 3 — Due diligence por party

**Objetivo**: cada party tem sua própria análise de crédito; agregado do deal vira derivado.

### Mudanças

- [internal/domain/deal/deal.go](../../../toca/toca-deal/internal/domain/deal/deal.go) — método `(d *Deal) AggregatedDueDiligence()` retorna derivado (pior status entre parties: `APPROVED` só se todas aprovadas). `Deal.DueDiligence` fica preenchido pelo service no Save como snapshot somente-leitura.
- [internal/api/handlers/deal_handler.go](../../../toca/toca-deal/internal/api/handlers/deal_handler.go) — novo handler `UpdatePartyDueDiligence`, endpoint `PATCH /deals/:id/parties/:partyId/due-diligence`.
- [pkg/events/contracts/deal_events.go](../../../toca/pkg/events/contracts/deal_events.go) — novo evento `DealPartyDueDiligenceUpdatedEvent { DealID, PartyID, AccountID, OldStatus, NewStatus }`.
- Legacy `PATCH /deals/:id/due-diligence` continua funcionando: internamente aplica ao primary tenant/buyer (preserva UI antiga enquanto migramos).

## Fase 4 — Frontend da esteira digital (toka)

**Objetivo**: corretor opera múltiplas partes via UI, com padrão visual shadcn existente.

### Services

- [src/app/services/deal.service.ts](../../../toca/toka/src/app/services/deal.service.ts) — adicionar tipos `Party`, `PartyRole` e `DealDTO.parties?`. Novos métodos: `addParty`, `removeParty`, `setPartyPrimary`, `updatePartyRole`, `updatePartyDueDiligence`.

### Componentes novos (shadcn + padrões de [ClientContextDrawer.tsx](../../../toca/toka/src/app/components/ClientContextDrawer.tsx))

- `src/app/components/PartiesPanel.tsx` — lista agrupada por role com `Card` + `CardAction`, mostra status de assinatura/DD/checklist, botão "Convidar portal".
- `src/app/components/AddPartyDialog.tsx` — `Dialog` com `Command` de busca de lead existente ou cadastro inline; role dropdown filtrado pelo tipo do deal.
- `src/app/components/PartyDueDiligenceCard.tsx` — refatoração de `TabAnalise`: um card por party.
- `src/app/components/PartyChecklistSection.tsx` — dentro de `TabDocumentacao`, colapsável por party com filter `checklist.filter(i => i.party_id === party.id || !i.party_id)`.

### Arquivos existentes a modificar

- [src/app/components/EsteiraDealDetails.tsx](../../../toca/toka/src/app/components/EsteiraDealDetails.tsx) — adicionar aba "Partes" entre Proposta e Documentação; `TabProposta` mostra status de aceite das primary parties e bloqueia avanço sem unanimidade dos primários; `TabDocumentacao` ganha seletor "Solicitar para: [dropdown parties]"; `TabAnalise` renderiza `<PartyDueDiligenceCard />` em loop.
- [src/app/components/EsteiraDealModal.tsx](../../../toca/toka/src/app/components/EsteiraDealModal.tsx) — multi-select de leads, cada um com role + primary toggle; submete `parties[]` em `CreateDealDTO`.
- [src/app/context/CRMContext.tsx](../../../toca/toka/src/app/context/CRMContext.tsx) — hooks `addPartyToDeal`, `removePartyFromDeal`, `updatePartyDD`.

### Feature flag

`multi_party_ui` no toka para permitir rollback do front mantendo backend dual-write.

## Fase 5 — Portal multi-role

**Objetivo**: um mesmo account_id pode aparecer em vários deals com roles diferentes; portal mostra isso.

### Mudanças

- Portal já usa `FindBySignerAccountID` (funciona com `Parties[]` após fase 1). Renomear para `FindByPartyAccountID` em [deal_postgres.go](file:///Users/macbookair/toca/toca-deal/internal/repository/deal_postgres.go), mantendo wrapper por compatibilidade.
- Portal DTO de deal retorna `my_role: PartyRole` e `my_party_id: string` (computado por request).
- [src/app/pages/PortalDashboard.tsx](../../../toca/toka/src/app/pages/PortalDashboard.tsx) e `ClientPortalLegacy.tsx` — badge "Você é: Fiador/Comprador/Proprietário" por deal.
- Portal filtra `checklist` client-side: mostrar itens onde `party_id === my_party_id` ou `party_id == null`.
- Portal filtra `parties` exibidas: só mostra a si mesmo + a "contraparte" no resumo público (não expõe outros fiadores, por exemplo).

## Fase 6 — Templates multi-party

**Objetivo**: contratos DOCX renderizam N partes corretamente.

### Mudanças

- [src/app/data/contractVariables.ts](../../../toca/toka/src/app/data/contractVariables.ts) — nova categoria `Partes` com:
  - `tenants_count`, `tenants_names_list`, `tenants_documents_list`, `tenants_primary_name`
  - Sufixos `tenant_name`, `tenant_2_name`, ..., `tenant_5_name` (e análogos de `document`, `email`, `phone`)
  - Idem para `buyers`, `owners`, `guarantors`
  - Variáveis legacy `tenant_name`, `buyer_name`, `landlord_name` = primary (mantidas)
- `buildVariableData()` em `TabContrato` ([EsteiraDealDetails.tsx:1040](../../../toca/toka/src/app/components/EsteiraDealDetails.tsx)) — reescrita para emitir arrays + lista + sufixos a partir de `parties` (agrupadas por role).
- Verificar se `fillDocxTemplate` usa `docxtemplater` (suporta `{#loop}{/loop}`). Se não, trocar para docxtemplater.
- `PreviewVariableForm` — renderizar arrays como tabela editável e lista/sufixos como inputs simples.

## Arquivos críticos (priorizados)

1. [toca/toca-deal/internal/domain/deal/deal.go](../../../toca/toca-deal/internal/domain/deal/deal.go) — fundação da modelagem.
2. [toca/toca-deal/internal/services/deal_service.go](../../../toca/toca-deal/internal/services/deal_service.go) — dual-write + orquestração de eventos.
3. [toca/toca-deal/internal/api/handlers/deal_handler.go](../../../toca/toca-deal/internal/api/handlers/deal_handler.go) — superfície HTTP.
4. [toka/src/app/components/EsteiraDealDetails.tsx](../../../toca/toka/src/app/components/EsteiraDealDetails.tsx) — UI da esteira (abas + `buildVariableData`).
5. [toka/src/app/services/deal.service.ts](../../../toca/toka/src/app/services/deal.service.ts) — DTO e client API.
6. [toka/src/app/data/contractVariables.ts](../../../toca/toka/src/app/data/contractVariables.ts) — taxonomia de variáveis.
7. [toca/pkg/events/contracts/deal_events.go](../../../toca/pkg/events/contracts/deal_events.go) — payloads com `Parties[]` agregadas.

## Padrões a reusar (não reinventar)

- `Card`, `CardAction`, `Dialog`, `Tabs`, `Command`, `Form` — shadcn já em uso.
- Padrão de drawer com abas: [ClientContextDrawer.tsx](../../../toca/toka/src/app/components/ClientContextDrawer.tsx) (usar como referência para `PartiesPanel`).
- Validação de roles por tipo de deal: `Deal.AddSigner` atual ([deal.go](../../../toca/toca-deal/internal/domain/deal/deal.go)) — mover a lógica para `AddParty`.
- Multi-owner em Property: [property.go](../../../toca/toca-core/internal/domain/core/property/property.go) — espelhar padrão `OwnerRef{ID, Percentage}` no `Party`.

## Verificação end-to-end

### Automatizada (por fase)
- **F1**: testes de domínio do Deal (add/remove/primary, validação por tipo); service test de dual-write; repo test de migração idempotente.
- **F2**: smoke test curl: `POST /deals` com `parties[]` + criar fiador via `POST /deals/:id/parties` + solicitar checklist escopado.
- **F3**: test cobertura `AggregatedDueDiligence()` — APPROVED só quando todos aprovados.
- **F4**: snapshot do `PartiesPanel`, teste de `buildVariableData` com 0/1/2/5 inquilinos.
- **F5**: e2e Playwright — user com role de fiador em deal A e comprador em deal B, confirma isolamento de checklists.
- **F6**: smoke manual — gerar DOCX com template loops + 2 inquilinos + 1 fiador; abrir no Word.

### Smoke manual (pós fase 4)
1. Criar deal de locação com 2 inquilinos + 1 fiador via UI da esteira.
2. Conferir no Mongo: `parties[]` com 4+ entradas (inquilinos + owners do property + fiador).
3. Solicitar documento específico do fiador — fiador recebe notificação, inquilinos não.
4. Rodar DD em cada party — agregado vira `APPROVED` apenas quando todos aprovados.
5. Aceitar proposta como primary tenant → deal avança. Como secondary → não avança.
6. Gerar contrato — DOCX tem ambos inquilinos + fiador nos campos corretos.

### Rollout
- Deploy de cada fase em silêncio; feature flag `multi_party_ui` só liga UI depois do backend estar estável em produção por 48h.
- Migração `backfill_parties` roda como Job separado, idempotente, com dry-run primeiro.
- Deprecação de `OwnerID`/`CustomerID` fica fora de escopo (release breaking futuro).
