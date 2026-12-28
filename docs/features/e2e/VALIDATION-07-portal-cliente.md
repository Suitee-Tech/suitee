# Validação — Jornada 07 (Portal Cliente Completo)

Data da revalidação: 2026-07-17
Versão: 2.0 (revalidação por grafo, código e testes)

Documento de auditoria comparando o BDD esperado em
[07-portal-cliente-completo.feature](./07-portal-cliente-completo.feature) com a
implementação real do **frontend** (`toka/` lado portal), **backend toca-auth** (OTP,
invite, profile) e **backend toca-deal/toca-financial** (endpoints `/client-portal/*`).

> **Nota**: aspectos já cobertos em auditorias anteriores ([VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md),
> [VALIDATION-02](./VALIDATION-02-compra-venda.md), [VALIDATION-05](./VALIDATION-05-inadimplencia.md)) não são repetidos.
> Esta auditoria foca nos pontos NOVOS da Jornada 07.

## Revalidação de 17/07/2026 — estado autoritativo

**Status atual: ✅⚠️ caminho feliz funcional por email, com hardening pendente.** A
origem do WebSocket agora é validada por allowlist e o perfil tem validação parcial e
audit. Permanecem lacunas de rate limit específico, vínculo explícito da chave de
assinatura ao account, consistência do OTP e fluxo de troca de email. OTP por WhatsApp
continua explicitamente não implementado no consumidor de eventos de auth.

**Contagem residual do inventário abaixo:** **0 🔴**, **8 🟡** e **2 🟢**.
A1 e M3 foram encerradas; M2 e M5 evoluíram parcialmente e continuam contadas.

**IDs residuais:** M1, M2 (parcial), M4, M5 (parcial), M6, M7, M8, M9;
B1 e B2. Não há gap alto residual.

| Capacidade revalidada | Estado em 17/07/2026 | Evidência atual |
|---|---|---|
| Origem do WebSocket | ✅ | `CheckOrigin` usa allowlist configurada e testes cobrem origem permitida e bloqueada |
| Atualização de perfil | ✅⚠️ | Nome/sobrenome são validados e sanitizados, e `user.profile_updated` é auditado; telefone e troca de email ainda não cumprem todo o BDD |
| Rate limit de auth/OTP | ⚠️ | Há limite global por IP no auth e no gateway, sem quota por contato nem bloqueio após tentativas OTP inválidas |
| Rate limit do portal | ⚠️ | Endpoints recebem o limite geral do gateway, não throttles específicos para upload, ticket e mensagem |
| Chave Clicksign | ⚠️ | A busca deriva o signer por email, mas não há guarda explícita `mySigner.AccountID == callerAccountID` antes de devolver `RequestSignatureKey` |
| Código OTP | ⚠️ | Backend aceita 6–8 dígitos enquanto o BDD e a UI descrevem 8 |
| Dashboard de proposta | ⚠️ | A ação primária muda para “Ver proposta”, porém o lembrete “Proposta disponível para análise” não existe |
| Convite e mensagens | ⚠️ | Frontend traduz erros, mas o backend ainda devolve mensagens cruas/inglesas; texto do envio OTP diverge do BDD |

### Evidência executável

- `GOWORK=off go test ./internal/service ./internal/api/v1/handlers ./internal/domain/preferences ./internal/domain/user` em `toca-auth`: passou.
- `GOWORK=off go test ./internal/service ./internal/api/v1/handlers` em `toca-comm`: passou.
- Testes frontend focados em portal/PII/repasse: **38 testes passaram**.

> As seções seguintes preservam o inventário da auditoria inicial para rastreabilidade.
> Os estados e contagens de maio de 2026 são históricos; em caso de divergência,
> prevalece esta revalidação.

## Resumo executivo histórico (18/05/2026)

| Camada | Status | Notas |
|---|---|---|
| **Frontend Portal** | ✅ ~96% | Praticamente tudo implementado; 1 detalhe de mensagem e 1 lembrete contextual |
| **Backend Auth (toca-auth)** | ⚠️ ~70% | Endpoints OK; erros PT-BR, validações server-side, rate limit faltam |
| **Backend Portal Data** | ✅ ~95% | Isolamento por `account_id` via JSONB signers funciona; eventos WS não conectados (gap herdado) |
| **WebSocket segurança** | 🔴 Crítico | `CheckOrigin: return true` — risco CSRF |
| **PortalAuthContext (isolamento)** | ✅ Funcional | Cookie `portal_refresh_token` separado de `refresh_token` admin |
| **OTP via WhatsApp** | ❌ Stub | Mesmo gap da Jornada 05 (WhatsApp dispatcher é Noop) |
| **OTP via Email (Supabase)** | ✅ Funcional | Delegado a Supabase + evento OTPRequestedEvent |

**Veredito**: Portal Cliente é o componente **mais maduro** da plataforma. Funciona ponta a ponta no caminho feliz (email OTP + dashboard + assinatura + pagamento). Gaps principais são segurança (CORS, rate limit), compliance (audit log de perfil) e a integração WhatsApp (já catalogada em J05).

---

## Gaps por severidade

### 🔴 ALTA — Risco de segurança

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| A1 | **CORS aberto no WebSocket** — `CheckOrigin: return true` permite qualquer origin | Backend ([toca-comm/.../websocket_handler.go:16](toca-comm/internal/api/v1/handlers/websocket_handler.go)) | 9, 14 | Validar `r.Header.Get("Origin")` contra env `PORTAL_ORIGIN` / `ADMIN_ORIGIN`. Sem isso, CSRF via WebSocket é possível (formulário malicioso em outro domínio abre WS) |

### 🟡 MÉDIA — UX, compliance ou divergência

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| M1 | **Erros PT-BR no accept-invite não mapeados** no handler | Backend ([toca-auth/.../auth_handler.go:1171-1189](toca-auth/internal/api/v1/handlers/auth_handler.go)) | 2 | Adicionar mapping conforme `accept-invite.feature`: `"invalid credentials"` → "Credenciais inválidas...", `"invitation expired"` → "Este convite já expirou.", etc. (7 traduções) |
| M2 | **UpdateMe sem validações server-side** | Backend ([toca-auth/.../auth_handler.go:552-597](toca-auth/internal/api/v1/handlers/auth_handler.go)) | 15 | Validar: firstname/lastname min 2 chars + sem dígitos (já existe no frontend Zod). Validar phone format BR. Validar email com código de confirmação conforme BDD |
| M3 | **Sem audit log para `UpdateMe`** | Backend toca-auth | 15 | Adicionar `audit.Record()` (apesar do gap geral de audit já catalogado, perfil é especialmente sensível LGPD) |
| M4 | **Sem rate limit em OTP request/verify** | Backend ([toca-auth/.../auth_handler.go:51-86](toca-auth/internal/api/v1/handlers/auth_handler.go)) | 4 | OTP request: max N/contact/hora. OTP verify: max 5 tentativas erradas antes de bloquear |
| M5 | **Rate limit ausente em endpoints `/client-portal/*`** | Backend ([toca-deal routes.go](toca-deal/internal/api/v1/routes/routes.go)) | (transversal) | Aplicar middleware throttle em uploads, criação de tickets, mensagens. Atualmente nada protege contra abuse (ex: 1000 uploads/s) |
| M6 | **PII leak risk no `RequestSignatureKey`** | Backend ([deal_handler.go:2011](toca-deal/internal/api/v1/handlers/deal_handler.go)) | 8 | Validar explicitamente que `mySigner.AccountID == callerAccountID` antes de incluir `RequestSignatureKey` no response. Hoje é segurança por obscuridade |
| M7 | **Telefone format validation ausente em UpdateMe** | Backend toca-auth | 15 | Aceitar apenas formato BR válido (regex ou libphonenumber-go) |
| M8 | **OTP code length divergente** — spec diz 8 dígitos, backend permite 6-8 | Backend toca-auth | 4 | Padronizar em 8 dígitos OU atualizar BDD para refletir 6-8 |
| M9 | **Dashboard reminder ausente para PROPOSAL stage** | Frontend ([PortalDashboard.tsx](toka/src/apps/portal/pages/PortalDashboard.tsx)) | 5 | Adicionar lembrete "Proposta disponível para análise" quando `deal.status === "PROPOSAL"`. Atualmente só mostra lembrete em ANALYSIS |

### 🟢 BAIXA — Cosmético

| # | Gap | Camada | Etapa BDD | Recomendação |
|---|---|---|---|---|
| B1 | Mensagem OTP: "Código de verificação enviado..." vs BDD "Código enviado..." | Frontend ([PortalLogin.tsx:54](toka/src/apps/portal/pages/PortalLogin.tsx)) | 4 | Remover "de verificação" para alinhar com BDD |
| B2 | Email confirmation flow mencionado no BDD não implementado | Frontend/Backend | 15 | BDD menciona "Trocar email exige confirmação por código". Decidir se implementa ou ajusta BDD |

---

## Auditoria detalhada por etapa

### Etapa 1 — Receber convite por email ✅

- **Frontend**: [AcceptInvite.tsx](toka/src/app/pages/AcceptInvite.tsx) — todos os textos alinhados com BDD ("Você foi convidado!", "Carregando convite...", "O link do convite é inválido ou já expirou.", etc.).
- **Backend**: [toca-auth/.../auth_handler.go:1147-1168](toca-auth/internal/api/v1/handlers/auth_handler.go) `GetInvitation` em `GET /api/v1/auth/invitations/:token`.
- **Schema**: `toca_auth.invitations` com `metadata JSONB` (TTL não em campo próprio).
- **Gap leve**: TTL implícito no metadata vs explícito em coluna.

### Etapa 2 — Aceitar convite ✅⚠️

- **Frontend**: campos `Nome / Sobrenome / Senha` quando `!isRegistered`, apenas `Senha` quando `isRegistered`. Toast e erros mapeados corretamente.
- **Backend**: [auth_handler.go:1171-1189](toca-auth/internal/api/v1/handlers/auth_handler.go) `AcceptPublicInvitation` em `POST /api/v1/auth/invitations/:token/accept`.
- **Gap (M1)**: Backend retorna mensagens genéricas; frontend faz mapping local. Ideal seria backend retornar códigos i18n consistentes para 7 cenários do BDD.

### Etapa 3 — Detecção cliente → redirect ✅

- **Frontend**: [AuthContext.tsx:67-78](toka/src/app/context/AuthContext.tsx) — guard `userData?.functional_role === 'cliente'` + `window.location.href = '/portal/login'` + `BroadcastChannel` para sincronizar abas.
- **Backend**: `functional_role = "cliente"` setado em invite acceptance e OTP verify.

### Etapa 4 — Login Portal via OTP ✅⚠️

- **Frontend**: [PortalLogin.tsx](toka/src/apps/portal/pages/PortalLogin.tsx) — métodos E-mail/WhatsApp, 8 dígitos em 2 grupos de 4, auto-submit, cooldown 30s, todas as mensagens corretas.
- **Backend**:
  - Request: [auth_service.go:415-447](toca-auth/internal/service/auth_service.go) delega a `supabaseAuth.GenerateEmailOTP()` ou `SendOTP()`. Para email, publica `OTPRequestedEvent` (toca-comm consome).
  - Verify: [auth_service.go:449-512](toca-auth/internal/service/auth_service.go) valida via `supabaseAuth.VerifyOTP()`. Cria account automaticamente com `functional_role="cliente"` se não existir.
- **Gap (B1)**: Mensagem "Código de verificação enviado..." vs BDD "Código enviado...".
- **Gap (M4)**: Sem rate limit (brute force OTP possível).
- **Gap (M8)**: Backend aceita 6-8 dígitos; BDD especifica 8.
- **Gap (WhatsApp)**: WhatsApp dispatcher é Noop (já catalogado em J05).

### Etapa 5 — PortalAuthContext isolamento ✅

- **Frontend**: [PortalAuthContext.tsx](toka/src/apps/portal/context/PortalAuthContext.tsx) — contexto separado, `setPortalAccessToken()`, `performLogout()` limpa antes do redirect.
- **Backend**: Cookie `portal_refresh_token` separado do admin (`refresh_token`). Função `respondWithTokens` com flag `isPortal` decide cookie correto. SameSite + Secure configurados.

### Etapa 6 — Dashboard Portal ✅⚠️

- **Frontend**: [PortalDashboard.tsx](toka/src/apps/portal/pages/PortalDashboard.tsx) — saudação personalizada, DealStageStepper, DealSwitcher, ações primárias dinâmicas via `getPrimaryActionLabel()` (PROPOSAL→"Ver proposta", ANALYSIS→"Enviar documentos", CONTRACT→"Assinar contrato").
- **Gap (M9)**: Lembrete contextual aparece para ANALYSIS ("X documento pendente") mas **falta para PROPOSAL** ("Proposta disponível para análise").

### Etapa 7 — Aceitar proposta ✅

- **Frontend**: [PortalDealDetail.tsx:238-246](toka/src/apps/portal/pages/PortalDealDetail.tsx) chama `portalService.acceptProposal()`, toast correto, evento WS conectado.
- **Backend**: [deal_handler.go:1848](toca-deal/internal/api/v1/handlers/deal_handler.go) `AcceptMyDealProposal` em `POST /client-portal/deals/:id/proposals/:proposalId/accept`. Valida party primária + representação + role.
- **Gap herdado**: `proposal_update` evento gerado mas não retransmitido via WebSocket (gap J01 A6).

### Etapa 8 — Upload de documentos ✅

- **Frontend**: [PortalDealDetail.tsx:213](toka/src/apps/portal/pages/PortalDealDetail.tsx) chama `uploadChecklistItem()`, FileDropzone, status transitions, toast.
- **Backend**:
  - [deal_handler.go:2289](toca-deal/internal/api/v1/handlers/deal_handler.go) `UploadMyChecklistItem`
  - Também há `GetMyChecklistItemUploadURL` para presigned URLs
  - Storage: Supabase Storage (presumido)
- **Gap herdado**: `ClientDocumentUploadedEvent` publicado mas não retransmitido via WS.

### Etapa 9 — Assinatura via ClicksignWidget ✅⚠️

- **Frontend**: `ClientSignaturePanel + ClicksignWidget` renderizado quando `signerKey` presente.
- **Backend**: [deal_handler.go:1953-2011](toca-deal/internal/api/v1/handlers/deal_handler.go) `GetMyDealSignature` em `GET /client-portal/deals/:id/signature`. Filtra PII de outros signers; retorna `RequestSignatureKey` apenas para o signer atual.
- **Gap (M6)**: `RequestSignatureKey` pode vazar para outro signer se a lógica de filtro falhar (segurança por obscuridade). Validar explicitamente `mySigner.AccountID == callerAccountID`.

### Etapa 10-11 — PortalFinance + PIX ✅

- **Frontend**: [PortalFinance.tsx](toka/src/apps/portal/pages/PortalFinance.tsx) — card escuro, valor 36px bold, dias, botões "Pagar via PIX" + "Ver boleto" via `openPayment(payment_url)`.
- **Backend**: `GET /client-portal/charges` com filtros. Webhook PIX é gap conhecido (J01 M3).

### Etapa 12 — Cliente acompanha histórico ✅

- **Frontend**: filtros Em aberto / Pagos / Todos, badge PAID verde, botão "2ª via".

### Etapa 13 — Abrir chamado pelo portal ✅

- **Frontend**: [PortalChamados.tsx](toka/src/apps/portal/pages/PortalChamados.tsx) com tabs Suporte/Manutenção/Financeiro.
- **Backend**: `POST /client-portal/deals/:id/tickets` em [deal_handler.go:2675](toca-deal/internal/api/v1/handlers/deal_handler.go) `CreateMyDealTicket`. Publica `ClientTicketCreatedEvent`.
- **Gap herdado**: `ticket_update` + `ticket_comment` sem publishers WS (J01 A6).

### Etapa 14 — Conversar com a imobiliária ✅

- **Frontend**: [PortalMessages.tsx](toka/src/apps/portal/pages/PortalMessages.tsx) com canais vinculados, composer com status "Enviando..."/"Entregue".
- **Backend**: Hub em toca-comm gerencia (mas com risco de CORS — gap A1).

### Etapa 15 — Atualizar perfil ✅⚠️

- **Frontend**: [PortalProfile.tsx](toka/src/apps/portal/pages/PortalProfile.tsx) — botão "Editar dados", Zod local (firstname min 2, sem dígitos), `PATCH /auth/me`, toast.
- **Backend**: [auth_handler.go:552-597](toca-auth/internal/api/v1/handlers/auth_handler.go) `UpdateMe` em `PATCH /api/v1/auth/me`.
- **Gap (M2)**: Backend NÃO valida server-side (frontend Zod só).
- **Gap (M3)**: Sem audit log da mudança de perfil.
- **Gap (M7)**: Telefone format não validado backend.
- **Gap (B2)**: Email confirmation flow mencionado no BDD não implementado.

---

## Aspectos transversais

### WebSocket / Segurança ⚠️

| Item | Status |
|---|---|
| Auth via JWT | ✅ |
| Filtro por `(tenantID, userID)` | ✅ |
| CORS / Origin check | ❌ A1 (CSRF risk) |
| Eventos do portal conectados | ⚠️ Gap herdado J01 A6 |
| Deal-specific event filtering | 🟢 BAIXO — frontend filtra por deal_id |

### Rate Limiting / Abuse Protection ❌

- Métrica `rate_limit_rejected_total` existe ([metrics.go:397](pkg/metrics/metrics.go)) mas sem middleware aplicado.
- Endpoints críticos sem proteção: `UploadMyChecklistItem`, `CreateMyDealTicket`, `POST /auth/otp/request` e `verify`.
- **Recomendação**: middleware como `github.com/ulule/limiter` em rotas do portal e em OTP.

### Schema toca-auth

| Tabela | Status | Notas |
|---|---|---|
| `toca_auth.accounts` | ✅ | metadata JSONB com individual data |
| `toca_auth.credentials` | ✅ | email + password_hash |
| `toca_auth.invitations` | ✅ | TTL em metadata (poderia ser coluna explícita) |
| `toca_auth.otp_codes` | ❌ Não existe | OTP delegado a Supabase |
| `toca_auth.sessions` | ⚠️ | Redis em vez de tabela |
| `toca_auth.user_preferences` | ✅ | metadata JSONB |

---

## Plano de correção sugerido

### Sprint 0 — Segurança imediata (1-2 dias)

1. **A1**: Fix `CheckOrigin` no WebSocket — validar contra env var `PORTAL_ORIGIN` / `ADMIN_ORIGIN`. Crítico antes de produção.

### Sprint 1 — Rate limit e validações server-side (1 semana)

2. **M4 + M5**: Aplicar middleware rate limit em `/auth/otp/*` (request: N/contact/hora; verify: max 5 tentativas) e `/client-portal/*` (uploads, tickets, mensagens).
3. **M2 + M7**: Adicionar validações server-side em `UpdateMe` (firstname/lastname min 2 + sem dígitos, phone format BR).
4. **M3**: Adicionar `audit.Record()` em `UpdateMe` (LGPD-sensible).

### Sprint 2 — UX e mensagens (3-5 dias)

5. **M9**: Lembrete "Proposta disponível para análise" no Dashboard quando PROPOSAL stage.
6. **B1**: Ajustar mensagem OTP no PortalLogin.
7. **M1**: Mapear 7 erros PT-BR no backend accept-invite (ou retornar códigos i18n).
8. **M8**: Padronizar OTP em 8 dígitos no backend (ou atualizar BDD).
9. **B2**: Decidir se implementa email confirmation flow ou atualiza BDD.

### Sprint 3 — Segurança fina (3-5 dias)

10. **M6**: Adicionar validação explícita `mySigner.AccountID == callerAccountID` no `GetMyDealSignature`.

### Gaps herdados (cobertos em outras auditorias)

- **WhatsApp dispatcher** — Já catalogado em J05 (Sprint 1 do roadmap global).
- **Eventos `proposal_update` / `signature_update` / `document_uploaded` / `ticket_update` no WS** — Já catalogado em J01 (Sprint 4 do roadmap global).
- **Audit trail handlers** — Já catalogado em J01 (Sprint 3 do roadmap global).

---

## Comparação cross-jornada

| Aspecto | Jornada 01 | Jornada 02 | Jornada 05 | Jornada 07 |
|---|---|---|---|---|
| Frontend ~ % | 70% | 70% | 80% (2 bugs) | **96%** |
| Backend ~ % | 67% | 60% | 60% | **80%** (auth 70%, portal 95%) |
| Bugs críticos | 0 | 0 | 2 | 0 |
| Riscos de segurança | (gap audit) | — | — | **CORS aberto** |
| Caminho feliz E2E | ✅ com workarounds | ❌ | ✅ (rental) | **✅** |

A Jornada 07 é a **mais madura** do produto até agora. Maturidade reflete a estratégia produto-first focada na experiência do cliente final.

---

## Próximos passos sugeridos

1. **Fix A1 (CORS WebSocket) imediatamente** — risco de segurança em produção.
2. **Implementar rate limit em OTP e endpoints portal** — abuse protection.
3. **Adicionar validações server-side em UpdateMe** — defense in depth.
4. **Continuar auditoria**:
   - **Jornada 04 (Vistoria + Distrato)** — checklist por cômodo, caução.
   - **Jornada 06 (Cross-canal)** — WebSocket + ticket flow (parcialmente coberto).
   - **Jornada 03 (Roleta)** — pools, SLA, qualificação.

---

## Anexos

- BDD: [07-portal-cliente-completo.feature](./07-portal-cliente-completo.feature)
- Auditorias anteriores: [VALIDATION-01](./VALIDATION-01-captacao-a-locacao.md), [VALIDATION-02](./VALIDATION-02-compra-venda.md), [VALIDATION-05](./VALIDATION-05-inadimplencia.md)
- WebSocket handler (risco CORS): [toca-comm/internal/api/v1/handlers/websocket_handler.go](../../toca-comm/internal/api/v1/handlers/websocket_handler.go)
- Auth handler: [toca-auth/internal/api/v1/handlers/auth_handler.go](../../toca-auth/internal/api/v1/handlers/auth_handler.go)
- Deal handler (portal endpoints): [toca-deal/internal/api/v1/handlers/deal_handler.go](../../toca-deal/internal/api/v1/handlers/deal_handler.go)
- PortalAuthContext: [toka/src/apps/portal/context/PortalAuthContext.tsx](../../../toka/src/apps/portal/context/PortalAuthContext.tsx)
- AcceptInvite: [toka/src/app/pages/AcceptInvite.tsx](../../toka/src/app/pages/AcceptInvite.tsx)
- PortalLogin: [toka/src/apps/portal/pages/PortalLogin.tsx](../../../toka/src/apps/portal/pages/PortalLogin.tsx)
- PortalProfile: [toka/src/apps/portal/pages/PortalProfile.tsx](../../../toka/src/apps/portal/pages/PortalProfile.tsx)
