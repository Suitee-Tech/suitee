# Incidente: trocar o perfil de acesso travava o login do próprio usuário (loop em `/login`)

**Data:** 2026-09-21 (relatado com screenshot da tela presa em "Carregando...").
**Sintoma:** depois de o admin trocar o **perfil de acesso** de um usuário (e o
usuário sair), a página fica em **loop infinito** no `/login`, sempre no spinner
do Suspense ("Carregando..."), sem nunca mostrar o formulário.
**Módulos tocados:** `pkg/auth` (semântica da marca de revogação) e `toka`
(bootstrap da sessão + guarda contra ciclo de recarga).

## 1. Causa raiz (duas camadas)

### 1.1 A marca do A15 bloqueava também credenciais NOVAS

`syncCompanyMemberRole` grava, a cada troca de papel/perfil,
`revoked:{tenant}:{account}` no Redis com TTL de **1 h** (P1/A15), e o middleware
recusa **qualquer** requisição enquanto a chave existir. A marca dizia apenas
"este vínculo mudou" — sem noção de *quando*.

Consequência: o login **novo** da própria pessoa, emitido depois da mudança, era
recusado por até uma hora. A semântica correta do A15 é "credenciais emitidas
**antes** da mudança não valem mais"; uma credencial emitida depois é, por
definição, do contexto novo.

Reproduzido com o membro real (conta de teste, papel `corretor` → `gestor`):

```
2) token ANTES da troca:            me/permissions 200
3) admin troca o perfil:            PATCH member    200
4) token ANTIGO depois da troca:    me/permissions 401  membership revoked
5) login NOVO depois da troca:      me/permissions 401  membership revoked   ← defeito
```

### 1.2 O bootstrap do front tentava restaurar sessão em ciclo

`AuthContext` sempre chamava `POST /auth/refresh` quando não havia token em
memória — **ignorando a dica de sessão** (`auth_has_session`) que existe
exatamente para isso. No cenário:

1. boot em `/login` → `refresh` **passa** (o cookie é válido e o contexto já é o
   novo, porque o usuário entrou de novo);
2. `fetchUserData()` → `switch-context` → **401** (a marca do item 1.1);
3. o `catch` de 401 chamava `performLogout()`, que faz
   `window.location.href = '/login'` → **recarga completa**;
4. a recarga repete do passo 1: refresh passa, chamada autenticada falha,
   recarrega. O usuário nunca vê o formulário — só o fallback "Carregando...".

## 2. Correção

| Camada | O que mudou |
| --- | --- |
| `pkg/auth/revocation.go` | `RevokeMembership` grava o **timestamp do corte** (`now+1`, arredondado para cima, para pegar também um token emitido no mesmo segundo) em vez de `"1"`. Novo `IsRevokedSince(ctx, tenant, account, issuedAt)` decide pelo `iat` do token: só é revogado quem foi emitido **antes** do corte |
| `pkg/auth/middleware.go` | passa o `iat` do token ao checker, via `RevocationSinceChecker` (interface **opcional**: dublês/implantações antigas caem no `IsRevoked` conservador) |
| `toka/src/shared/services/api.ts` | marca `auth_restore_failed_at` (15 s) para o boot não tentar restaurar em ciclo; `onRefreshFailure` não recarrega mais quando já está em `/login` |
| `toka/src/shared/context/AuthContext.tsx` | o bootstrap respeita a dica de sessão e a marca de falha recente; 401 durante a restauração limpa a sessão **no lugar** (sem `window.location`) em vez de recarregar |

Compatibilidade: marcas legadas (`"1"`/`"revoked"`) e a suspensão durável
(`"suspended"`, sem TTL) **continuam bloqueando sempre** — qualquer valor abaixo
de `minRevocationTimestamp` (2001) é tratado como marca antiga. Token sem `iat`
também é bloqueado (fail-closed).

## 3. Testes

| Suíte | Casos |
| --- | --- |
| `pkg/auth` (`revocation_mark_semantics_test.go`) | corte só atinge token emitido antes; token do segundo seguinte passa; marca legada `"1"` e `"suspended"` bloqueiam sempre; sem marca não há revogação; token sem `iat` bloqueia; `RevokeMembership` grava timestamp arredondado para cima e mantém o TTL; o middleware entrega o `iat` ao checker e cai no caminho legado quando o checker não implementa a interface nova |
| `toka` (`api.sessionRestore.test.ts`) | marca ausente em visita nova, presente após falha, limpa no login, expira sozinha e não trava com valor corrompido; dica de sessão some ao limpar o token |

## 4. Verificação de runtime

`make up` (imagens reconstruídas, 28 containers `healthy`).
`scripts/review/membership_change_login_probe.sh` — transcrição em
`incidente-acesso-login-loop-probe.txt`:

| Passo | Resultado |
| --- | --- |
| membro entra como `corretor`; token no contexto da empresa | `me/permissions` **200** |
| admin troca o perfil (`corretor` → `gestor`) | `PATCH member` **200** |
| **A15 preservado**: token emitido ANTES | `me/permissions` **401** `membership revoked: sign in again` |
| **correção**: login NOVO depois da troca | `me/permissions` **200** (papel `gestor`) e `GET /leads` **200** |

Antes da correção o último passo devolvia 401 — é exatamente o 401 que alimentava
o ciclo de recarga no `/login`. O bundle servido em `localhost:3000` contém a
guarda (`auth_restore_failed_at` em `assets/api-*.js`), conferido dentro do
container.

## 5. Continuação registrada

- O TTL da marca segue sendo 1 h, mas agora só serve para **reter o timestamp**:
  passado o TTL, um token antigo (que ainda não expirou? impossível — o access
  token também expira em 1 h) deixa de ser cortado. A janela é a mesma de antes.
- A suspensão durável continua sem TTL e é limpa apenas na reativação — testada
  aqui só no nível de unidade.
- O front agora mostra o formulário quando a restauração falha duas vezes em
  15 s; um toast explicando "seu acesso foi alterado, entre novamente" seria a
  evolução natural (hoje a tela só volta ao login).
