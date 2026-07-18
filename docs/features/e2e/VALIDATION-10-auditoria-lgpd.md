# Validação — Jornada 10 (Auditoria E2E + LGPD)

Data da revalidação: 2026-07-17
Versão: 2.0 (revalidação por grafo, código e testes)

Documento de auditoria comparando o BDD esperado em
[10-auditoria-rastreamento.feature](./10-auditoria-rastreamento.feature) com a implementação
real do **frontend** (`/audit-trail` page), **backend Go** (`pkg/audit`, `audit.events`
table, handlers críticos), e **conformidade LGPD** (`pkg/pii`, `pkg/gdpr`, endpoints de
direitos do titular).

> **Nota**: gaps já cobertos em auditorias anteriores não são repetidos.

## Revalidação de 17/07/2026 — estado autoritativo

**Status atual: ⚠️ infraestrutura forte, jornada operacional incompleta.** O backend
agora audita operações críticas de CRM/Ops/Auth, expõe busca global e endpoints LGPD,
e o frontend mascara PII. Porém `/audit-trail` continua lendo apenas o contexto em
memória, sem consumir a API global; exportação longa é client-side; acesso e exclusão
LGPD não agregam/anônimizam de forma comprovada todos os serviços.

**Contagem residual do inventário abaixo:** **5 🔴** (4 parciais + 1 aberta),
**10 🟡** e **2 🟢**. Foram encerradas A1, A3, A5, A6, A7, A11, A12,
M6, M8 e B3. A2, A4, A9, A10 e M5 evoluíram parcialmente e continuam
contadas na severidade original.

**IDs residuais:** A2 (parcial), A4 (parcial), A8, A9 (parcial), A10 (parcial);
M1, M2, M3, M4, M5 (parcial), M7, M9, M10, M11, M12; B1 e B2.

| Capacidade revalidada | Estado em 17/07/2026 | Evidência atual |
|---|---|---|
| Cobertura crítica de audit | ✅⚠️ | CRM registra operações de lead, Ops registra tickets e Auth registra login/OTP/perfil; mudanças gerais de permissões/settings ainda não têm cobertura comprovada |
| Busca global de auditoria | ⚠️ | `GET /audit-trail` existe com filtros e testes, mas a página `/audit-trail` usa somente `AuditLogContext` em memória |
| Snapshots e integridade | ✅ | Deal/document/contract guardam before/after; `document.signed` registra SHA-256 em `file_hash` |
| PII na interface | ✅ | Utilitário de máscara e testes cobrem a apresentação frontend |
| Exportação | ❌ | Infra assíncrona existe em `pkg/exports` e no CRM, mas a página de audit ainda gera CSV/PDF no navegador |
| Acesso LGPD | ⚠️ | `GET /lgpd/me/data` devolve identidade, preferências e empresas do auth; dados dos demais domínios são apenas referenciados, não agregados |
| Exclusão LGPD | ⚠️ | `DELETE /lgpd/me/account` existe, mas o registry de anonymizers é local ao processo; o endpoint do auth não executa o anonymizer registrado no processo do CRM |
| Consentimento e termos | ✅ | Página de privacidade, aceite de termos e consentimentos de marketing possuem persistência e audit |
| Retenção e proteção | ❌ | Não há hook global de PII em logs, expurgo automático das partições, criptografia de CPF/banking em repouso nem lockout de brute force conforme BDD |
| Governança | ❌ | Subprocessadores e runbook de incidente Art. 33 continuam ausentes |

### Evidência executável

- `GOWORK=off go test ./audit ./clients ./exports ./gdpr ./pii` em `pkg`: passou.
- `GOWORK=off go test ./internal/service ./internal/api/v1/handlers ./internal/domain/preferences ./internal/domain/user` em `toca-auth`: passou.
- `GOWORK=off go test ./internal/service` em `toca-crm`: passou.
- `GOWORK=off go test ./internal/service ./internal/api/v1/handlers` em `toca-comm`: passou.
- Testes frontend focados em portal/PII/repasse: **38 testes passaram**.

> As seções seguintes preservam o inventário da auditoria inicial para rastreabilidade.
> Os estados e contagens de maio de 2026 são históricos; em caso de divergência,
> prevalece esta revalidação.

## Resumo executivo histórico (18/05/2026)

| Camada | Status | Notas |
|---|---|---|
| **Schema `audit.events`** | ✅ 100% | Particionado por mês, RLS por tenant, índices corretos |
| **`pkg/audit.Record()`** infra | ✅ 95% | API completa (Record, Snapshot, Diff), context-aware, append-only |
| **`pkg/pii` (mascaramento)** | ✅ 90% | CPF, CNPJ, email, phone — mas hook automático em slog ausente |
| **`pkg/gdpr` (anonimização)** | ✅ 80% | SHA-256 + pepper, registry pattern, runbook documentado |
| **Cobertura audit.Record() em toca-deal** | ✅ 90% | 16 calls em Deal + Contract lifecycle completo |
| **Cobertura audit.Record() em toca-financial** | ✅ 70% | Rental.CreateFromDeal coberto |
| **Cobertura audit.Record() em toca-crm** | ❌ 0% | **Lead.Create/Assign/Disqualify/RouletteAssign sem audit** |
| **Cobertura audit.Record() em toca-ops** | ❌ 0% | **Ticket.Create/Comment/Assign sem audit** |
| **Cobertura audit.Record() em toca-auth** | ❌ 0% | **Login + Settings.UpdatePermissions sem audit** |
| **Endpoint `GET /audit-trail` global** | ❌ 0% | Existe apenas per-entity (Deal, Roulette) |
| **Export CSV/PDF backend** | ❌ 0% | Frontend gera client-side; sem endpoint async |
| **Frontend `/audit-trail` page** | ⚠️ 65% | UI OK; 4 entidades faltam (lead, setting, auth, roulette_config) |
| **PII masking no frontend** | ❌ 0% | Sem mascaramento `***.***.***-XX` na expansão |
| **Endpoint LGPD `GET /me/data` (Art. 9)** | ❌ 0% | Direito de acesso não implementado |
| **Endpoint LGPD `DELETE /me/account` (Art. 18)** | ⚠️ Runbook | Anonimização manual via SQL, sem endpoint |
| **Política de Privacidade + Aceite** | ❌ 0% | Sem link UI, sem audit de aceite |
| **Consentimento marketing** | ❌ 0% | `user_preferences` sem campos `marketing_email/sms/data_sharing` |
| **Criptografia em rest (CPF/banking)** | ⚠️ 30% | `pgcrypto` habilitado mas não usado; JSONB plaintext |

**Veredito**: J10 tem **base infraestrutural sólida** (schema audit particionado + RLS + `pkg/audit`/`pkg/pii`/`pkg/gdpr` bem arquitetados) **mas cobertura operacional incompleta**. Os handlers críticos de CRM/Ops/Auth não chamam `audit.Record()`, comprometendo a investigação real de incidentes do BDD (ex.: cenário principal pede `lead_created`/`lead_assigned`/`config_updated` audit entries que **não existem**). LGPD: pkg/gdpr existe mas sem endpoints expostos → titular não consegue exercer Art. 9/18. **Risco legal alto**.

---

## Gaps por severidade

### 🔴 ALTA — Bloqueia cenário principal ou compliance legal

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| A1 | **`audit.Record()` ausente em `toca-crm`** (Lead.Create/Assign/Disqualify/RouletteAssign) | Backend | 3-5 (cenário principal) | Adicionar audit em `LeadService.Create`, `Assign`, `Accept`, `Disqualify` + `RouletteConfigService.Update`. **Sem isso, cenário principal do BDD é impossível** (busca por lead_assigned não retorna nada) |
| A2 | **`audit.Record()` ausente em `toca-auth`** (Login, Settings) | Backend | 6, login_failed | Adicionar audit em `LoginService.Authenticate` (`auth.login_success`/`auth.login_failed` com IP/user-agent) + `SettingsService.UpdatePermissions` |
| A3 | **`audit.Record()` ausente em `toca-ops`** (Ticket.Create/Comment/Assign) | Backend | rastreio cross-canal | Adicionar audit em `TicketService.*` |
| A4 | **Endpoint `GET /audit-trail` global ausente** | Backend (toca-core ou toca-auth) | 1-3 | Hoje existe só `GET /deals/{id}/audit-log` e `GET /roulette/audit`. Criar endpoint global filtrando por `tenant_id` + filtros entity_type/action/period |
| A5 | **Updates registram apenas `after`, sem `before` snapshot** | Backend (toca-deal) | 4 (diff) | `Deal.Record()` só passa `after`. Diff exibido no frontend depende de `before` + `after`. Adicionar `Snapshot()` antes do update |
| A6 | **Entidade "lead" ausente em `ENTITY_TYPES` (frontend)** | Frontend ([AuditTrail.tsx:48](toka/src/app/pages/AuditTrail.tsx)) | 2 | Adicionar `lead`, `setting`, `auth`, `roulette_config` ao array + labels |
| A7 | **PII masking ausente no frontend** | Frontend | LGPD cenário 2 | Aplicar `maskCPF/maskBanking` em `AuditTrail.tsx:490` + `AuditTrailPanel.tsx:688` quando autor=admin/auditor |
| A8 | **Export assíncrono não implementado** | Backend + Frontend | Variação export longo | Sem job queue para period > X. UI deve mostrar "Processando em segundo plano..." + notification quando pronto |
| A9 | **Endpoint LGPD `GET /lgpd/me/data` (Art. 9) ausente** | Backend (toca-auth) | LGPD | Direito de acesso. **ANPD pode multar até 2% faturamento** por obstrução |
| A10 | **Endpoint LGPD `DELETE /lgpd/me/account` (Art. 18) ausente** | Backend (toca-auth) | LGPD | `pkg/gdpr` tem anonimização mas sem endpoint formal. Hoje só via runbook manual via SQL |
| A11 | **Política de Privacidade + aceite ausente** | Frontend + Backend | LGPD | Sem link UI, sem `POST /terms/accept` + audit `user.terms_accepted` |
| A12 | **Consentimento marketing ausente em `user_preferences`** | Backend (toca-auth) | LGPD | Adicionar `consent.marketing_email/sms/whatsapp/data_sharing` + audit em mudanças |

### 🟡 MÉDIA

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| M1 | Períodos predefinidos ausentes ("últimas 24h", "7d", "30d") | Frontend ([AuditTrail.tsx:79-80](toka/src/app/pages/AuditTrail.tsx)) | 2 | Adicionar dropdown com presets antes do date range manual |
| M2 | Filtro por `entity_id` ausente no frontend (LGPD) | Frontend | LGPD cenário 2 | Necessário para "todas as entries onde Gabriela é alvo" |
| M3 | Indicação visual "autor=sistema (roleta)" ausente | Frontend (AuditTrail.tsx:472) | 4 | Quando `actor_type='system'`, mostrar badge azul + label da origem (roleta/scheduler/etc.) |
| M4 | Metadados (regra, pool, especialidade) não aparecem na expansão | Frontend + Backend | 4 | Backend já tem `metadata jsonb`; frontend não renderiza |
| M5 | Cross-reference `external_id` Clicksign em contract_signed ausente | Backend (toca-deal) | rastreio contrato | `Sign()` audit não inclui envelope_id do Clicksign |
| M6 | Sem hash de integridade do PDF em audit | Backend (toca-deal/toca-signature) | rastreio contrato | Quando contrato fica SIGNED, calcular SHA-256 do PDF assinado + gravar em `metadata.pdf_hash` |
| M7 | Hook automático de PII masking em slog ausente | pkg/pii + observability | LGPD | Callers devem chamar `pii.MaskForLog()` manualmente; risco de esquecimento |
| M8 | Sem audit específico de mudanças de consentimento | Backend | LGPD Art. 7 | Quando user altera marketing opt-in/out, registrar `user.consent_updated` |
| M9 | TTL automático em `audit.events` ausente | Backend / DB | LGPD Art. 15 | Particionamento existe mas sem cron de DROP PARTITION > 5 anos |
| M10 | Sub-processadores não documentados (Clicksign, Twilio, Supabase, Resend) | Documentação | LGPD Art. 5 VI | Criar `docs/compliance/sub-processors.md` + DPA status |
| M11 | CPF/banking em JSONB plaintext (não encriptado em rest) | Backend (toca-crm, toca-auth) | LGPD Art. 6 IV | Usar `pgcrypto.pgp_sym_encrypt` com key do vault para campos sensíveis |
| M12 | Brute force lockout via 5 login_failed em 1 minuto | Backend (toca-auth) | Variação login | Hoje não há detecção; combinar com A2 (audit login_failed) |

### 🟢 BAIXA

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| B1 | Sem processo formal de notificação de incidente (Art. 33 ANPD 72h) | Documentação | LGPD | Criar runbook + DPO process |
| B2 | Tenant isolation no frontend não tem fallback (confia totalmente no backend) | Frontend | Variação isolamento | OK — backend RLS já garante |
| B3 | Filtros não suportam combinação `entity_type=auth AND action=login_failed` | Frontend | Variação login | Já existe filtros separados, só falta combinar |

---

## Auditoria detalhada por cenário

### Cenário 1 — Investigação de incidente (lead mal atribuído) 🔴

- **Etapa 2 (filtros)**: ✅ filtros por entidade/ação/período existem no frontend; ⚠️ entidade "lead" ausente em `ENTITY_TYPES` (A6) + sem presets de período (M1).
- **Etapa 3 (busca)**: ✅ campo busca texto livre funciona em 5 campos.
- **Etapa 3 (tabela cronológica)**: ❌ entries `lead_created`, `lead_assigned`, `lead_accepted` **não existem no backend** (A1 — sem `audit.Record()` em toca-crm).
- **Etapa 4 (expansão com diff)**: ⚠️ chevron expande mas sem metadados (M4) + apenas `after` snapshot (A5).
- **Etapa 5 (cross-check roleta config)**: ❌ entidade `roulette_config` ausente (A6) + `RouletteConfigService.Update` sem audit (A1).
- **Etapa 7 (export CSV/PDF)**: ✅ CSV com BOM + `;` correto + PDF com cabeçalho/rodapé corretos.

### Cenário 2 — LGPD (baixar dados do titular) 🔴

- **Etapa 1 (filtrar por autor)**: ✅ filtro por usuário existe.
- **Etapa 2 (filtrar por entity_id alvo)**: ❌ frontend não tem filtro por entity_id (M2).
- **Etapa 3 (mascaramento PII)**: ❌ ausente em todos os pontos (A7 + M7).
- **Etapa 4 (export respeitando mascaramento)**: ❌ depende de A7.
- **Direito de acesso formal (Art. 9)**: ❌ endpoint `GET /lgpd/me/data` não existe (A9).
- **Direito ao esquecimento (Art. 18)**: ⚠️ infra existe (`pkg/gdpr`) mas sem endpoint (A10).

### Cenário 3 — Investigar alterações em permissões 🔴

- **Etapa 1 (filtrar entity=setting)**: ❌ entidade "setting" ausente (A6).
- **Etapa 2 (diff matrix gestor)**: ❌ `SettingsService.UpdatePermissions` sem audit (A2).
- **Etapa 3 (restaurar padrões)**: idem (sem audit do restore).

### Cenário 4 — Rastrear vida do contrato ✅

- **Timeline contract_*** : ✅ 16 calls em `audit.Record()` cobrem ciclo completo.
- **Mas**: ❌ sem `external_id` Clicksign em metadata (M5) + sem hash PDF (M6).

### Variação export assíncrono ❌

- ❌ Sem job queue; CSV/PDF gerados client-side. Períodos longos travam ou perdem.

### Variação tenant isolation ✅

- ✅ RLS habilitado em `audit.events` filtrando por `tenant_id = JWT.app_metadata.tenant_id`.
- ✅ `ListByEntity()` valida explicitamente em [pkg/audit/audit.go:184](pkg/audit/audit.go).

### Variação login_failed ❌

- ❌ Entidade `auth` ausente no frontend (A6) + login não audita (A2) + sem brute force lockout (M12).

---

## Pontos positivos

### Backend
- ✅ Schema `audit.events` particionado por mês com 3 meses bootstrapados (boa base para DROP PARTITION em 5y)
- ✅ Índices `(tenant_id, created_at DESC)`, `(entity_type, entity_id, created_at DESC)`, `(actor_id, created_at DESC)`
- ✅ RLS habilitado (SELECT por tenant; INSERT via service pool apenas)
- ✅ `pkg/audit.Record()` API completa: `Record()`, `Snapshot()`, `Diff()`, `ListByEntity()`
- ✅ Context-aware: `tenantID, actorID, requestID, traceID` extraídos automaticamente via `pkg/context` + OpenTelemetry
- ✅ Fallback para logging estruturado se DB offline
- ✅ Deal auditado integralmente (16 calls cobrindo Create, Send, Sign, Status, Terminate, Readjust)
- ✅ `pkg/pii` (230 linhas) com estratégia equilibrada (mantém domínio email, últimos 4 do telefone)
- ✅ `pkg/gdpr` (182 linhas) com anonimização determinística SHA-256 + pepper + registry pattern
- ✅ Runbook LGPD documentado: `docs/runbooks/lgpd-deletion-request.md`

### Frontend
- ✅ CSV: BOM UTF-8 ﻿ + separador `;` + filename `audit-trail-global-{data}.csv` (conforme BDD)
- ✅ PDF: cabeçalho "Historico de Alteracoes Completo" + rodapé "Documento gerado automaticamente pelo suitee - Audit Trail Global" (conforme BDD)
- ✅ Busca texto livre em 5 campos (user, entityId, changes, action, entityType)
- ✅ Expansão com diff antes→depois quando existe
- ✅ Paginação 25/página
- ✅ Filtro por usuário + entidade + ação + período (date range)

---

## Comparação cross-jornada

| Aspecto | J05 | J06 | J07 | J08 | **J10** |
|---|---|---|---|---|---|
| Frontend ~ % | 80% | 75% | 96% | 60% | **65%** |
| Backend ~ % | 60% | 80% | 80% | 50% | **35-40%** |
| Compliance/Privacy | (audit gaps) | (visibility) | (PII risk) | (transfers leak) | **🔴 LGPD endpoints ausentes** |
| Maturidade | médio | bom | excelente | front ok, back fraco | **infra ótima, cobertura/endpoints incompletos** |

A J10 tem a **infraestrutura mais sofisticada** auditada (audit table particionada + RLS + libraries dedicadas pkg/audit/pkg/pii/pkg/gdpr), mas **a menor cobertura operacional** (35-40% backend). É o gap típico de "framework existe, mas não foi adotado em todos os pontos".

---

## Plano de correção sugerido

### Sprint 0 — LGPD risk imediato (não tem; LGPD é prazo legal)

Nenhum bug bloqueante; mas riscos legais são contínuos.

### Sprint 1 — Cobertura audit em handlers críticos (2-3 semanas)

1. **A1**: `audit.Record()` em `toca-crm` (Lead.Create, Assign, Accept, Disqualify, RouletteAssign + RouletteConfigService.Update)
2. **A2**: `audit.Record()` em `toca-auth` (Login com IP/user-agent + SettingsService.UpdatePermissions/UpdateNotifications)
3. **A3**: `audit.Record()` em `toca-ops` (TicketService.*)
4. **A5**: `Snapshot()` antes de updates para capturar `before` (toca-deal)
5. **A6**: Adicionar `lead`, `setting`, `auth`, `roulette_config` em `ENTITY_TYPES` frontend
6. **M3**: Indicação visual "autor=sistema" no frontend
7. **M4**: Renderizar `metadata` na expansão (regra, pool, especialidade)

### Sprint 2 — Endpoint global + export async (2 semanas)

8. **A4**: `GET /audit-trail` global em `toca-core` (ou `toca-auth`) com filtros tenant/entity/action/period + paginação
9. **A8**: Export assíncrono com job queue + notification quando pronto
10. **M1**: Períodos predefinidos no frontend
11. **M2**: Filtro `entity_id` no frontend (LGPD)
12. **M5 + M6**: External_id Clicksign + hash PDF em audit de contract_signed
13. **M12**: Brute force lockout (5 login_failed em 1 min) — pré-requisito A2

### Sprint 3 — LGPD compliance (P0 legal) (3-4 semanas)

14. **A9**: `GET /lgpd/me/data` em `toca-auth` (export JSON com leads/deals/audit mascarado, SLA 15d)
15. **A10**: `POST /lgpd/erasure-request` formal + validação identidade + SLA 15d (orquestra `pkg/gdpr.AnonymizeAccount`)
16. **A11**: Página política de privacidade + `POST /terms/accept` + audit `user.terms_accepted`
17. **A12**: Campos `consent.marketing_email/sms/whatsapp/data_sharing` em `user_preferences` + endpoint `PUT /lgpd/consent`
18. **A7**: PII masking no frontend (CPF, banking) — depende de tagging no backend
19. **M7**: Hook slog para mascaramento automático via tags `pii:"cpf"`
20. **M8**: Audit específico de mudanças de consentimento

### Sprint 4 — Refinamentos e retention (2 semanas)

21. **M9**: Cron de DROP PARTITION audit.events > 5 anos
22. **M10**: Documentar sub-processadores em `docs/compliance/sub-processors.md`
23. **M11**: Encriptar CPF/banking em rest (`pgp_sym_encrypt` + migration)
24. **B1**: Runbook de notificação de incidente (Art. 33 ANPD 72h)

---

## Riscos legais imediatos

- **Multa ANPD Art. 52** (até 2% faturamento ou R$ 50M, o menor) por obstrução de direito do titular
- **ANPD pode bloquear plataforma** se titular reclamar e não houver endpoint formal de acesso/deleção
- **Auditoria fiscal/interna** descobrindo CPF plaintext = achado crítico
- **Reputacional**: titulares em redes sociais reclamando que não conseguem deletar dados
- **DPA com clientes B2B**: imobiliárias podem exigir comprovação de compliance LGPD ao contratar Suitee (sales blocker)

---

## Próximos passos sugeridos

1. **Priorizar Sprint 3 (LGPD P0)** — risco legal é contínuo e cresce a cada titular que solicita direitos sem resposta
2. **Sprint 1 imediato** — sem audit em CRM/Ops/Auth, cenário principal do BDD é literalmente impossível (busca por `lead_assigned` retorna vazio)
3. **Considerar DPO interno ou externo** dado o volume de dados pessoais sensíveis (CPF, banking, endereços, histórico financeiro)

---

## Anexos

- BDD: [10-auditoria-rastreamento.feature](./10-auditoria-rastreamento.feature)
- Auditorias anteriores: [VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md) a [VALIDATION-09](./VALIDATION-09-multi-tenant.md)
- Frontend AuditTrail: [toka/src/app/pages/AuditTrail.tsx](../../toka/src/app/pages/AuditTrail.tsx)
- Frontend AuditTrailPanel: [toka/src/app/components/audit/AuditTrailPanel.tsx](../../toka/src/app/components/audit/AuditTrailPanel.tsx)
- Backend pkg/audit: [pkg/audit/audit.go](../../pkg/audit/audit.go)
- Backend pkg/pii: [pkg/pii/](../../pkg/pii/)
- Backend pkg/gdpr: [pkg/gdpr/](../../pkg/gdpr/)
- Backend audit_handler deal: [toca-deal/internal/api/v1/handlers/deal_handler.go](../../toca-deal/internal/api/v1/handlers/deal_handler.go)
- Backend audit_handler roulette: [toca-crm/internal/api/v1/handlers/roulette_audit_handler.go](../../toca-crm/internal/api/v1/handlers/roulette_audit_handler.go)
- Migration audit.events: [supabase/migrations/20260515120200_create_audit_schema.sql](../../supabase/migrations/20260515120200_create_audit_schema.sql)
- Runbook LGPD: [docs/runbooks/lgpd-deletion-request.md](../runbooks/lgpd-deletion-request.md)
