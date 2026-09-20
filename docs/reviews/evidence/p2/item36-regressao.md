# P2 / item 36 — bateria de regressão: isolamento por tenant e predicado nas escritas

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, plano §10,
item 36 (fechamento do P2).
**Data:** 2026-09-19.
**Artefatos:** `scripts/check-tenant-scoped-writes` (novo check de CI, alvo
`make check-tenant-writes`), predicados de tenant nas escritas de 8 módulos,
teste de integração de escrita cross-tenant em `toca-ops`.

## 1. Invariante de CI: toda escrita de agregado carrega o tenant

O item pede "teste que exija `AND tenant_id` em todo `UPDATE`/`DELETE` de
agregado". Como isso é uma propriedade do código (e não de um caso de uso), a
forma durável é um **check de CI** — o mesmo padrão dos outros invariantes da
revisão (RLS, route guards, catálogo).

`scripts/check-tenant-scoped-writes` varre os 14 módulos, extrai os literais SQL
de `UPDATE <schema>.<tabela>` / `DELETE FROM <schema>.<tabela>`, e exige o
predicado de tenant **na própria sentença ou na função que a monta** (várias
repositories concatenam um `where` construído com `tenant_id`).

- Colunas aceitas: `tenant_id`, `company_id` (identidade do `toca_auth`) e
  `requester_id`/`target_id` (parceria liga **duas** pontas).
- Tabelas sem coluna de tenant entram em `exemptTables` **com o motivo**,
  espelhando o allowlist de RLS: `toca_auth.accounts/credentials/password_resets`
  (linha de identidade keyed por id/email/token), `events.*` (plumbing de
  sistema), `signature.webhook_events` (chave é o id do evento do provedor),
  `exports.jobs` (fila GLOBAL do worker: o claim pega o próximo job de qualquer
  tenant; filtrar por tenant pararia a fila dos outros).

Alvo novo no `make check`: `check-tenant-writes` (664 arquivos varridos).

## 2. As lacunas encontradas (30 statements) e o que foi corrigido

O check, na primeira execução, apontou 30 escritas sem predicado. Depois da
triagem (função-que-monta-o-where + tabelas isentas), sobraram **14 lacunas
reais**, todas corrigidas:

| Módulo | Escrita | Antes | Depois |
| --- | --- | --- | --- |
| `toca-ops` | `ops.inspections`, `ops.maintenance`, `ops.keys` (soft delete) | `WHERE id = $1` — a segurança vinha do `GetByID(tenantID, id)` que o handler fazia antes | `WHERE id = $1 AND tenant_id = $2`, com `tenantID` descendo por handler → serviço → repositório e fail-closed quando vazio |
| `toca-calendar` | `calendar.appointments` (soft delete) | idem | idem |
| `toca-crm` | `crm.brokers` (update) | `WHERE id = $2` | `AND tenant_id = $3` (o agregado carrega `TenantID`) |
| `toca-deal` | `deal.templates` (update) | `WHERE id = $2` (o `DeleteTemplate` já era escopado) | `AND tenant_id = $3` |
| `toca-comm` | `comm.channels` (last message) | `WHERE id = $2` | `AND tenant_id = $3` (o tenant vem do canal resolvido pelo serviço) |
| `toca-auth` | `toca_auth.groups` (update/delete), `toca_auth.invitations` (status) | `WHERE id = $n` | `AND company_id = $n` (company_id é o tenant na identidade), com fail-closed sem company |
| `toca-core` | `core.partnerships` (update/soft delete/audit log) | `WHERE id = $n` | `AND (requester_id = $n OR target_id = $n)` com o **tenant do ator**, que desce pela interface do repositório |
| `pkg/exports` | `exports.jobs` (claim) | `WHERE status = 'QUEUED'` | isento **com motivo** (fila global do worker) |

Nenhum comportamento funcional mudou: as suítes de todos os módulos seguem
verdes e as assinaturas ganharam o tenant que os chamadores já tinham em mãos.

## 3. Teste de regressão de escrita cross-tenant (integração, banco real)

`toca-ops/internal/repositories/postgres/tenant_scope_postgres_test.go`
(`TestOpsP0TenantIsolation`) foi estendido com a metade que faltava: além das
leituras (P0/C8), agora cobre **escrita** para vistoria, chamado de manutenção e
chave:

| Caso | Resultado esperado |
| --- | --- |
| `Delete(tenantA, registro do tenantB)` | registro continua vivo (nenhuma linha apagada) |
| `Delete("", registro)` | fail-closed (`tenant context required`), registro vivo |
| `Delete(tenantB, próprio registro)` | soft delete aplicado (sem regressão funcional) |

Rodado contra o banco descartável `toca_review_qa_ops_p0`
(`OPS_REVIEW_TEST_DATABASE_URL=...`): 10 subtestes, todos verdes. Antes da
correção, o primeiro caso apagava o registro do outro tenant — é exatamente a
falha que o item descreve.

Isolamento por operação já coberto por testes anteriores desta revisão:
`crm.leads` e `crm.brokers` (P0/A19/P1), `deal.deals/contracts/documents` (P1/B12,
`aggregate_update_tenant_test.go`), `core` settings (P0), `portal.integrations`
(+ sync, P0), `ops` leituras (P0/C8).

## 4. Prova por mutação

Log: `p2/item36-mutations.txt` (4 mutações, 0 falhas): remover o predicado de
vistoria, de corretor, de parceria ou de grupo faz o check acusar; restaurar
devolve o check verde.

## 5. Suítes

Ver `docs/reviews/evidence/p2/final-p2-item36.txt`.
