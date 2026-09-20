# P1 — A26 (posse nas mutações de lead) e A24 (atribuição de negócio)

Data: 2026-09-19. Serviços: `toca-crm` (A26), `toca-deal` (A24).

---

## A26 — mutações de lead exigem posse; reatribuição exige `leads:reassign`

**Antes**: as nove rotas de mutação (`PUT/PATCH /leads/:id`, `/:id/notes`,
`/:id/recommended-property`, `/:id/visit/confirm`, `/:id/first-contact`,
`/:id/disqualify`, `/:id/convert`, `/:id/invite`) exigiam apenas `leads:write` e
não checavam posse — um corretor alterava o lead de outro corretor do tenant. E
`assigned_broker_id` era aceito no corpo do PATCH sem exigir `leads:reassign`
(permissão que não tinha **nenhum** enforcement: era decorativa).

**Depois**:
- **`LeadHandler.RequireLeadOwnership()`** — middleware aplicado às nove rotas:
  carrega o lead (tenant-scoped), valida `canMutateLead` e guarda o agregado em
  `lead_autorizado`. Responde **404** (não 403) para lead inexistente ou fora do
  escopo: não confirma existência de lead alheio, e o handler não precisa
  repetir a leitura.
- Regra de posse idêntica à da leitura (A10): quem tem `leads:reassign`
  (admin/gestor/operacoes) altera qualquer lead; os demais alteram o **próprio**
  ou o **não atribuído** — o pool entra porque a listagem do corretor já inclui
  esses leads (o repositório filtra `AssignedBrokerID = caller OR ''`), então
  bloqueá-los quebraria a tela.
- `assigned_broker_id` no corpo do PATCH → exige `leads:reassign`, com recusa
  explícita nomeando a permissão.

**Evidência**:
- `lead_p1_mutation_ownership_test.go` (6 casos HTTP: corretor não altera lead de
  outro **e o repositório não é chamado**; altera o próprio; o pool segue
  mutável; gestor altera qualquer; lead inexistente 404; sem tenant no contexto
  404).
- `internal/api/v1/routes/lead_mutation_guard_test.go` — **trava o registro das
  rotas**: foi necessário porque os testes de handler montam o próprio router e
  NÃO detectam a remoção do middleware em `routes.go` (a primeira rodada da
  mutação passou!). O teste estático também exige a presença do gate de
  `leads:reassign` no caminho do PATCH.
- Mutação (`A26-mutation.txt`): removendo o middleware das rotas →
  `1..3: a rota "leadsProtected.PUT(\"/:id\"," perdeu o middleware de posse`;
  removendo o gate de reatribuição → o teste estático falha. Restaurado → ok.

---

## A24 — atribuir negócio a terceiro exige `deals:approve`

**Antes**: `POST /deals` usava `broker_id`/`owner_id` do corpo sem validação. A
atribuição dirige `broker_participations` (comissões) **e** o escopo de
propriedade que as demais rotas de deal aplicam — primitivo de fraude de
comissionamento.

**Depois**: decisão extraída para a função pura
`dealAttributionRequiresAuthority(c, brokerID)`:
- atribuir a **si mesmo** (ou sem `broker_id`) → fluxo normal, nada além de
  `deals:write`;
- atribuir a **outro** — ou quando não há conta no contexto — exige
  `deals:approve` (admin/gestor/operacoes), com 403 nomeando a permissão.

**Evidência**:
- `deal_p1_attribution_test.go`: 6 casos da decisão pura + guarda estática de que
  o handler mantém o gate.
- Mutação (`A24-mutation.txt`): removendo o gate do handler →
  `P0/P1-A24: o handler Create deixou de checar a autoridade de atribuição`.
  Restaurado → ok.

---

## Suítes
`toca-crm` (5 pacotes, inclui o pacote `internal/api/v1/routes` que antes não
tinha testes) e `toca-deal` (6 pacotes) verdes.

## Nota de método (dois aprendizados que se repetiram)
1. **Teste que monta o próprio router não cobre o wiring.** Em A10 e A26 a
   primeira mutação **não** foi detectada porque o teste registrava a rota com a
   guarda na mão. A correção foi adicionar um teste que lê o `routes.go` real e
   exige a guarda em cada rota sensível — barato e pega exatamente essa regressão.
2. **Fake precisa espelhar o repositório.** Um fake que devolvia a linha
   independentemente do tenant mascararia o vazamento; os fakes de A24/A26
   filtram por tenant e, quando o teste depende de "não chegar ao repositório",
   registram o que receberam.
