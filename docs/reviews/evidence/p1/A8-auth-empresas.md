# P1/A8 (incremento 1) — toca-auth: gestão de empresa/membros/convites/grupos

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A8.
**Data:** 2026-09-19.
**Módulos tocados:** `toca-auth` (rotas), `pkg/auth` (catálogo) e o catálogo
gerado do frontend (drift check do A6).

## O que estava aberto

A tabela do A8: `toca-auth` — 57 rotas, **3** com `RequirePermission`. Toda a
gestão de empresa, membros, convites e grupos ficava atrás de "autenticado e não
`cliente`": o P0 (C1/C2/C3) corrigiu o **vínculo** (só mexo na minha empresa), a
validação de papel e o vazamento do token de convite, mas qualquer operador
autenticado — `corretor`, `marketing`, `auditor` — ainda alterava papel de membro,
convidava, removia membro e reorganizava grupos.

## Correção

Guards de catálogo nas 19 rotas do grupo `/companies`:

| Ação | Permissão |
| --- | --- |
| `GET /companies/:id/members`, `GET /companies/:id/groups`, `GET /companies/:id/groups/:group_id` | `company:read_members` |
| `PUT /companies/:id`, `POST /companies/:id/users`, `DELETE /companies/:id/members/:member_id`, convites (criar/listar/reenviar/cancelar) e todo o CRUD de grupos (incl. `MoveMember`) | `company:manage_members` |
| `POST /companies` (onboarding: usuário cria a própria empresa), `GET /companies/lookup` (consulta de CNPJ para esse onboarding) e `GET /companies/:id` (dados da empresa corrente, usados pelo frontend) | permanecem abertos a qualquer operador autenticado — **decisão registrada**, com o vínculo do P0/C1 como barreira |

**Reconciliação de catálogo (parte do A6):** os defaults de
`company:read_members` (admin/gestor/operacoes) e `company:manage_members`
(admin) divergiam da matriz documentada (`docs/features/ROLES-MATRIX.md`,
"Empresa & Equipe": ver = todos os papéis; gerenciar = admin/gestor/operacoes).
Alinhar **antes** de aplicar o guard importa: o chat (`Messages.tsx`) chama
`listCompanyMembers` para resolver nomes de participantes e é uma tela de
`module:crm` — com o default antigo, `corretor` perderia os nomes no chat.

O catálogo gerado do frontend foi regenerado; o drift check do A6
(`go run ./pkg/cmd/gen-permission-catalog -check`) reclamou da mudança e passou
depois — é o mecanismo do A6 funcionando na direção certa.

## Testes

`toca-auth/internal/api/v1/routes/company_permission_a8_test.go` — router real
(`routes.SetupRouter`), provider real (`auth.NewCorePermissionProvider`) com um
toca-core dublê e JWKS local:

| Teste | O que trava |
| --- | --- |
| `TestCompanyRoutes_RequireManageMembersPermission` | 10 rotas de gestão → 403 sem `company:manage_members` |
| `TestCompanyRoutes_ListMembersRequiresReadPermission` | lista de membros → 403 sem `company:read_members` |
| `TestCompanyRoutes_ReadPermissionLetsTheGuardThrough` | com a permissão o guarda deixa passar |
| `TestCompanyRoutes_GuardUsesTenantMatrix` | a decisão acompanha a matriz do tenant (403 → passa quando o core concede) |

Infra do teste que vale registrar para os próximos: `SetupRouter` **entra em
panic** sem `SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` (é o
comportamento de produção) e o rate limit por IP nasce com burst 0 quando a
`app.Config` de teste está zerada — o teste seta cota folgada e varia o
`X-Forwarded-For`.

## Prova por mutação

Log cru: `docs/reviews/evidence/p1/A8-mutation-auth-companies.txt`. Removidos os
16 guards (comportamento antigo), os três testes falham e as respostas mostram a
requisição **chegando ao handler** em vez de 403:

```
16 guards removidos
--- FAIL: TestCompanyRoutes_RequireManageMembersPermission
        rota de gestão sem `company:manage_members` respondeu 400: {"...validation error..."}
        rota de gestão sem `company:manage_members` respondeu 500: {"error":"Internal Server Error"}
--- FAIL: TestCompanyRoutes_ListMembersRequiresReadPermission
        lista de membros sem `company:read_members` respondeu 500
--- FAIL: TestCompanyRoutes_GuardUsesTenantMatrix
```

Com os guards, e no estado restaurado: `toca-auth` 6 pacotes `ok`, 0 falhas, e
`check-route-guards: ok`.

## Suíte

| Módulo | Resultado |
| --- | --- |
| `toca-auth` | 6 pacotes `ok`, 0 falhas |
| `pkg` | 20 pacotes `ok`, 0 falhas (catálogo + testes do drift) |
| frontend (`catalog.test.ts`, `PermissionsTab.test.tsx`) | 9 testes ok |

## Incremento 2 — toca-calendar (agenda) com `deals:read`/`deals:write`

As 5 rotas de `/api/v1/appointments` (criar, listar, ler, editar, excluir) não
tinham verificação alguma: qualquer autenticado não-`cliente` — inclusive
`marketing`, documentado sem acesso a deals — criava, editava e apagava
compromissos de qualquer corretor do tenant.

Mapa aplicado (o compromisso nasce do negócio/esteira; a tela é `module:crm` e o
`CalendarContext` opera `/appointments`):

| Rota | Permissão |
| --- | --- |
| `GET /appointments`, `GET /appointments/:id` | `deals:read` |
| `POST /appointments`, `PUT /appointments/:id`, `DELETE /appointments/:id` | `deals:write` |

Antes de aplicar o guard, `deals:read` foi alinhado à matriz ("Esteira (deals) —
ver": admin, gestor, corretor, operacoes, **financeiro**, **auditor**); sem isso
dois papéis que a documentação lista como leitores perderiam a agenda. O
alinhamento está registrado na seção "Reconciliações com o catálogo" de
`docs/features/ROLES-MATRIX.md`.

Testes (`toca-calendar/internal/handlers/appointment_permission_a8_test.go`,
router real + provider real com core dublê):

| Teste | O que trava |
| --- | --- |
| `TestCalendarRoutes_MutationsRequireDealsWrite` | POST/PUT/DELETE → 403 sem `deals:write` |
| `TestCalendarRoutes_ReadsRequireDealsRead` | GET (lista e por id) → 403 sem `deals:read` |
| `TestCalendarRoutes_GuardFollowsTenantMatrix` | a decisão acompanha a matriz do tenant (403 → passa quando o core concede) |

Prova por mutação (`A8-mutation-calendar.txt`): com os 5 guards neutralizados
(`RequirePermission(provider, "")`, o estado antigo), os três testes falham — o
GET devolve **200** sem permissão alguma.

## O que continua aberto no A8 (com o motivo, não "meio-feito")

Cada superfície abaixo tem uma decisão de produto pendente ou uma divergência
matriz×catálogo a reconciliar antes de receber guard — aplicar o guard sem isso
quebraria papel que a documentação diz que pode operar:

1. ~~**`toca-calendar` (11 rotas, 0 permissões).**~~ **Resolvido no incremento 2**
   (ver acima: `deals:read`/`deals:write`, com `deals:read` alinhado à matriz).
2. **`toca-comm` (templates, métricas, autocomplete, busca).** As rotas de
   mensagens já foram resolvidas por participação em A9 (`/channels/*`), mas
   `/templates`, `/metrics`, `/autocomplete` e `/messages/search` continuam sem
   guarda granular. `templates:*` no catálogo é de **modelos de contrato** —
   reusar para template de mensagem seria mentir no catálogo. Falta decidir se os
   dois conceitos compartilham permissão ou se nasce um `messages:*`.
3. **`toca-ops` (chaves, fornecedores, manutenção).** Manutenção recebeu o gate
   financeiro em A12; falta `tickets:read`/`tickets:write` nas rotas de manutenção
   e uma decisão para chaves/fornecedores (não há permissão no catálogo). Além
   disso, a rota de manutenção no frontend (`/manutencao`) está liberada por
   `rentals:inspect`, que inclui `corretor`, enquanto `tickets:write` não inclui —
   ou o catálogo ganha `corretor` em `tickets:write`, ou a rota do cliente é
   corrigida junto.
4. **`toca-portal` (14 rotas).** O mapeamento natural é `partnerships:read`/
   `partnerships:write` (módulo "Parcerias & Franquias" da matriz), mas as rotas
   de integração também servem a tela de configurações de integrações, cujo
   default no catálogo (`settings:manage_integrations`, admin) diverge da matriz
   (admin/operacoes/marketing). Decidir qual permissão é a dona.
5. **`toca-ai` (10 rotas + tools).** Exige permissão por tool e uma decisão de
   granularidade (uma permissão por tool ou uma permissão de uso do agente).

Enquanto essas decisões não estiverem tomadas, o caminho seguro já está fechado
onde havia vazamento entre tenants (P0) e onde o dinheiro se move (A12/A13); o
que resta é autorização **dentro** do tenant, que é o objeto deste incremento
seguinte.
