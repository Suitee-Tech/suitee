# P2/M12 + M18 — flag de 2FA que mentia e token do portal no `localStorage`

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achados M12 e
M18 (plano §10, item 35 — parte 3, fechando o item).
**Data:** 2026-09-19.
**Módulos tocados:** `toca-auth` (domínio/serviço/exports), frontend
(`Settings/GeneralTab`, `settings.service`, `apps/portal`).

## M12 — `two_factor_enabled` era preferência sem efeito

O campo existia em `preferences.UserPreferences`, era aceito no
`PATCH /settings/preferences`, saía no export LGPD e alimentava um toggle na aba
"Geral & Sistema" que, quando ligado, exibia:

> **2FA ativado** — Todos os usuários serão solicitados a configurar autenticação
> de dois fatores no próximo login.

Nada disso acontecia: não há enroll, não há step-up no login, o token não carrega
`amr`. O sistema afirmava uma proteção inexistente — pior que não ter o recurso,
porque o usuário decide com base nela.

**Correção — remover a flag (a opção "remover" da recomendação; implementar MFA
de verdade é projeto próprio)**

| Camada | Antes | Depois |
| --- | --- | --- |
| Domínio | campo `TwoFactorEnabled` persistido | campo removido |
| Patch de preferências | gravava o que o cliente mandasse | a chave legada é **descartada** com log `auth.preference_dropped_unsupported_2fa` (nunca gravada como fato) |
| Export LGPD | devolvia `two_factor_enabled` | não devolve mais (não há o que atestar) |
| UI | toggle + painel "2FA ativado" | linha informativa: "Ainda não disponível nesta versão" — sem controle interativo |
| Tipos do cliente | `two_factor_enabled: boolean` | removido |
| CI | — | regra `M12`: a flag não volta ao código sem a feature (com a instrução de ajustar a regra caso o MFA seja implementado) |

## M18 — access token do portal em `localStorage`

`apps/portal/services/portal-api.ts` lia e escrevia `portal_access_token` no
`localStorage`: um bearer de `cliente` legível por XSS, extensão de navegador ou
por quem compartilha o dispositivo — enquanto o *refresh* já é cookie HttpOnly
(`withCredentials`).

**Correção**

- O access token vive **apenas em memória** (variável do módulo); o
  `localStorage` guarda só um **hint booleano** (`portal_has_session`), que não é
  segredo e serve para decidir se vale tentar restaurar a sessão.
- O `localStorage` guarda só o hint booleano `portal_has_session`.
- **Refinamento (2026-09-19, incidente dos canais do portal):** o hint **não**
  decide se a sessão é restaurável. Gating por hint quebrava sessão criada antes
  dele existir (aba nova, sessão antiga, `localStorage` limpo): cookie válido +
  hint ausente ⇒ o cliente ficava na tela de login. Agora o bootstrap sempre
  tenta `/auth/me` (o 401 dispara **uma** tentativa de refresh pelo cookie) e
  `shouldRefreshPortalRequest` — exportado e testado — ignora o hint. O hint
  permanece como marcador de conveniência/diagnóstico.
- Regra de CI `M18`: qualquer referência a `portal_access_token` no cliente é
  violação.

## Testes

| Teste | O que trava |
| --- | --- |
| `toca-auth` `TestPatchPreferences_DropsUnsupportedTwoFactorFlag` | chave legada não é persistida; campo suportado continua aplicado |
| `toca-auth` `TestPreferences_ResponseDoesNotClaimTwoFactor` | resposta da API não anuncia 2FA |
| FE `GeneralTab.m12.test.tsx` | sem toggle de 2FA, sem o texto "2FA ativado"; a linha informa indisponibilidade e o slot de controle não tem button/input |
| FE `portal-api.m18.test.ts` (4) | token só em memória; `localStorage` sem `portal_access_token`; hint booleano sem o token; limpeza ao encerrar a sessão |

## Prova por mutação (vermelho antes / verde depois)

Logs: `p2/M12-mutations.txt` (2 mutações, CI + FE) e `p2/M18-mutations.txt`
(1 mutação, FE + CI).

| Mutação | Resultado |
| --- | --- |
| campo de 2FA volta ao domínio | FALHA no teste + CI acusa `[M12]` |
| toggle de 2FA volta para a tela | FALHA no teste de UI + CI acusa `[M12]` |
| token volta para o `localStorage` | FALHA no teste + CI acusa `[M18]` |

## Suítes

Ver `docs/reviews/evidence/p2/final-p2-M12-M18.txt`.
