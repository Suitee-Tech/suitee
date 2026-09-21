# P2/M9+B9+B10+M13 — identidade dedicada, contexto de tenant e LGPD

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achados M9,
B9, B10 e M13 (plano §10, item 34).
**Data:** 2026-09-19.
**Módulos tocados:** `pkg/auth`, `toca-auth`, `toca-crm`, `toca-portal`,
`toca-deal`.

## M9 — `cliente` tinha como identidade o id da empresa

O convite/OTP de cliente gravava a conta local em `app_metadata.tenant_id`, e o
middleware usava o `tenant_id` como **identidade** sempre que o papel era
`cliente`:

```go
if claims.AppMetadata.FunctionalRole == "cliente" && claims.AppMetadata.TenantID != "" {
    accountID = claims.AppMetadata.TenantID   // ⇐ identidade = empresa
}
```

Um cliente convidado por uma empresa passava a ter `/me`, `/lgpd/me/account` e a
checagem de vínculo operando sobre o **id da empresa**.

**Correção:** claim dedicada `app_metadata.account_id` (identidade), escrita em
todos os fluxos que emitem token (`Login`, `OAuthLogin`, `SwitchContext`,
`VerifyOTP` do portal, `AcceptPublicInvitation`, cadastro). O middleware resolve,
nesta ordem: `account_id` da claim → `sub` do Supabase → (transição) o antigo
`tenant_id` **com aviso** `auth.legacy_cliente_account_claim`, válido apenas para
os tokens já emitidos (expiram em até 1h). `tenant_id` volta a significar só
tenant.

## B9 — chave de contexto que não existia

`DownloadMyChecklistItem` (toca-deal) lia `c.GetString("account_id")`, mas o
middleware só publicava `user_id` — a checagem degradava em silêncio para "só por
e-mail". Mesma causa em `toca-comm/internal_tenant_p1.go:109`, onde o efeito era
**quebrar** a listagem de canais do cliente do portal (401 "token does not carry
an account id").

**Correção:** o middleware publica `account_id` e `user_id` com o mesmo valor
(B9), e o handler do toca-deal passa a ler `user_id` (canônico) com
`account_id` como fallback.

## B10 — fallback de tenant para o próprio account id

18 blocos em `toca-crm` (lead/broker/roulette) e `toca-portal`
(stats/integrações) faziam `tenantID = accountID` quando o token não trazia
tenant: em token pessoal (`type=individual`) isso transformava "sem tenant" em
"meu id como tenant" — um escopo inventado no cliente para um recurso da empresa.

**Correção:** fallback removido em todos os 19 sites; sem tenant a resposta é
**403 `tenant context required`**. Para que o 403 não virasse 404 genérico
(o handler de lead mapeia erro de serviço para "lead not found"), o serviço ganhou
o sentinela `service.ErrTenantContextRequired` e o handler o traduz em 403.

## M13 — exclusão LGPD era no-op silencioso com resposta de sucesso

```go
SELECT metadata FROM auth.accounts ...   // schema INEXISTENTE (é toca_auth.accounts)
if err != nil { return 0, nil }          // ⇐ engolia "relation does not exist"
```

`DELETE /lgpd/me/account` respondia "Account anonymized" sem anonimizar uma linha
— atestação falsa de conformidade.

**Correção** (`user_anonymizer.go`):

| Antes | Depois |
| --- | --- |
| `auth.accounts` (inexistente) | `toca_auth.accounts` (o schema real) |
| qualquer erro de query ⇒ `(0, nil)` | erro de banco é propagado com a causa |
| conta inexistente ⇒ sucesso | `ErrAnonymizedAccountNotFound` |
| sem banco configurado ⇒ sucesso | `ErrAnonymizerNotConfigured` |
| linha sem bloco `individual` (ex.: conta `company`) ⇒ sucesso com 0 | erro explícito ("nada a anonimizar") |
| `UPDATE` sem efeito ⇒ sucesso | erro ("touched 0 rows") |
| — | idempotência real: só é no-op quando a linha já tem `anonymized_at` |

O acesso ao banco passou por uma interface mínima (`accountStore`), o que torna a
regra testável sem Postgres. A conta anonimizada fica `is_active=false` — e desde
o P2/M7 esse campo é **efetivamente lido** no login.

## Testes

| Teste | O que trava |
| --- | --- |
| `pkg/auth` `TestMiddleware_ClienteIdentityComesFromDedicatedClaim` | identidade = conta local; tenant = empresa; `account_id` publicado (B9) |
| `…_LegacyClienteTokenStillResolvesIdentity` | token antigo (sem a claim) segue válido na transição |
| `…_DedicatedClaimAppliesToOperatorTokens`, `…_WithoutIdentityIsUnauthorized` | a claim vale para qualquer papel; sem identidade ⇒ 401 |
| `toca-crm` `TestLeadHandler_WithoutTenantIsForbidden` (3 rotas) | sem tenant ⇒ 403, sem tocar no repositório |
| `toca-crm` `TestLeadHandler_WithTenantStillWorks` | operação normal preservada |
| `toca-auth` `TestUserAnonymizer_UsesRealSchema` | SQL contra `toca_auth.accounts` |
| `…_DatabaseErrorIsLoud`, `…_AccountNotFoundIsError`, `…_WithoutDatabaseIsError` | falha alta em vez de sucesso silencioso |
| `…_CompanyAccountWithoutIndividualIsError`, `…_NoRowsUpdatedIsError` | "nada feito" nunca é sucesso |
| `…_AnonymizesPIIAndDeactivates` | PII hasheada, address/banking/avatar limpos, `is_active=false` |
| `…_AlreadyAnonymizedIsIdempotent` | idempotência real (marcador) |
| `toca-auth` `TestUserAnonymizerIntegration` (`-tags=integration`, banco real) | insere conta sintética, roda o anonimizador e confere o efeito no banco |

## Prova por mutação (vermelho antes / verde depois)

Log: `p2/M9-B9-B10-M13-mutations.txt` (8 mutações, 0 falhas).

| Mutação | Resultado |
| --- | --- |
| identidade do cliente volta a sair do `tenant_id` | FALHA — `user_id = "company-1"` |
| `account_id` deixa de ser publicado no contexto (B9) | FALHA — `account_id = ""` |
| fallback de tenant volta no `Create` (B10) | FALHA — 200/201 em vez de 403 |
| erro de contexto deixa de ser sentinela (B10) | FALHA — 404 no lugar de 403 |
| SQL volta para `auth.accounts` (M13) | FALHA — teste de schema **e** teste de integração (`relation "auth.accounts" does not exist`) |
| erro de banco volta a ser engolido (M13) | FALHA — `erro de banco engolido (touched=0)` |
| conta sem dados pessoais volta a ser sucesso (M13) | FALHA — `devolveu (0, <nil>); want erro explícito` |

## Incidente de execução (registrado)

A remoção mecânica dos 18 blocos de fallback (B10) foi feita por um script que
montou o bloco substituto com uma linha a mais (`if err != nil {` original +
`if err != nil || tenantID == "" {`), deixando 5 arquivos com chaves
desbalanceadas. O dano foi detectado na compilação e **reparado no mesmo passo**
(colapso dos blocos aninhados para o formato pretendido); `git diff` foi revisado
e as suítes de `toca-crm`, `toca-portal`, `toca-deal`, `pkg` e dos 14 módulos
estão verdes. Nenhum arquivo foi revertido com `git checkout` (o que apagaria o
trabalho não commitado da sessão).

## Suítes

Ver `docs/reviews/evidence/p2/final-p2-M9-B10-M13.txt`.
