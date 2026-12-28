# Validação — Jornada 04 (Vistoria → Manutenção → Saída → Distrato)

Data da revalidação: 2026-07-17
Versão: 2.0 (estado autoritativo + auditoria histórica)

Documento de auditoria comparando o BDD esperado em
[04-vistoria-encerramento.feature](./04-vistoria-encerramento.feature) com a implementação
real do **frontend** (`toka/Maintenance.tsx`, `ContractLifecycleModals.tsx`, `PortalRentalDetails.tsx`),
**backend Go** (`toca-ops`, `toca-deal`, `toca-financial`) e fluxos de vistoria.

> **Nota**: gaps já cobertos em auditorias anteriores não são repetidos.
> Esta auditoria foca nos pontos NOVOS da Jornada 04.

## Revalidação de 17/07/2026 — estado autoritativo

**Estado atual:** ⚠️ vistorias ganharam checklist por cômodo, fotos, comparação
entrada/saída, tipos explícitos e cálculo de multa. O encerramento iniciado pelo
cliente e a orquestração automática laudo → documento → assinatura de distrato,
porém, continuam incompletos.

**Gaps residuais:** **4 🔴** (A4, A5, A6, A7), **5 🟡**
(M1, M3, M4, M5, M8) e **3 🟢** (B1, B3, B4).

| Capacidade revalidada | Evidência atual | Resultado |
|---|---|---|
| Checklist e fotos | InspectionChecklistDialog usa templates, achados por cômodo, autosave, compressão e endpoint dedicado de fotos | A1/A2/M6 fechados |
| Comparação de vistorias | InspectionDiffDialog compara entrada/saída, fotos e estados de dano | A3 fechado |
| Laudo | GenerateLaudoPDF, rota generate-laudo, storage e ReportURL existem; concluir pela UI não aciona a geração | A6 parcial |
| Distrato | toca-signature suporta EnvelopeKindDistrato e Clicksign, mas TerminateContract não produz a solicitação de assinatura | A7 parcial |
| Multa e encerramento | Cálculo proporcional, preview, UI e testes existem; contract.terminated atualiza o financeiro/rental | A8/A9 fechados |
| Portal do cliente | Não há CTA nem POST /client-portal/rentals/:id/terminate-request | A4/A5 residuais |
| Fornecedor e repasse | Agendamento dedicado/notificação não estão ligados e desconto do proprietário segue marcado como futuro | M4/M5/M8 residuais |

**Evidência executável:** consulta escopada do grafo em
graphify-out/graph.json; testes aprovados em toca-ops/internal/services,
toca-ops/internal/models/ticket, toca-signature/internal/service,
toca-signature/internal/clicksign, toca-deal/internal/services e
toca-deal/internal/domain/contract. O teste frontend inspectionDiff também passou.

> As seções seguintes preservam a auditoria inicial de 18/05/2026 para
> rastreabilidade. Seus percentuais e recomendações não representam o estado atual;
> use a seção acima e o resumo consolidado como fonte canônica.

## Resumo executivo histórico (18/05/2026)

| Camada | Status | Notas |
|---|---|---|
| **Vistoria Domain (toca-ops)** | ✅ ~85% | Modelo Inspection completo com Type (ENTRY/EXIT/PERIODIC), Findings + photos, CRUD + internal route |
| **Frontend Vistoria (UI checklist)** | ❌ ~30% | Maintenance.tsx cria ticket genérico, mas **NÃO há UI de checklist por cômodo** nem **diff visual** |
| **Cobrança de manutenção (3 modos)** | ⚠️ ~70% | Frontend completo; backend tem evento `maintenance.requested` com `payer_role` mas modo "descontar proprietário" é stub |
| **Termination Contract** | ✅ ~90% | `POST /contracts/:id/terminate` funcional; valida exit inspection via internal route |
| **Cálculo de caução** | ✅ ~90% | Lifecycle handler aplica `depositReturn - deductions` e cria charge de multa |
| **Cliente solicita encerramento (portal)** | ❌ 0% | **Sem botão UI nem endpoint backend** |
| **Geração PDF (laudo + distrato)** | ❌ 0% | Campo `ReportURL` existe mas **sem job/template/gerador** |
| **Transição rental → TERMINATED** | ⚠️ Parcial | `Rental.Rescind()` existe no backend, mas frontend Inadimplencia tem BUG (gap J05 A2) e rental não atualiza |
| **Vistoria Periódica** | ⚠️ Backend OK | Type `PERIODIC` normalizado; frontend não diferencia |

**Veredito**: Jornada 04 tem **backend de vistoria sólido** mas **frontend incompleto** para o fluxo central (checklist por cômodo, diff entrada/saída, geração de laudo). A **solicitação de encerramento pelo cliente é gap end-to-end** (sem UI nem endpoint). Geração de PDFs (laudo + distrato) é gap em toda a pilha.

---

## Gaps por severidade

### 🔴 ALTA — Bloqueia ou compromete a jornada

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| A1 | **Checklist por cômodo (UI)** não existe — sala, cozinha, quartos, banheiros, área de serviço | Frontend | 2 | Criar componente `InspectionChecklistModal` com inputs por cômodo + items (parede, piso, móveis, instalações) + status (OK/Damaged/N/A) + notas. Persistir via PUT em `findings[]` JSONB do `Inspection` |
| A2 | **Upload de fotos por item do checklist (UI)** não existe | Frontend | 2 | Implementar drag-drop por item; backend `Finding.photos[]` aceita URLs; falta endpoint dedicado `POST /inspections/:id/findings/:idx/photos` |
| A3 | **Diff visual entrada vs saída** não existe — comparação lado-a-lado | Frontend | 9 | Componente `InspectionComparison` que carrega 2 vistorias (entry + exit) do mesmo contrato e destaca itens com `condition` diferente |
| A4 | **Botão "Solicitar Encerramento" no portal cliente** ausente | Frontend (PortalRentalDetails / PortalDealDetail) | 8 | Adicionar CTA visível para inquilino solicitar saída antecipada com aviso prévio + estimativa de multa |
| A5 | **Endpoint `POST /client-portal/rentals/:id/terminate-request`** ausente no backend | Backend (toca-deal) | 8 | Criar endpoint para inquilino solicitar encerramento (não terminar). Notifica operações, calcula multa, muda status para "Aguardando Encerramento" |
| A6 | **Geração PDF do laudo de vistoria** não implementada | Backend (toca-ops) | 3 | Campo `ReportURL` está vazio. Implementar gerador (gofpdf, headless chrome) + template + upload para Supabase Storage. Após `Inspection.status=Concluída`, gerar e popular `ReportURL` |
| A7 | **Geração de Distrato PDF** não implementada | Backend (toca-deal ou toca-signature) | 11 | BDD exige "distrato é gerado e enviado via Clicksign". Atualmente apenas o status muda. Adicionar geração + envio automático |
| A8 | **Fórmula de multa proporcional 3 meses decrescentes** não implementada | Backend (toca-deal ou toca-financial) | 8 | BDD: "multa proporcional é calculada (3 meses de aluguel decrescentes)". Hoje o operador preenche manualmente em `TerminateContractRequest.early_termination_fee` |
| A9 | **Transição rental → TERMINATED no frontend** desalinhada | Frontend (Inadimplencia.tsx) | 11 | Gap herdado da Jornada 05 A2 — `handleRescisao()` não chama `rentalService.terminate()`. Backend tem `Rental.Rescind()` pronto |

### 🟡 MÉDIA — UX, compliance ou divergência

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| M1 | Toast "Cobrança lançada com sucesso!" não emitido após submit | Frontend ([Maintenance.tsx:84](toka/src/app/pages/Maintenance.tsx)) | 7 | Adicionar `toast.success("Cobrança lançada com sucesso!")` no `handleCreateCobranca()` |
| M2 | "Vistoria Periódica" sem diferenciação visual no frontend | Frontend | Variação 2 | Backend já distingue `PERIODIC`; UI deve esconder fluxo Clicksign para esse tipo |
| M3 | Orquestração de laudo: gerar → anexar → Clicksign | Frontend/Backend | 3 | Após `Inspection.status=Concluída`: gerar PDF (A6) → anexar em `contracts/:id/documents` categoria "vistoria" → disparar Clicksign |
| M4 | Modo "Descontar Proprietário" é stub | Backend ([maintenance_event_handler.go:50-54](toca-financial/internal/service/maintenance_event_handler.go)) | 7 | Comentário no código: "future: deduction on transfer". Implementar lógica que reduz próximo repasse |
| M5 | Endpoint dedicado para agendamento de fornecedor com data + `notify_tenant` ausente | Backend (toca-ops) | 6 | Hoje usa `PUT /tickets/:id` genérico. Criar `POST /tickets/:id/schedule-provider` com `{ provider_id, scheduled_at, notify_tenant }` |
| M6 | Endpoint upload fotos vistoria dedicado ausente | Backend (toca-ops) | 2 | Hoje aceita URLs em `findings[].photos`. Adicionar `POST /inspections/:id/photos` que gera presigned URL + processa upload |
| M7 | Eventos `inspection_created` / `inspection_completed` não publicados | Backend (toca-ops) | (transversal) | Adicionar publishers de evento no service para integrações futuras |
| M8 | Notificação ao inquilino quando fornecedor agendado | Backend | 6 | Checkbox "Notificar Inquilino via WhatsApp" no frontend, mas WhatsApp Noop (gap J05 A3). Email/in-app como fallback |

### 🟢 BAIXA — Cosmético ou nice-to-have

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| B1 | Mensagem "Ticket criado com sucesso!" vs BDD "Solicitação criada com sucesso!" | Frontend (CRMContext) | 1 | Alinhar texto do toast |
| B2 | Dropdown tipo de vistoria (Entrada/Saída/Periódica) ausente — usa "Categoria" genérica | Frontend | 1 | Adicionar select dedicado |
| B3 | Comparação visual entrada vs saída sem validação backend | Backend | 9 | Validação no servidor (ex.: detectar itens novos em saída) — feature avançada |
| B4 | Relatório consolidado de locação encerrada | Frontend/Backend | 12 | Endpoint que resume: parcelas pagas, repasses, custos manutenção, multa, caução — para envio ao proprietário |

---

## Auditoria detalhada por etapa

### Etapa 1 — Criar nova vistoria ✅⚠️

- **Frontend**: [Maintenance.tsx:485-694](toka/src/app/pages/Maintenance.tsx) — modal "Nova Solicitação" com tipo select.
- **Backend**: [toca-ops/.../inspection.go](toca-ops/internal/domain/inspection/inspection.go) — modelo completo com `NormalizeType()` mapeando português→inglês.
- **Gap (B1)**: Toast "Ticket criado com sucesso!" vs esperado "Solicitação criada com sucesso!".
- **Gap (B2)**: Sem dropdown dedicado para tipo de vistoria.

### Etapa 2 — Checklist por cômodo + fotos ❌

- **Backend**: ✅ `Finding{room, description, condition (Bom/Regular/Ruim), photos[]}` persistido em JSONB.
- **Frontend**: ❌ Nenhum componente de checklist encontrado. `Finding` definido em service mas sem UI.
- **Gap (A1, A2) CRÍTICO**: UI completa para vistoria não existe. Sem isso, J04 não é executável.

### Etapa 3 — Gerar laudo PDF + Clicksign ❌

- **Backend**:
  - Campo `ReportURL` existe em `Inspection` ([inspection.go](toca-ops/internal/domain/inspection/inspection.go))
  - SEM job/template/gerador para popular esse campo.
- **Frontend**:
  - Aba "Documentos" em [ContractDetails.tsx:697](toka/src/app/pages/ContractDetails.tsx) permite anexar categoria "vistoria" manualmente.
  - SEM automação: gerar PDF → anexar → disparar Clicksign.
- **Gap (A6, M3) CRÍTICO**: Backend tem o campo, mas nada gera o PDF.

### Etapa 4 — Chaves entregues ✅

- Fluxo manual (sem implementação digital específica), aceitável.

### Etapas 5-6 — Chamado de manutenção + agendamento ✅⚠️

- **Frontend**:
  - Portal: ✅ [PortalChamados.tsx](toka/src/apps/portal/pages/PortalChamados.tsx) cobre criação (mapeado em J07).
  - Admin: ✅ [Maintenance.tsx:837-910](toka/src/app/pages/Maintenance.tsx) modal "Gestão da Locação" com Profissional/Fornecedor, Data, Horário, Instruções, checkbox WhatsApp.
- **Backend**:
  - [maintenance.go](toca-ops/internal/domain/maintenance/maintenance.go) modelo OK.
  - Sem endpoint dedicado para agendamento data-driven.
- **Gap (M5)**: Endpoint `POST /tickets/:id/schedule-provider`.
- **Gap (M8)**: WhatsApp dispatcher é Noop (J05 A3 herdado).

### Etapa 7 — Cobrança de manutenção (3 modos) ✅⚠️

- **Frontend**: [Maintenance.tsx:754-833](toka/src/app/pages/Maintenance.tsx) modal "Integração Financeira" com 3 opções funcionais.
- **Backend**: [maintenance_event_handler.go](toca-financial/internal/service/maintenance_event_handler.go) cria charge baseado em `payer_role`:
  - `tenant` ✅ funciona (cria charge para inquilino)
  - `owner` 🚧 comentário: "future: deduction on transfer"
  - `shared` (avulsa) ✅ funciona
- **Gap (M1)**: Toast de sucesso ausente no frontend.
- **Gap (M4)**: Modo proprietário é stub.

### Etapa 8 — Solicitar encerramento antecipado pelo cliente ❌

- **Frontend**: ❌ Nenhum botão "Solicitar Encerramento" em [PortalRentalDetails.tsx](toka/src/apps/portal/pages/PortalRentalDetails.tsx) ou [PortalDealDetail.tsx](toka/src/apps/portal/pages/PortalDealDetail.tsx).
- **Backend**: ❌ Nenhum endpoint `POST /client-portal/rentals/:id/terminate-request`.
- **Cálculo de multa 3 meses decrescentes**: ❌ Não implementado.
- **Gap (A4, A5, A8) CRÍTICO**: Fluxo end-to-end ausente. Inquilino não consegue iniciar o processo via portal.

### Etapa 9 — Vistoria de saída + diff ❌

- **Backend**: ✅ Suporta múltiplas inspeções por contrato (entry + exit).
- **Frontend**: ❌ Sem componente `InspectionComparison`.
- **Gap (A3) CRÍTICO**: Diff visual essencial para identificar danos.

### Etapa 10 — Cálculo de caução com deduções ✅

- **Backend**: ✅ [contract_lifecycle_handler.go](toca-financial/internal/service/contract_lifecycle_handler.go) `NewContractTerminatedEventHandler()`:
  - Cria `Transaction` tipo "Despesa" categoria "Caução" com valor líquido (`depositReturn`)
  - Se `early_termination_fee > 0`, cria `Charge` tipo `OTHER` com due 10 dias
  - Marca `Rental.Rescind()` para RESCINDED
- **Frontend**: ✅ [TerminateContractModal](toka/src/app/components/ContractLifecycleModals.tsx) com `suggestedFee` calculando multa proporcional a 3 meses (linha 99-116).
- **Gap (A8)**: A fórmula 3 meses decrescentes está SIMULADA no modal, mas backend aceita qualquer valor passado.

### Etapa 11 — Distrato ⚠️

- **Backend**: ✅ `POST /contracts/:id/terminate` em [toca-deal/.../contract_handler.go](toca-deal/internal/api/v1/handlers/contract_handler.go) `Terminate()`. Valida exit inspection se `require_exit_inspection=true`.
- **Frontend**: ✅ Modal em [ContractLifecycleModals.tsx](toka/src/app/components/ContractLifecycleModals.tsx).
- **Gap (A7) CRÍTICO**: PDF do distrato não é gerado; apenas evento `contract.terminated` é publicado.
- **Gap (A9)**: Frontend `Inadimplencia.tsx` não chama `rentalService.terminate()` (J05 A2).

### Etapa 12 — Repasse final ⚠️

- **Backend**: Lifecycle handler já processa caução e charges; sem relatório consolidado.
- **Gap (B4)**: Relatório consolidado de locação encerrada.

### Etapa 13 — Imóvel volta ao portfólio ⚠️

- **Gap herdado (J05 M5)**: Sem listener que atualize Property.status para "Em Análise" após `contract.terminated`.

### Variação — Vistoria Periódica ⚠️

- **Backend**: ✅ Type `PERIODIC` normalizado.
- **Frontend**: Sem diferenciação visual.
- **Gap (M2)**: UI deveria esconder fluxo Clicksign para `PERIODIC`.

### Variação — Danos graves → judicial ✅

- **Coberto pela Jornada 05**: fluxo de cobrança extra + ação judicial implementado.

---

## Comparação cross-jornada

| Aspecto | J01 | J02 | J05 | J07 | J04 |
|---|---|---|---|---|---|
| Frontend ~ % | 70% | 70% | 80% | 96% | **40%** |
| Backend ~ % | 67% | 60% | 60% | 80% | **75%** |
| Bugs frontend | 0 | 0 | 2 | 0 | **0** |
| Gaps de UI específica | (vários) | UI ok | UI ok | UI ok | **3 críticos (checklist, fotos, diff)** |
| Geração de PDF | Clicksign OK | NFS-e stub | — | — | **Laudo + Distrato ausentes** |
| Endpoints portal | OK | OK | OK | OK | **Falta terminate-request** |

A Jornada 04 tem o **maior gap de frontend** entre as jornadas auditadas. Backend está sólido, frontend está incompleto para o caso de uso central (vistoria com checklist).

---

## Plano de correção sugerido

### Sprint 1 — Vistoria UI (2 semanas)

1. **A1**: Criar `InspectionChecklistModal` (componente principal). Cômodos predefinidos: sala, cozinha, dormitório 1, dormitório 2, banheiro, área de serviço, varanda, garagem. Itens por cômodo customizáveis.
2. **A2**: Upload de fotos por item (drag-drop) → presigned URLs Supabase Storage.
3. **A3**: `InspectionComparison` para diff entrada vs saída.
4. **M6**: Endpoint backend dedicado para upload de fotos.

### Sprint 2 — Encerramento E2E (2 semanas)

5. **A4 + A5**: Botão "Solicitar Encerramento" no portal + endpoint `POST /client-portal/rentals/:id/terminate-request`.
6. **A8**: Implementar fórmula multa 3 meses decrescentes no backend.
7. **A9**: Fix `handleRescisao()` para chamar `rentalService.terminate()` (já catalogado J05 A2).
8. **M4**: Implementar modo "Descontar Proprietário" no event handler de cobrança.

### Sprint 3 — Geração de PDFs (1-2 semanas)

9. **A6**: Job para gerar PDF do laudo de vistoria (gofpdf ou headless chrome). Template + storage + popular `ReportURL`.
10. **A7**: Geração de distrato PDF + envio Clicksign.
11. **M3**: Orquestração: laudo concluído → PDF → anexar contrato → Clicksign.

### Sprint 4 — Refinamentos (1 semana)

12. **M1**: Adicionar toast de sucesso na cobrança de manutenção.
13. **M2**: Frontend diferencia "Vistoria Periódica".
14. **M5**: Endpoint dedicado para agendamento de fornecedor.
15. **M7**: Publicar eventos `inspection_created` / `inspection_completed`.
16. **B1, B2, B3, B4**: Cosméticos e relatórios.

---

## Próximos passos sugeridos

1. **Priorizar Sprint 1 (Vistoria UI)** — feature mais crítica e ainda inexistente.
2. **Considerar Sprint 2 (Encerramento E2E)** — desbloqueia uso real do portal cliente.
3. **Sprint 3 (PDFs)** — Laudo e distrato dependem dessa infra.
4. **Continuar auditoria** das 5 jornadas restantes — sugestão:
   - **Jornada 06 (Cross-canal)** — WebSocket + ticket flow.
   - **Jornada 03 (Roleta)** — pools + SLA + qualificação.
   - **Jornada 08 (Portal proprietário)** — repasses + IRPF.

---

## Anexos

- BDD: [04-vistoria-encerramento.feature](./04-vistoria-encerramento.feature)
- Auditorias anteriores: [VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md), [VALIDATION-02](./VALIDATION-02-compra-venda.md), [VALIDATION-05](./VALIDATION-05-inadimplencia.md), [VALIDATION-07](./VALIDATION-07-portal-cliente.md)
- Inspection domain: [toca-ops/internal/domain/inspection/inspection.go](../../toca-ops/internal/domain/inspection/inspection.go)
- Maintenance domain: [toca-ops/internal/domain/maintenance/maintenance.go](../../toca-ops/internal/domain/maintenance/maintenance.go)
- Contract lifecycle: [toca-financial/internal/service/contract_lifecycle_handler.go](../../toca-financial/internal/service/contract_lifecycle_handler.go)
- Maintenance event handler: [toca-financial/internal/service/maintenance_event_handler.go](../../toca-financial/internal/service/maintenance_event_handler.go)
- Frontend Maintenance: [toka/src/app/pages/Maintenance.tsx](../../toka/src/app/pages/Maintenance.tsx)
- Frontend lifecycle modals: [toka/src/app/components/ContractLifecycleModals.tsx](../../toka/src/app/components/ContractLifecycleModals.tsx)
