# P2/M14 + M17 — abuso de OTP/enumeração e vazamento de erro interno

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achados M14 e
M17 (plano §10, item 35 — parte 2).
**Data:** 2026-09-19.
**Módulos tocados:** `toca-auth`, `gateway`, `toca-ai`, `toca-ops` e — pela
sanitização de 500 — **todos** os serviços com handler HTTP (`pkg/response`).

## M14 — enumeração de contas e OTP sem limite por contato

Três problemas no mesmo caminho público:

1. `/auth/otp/request` só tinha limite **por IP** (borda). O ataque que importa
   rotaciona IP e mantém o alvo: custo de envio e poluição da caixa do titular.
2. O ramo WhatsApp mandava o OTP com `create_user=true` **fixo**: o Supabase
   criava identidade para **qualquer telefone** — criação de usuário para número
   arbitrário, sem que o contato existisse no produto.
3. `GET /auth/check-email|check-phone` respondiam disponibilidade sem limite
   estrito na borda.

**Correções**

| Camada | O quê |
| --- | --- |
| Serviço (por contato) | `OTPContactLimiter`: cota por CONTATO (default 3 por 15 min; `OTP_RATE_LIMIT_PER_CONTACT`/`OTP_RATE_LIMIT_WINDOW`), chave = hash do contato (a chave do Redis não vira diretório de PII), contador no Redis quando disponível e fallback em memória quando não. Falha ABERTA se o cache cair (mesma decisão do A15), mas o fallback em memória continua contando |
| Serviço (gate de existência) | ramo WhatsApp só envia para contato que JÁ é cliente (conta criada por convite/ensure-client). Contato desconhecido recebe a **mesma resposta genérica de sucesso**, sem envio e sem criação de usuário |
| Supabase | `SendOTP(..., createUser bool)`: o fluxo passa `false` — a conta existe, o Supabase não deve criar uma segunda identidade para o mesmo telefone |
| Borda (por IP) | `/auth/check-email`, `/auth/check-phone` e `/auth/otp/*` entraram no bucket estrito de 20/min do gateway (antes só login/register/forgot-password) |
| Observabilidade | recusa por cota → 429 + `Retry-After` no handler; `auth.otp_rate_limited` auditado (com hash do contato, cota e janela) e `auth.otp_skipped_unknown_contact` no log |

Decisão registrada: `check-email`/`check-phone` mantêm a resposta booleana (é o
contrato do formulário de cadastro, que precisa avisar "e-mail já cadastrado");
o que fecha a enumeração em massa é o limite de borda por IP. Resposta genérica
nesses dois endpoints segue como decisão de produto em aberto — está anotado aqui
em vez de silenciado.

> **Atualização 2026-10-23:** decisão revertida. Os endpoints públicos
> `/auth/check-email` e `/auth/check-phone` e o check inline do Passo 1 foram
> removidos para eliminar a enumeração; conflito de cadastro agora é 409
> genérico no submit. O limite estrito da borda para essas rotas permanece como
> defesa em profundidade caso voltem.

## M17 — erros internos (SQL) devolvidos ao cliente

238 pontos de 500 devolviam `err.Error()`: nome de tabela/coluna, violação de
constraint, mensagem do driver. Nada disso ajuda o usuário e tudo isso ajuda quem
está atacando.

**Correção**

- `pkg/response.InternalError(c, err)`: responde 500 com mensagem **genérica**
  ("Ocorreu um erro interno…") e registra o detalhe em log estruturado
  (`http.internal_error`) com erro, rota, método, `request_id` e `tenant_id`.
- 237 chamadas de `response.InternalServerError(c, x.Error())` substituídas em
  38 arquivos de 8 módulos; os 4 sites remanescentes que concatenavam o detalhe
  (`"failed to …: "+err.Error()`) também foram sanitizados.
- `respondInternalError` do `toca-financial` mantém o mapeamento de timeout para
  504 e passa a delegar a mensagem ao helper (antes também vazava).
- **Invariante de CI** (`check-route-guards`, regra `M17`): qualquer arquivo `.go`
  de handler com `InternalServerError(c, …x.Error())` é violação — o padrão não
  volta por descuido.

## Testes

| Teste | O que trava |
| --- | --- |
| `toca-auth` `TestOTPContactLimiter_EnforcesQuotaPerWindow` | cota por contato na janela |
| `…_IsolatesContacts`, `…_NormalizesContactKey` | um contato não herda a cota do outro; grafia diferente é o mesmo alvo |
| `…_FallsBackToMemoryWithoutStore`, `…_FailsOpenOnStoreError` | cotidiano sem Redis; cache fora do ar não derruba o OTP, mas não desliga a contagem |
| `…_InvalidEnvFallsBackToDefaults` | env torta cai no default (nunca "sem limite") |
| `TestRequestOTP_RateLimitedAuditsAndFails` | 2ª requisição → `ErrOTPRateLimited` + trilha com hash do contato (nunca o contato em claro) |
| `TestRequestOTP_WhatsApp_OnlyForKnownContact` | contato conhecido: envia com `create_user=false` |
| `TestRequestOTP_WhatsApp_SkipsUnknownContact` | contato desconhecido: sucesso genérico, nada enviado |
| `gateway` `TestContactProbeRoutesUseStrictAuthBucket` | check-email/check-phone/otp caem no bucket estrito (21ª = 429) |
| `pkg/response` `TestInternalErrorHidesDetailFromClient` | resposta sem `SQLSTATE`/nome de tabela |
| `pkg/response` `TestInternalErrorLogsDetail` | o detalhe CONTINUA no log (com caminho e evento) |
| `toca-comm` `TestSendNotification_SystemSendWithoutTenantIsNotBlocked` | reescrito: o envio de sistema continua passando pelo guarda, agora afirmando que a resposta **não** vaza "not configured" |

## Prova por mutação (vermelho antes / verde depois)

Log: `p2/M14-M17-mutations.txt` (6 mutações, 0 falhas).

| Mutação | Resultado |
| --- | --- |
| cota por contato sai do `RequestOTP` | FALHA — 2ª requisição passa |
| gate de existência do WhatsApp removido | FALHA — OTP enviado para contato desconhecido |
| `create_user` volta a `true` | FALHA — identidade duplicada pedida ao Supabase |
| borda deixa de limitar check-email/otp | FALHA — 21ª requisição passa |
| 500 volta a devolver o texto do erro | CI acusa `[M17]` |
| helper volta a repassar o detalhe | FALHA — resposta com o detalhe interno |

## Suítes

Ver `docs/reviews/evidence/p2/final-p2-M14-M17.txt`.
