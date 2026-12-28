# Unify and Secure Client Portal Invite/Login Flow

> **Status:** referência histórica parcialmente implementada; confirme o estado canônico em `docs/TODO.md` e no código atual.

## Context

O portal do cliente hoje tem **dois caminhos divergentes** para o mesmo fluxo, e ambos têm problemas:

1. **CRM de Leads** — botão "Convidar para Portal" em [LeadDetails.tsx:257](toka/src/app/pages/LeadDetails.tsx:257) envia e-mail automático, **mas o link está quebrado**: o código monta `PORTAL_URL + "/portal/login"` onde `PORTAL_URL` tem default `https://portal.suitee.com` (domínio-subdomínio). Isso gera `https://portal.suitee.com/portal/login?email=...`, host que não existe. O e-mail é enviado com sucesso pelo Resend, mas o cliente clica em um link morto.
2. **Esteira Digital** — na aba Documentação ([EsteiraDealDetails.tsx:459](toka/src/app/components/EsteiraDealDetails.tsx:459)) só existe "Copiar Link de Acesso", que gera `${window.location.origin}/portal/deals/${id}` — URL correta, mas **sem envio automático por e-mail**. O corretor copia e envia por WhatsApp/outros canais. Na aba Contrato ([EsteiraDealDetails.tsx:1645-1652](toka/src/app/components/EsteiraDealDetails.tsx:1645)) já existe um "Convidar para Portal" por signatário chamando o backend correto, mas sem feedback visual (toast).
3. **Falha de segurança no OTP** — [auth\_service.go:583-626](toca-auth/internal/service/auth_service.go:583) `VerifyOTP` chama `EnsureClientAccount` silenciosamente, criando uma conta nova para qualquer e-mail que receba um OTP. Ou seja, **qualquer pessoa pode se auto-cadastrar como cliente** digitando um e-mail arbitrário e confirmando o código que chegou nele. Além disso, `RequestOTP` ([auth\_service.go:543-581](toca-auth/internal/service/auth_service.go:543)) não valida se o contato está cadastrado antes de gerar o código.

**Descoberta relevante:** a arquitetura de backend já é unificada — `InviteClient` ([lead\_service.go:202-295](toca-crm/internal/service/lead_service.go:202)) e `InviteSigner` ([deal\_service.go:1158-1265](toca-deal/internal/services/deal_service.go:1158)) publicam o mesmo `ClientInvitedEvent` (`auth.client.invited`) consumido por [auth\_event\_handler.go:115-134](toca-comm/internal/service/auth_event_handler.go:115), que chama `SendClientInvitationEmail` em [email\_service.go:112-145](toca-comm/internal/service/email_service.go:112). A isolamento de sessão (cookies separados `portal_refresh_token` vs `refresh_token`, contextos React separados, axios instance separado) também já é correto. **O problema é cosmético (URL), UX (falta CTA de envio) e segurança (auto-cadastro via OTP).**

**Intended outcome:** um único fluxo consistente — qualquer CTA de convite (CRM ou esteira) dispara o mesmo `/leads/:id/invite`, envia o mesmo e-mail com URL correta (`${FRONTEND_URL}/portal/login?email=...`), e o cliente só consegue logar via OTP se já foi formalmente convidado por um usuário da equipe.

***

## Part 1 — Corrigir a URL do e-mail de convite

**Decisão:** aposentar `PORTAL_URL`, reusar `FRONTEND_URL` (já existe, já está no [.env.example:19](.env.example:19), [docker-compose.yml:168,361,485](docker-compose.yml:168), e em prod [docker-compose.prod.yml:210,252,377](docker-compose.prod.yml:210) aponta para `https://app.suitee.com.br` — o domínio correto do app onde a rota `/portal/login` é servida). Não criar env var nova; zero migração.

### Arquivos

**[pkg/config/config.go:26-30, 101-105](pkg/config/config.go:26)**

Trocar o campo `PortalURL` do `EmailConfig` por `FrontendURL`, mantendo `PortalURL` como alias deprecated:

```go
type EmailConfig struct {
    ResendAPIKey string
    FromAddress  string
    FrontendURL  string // Base URL do app web; rotas do portal são /portal/*.
    PortalURL    string // DEPRECATED: use FrontendURL. Mantido como fallback durante a transição.
}
```

```go
Email: EmailConfig{
    ResendAPIKey: GetEnv("RESEND_API_KEY", ""),
    FromAddress:  GetEnv("EMAIL_FROM", "update@suitee.com.br"),
    FrontendURL:  GetEnv("FRONTEND_URL", "http://localhost:5173"),
    PortalURL:    GetEnv("PORTAL_URL", ""), // legado; sem default
},
```

**[toca-comm/internal/service/email\_service.go:111-145](toca-comm/internal/service/email_service.go:111)**

Reescrever `SendClientInvitationEmail` removendo o fallback hardcoded `"https://app.suitee.com.br"` (causa silenciosa do bug) e preferindo `FRONTEND_URL`:

```go
func (s *EmailService) SendClientInvitationEmail(ctx context.Context, to, name string) error {
    base := strings.TrimRight(s.resolvePortalBase(), "/")
    if base == "" {
        logger.Error("FRONTEND_URL not configured; cannot build portal invite link")
        return fmt.Errorf("FRONTEND_URL not configured")
    }
    portalURL := base + "/portal/login?email=" + url.QueryEscape(to)
    // ...resto igual (buildEmailHTML + Resend.Send)...
}

func (s *EmailService) resolvePortalBase() string {
    if v := os.Getenv("FRONTEND_URL"); v != "" {
        return v
    }
    if s.cfg.FrontendURL != "" {
        return s.cfg.FrontendURL
    }
    // Legacy fallback — emite warning, sem append de path.
    if v := os.Getenv("PORTAL_URL"); v != "" {
        logger.Warn("PORTAL_URL is deprecated; use FRONTEND_URL")
        return v
    }
    if s.cfg.PortalURL != "" {
        logger.Warn("EmailConfig.PortalURL is deprecated; use FrontendURL")
        return s.cfg.PortalURL
    }
    return ""
}
```

Nota importante: manter `?email=...` como pre-fill (não adicionar token de uso único no link) — a segurança vem do OTP + registro obrigatório (Parte 3), não do URL. Link sem token é mais simples e idempotente para reenvio.

**[.env.example:42-46](.env.example:42)**

Substituir o bloco `PORTAL_URL=https://portal.suitee.com` por um comentário de deprecation:

```
# Portal invitation emails are built as {FRONTEND_URL}/portal/login?email=...
# O portal é servido na mesma origem do app principal.
# PORTAL_URL está DEPRECADO. Defina FRONTEND_URL acima.
# PORTAL_URL=
```

**<docker-compose.yml:362>**

Remover `- PORTAL_URL=${PORTAL_URL}` do bloco `toca-comm`. `FRONTEND_URL` já está passando na linha 361. Manter `docker-compose.prod.yml` como está (já usa `FRONTEND_URL` corretamente).

***

## Part 2 — CTA de "Enviar Convite por E-mail" sempre visível no esteira

**Decisão:** em vez de duplicar o CTA dentro de cada um dos 4 componentes de aba (`TabProposta`, `TabDocumentacao`, `TabAnalise`, `TabContrato`), colocar **um único botão no cabeçalho do** **`EsteiraDealDetails`** (sempre visível, acima das abas). Isso atende ao pedido de "CTA em todas as abas" com um único ponto de código e evita estado duplicado.

O botão reusa o endpoint existente `POST /api/v1/leads/:id/invite`, que é exatamente o mesmo fluxo do CRM — aponta para o mesmo `ensure-client` + `ClientInvitedEvent` + e-mail. O ID do lead vem de `dealDetails.customer_id` (campo `CustomerID` do deal, definido como "Buyer or Tenant (Lead/Client ID)" em [deal.go:56](toca-deal/internal/domain/deal/deal.go:56) e já usado como lead ID em [EsteiraDealDetails.tsx:801-802](toka/src/app/components/EsteiraDealDetails.tsx:801) via `leadService.getById(dealDetails.customer_id)`).

### Arquivos

**[toka/src/app/components/EsteiraDealDetails.tsx](toka/src/app/components/EsteiraDealDetails.tsx)**

1. Importar `inviteClient` do `useCRM()` no componente `EsteiraDealDetails` (já existe em `lead.service.ts:293` e provavelmente exposto no `CRMContext`; confirmar/adicionar).
2. Criar handler `handleSendPortalInvite` no componente raiz:
   ```tsx
   const [isInviting, setIsInviting] = useState(false);
   const handleSendPortalInvite = async () => {
     if (!dealDetails?.customer_id) {
       toast.error("Associe um cliente/lead ao negócio antes de enviar o convite.");
       return;
     }
     setIsInviting(true);
     try {
       await leadService.inviteClient(dealDetails.customer_id);
       toast.success("Convite enviado por e-mail para o cliente.");
     } catch (error: any) {
       const msg = error?.response?.data?.message || error?.response?.data?.error || "Falha ao enviar o convite.";
       toast.error(msg);
     } finally {
       setIsInviting(false);
     }
   };
   ```
3. Renderizar o botão no cabeçalho (junto ao bloco que mostra `dealDetails?.customer_id` em [EsteiraDealDetails.tsx:152](toka/src/app/components/EsteiraDealDetails.tsx:152)), sempre que `dealDetails?.customer_id` estiver presente. Label: "Enviar Convite por E-mail", ícone `Mail`, disabled quando `isInviting`.
4. Adicionar cooldown client-side de 60s para evitar double-click acidental (basta guardar `lastInviteAt` e bloquear se `Date.now() - lastInviteAt < 60000`).
5. **Manter** o bloco de "Copiar Link de Acesso" em `TabDocumentacao` ([linhas 447-490](toka/src/app/components/EsteiraDealDetails.tsx:447)) inalterado — é fallback útil para WhatsApp.

**[toka/src/app/context/CRMContext.tsx](toka/src/app/context/CRMContext.tsx)**

Expor `inviteClient` no contexto (se não estiver), seguindo o padrão de `inviteSigner` já exposto em \~linhas 1926-1929. Importar de `lead.service.ts`.

**Aba Contrato — toast feedback no botão existente**

No `TabContrato` ([linha 1645-1652](toka/src/app/components/EsteiraDealDetails.tsx:1645)), o botão "Convidar para Portal" por signatário chama `useCRM().inviteSigner` mas não mostra feedback. Adicionar try/catch com toast idêntico ao `handleSendPortalInvite` acima (padrão alinhado ao de [LeadDetails.tsx:258-270](toka/src/app/pages/LeadDetails.tsx:258)).

### Por que o CTA no cabeçalho e não em cada aba?

- Atende ao pedido ("em todas as abas") com um único ponto de código
- Evita duplicação de handler/estado por aba
- O CTA do header convida o **cliente principal do deal** (via `customer_id` → lead). O CTA por signatário em `TabContrato` continua existindo porque signatários podem ser diferentes do cliente principal (co-compradores, fiadores) — semântica distinta
- Consistência: LeadDetails.tsx tem o botão no header; o esteira passa a ter o mesmo padrão

***

## Part 3 — Exigir cadastro prévio para login OTP (segurança)

**Decisão:** OTP só é emitido e válido para contatos que já existem no banco. A única forma de criar um cliente passa a ser o endpoint interno `POST /auth/internal/accounts/ensure-client` (protegido por `X-Internal-Key`, chamado somente por `InviteClient` e `InviteSigner` — ou seja, só staff autenticado cria clientes).

**Resposta neutra** (escolha confirmada): quando o e-mail não está cadastrado, `RequestOTP` retorna sucesso sem enviar e-mail algum, e `VerifyOTP` sempre retorna `"invalid or expired code"` para qualquer falha (código errado, expirado, conta inexistente, conta deletada). Isso impede enumeração de clientes cadastrados via probing do endpoint.

### Arquivos

**[toca-auth/internal/domain/account/repository.go](toca-auth/internal/domain/account/repository.go)** — adicionar método à interface:

```go
GetByIndividualPhone(ctx context.Context, phone string) (*Account, error)
```

**[toca-auth/internal/repository/account\_repository.go](toca-auth/internal/repository/account_repository.go)** — implementar:

```go
func (r *accountRepository) GetByIndividualPhone(ctx context.Context, phone string) (*account.Account, error) {
    if phone == "" {
        return nil, nil
    }
    normalized := normalizePhone(phone)
    filter := bson.M{
        "type":             account.AccountTypeIndividual,
        "individual.phone": normalized,
    }
    var acc account.Account
    err := r.collection.FindOne(ctx, filter).Decode(&acc)
    if err != nil {
        if errors.Is(err, mongo.ErrNoDocuments) {
            return nil, nil
        }
        return nil, fmt.Errorf("failed to get account by individual phone: %w", err)
    }
    return &acc, nil
}
```

E uma função `normalizePhone` (digits-only + `+` leading se presente) aplicada tanto na escrita (em `EnsureClientAccount` na linha [auth\_service.go:644](toca-auth/internal/service/auth_service.go:644)) quanto na leitura, para garantir match.

**[toca-auth/internal/service/auth\_service.go:543-626](toca-auth/internal/service/auth_service.go:543)** — reescrever `RequestOTP`, `VerifyOTP` e adicionar `lookupClientByContact`:

```go
// lookupClientByContact retorna o account se o contato (email ou phone)
// está cadastrado. (nil, nil) se não existe.
func (s *AuthService) lookupClientByContact(ctx context.Context, contact string) (*account.Account, error) {
    if strings.Contains(contact, "@") {
        cred, err := s.credentialRepo.GetByEmail(ctx, contact)
        if err != nil || cred == nil {
            return nil, err
        }
        return s.accountRepo.GetByID(ctx, cred.AccountID)
    }
    return s.accountRepo.GetByIndividualPhone(ctx, contact)
}

func (s *AuthService) RequestOTP(ctx context.Context, contact, method string) error {
    if s.redis == nil {
        return errors.New("redis is not available, cannot process OTP")
    }

    // Rate limit antes da lookup — protege contra enumeração por timing/volume.
    rlKey := fmt.Sprintf("otp:rate_limit:%s", contact)
    if exists, _ := s.redis.Exists(ctx, rlKey); exists {
        return errors.New("please wait before requesting another code")
    }
    _ = s.redis.Set(ctx, rlKey, "1", 1*time.Minute)

    acc, err := s.lookupClientByContact(ctx, contact)
    if err != nil {
        logger.Error("failed to look up contact for OTP", "error", err)
        return errors.New("failed to process request")
    }
    if acc == nil {
        // Sucesso neutro — não vaza existência do contato. E-mail NÃO é enviado.
        logger.Info("OTP requested for unregistered contact, silently dropped", "method", method)
        return nil
    }

    codeBytes := make([]byte, 3)
    _, _ = rand.Read(codeBytes)
    code := fmt.Sprintf("%06d", int(codeBytes[0])<<16|int(codeBytes[1])<<8|int(codeBytes[2]))
    code = code[len(code)-6:]

    otpKey := fmt.Sprintf("otp:client:%s", contact)
    if err := s.redis.Set(ctx, otpKey, code, 10*time.Minute); err != nil {
        return fmt.Errorf("failed to store OTP: %w", err)
    }

    event := domainEvents.OTPRequestedEvent{Contact: contact, Method: method, Code: code}
    if s.eventBus == nil {
        return errors.New("event bus unavailable, cannot deliver OTP")
    }
    return s.eventBus.Publish(ctx, event)
}

func (s *AuthService) VerifyOTP(ctx context.Context, contact, code string) (*auth.TokenPair, error) {
    if s.redis == nil {
        return nil, errors.New("redis is not available")
    }

    otpKey := fmt.Sprintf("otp:client:%s", contact)
    storedCode, err := s.redis.Get(ctx, otpKey)
    if err != nil || storedCode == "" || storedCode != code {
        return nil, errors.New("invalid or expired code")
    }
    _ = s.redis.Delete(ctx, otpKey)

    // Nunca cria conta — só autentica contato pré-cadastrado.
    acc, err := s.lookupClientByContact(ctx, contact)
    if err != nil || acc == nil || acc.Individual == nil {
        logger.Warn("OTP verified but account not found (possible race)", "contact", contact)
        return nil, errors.New("invalid or expired code")
    }

    return s.GenerateTokenPair(
        acc.ID,
        contact,
        acc.Individual.FullName,
        acc.Individual.AvatarURL,
        "user",
        "",
        "cliente",
        string(acc.Type),
        "",
    )
}
```

**Pontos-chave:**

- `EnsureClientAccount` ([auth\_service.go:628-671](toca-auth/internal/service/auth_service.go:628)) **não é removida** — continua sendo chamada pelo endpoint interno `/auth/internal/accounts/ensure-client` que só `InviteClient` e `InviteSigner` acessam (via `X-Internal-Key`). Staff continua criando contas normalmente.
- Todas as mensagens de erro em `VerifyOTP` são idênticas (`"invalid or expired code"`) — zero vazamento.
- Rate limit aplicado **antes** do lookup → atacante probing emails desconhecidos sofre a mesma latência e cap que probing de emails conhecidos.
- Clientes já criados pelo fluxo antigo (auto-cadastro via OTP pré-fix) **continuam funcionando** — estão nos repositórios `accounts`/`credentials` e serão encontrados por `lookupClientByContact`. Sem migração.

### Handler — nenhum ajuste necessário

[auth\_handler.go:48-66](toca-auth/internal/api/v1/handlers/auth_handler.go:48) `RequestOTP` mapeia qualquer erro do service para 400; sucesso (inclusive o caso "não cadastrado silenciosamente descartado") vira 200. Exatamente o comportamento desejado.

[auth\_handler.go:68-87](toca-auth/internal/api/v1/handlers/auth_handler.go:68) `VerifyOTP` mapeia erros para 401 com a mensagem do service — passa a ser sempre `"invalid or expired code"`.

### UX complementar

Em [PortalLogin.tsx](toka/src/apps/portal/pages/PortalLogin.tsx), adicionar texto de ajuda discreto abaixo do campo de e-mail: *"Apenas clientes convidados pela imobiliária recebem acesso. Se você não recebeu o código, entre em contato."* — para reduzir a frustração de usuários que digitaram errado sem expor se o e-mail existe ou não.

***

## Critical Files

| Arquivo                                                                                                     | Mudança                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| [pkg/config/config.go](pkg/config/config.go)                                                                | Adicionar `FrontendURL` em `EmailConfig`, manter `PortalURL` como deprecated                                                               |
| [toca-comm/internal/service/email\_service.go](toca-comm/internal/service/email_service.go)                 | Reescrever `SendClientInvitationEmail` + novo helper `resolvePortalBase`; remover fallback hardcoded                                       |
| [.env.example](.env.example)                                                                                | Deprecar `PORTAL_URL` com comentário                                                                                                       |
| [docker-compose.yml](docker-compose.yml)                                                                    | Remover `- PORTAL_URL=${PORTAL_URL}` de `toca-comm` (linha 362)                                                                            |
| [toca-auth/internal/domain/account/repository.go](toca-auth/internal/domain/account/repository.go)          | Adicionar `GetByIndividualPhone` à interface                                                                                               |
| [toca-auth/internal/repository/account\_repository.go](toca-auth/internal/repository/account_repository.go) | Implementar `GetByIndividualPhone` com normalização de telefone                                                                            |
| [toca-auth/internal/service/auth\_service.go](toca-auth/internal/service/auth_service.go)                   | Reescrever `RequestOTP` (543-581) e `VerifyOTP` (583-626); novo `lookupClientByContact`; aplicar `normalizePhone` em `EnsureClientAccount` |
| [toca-auth/internal/service/auth\_service\_test.go](toca-auth/internal/service/auth_service_test.go)        | **Novo** — testes unitários (ver seção de verificação)                                                                                     |
| [toka/src/app/components/EsteiraDealDetails.tsx](toka/src/app/components/EsteiraDealDetails.tsx)            | CTA "Enviar Convite por E-mail" no header; toast no botão por signatário em `TabContrato`                                                  |
| [toka/src/app/context/CRMContext.tsx](toka/src/app/context/CRMContext.tsx)                                  | Expor `inviteClient` via contexto (se ainda não expuser)                                                                                   |
| [toka/src/apps/portal/pages/PortalLogin.tsx](toka/src/apps/portal/pages/PortalLogin.tsx)                                    | Texto de ajuda abaixo do campo de e-mail                                                                                                   |

## Reused (não modificados)

- [toca-crm/internal/service/lead\_service.go:202-295](toca-crm/internal/service/lead_service.go:202) `InviteClient` — reutilizado pelo CTA do esteira via `POST /leads/:id/invite`
- [toca-deal/internal/services/deal\_service.go:1158-1265](toca-deal/internal/services/deal_service.go:1158) `InviteSigner` — continua atendendo convite por signatário no `TabContrato`
- [toca-comm/internal/service/auth\_event\_handler.go:115-134](toca-comm/internal/service/auth_event_handler.go:115) `HandleClientInvited` — continua como subscriber único
- Isolamento de sessão ([portal-api.ts](toka/src/apps/portal/services/portal-api.ts), [PortalAuthContext.tsx](toka/src/apps/portal/context/PortalAuthContext.tsx), cookie `portal_refresh_token`) — já correto

## Fora de escopo (follow-up PR)

- Extrair `pkg/invites` como helper compartilhado entre `lead_service.go` e `deal_service.go` (\~90 linhas duplicadas)
- Unificar as 3 declarações de `ClientInvitedEvent` ([lead\_service.go:188](toca-crm/internal/service/lead_service.go:188), [deal\_service.go:1143](toca-deal/internal/services/deal_service.go:1143), [auth\_event\_handler.go:115](toca-comm/internal/service/auth_event_handler.go:115))
- Implementar OTP por WhatsApp (comm só tem stub em [auth\_event\_handler.go:110-111](toca-comm/internal/service/auth_event_handler.go:110))
- Audit log de tentativas de OTP / invites

***

## Verification

### Testes unitários (novos)

**[toca-auth/internal/service/auth\_service\_test.go](toca-auth/internal/service/auth_service_test.go)** — usar miniredis + fakes dos repositórios:

1. `RequestOTP` com e-mail cadastrado → código armazenado, evento publicado
2. `RequestOTP` com e-mail NÃO cadastrado → retorno `nil`, nenhum código no Redis, nenhum evento
3. `RequestOTP` sob rate limit → erro, rate limit aplicado igualmente para cadastrados e não cadastrados
4. `RequestOTP` com telefone cadastrado → usa `GetByIndividualPhone`, armazena código
5. `VerifyOTP` código válido + conta cadastrada → `TokenPair` retornado, OTP removido
6. `VerifyOTP` código válido + conta deletada entre `RequestOTP` e `VerifyOTP` → erro neutro `"invalid or expired code"`
7. `VerifyOTP` código errado → erro neutro, OTP permanece no Redis (não consumido)
8. `VerifyOTP` **nunca** chama `EnsureClientAccount` (assert via mock spy)
9. `normalizePhone("(11) 98765-4321")` === `normalizePhone("11987654321")` (idempotência)

### Teste manual end-to-end

Pré-requisitos: stack rodando via `docker compose up -d`. Verificar que `toca-comm` loga `FRONTEND_URL=http://localhost:5173` no startup. `RESEND_API_KEY` precisa estar configurado OU usar Mailhog (`docker run -p 1025:1025 -p 8025:8025 mailhog/mailhog` e apontar Resend para ele, ou stub do client em desenvolvimento).

**Cenário A — Convite via CRM (fluxo antigo agora corrigido):**

1. Logar no admin em `http://localhost:5173`
2. Abrir um lead, clicar "Convidar para Portal"
3. Confirmar evento `auth.client.invited` no RabbitMQ (UI em `:15672`)
4. Abrir Mailhog em `:8025` → e-mail recebido com CTA apontando para `http://localhost:5173/portal/login?email=<email-do-lead>`
5. Clicar no link em aba anônima → `PortalLogin` pré-preenche o e-mail
6. Clicar "Enviar Código" → receber OTP no Mailhog
7. Digitar código → autenticado, redirecionado para `/portal`
8. Em paralelo, na aba normal (staff logado), confirmar que a sessão de admin continua válida (cookies isolados)

**Cenário B — Convite via Esteira (novo CTA):**

1. Abrir um deal no esteira (qualquer aba)
2. Clicar no novo botão "Enviar Convite por E-mail" no cabeçalho → toast de sucesso
3. Confirmar mesmo e-mail em Mailhog com o mesmo link `FRONTEND_URL/portal/login?email=...`
4. Navegar entre as 4 abas — o botão permanece visível
5. Na aba Contrato, clicar "Convidar para Portal" em um signatário PENDING → toast de sucesso; e-mail individual chega no Mailhog

**Cenário C — Segurança (registro obrigatório):**

1. Abrir `/portal/login` em aba anônima
2. Digitar e-mail **não cadastrado** (`random@example.com`) → "Enviar Código" responde 200 sem erro
3. Confirmar em Mailhog que **nenhum e-mail** foi enviado
4. Tentar digitar qualquer código no campo de OTP → erro neutro "código inválido ou expirado"
5. Rate limit: tentar `POST /auth/otp/request` 2x em menos de 1 minuto com qualquer e-mail → segundo request bloqueado com "please wait before requesting another code"

**Cenário D — Regressão URL antiga:**

1. Unset `FRONTEND_URL` no ambiente, unset `PORTAL_URL` também
2. Disparar convite → log de erro "FRONTEND\_URL not configured", nenhum e-mail enviado (falha alta, não silenciosa)
3. Setar `PORTAL_URL=https://app.suitee.com.br` (legacy válido) → funciona com warning no log
4. Setar `FRONTEND_URL=https://app.suitee.com.br` → funciona sem warning (caminho preferido)

### Risco / migração

- **Contas auto-criadas antes do fix**: continuam logando normalmente (estão nos repositórios, são encontradas por `lookupClientByContact`). Sem limpeza necessária.
- **Deployments com** **`PORTAL_URL=https://portal.suitee.com`** (valor quebrado): após deploy, `email_service.go` vai usá-lo como legacy fallback e gerar `https://portal.suitee.com/portal/login` — **continua quebrado até alguém definir** **`FRONTEND_URL`**. Destacar na release note: "Após este release, é obrigatório setar `FRONTEND_URL` no ambiente de `toca-comm`; o antigo `PORTAL_URL=https://portal.suitee.com` sempre foi um valor inválido e agora gera warning."
- **Normalização de telefone**: se houver contas antigas com telefones em formatos variados, o `GetByIndividualPhone` só encontrará depois de normalizar ambos os lados. Como o OTP por telefone **ainda não envia mensagem** (stub em [auth\_event\_handler.go:110-111](toca-comm/internal/service/auth_event_handler.go:110)), a normalização é future-proofing e não afeta o fluxo atual.
- **JWTs existentes**: não são invalidados pela mudança — usuários logados continuam logados até expirar naturalmente.
