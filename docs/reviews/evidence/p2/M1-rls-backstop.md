# P2/M1 — RLS como backstop: tabelas de identidade e papel de aplicação

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado M1
(plano §10, item 30).
**Data:** 2026-09-19.
**Artefatos:** `supabase/migrations/20260919150000_rls_identity_tables.sql`,
`scripts/check-migrations-rls` (nova classe de tabelas), `pkg/database`
(`rls_backstop.go`), `pkg/metrics` (gauge), alerta do Prometheus.

## O que o achado dizia

> RLS não protege os serviços (role `BYPASSRLS`); 8 tabelas sem RLS
> (`toca_auth.accounts`, `credentials`, `invitations`, `password_resets`,
> `groups`, `user_preferences`, `core.partnerships`, `events.processed_events`).
> Sem backstop: todo `WHERE` sem tenant é explorável.

Medição no banco local antes da correção (`pg_class.relrowsecurity`):

```
core.partnerships        | f | requester_id,target_id | 0 policies
events.processed_events  | f | —                      | 0 policies
toca_auth.accounts       | f | —                      | 0 policies
toca_auth.credentials    | f | account_id             | 0 policies
toca_auth.groups         | f | company_id             | 0 policies
toca_auth.invitations    | f | company_id             | 0 policies
toca_auth.password_resets| f | —                      | 0 policies
toca_auth.user_preferences| f| account_id             | 0 policies
```

O `scripts/check-migrations-rls` não pegava nenhuma delas: a regra era "toda
tabela com coluna `tenant_id` precisa de RLS + política", e essas tabelas são
multi-tenant **sem** `tenant_id` (o escopo vem de `account_id`/`company_id`).

## Correção 1 — RLS nas oito tabelas (migration)

`20260919150000_rls_identity_tables.sql` liga RLS nas oito e instala políticas
vinculadas ao JWT (`auth.uid()` para conta, `app_metadata.tenant_id` para
empresa), no mesmo padrão das políticas já existentes no repositório:

| Tabela | Política | Por quê |
| --- | --- | --- |
| `toca_auth.accounts` | `account_isolation` (`id = auth.uid()`) | conta é o `sub` do JWT |
| `toca_auth.credentials` | `account_isolation` (`account_id = auth.uid()`) | credencial pertence a uma conta |
| `toca_auth.user_preferences` | `account_isolation` (`account_id = auth.uid()`) | preferências por conta |
| `toca_auth.invitations` | `tenant_isolation` (`company_id = tenant`) | convite é da empresa |
| `toca_auth.groups` | `tenant_isolation` (`company_id = tenant`) | grupo é da empresa |
| `core.partnerships` | `tenant_isolation` (`requester_id` ou `target_id`) | parceria entre duas empresas |
| `toca_auth.password_resets` | — (deny-by-default) | fluxo de token local removido no P1/A14 |
| `events.processed_events` | — (deny-by-default) | dedup do relay, só pool de serviço |

`toca_auth.password_resets` e `events.processed_events` seguem o precedente já
documentado em `.no-rls-allowlist.txt` para `events.outbox_events`/`dlq_events`
("RLS ligado, sem política de usuário: deny-by-default para quem não bypassa").

## Correção 2 — a regra de CI (para não voltar)

`scripts/check-migrations-rls` ganhou a classe `identityTables`: oito entradas
explícitas, cada uma dizendo se a política é exigida e por quê. O check agora
reporta `8 identity tables checked` e falha quando alguém cria/renomeia uma
delas sem RLS, ou remove a política das que o pool de aplicação consulta.

## Correção 3 — o papel de aplicação (metade de código)

Duas metades, com papéis opostos:

- **pool de serviço** (`DATABASE_URI_SERVICE`): *precisa* de BYPASSRLS — já
  verificado no boot (`ErrServiceRoleRequired`);
- **pool de aplicação** (`DATABASE_URI`): é quem o RLS deveria filtrar. Se ele
  também bypassa, as políticas são inertes.

O que o código faz agora (`pkg/database/rls_backstop.go`):

| Estado | Comportamento |
| --- | --- |
| pool de aplicação sujeito a RLS | INFO `database.rls_backstop_active` + gauge `database_rls_backstop_active 1` |
| bypassa RLS, fora de release | WARN `database.rls_backstop_disabled` + gauge `0` |
| bypassa RLS, em release | **ERROR** `database.rls_backstop_disabled` (fail-loud) + gauge `0` |
| bypassa RLS + release + `REQUIRE_RLS_BACKSTOP=true` | boot **falha** com `ErrRLSBackstopRequired` (fail-closed, opt-in) |

O gauge entra no alerta `SuiteeRLSBackstopDisabled` (warning, 15 min) — o estado
"o RLS não protege nada" deixou de ser só uma linha de log no boot.

## Prova de runtime — o backstop funciona

`docs/reviews/evidence/p2/M1-rls-probe.txt` (banco local, role de teste sem
BYPASSRLS, dois tenants sintéticos):

```
postgres bypassrls=true      → vê 2 preferências (as políticas são inertes para ele)
toca_rls_probe bypassrls=false
  JWT da conta A → preferências visíveis=1, linha de B visível=0, convite do tenant A=1
  JWT da conta B → preferências visíveis=1, linha de A visível=0, convite do tenant A=0
```

`docs/reviews/evidence/p2/M1-rls-backstop-integration.txt` (banco descartável
`toca_review_qa_rls`, `-tags=integration`): com role de aplicação sem BYPASSRLS o
retrato é `backstop ativo`; com role BYPASSRLS + `REQUIRE_RLS_BACKSTOP=true` em
release o `ConnectPostgres` devolve `ErrRLSBackstopRequired`.

## Testes

| Teste | O que trava |
| --- | --- |
| `pkg/database` `TestEvaluateRLSBackstop` (6 casos) | ativo/desligado × release/dev × opt-in, incluindo "ativo com REQUIRE_RLS_BACKSTOP=true segue verde" |
| `pkg/database` `TestRLSBackstopActive` | contrato do `Active()` |
| `pkg/database` `TestRLSBackstopReportsApplicationPoolCapability` (integração) | leitura da capacidade do **pool certo** |
| `pkg/database` `TestRLSBackstopFailsBootWhenRequired` (integração) | fail-closed do boot |
| `pkg/metrics` `TestRLSBackstopGaugeIsExported` | o gauge existe e muda de valor |
| `scripts/check-migrations-rls` (testes existentes + 8 tabelas) | RLS obrigatório nas tabelas de identidade |

## Prova por mutação (vermelho antes / verde depois)

Logs crus: `p2/M1-rls-backstop-mutations.txt` (5 mutações de código/CI) e
`p2/M1-rls-ci-mutations.txt` (2 mutações só de migration).

| Mutação | Resultado |
| --- | --- |
| decisão do backstop ignora o BYPASSRLS | FALHA — `Event = database.rls_backstop_active, want database.rls_backstop_disabled` |
| boot ignora `decision.Fatal` | FALHA — `devolveu <nil>, want ErrRLSBackstopRequired` |
| capacidade do pool de aplicação lida do pool errado | FALHA — `role bypassa RLS; o teste exige um role de aplicação sem BYPASSRLS` |
| `ENABLE ROW LEVEL SECURITY` removido de `toca_auth.accounts` | CI: `tabela de identidade sem ENABLE ROW LEVEL SECURITY` |
| política removida de `toca_auth.groups` | CI: `tabela de identidade consultada pelo pool de aplicação sem CREATE POLICY` |

## Limite conhecido (registrado como continuação, não resolvido aqui)

O pool de aplicação monta `request.jwt.claims` a partir do **contexto da
requisição** (`pkg/database.applyJWTClaimsHook`). Caminhos **pré-autenticação** —
login/registro (`credentials` por e-mail, `accounts` por id), convite público por
token, reset de senha — e o worker de royalty cross-tenant do `toca-financial`
(`core.partnerships` fora do tenant do chamador) não têm claim e, portanto, não
são atendidos pelas políticas. Enquanto `DATABASE_URI` tiver BYPASSRLS (estado
atual, reportado no boot e no alerta) isso é inerte; a troca do role exige mover
essas leituras para o pool de serviço (`QueryServiceRow(s)` /
`RunInServiceContext`), que é o dono legítimo do acesso cross-tenant por
token/e-mail. Está documentado na própria migration, em
`supabase/migrations/GUIDELINES.md` ("Application role and the RLS backstop") e
no `.env.example` (`REQUIRE_RLS_BACKSTOP`).

Escopo consciente: `REQUIRE_RLS_BACKSTOP` não foi adicionado às listas de
`environment` dos serviços no Compose (seriam 22 inserções em dois arquivos com
âncoras heterogêneas). Quem quiser torná-lo bloqueante adiciona a variável ao
serviço; o estado já é visível (log ERROR em release + gauge + alerta) sem ela.
