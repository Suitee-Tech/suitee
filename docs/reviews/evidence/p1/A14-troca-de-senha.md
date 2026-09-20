# P1/A14 (incremento 1) — troca de senha não trocava a senha nem revogava sessões

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A14.
**Data:** 2026-09-19.
**Módulos tocados:** `toca-auth` (serviço de senha, handler de settings,
cliente Supabase).

## O que estava aberto (três defeitos no mesmo fluxo)

`PasswordService.ChangePassword`:

1. gravava a nova senha em `toca_auth.credentials`, tabela que **nenhum caminho
   de login lê** — o login é do Supabase/GoTrue. Resultado: "senha alterada com
   sucesso" e a senha antiga continuava valendo;
2. conferia a senha atual contra o hash **dessa tabela morta** — a checagem não
   provava nada sobre a credencial real;
3. `LogoutAll(ctx, accountID)` passava o **account id** onde o Supabase espera um
   **access token**, e o erro era descartado (`_ =`) — nenhuma sessão era
   invalidada depois de trocar a senha.

## Correção

- **Cliente Supabase**: novo método `UpdateUserPassword(ctx, userID, password)`
  (`PUT /auth/v1/admin/users/{id}` com service role) — a troca passa a acontecer
  na fonte de verdade da autenticação.
- **`ChangePassword(ctx, accessToken, accountID, currentPwd, newPwd)`**:
  1. valida a política de complexidade **antes** de chamar o provedor;
  2. verifica a senha atual **autenticando de fato**
     (`SignInWithPassword`) — é a única checagem que reflete a credencial que o
     login usa;
  3. aplica a nova senha no Supabase;
  4. revoga as sessões com o **access token do chamador** e **propaga o erro**
     ("password updated but failed to revoke sessions") em vez de engolir;
  5. registra `event=auth.password_changed` com o account id (trilha).
- **Handler** (`settings_handler.go`): passa o access token do request context
  para o serviço.

## Testes

`toca-auth/internal/service/password_change_a14_test.go` (dublê do provedor que
**captura** as chamadas):

| Teste | O que trava |
| --- | --- |
| `TestChangePassword_UpdatesSupabaseAndRevokesWithAccessToken` | a senha é trocada NO provedor (`userID` + valor) e o `LogoutAll` recebe o **access token**, não o account id |
| `TestChangePassword_RejectsWrongCurrentPasswordWithoutChangingAnything` | senha atual inválida → erro e **nada** é trocado nem revogado |
| `TestChangePassword_SurfacesRevocationFailure` | falha ao revogar não passa como sucesso silencioso |
| `TestChangePassword_EnforcesComplexityBeforeCallingProvider` | política de senha é aplicada antes de tocar no provedor |

## Prova por mutação

Log cru: `docs/reviews/evidence/p1/A14-mutation-troca-de-senha.txt`.

| Mutação | Resultado |
| --- | --- |
| `LogoutAll(ctx, accountID)` (o bug original) | FALHA — `VAZAMENTO DE REVOGAÇÃO: LogoutAll recebeu "acc1" — o Supabase espera o ACCESS TOKEN, não o account id (A14)` |
| Senha não vai para o provedor (grava na tabela morta) | FALHA — `a senha NÃO foi trocada no provedor: []` |

## Suíte

`toca-auth`: 6 pacotes `ok`, 0 falhas.

## Incremento 2 — fluxo local de reset por token REMOVIDO

`passwordResetRepo.Create` nunca era chamado: `POST /auth/reset-password` e
`GET /auth/reset-password/verify` sempre respondiam "token inválido/expirado", e a
tela `/reset-password` mantinha um branch `?token=` que só sabia falhar. O link
que o produto envia é o de recuperação do Supabase (fragmento
`#access_token=…&type=recovery`), tratado por
`resetPasswordWithRecoverySession` → `supabase.auth.updateUser`.

Removido:

- rotas `POST /auth/reset-password` e `GET /auth/reset-password/verify`;
- handlers `ResetPassword`/`VerifyResetPassword`;
- `PasswordService.ResetPassword`/`VerifyPasswordResetToken` e o plumbing do
  `passwordResetRepo` nos serviços e no router (a tabela `toca_auth.password_resets`
  continua no banco; limpá-la é decisão de migração);
- no frontend: `resetPassword`/`verifyResetToken` do `auth.service.ts`, o branch
  `?token=` e o `useSearchParams` da tela.

Testes: `toca-auth` `TestResetPasswordLocalFlowIsGone` (as duas rotas → 404 e
`/auth/forgot-password` continua existindo) e
`toka/src/shared/pages/ResetPassword.test.tsx` (a tela usa a sessão de recuperação
e, com `?token=` sem sessão, acusa link inválido sem chamar backend algum).

Prova por mutação (`A14-mutation-reset-local.txt`): reintroduzindo as duas rotas,
o teste falha — `POST /api/v1/auth/reset-password deveria ter sido removida,
respondeu 200`.

## O que continua aberto no A14/A15 (com o motivo)

1. **A15 — remoção de membro não invalida o token.** O middleware nunca
   revalida vínculo/sessão; o access token vale até expirar. As opções continuam
   as do relatório: (a) TTL curto do access token no provider, (b) versão de
   vínculo (`membership_version`) conferida em cada request — (b) é mudança de
   schema + middleware + cache, não cabe como ajuste de rodada. O que **já**
   passou a funcionar com este incremento é a revogação por **troca de senha**
   (que era o controle que simplesmente não existia).
