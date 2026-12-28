# Validação — Jornada 02 (Compra e Venda Completa)

Data da revalidação: 2026-07-17
Versão: 2.0 (revalidação por grafo, código e testes)

Documento de auditoria comparando o BDD esperado em
[02-compra-venda-completa.feature](./02-compra-venda-completa.feature) com a implementação
real do **frontend** (`toka/`), **backend Go** (`toca-*`) e **integrações fiscais**
(NFS-e, DIMOB, Informe de Rendimentos).

> **Nota**: aspectos já cobertos em [VALIDATION-01-captacao-a-locacao.md](./VALIDATION-01-captacao-a-locacao.md)
> (captação, esteira, contratos, Clicksign, audit) não são repetidos aqui.
> Esta auditoria foca nos **pontos novos da Jornada 02**.

## Revalidação de 17/07/2026 — estado autoritativo

**Status atual: ⚠️ parcialmente executável.** O núcleo comercial evoluiu: matching,
contraproposta, gate de aprovação e distribuição de comissão de venda têm implementação
e testes. A jornada ainda não fecha o caminho feliz do BDD sem operação manual porque a
emissão fiscal municipal, o repasse líquido da venda e a declaração da venda na DIMOB não
estão completos.

**Contagem residual do inventário abaixo:** **6 🔴** (4 abertas + 2 parciais),
**7 🟡** e **0 🟢**. Foram encerradas 5 lacunas altas (A1, A2, A3, A8,
A10), 3 médias (M1, M2, M3) e a baixa B1. Lacunas parciais continuam contadas
na severidade original.

**IDs residuais:** A4, A5, A6, A7 (parcial), A9, A11 (parcial);
M4, M5, M6, M7, M8, M9 e M10. Não há gap baixo residual.

| Capacidade revalidada | Estado em 17/07/2026 | Evidência atual |
|---|---|---|
| Cruzamento inteligente | ✅ | `LeadService.MatchProperties`, `GET /leads/:id/matched-properties`, `MatchedPropertiesCard` e testes de ranking/corte/tenant |
| Contraproposta | ✅ | `POST /deals/:id/accept-counter-offer`, permissão `deals:approve`, atualização do valor e audit; Kanban e `ProposalTab` exibem/aceitam `COUNTER_OFFER` |
| Aprovação de venda alta | ✅ | `UpdateStatusAuthorized` resolve policy v1/revisionada em `toca_auth.tenant_settings` por tenant, exige `deals:approve`, mantém cache fresh/stale com fallback explícito e audita atualização da policy e override do deal |
| Comissão SALE | ✅ | `broker_participations` soma 100%, UI `CommissionSplitCard`, ledger por corretor e entidades `Commission` criadas no pipeline `contract.signed` |
| Liquidação/repasse da venda | ⚠️ | Comissão pode ser baixada no domínio de commissions, mas `OwnerTransfer` continua modelado para aluguel e não há orquestração automática do repasse líquido de venda ao proprietário |
| NFS-e | ❌ | `IssueNfse` ainda cria registro local como `ISSUED`; não há adapter municipal, assinatura XML/certificado nem cancelamento junto à prefeitura; a UI ainda mostra apenas o toast de redirecionamento |
| DIMOB da venda | ⚠️ | Existe gerador TXT R01/R02/T9 e testes, porém `BuildDimobFile` documenta e implementa somente operações de locação; vendas entram nos totais, não nos registros R02 do arquivo |
| Informe anual | ✅⚠️ | Agora agrega repasses por proprietário, resolve nome, gera PDF e expõe endpoint portal; cálculo de IRRF permanece ausente |
| Imóvel vendido | ✅⚠️ | Evento de deal convertido atualiza o imóvel para `sold`; não foi encontrado adapter/listener que despublique o anúncio em portais externos |

### Evidência executável

- `GOWORK=off go test ./internal/services ./internal/handlers` em `toca-deal`: passou.
- `GOWORK=off go test ./...` em `pkg`, `toca-auth` e `toca-deal`, incluindo policy por tenant/cache/fallback/audit: passou.
- `GOWORK=off go test ./internal/services ./internal/handlers ./internal/dimob ./internal/domain/commission ./internal/domain/transfer` em `toca-financial`: passou.
- `GOWORK=off go test ./internal/service` em `toca-crm`: passou.
- Testes frontend focados em portal/PII/repasse: **38 testes passaram**.

> As seções seguintes preservam o inventário da auditoria inicial para rastreabilidade.
> Os estados e contagens de maio de 2026 nelas são históricos; em caso de divergência,
> prevalece esta revalidação.

## Resumo executivo histórico (18/05/2026)

| Camada | Status | Notas |
|---|---|---|
| **Lead buyer + match** | ⚠️ ~60% | Lead persiste, mas matching cross-property **não existe** |
| **Counter-offer flow** | ⚠️ ~70% | Persistência OK; falta endpoint "broker aceita contraproposta" + alerta visual |
| **Approval gate (> R$ 500k)** | ❌ 0% | Sem implementação backend nem alerta frontend |
| **Comissão SALE** | ❌ ~30% | Cálculo automático **só para rental**; sale exige fluxo manual |
| **NFS-e** | 🚧 Stub | Endpoint existe, mas **sem integração municipal real**, sem certificado digital, sem assinatura XML |
| **DIMOB** | 🚧 Mock | Agregação funciona, mas **sem geração de TXT no layout RFB** |
| **Informe de Rendimentos** | 🚧 Placeholder | Gera **um único informe genérico** para todos, sem IRRF, sem PDF |
| **Status "Vendido"** | ⚠️ Manual | Estado existe; sem listener para despublicar de portais externos |

**Veredito**: a Jornada 02 **NÃO é executável de ponta a ponta** sem intervenção em compliance fiscal e múltiplos fluxos manuais. A diferença para a Jornada 01 é grande — locação tem fluxo financeiro mais robusto que venda.

---

## Gaps por severidade

### 🔴 ALTA — Bloqueia ou compromete a jornada

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| A1 | **Match Properties / Cruzamento Inteligente** sem endpoint | toca-crm | 4 | Implementar `LeadService.MatchProperties(leadID)` cruzando price_range, type e features. Expor via `GET /leads/:id/matches` e `GET /properties/:id/interested-leads` |
| A2 | **Comissão automática para SALE** não existe (só rental) | toca-financial | 10 | `ContractSignedEventHandler` em [event_handler.go:149](toca-financial/internal/service/event_handler.go) só processa rental. Adicionar branch SALE que cria commission record direto |
| A3 | **Approval gate** para venda > R$ 500k | toca-deal | 8 | Implementar `dealService.UpdateStatus` para checar threshold configurável por tenant e exigir `deals:approve` + segunda assinatura |
| A4 | **NFS-e sem integração municipal real** | toca-financial | 12 | Implementar adapter ABRASF + clientes municipais (SP, RJ, BH como mínimo). Sem isso, NFS-e é stub local |
| A5 | **NFS-e sem certificado digital / assinatura XML** | toca-financial / pkg/nfse | 12 | Adicionar suporte a certificado A1/A3 + assinatura XML conforme padrão ABRASF (legal obrigatório) |
| A6 | **NFS-e sem suporte multi-municípios** | toca-financial | 12 | Cada município tem API + layout próprio. Implementar registry de adapters |
| A7 | **DIMOB sem geração de TXT no layout RFB** | toca-financial | 14 | Implementar gerador conforme PGD DIMOB (Manual Receita). FileURL atualmente vazio |
| A8 | **Informe de Rendimentos genérico** (1 para todos) | toca-financial | (extra) | Agregar transfers por owner_id → gerar 1 informe por proprietário |
| A9 | **Informe sem cálculo IRRF** | toca-financial | (extra) | Aplicar tabela progressiva mensal de retenção IRRF |
| A10 | **Distribuição automática 40/60 comissão** | Frontend (Finance.tsx) + Backend | 10 | Pós-venda fechada: split automático conforme `tenant_commission_rules` |
| A11 | **Repasse de comissão automático** após venda | toca-financial | 10 | Disparar `transferService.Create(type="commission")` quando deal=CONVERTED tipo SALE |

### 🟡 MÉDIA — UX prejudicada ou divergência funcional

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| M1 | **Alerta COUNTER_OFFER no Kanban** | Frontend (Esteira) | 6 | Adicionar badge "⚠ Contraproposta" no card quando proposal.status="COUNTER_OFFER" |
| M2 | **Botão "Aceitar Contraproposta" diferenciado** | Frontend (ProposalTab/PortalDealDetail) | 6 | Condicionar texto/cor do botão quando status=COUNTER_OFFER (vs SENT) |
| M3 | **Endpoint "broker aceita contraproposta"** | toca-deal | 6 | Hoje só existe `RejectMyDealProposal` (que pode setar counter). Adicionar `AcceptCounterOffer(dealId, proposalId)` explícito |
| M4 | **NFS-e form completo na UI** | Frontend (FiscalReports) | 12 | Hoje botão "Ir para Emissão" só mostra toast. Implementar form (serviço, valor, tomador, prestador, ISS) |
| M5 | **Transfer type explícito** (commission vs rental) | toca-financial | 11 | Adicionar coluna `type` em transfers para diferenciar fluxos |
| M6 | **Cancelamento NFS-e funcional** | toca-financial | 12 | Status CANCELLED existe; falta lógica de chamada à prefeitura para cancelar |
| M7 | **Status "Vendido" sem listener para portais** | toca-core | 13 | Subscriber em `property.status.changed (sold)` que dispara unpublish em adapters externos |
| M8 | **Lead buyer fields nested** vs top-level | toca-crm | (estrutura) | `budget_min/max` estão em `PropertyInterest.PriceRange`. Avaliar se promove a top-level ou ajusta BDD |
| M9 | **Integração real Serasa** | toca-deal | 7 | Campo `score_serasa` existe mas sem chamada automática à API Serasa. Hoje preenchido manualmente |
| M10 | **DIMOB sem job assíncrono** | toca-financial | 14 | Processamento síncrono. Para DIMOB de tenant grande, mover para fila/worker |

### 🟢 BAIXA — Cosmético

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| B1 | Match score visual na sidebar | Frontend (PropertyDetails) | 4 | Exibir % de match em cada lead na sidebar "Leads Ativos" |

---

## Auditoria detalhada por etapa nova

### Etapa 3 — Lead "buyer" (role=buyer) ✅⚠️

- **Frontend**: `CRMContext.tsx:1512` mapeia role=buyer; `DocumentsTab.tsx:299` traduz "Comprador"; `PartiesPanel.tsx:276,356,365` suporta role buyer em deals SALE.
- **Backend**: [toca-crm/.../lead_handler.go:81](toca-crm/internal/api/v1/handlers/lead_handler.go) aceita `role="buyer"` (oneof=owner,buyer,tenant,guarantor). Modelo persiste `PropertyInterest.PriceRange (min/max)` e `PropertyInterest.Features`.
- **Gap (M8)**: BDD espera `budget_min/max` top-level. Implementação tem nesting via `PropertyInterest.price_range`. Funciona, apenas com nomenclatura diferente.

### Etapa 4 — Match no CRM Leads sidebar ⚠️

- **Frontend**: [PropertyDetails.tsx:810-865](toka/src/app/pages/PropertyDetails.tsx) — sidebar "CRM: Leads Ativos" com 6 leads/página, badge `{interestedLeads.length} matches`, botão "Cruzamento Inteligente" presente (UI).
- **Backend**: **NENHUM endpoint encontrado** para matching cross-property/lead. Grep por "MatchProperties", "match property", "cross-reference" retornou vazio.
- **Gap (A1) CRÍTICO**: Sidebar mostra leads, mas não há cruzamento real (provavelmente lista todos os leads ativos do tenant, não os com match).
- **Gap (B1)**: Sem score de compatibilidade visível.

### Etapa 6 — Contraproposta ⚠️

- **Frontend**:
  - [ProposalTab.tsx:48](toka/src/app/components/esteira/ProposalTab.tsx) — status COUNTER_OFFER = "Contraproposta" (tone: warning).
  - [PortalDealDetail.tsx:654-661](toka/src/apps/portal/pages/PortalDealDetail.tsx) — exibição de counter_value em aviso amarelo.
- **Backend**: [toca-deal/.../deal_service.go `RejectMyDealProposal`](toca-deal/internal/services/deal_service.go) com `counterValue *float64`. Persiste `ProposalStatusCounter` e publica evento `proposal.responded(counter_offer)`.
- **Gap (M1)**: Card Kanban não exibe alerta visual.
- **Gap (M2)**: Botão "Aceitar" genérico.
- **Gap (M3)**: Sem endpoint dedicado para broker aceitar a contraproposta — usa-se `RejectMyDealProposal` com lógica invertida.

### Etapa 7 — Análise de crédito + Score Serasa ✅⚠️

- **Frontend**:
  - [PartyDueDiligenceCard.tsx:34,70,98](toka/src/app/components/PartyDueDiligenceCard.tsx) — campo Score Serasa.
  - [AnalysisTab.tsx:85,110-116,140-145](toka/src/app/components/esteira/AnalysisTab.tsx) — Score Serasa exibido com status "Nada Consta (Serasa/SPC)".
- **Backend**: [toca-deal/.../deal.go ~155](toca-deal/internal/domain/deal/deal.go) — `DueDiligence.ScoreSerasa *int`, atualizável via `UpdateDueDiligence()`.
- **Gap (M9)**: Apenas campo manual. Sem integração automática com API Serasa.

### Etapa 8 — Aprovação adicional para venda > R$ 500k ❌

- **Frontend**: Sem validação ou badge.
- **Backend**: Grep por threshold, approval, 500, "approval.*required" retornou vazio.
- **Gap (A3) CRÍTICO**: Regra de negócio do BDD totalmente ausente. `dealService.UpdateStatus` não tem gate por valor.

### Etapa 10 — Comissão na venda ❌

- **Frontend**:
  - [Finance.tsx:213,258,330-346](toka/src/app/pages/Finance.tsx) — `commissionPercent`, `distributeCommission` toggle.
  - [Finance.tsx:408](toka/src/app/pages/Finance.tsx) — cálculo `baseValue * (commissionPercent / 100)`.
  - [contractVariables.ts:174-175](toka/src/app/data/contractVariables.ts) — `commission_value`, `commission_pct`.
- **Backend**: [toca-financial/.../event_handler.go:37](toca-financial/internal/service/event_handler.go) — `ContractSignedEventHandler` processa `commissionPct` mas **só dispara TransferService.Create para rental** (linha 149 — filtro por `dealType`).
- **Gap (A2, A10, A11) CRÍTICO**: Para SALE não há automação. Comissão tem que ser lançada manualmente via `NovoRepasseModal`. Distribuição 40/60 (imobiliária/corretor) precisa ser feita pelo operador.

### Etapa 11 — Repasse a Fábio ✅⚠️

- **Frontend**: [Finance.tsx:2873-2883](toka/src/app/pages/Finance.tsx) — `NovoRepasseModal` aceita repasses únicos grandes.
- **Backend**: [toca-financial/.../transfer_service.go](toca-financial/internal/service/transfer_service.go) genérico. Sem `transfer_type=commission` vs `transfer_type=sale`.
- **Gap (M5)**: Diferenciação implícita pelo dealType do event. Adicionar coluna `type` explícita facilitaria filtros e relatórios.

### Etapa 12 — NFS-e da comissão 🚧

- **Frontend**: [FiscalReports.tsx:250-258](toka/src/app/pages/FiscalReports.tsx) — botão "Ir para Emissão" apenas dispara toast `toast.info("Redirecionando para emissão de NFS-e...")`. Sem form.
- **Backend**: [toca-financial/.../fiscal_handler.go `IssueNfse`](toca-financial/internal/api/v1/handlers/fiscal_handler.go) recebe `IssueNfseRequest{ReferenceMonth, RecipientID, Amount, ServiceDescription}`. [fiscal_service.go](toca-financial/internal/service/fiscal_service.go) cria registro local com status=ISSUED.
- **Gap (A4) ALTA**: Nenhuma chamada a APIs municipais. NFS-e persiste apenas localmente.
- **Gap (A5) ALTA**: Sem certificado digital, sem assinatura XML conforme ABRASF.
- **Gap (A6) ALTA**: Apenas um stub único — não diferencia município.
- **Gap (M4)**: Sem form completo no frontend.
- **Gap (M6)**: Cancelamento existe como status, mas sem lógica real.

### Etapa 13 — Status "Vendido" do imóvel ⚠️

- **Frontend**: [PropertyDetails.tsx:56,65-68,369-389](toka/src/app/pages/PropertyDetails.tsx) — status "Vendido" no dropdown com badge `bg-status-critical/90`.
- **Backend**: [toca-core/.../property_service.go](toca-core/internal/service/property_service.go) — `PropertyStatusSold = "sold"` no enum. `UpdateStatus()` muda localmente.
- **Gap (M7)**: Sem listener para `property.status.changed (sold)` que despublique de portais externos.

### Etapa 14 — DIMOB anual 🚧

- **Frontend**: [FiscalReports.tsx:179-225](toka/src/app/pages/FiscalReports.tsx) — card DIMOB com `{dimobStatus.total_rentals} locações` + `{dimobStatus.total_sales} vendas`. Botão dispara `handleGenerateDimob()` → toast "DIMOB gerada com sucesso!".
- **Backend**: [fiscal_service.go:85-131](toca-financial/internal/service/fiscal_service.go) `GenerateDimob` agrega via `CountChargesByYear`. Persiste em `financial.dimob` com status PENDING → READY.
- **Gap (A7) ALTA**: `FileURL` fica vazio. Sem geração de TXT no layout PGD DIMOB.
- **Gap (M10)**: Processamento síncrono. Sem job/queue.

### Etapa extra — Informe de Rendimentos 🚧

- **Backend**: [fiscal_service.go:163-196](toca-financial/internal/service/fiscal_service.go) `GenerateInformes`.
- **Gap (A8) ALTA**: Comentário no código: *"In a real system, this would aggregate transfer data by owner"*. Cria **um único informe genérico** com `OwnerName="Todos os proprietários"`.
- **Gap (A9) ALTA**: Sem cálculo de IRRF. `TotalGross`, `TotalAdminFee`, `TotalNet` sempre 0.
- **Gap**: Sem PDF gerado. Sem envio por email.

---

## Plano de correção sugerido

### Sprint 1 — Fluxo de venda completo (2 semanas)

1. **A1**: Implementar `LeadService.MatchProperties(leadID)` em toca-crm + endpoints `GET /leads/:id/matches` e `GET /properties/:id/interested-leads`.
2. **A2 + A11**: Adicionar branch SALE em `ContractSignedEventHandler` (toca-financial) que cria automaticamente Transfer de comissão.
3. **A10**: Distribuição automática 40/60 com base em `tenant_commission_rules`.
4. **A3**: Implementar approval gate por valor em `dealService.UpdateStatus`.

### Sprint 2 — NFS-e real (3-4 semanas)

5. **A4 + A5 + A6**: Implementar adapter ABRASF + clientes municipais (SP/RJ/BH como MVP) + suporte a certificado digital A1/A3 + assinatura XML.
6. **M4**: Form completo em FiscalReports para preencher dados da NFS-e.
7. **M6**: Cancelamento funcional dentro do prazo legal (geralmente 24-48h).

### Sprint 3 — DIMOB e Informe conformes (2-3 semanas)

8. **A7**: Implementar gerador de TXT DIMOB conforme PGD da Receita.
9. **A8 + A9**: Reescrever `GenerateInformes` para agregar por owner_id + calcular IRRF + gerar PDF + enviar email.
10. **M10**: Mover DIMOB para job assíncrono (worker + status polling).

### Sprint 4 — UX e refinamentos (1 semana)

11. **M1 + M2 + M3**: Alertas visuais COUNTER_OFFER no Kanban + botão diferenciado + endpoint dedicado.
12. **M5**: Adicionar coluna `type` em transfers.
13. **M7**: Listener para despublicação automática em portais quando "Vendido".
14. **M8**: Decisão sobre top-level vs nested para budget_min/max.
15. **M9**: Integração real com API Serasa (avaliação custo/benefício).
16. **B1**: Score de match visual na sidebar.

---

## Comparação com Jornada 01

| Aspecto | Jornada 01 (locação) | Jornada 02 (venda) |
|---|---|---|
| Fluxo financeiro automático | ~80% (geração de parcelas + repasse mensal) | ~30% (manual, sem distribuição automática) |
| Compliance fiscal | DIMOB cobre | NFS-e + DIMOB + Informe — **3 stubs** |
| Match cliente-imóvel | Não relevante (locação parte de deal existente) | **Crítico e ausente** |
| Approval por valor | Não no BDD | **Requerido e ausente** |
| Bloqueios comuns | convertToClient manual, validações spouse_missing | Mesmos + comissão SALE + NFS-e |

A Jornada 02 tem **mais dependências externas (3 integrações fiscais)** e **menos automação de fluxo financeiro** que a Jornada 01. A diferença reflete o foco do produto até hoje (locação) vs venda.

---

## Próximos passos sugeridos

1. **Decisão estratégica**: tratar NFS-e + DIMOB + Informe como produto separado (módulo fiscal) ou contratar SaaS de terceiros (Migrate, NFE.io, eNotas) para acelerar conformidade.
2. **Priorizar A1 e A2**: bloqueadores diretos do fluxo de venda. Match Properties habilita CRM completo; comissão SALE destrava o ciclo financeiro.
3. **Continuar auditoria**: próximas jornadas sugeridas:
   - **Jornada 05** (Inadimplência) — régua automática, garantia, judicial.
   - **Jornada 07** (Portal cliente) — OTP, ClicksignWidget, autosave perfil.
   - **Jornada 04** (Vistoria + Distrato) — checklist por cômodo, caução com deduções.

---

## Anexos

- BDD de referência: [02-compra-venda-completa.feature](./02-compra-venda-completa.feature)
- Auditoria anterior: [VALIDATION-01-captacao-a-locacao.md](./VALIDATION-01-captacao-a-locacao.md)
- Domínio fiscal: [toca-financial/internal/domain/fiscal/fiscal.go](../../toca-financial/internal/domain/fiscal/fiscal.go)
- Service fiscal: [toca-financial/internal/service/fiscal_service.go](../../toca-financial/internal/service/fiscal_service.go)
- Event handler comissão: [toca-financial/internal/service/event_handler.go](../../toca-financial/internal/service/event_handler.go)
