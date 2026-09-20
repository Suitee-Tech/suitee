# P1/A7 + M3 + M15 — permissões mortas: implementar ou remover

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achados A7,
M3 e M15 (plano §10, item 23).
**Data:** 2026-09-19.
**Módulos tocados:** `pkg/auth` (catálogo + testes), `toca-financial` (router +
teste), `scripts/check-route-guards` (regra nova de CI), frontend
(`RentalDetails.tsx`, catálogo gerado) e a documentação de features/matriz.

## Inventário atual (não a lista de 19 do relatório)

O A7 listava 19 permissões sem enforcement. Boa parte foi fechada nas rodadas
P0/P1 anteriores (`leads:*`, `contracts:sign`, `documents:validate`,
`rentals:inspect`, `company:*`) e `module:*` é navegação por desenho. A varredura
de agora — todos os IDs do catálogo × literais usados em guardas de Go — deu
**6** restantes:

`finance:export`, `leads:delete`, `properties:publish`, `rentals:write`,
`reports:export`, `reports:read`.

## Decisão por permissão

| Permissão | Superfície | Decisão |
| --- | --- | --- |
| `reports:read` | `/reports/financial/*` (6 rotas) existia com `finance:read` | **Implementada**: o grupo passou a `RequireAnyPermission("reports:read", "finance:read")`. `reports:read` é superconjunto de `finance:read`, então ninguém perde acesso e `operacoes`/`marketing` ganham o que a matriz promete — era o caso exato do achado ("conceder `reports:read` não faz nada") |
| `leads:delete` | nenhuma rota `DELETE /leads/:id`; frontend não consome | **Removida** do catálogo (capacidade não implementada) |
| `rentals:write` | nenhuma rota de escrita de locação; o frontend gateava com ela botões cujo servidor exige `charges:write` | **Removida**; o frontend passou a usar `charges:write`, e `charges:write` passou a incluir `operacoes` (matriz "Cobranças — editar"). Isso fecha uma inconsistência viva: `operacoes` via os botões e levava 403 do servidor |
| `properties:publish` | nenhum endpoint; publicar é `publication_status` no update de imóvel | **Removida** (a capacidade é `properties:write`) |
| `finance:export` / `reports:export` | o export é gerado **no navegador** (`ExportReportModal.tsx`: `generateCSV`/`generatePDFHTML`) a partir de dados já carregados sob a permissão de leitura | **Mantidas**, com comentário no catálogo: são capacidade de UI (escondem o botão) e não há endpoint a guardar. Registrado para ninguém supor guarda de servidor |

**M3** — `finance:delete` não existe no catálogo e era exigida por
`DELETE /transactions/:id`: a rota era inalcançável para **todo** papel funcional
(só perfil root passava). Passou a `finance:write`, a mesma capacidade das outras
transições da entidade (`settle`/`cancel`/`reverse`).

**M15** — `settings:manage_commission` e `properties:create` já haviam sido
removidas em rodada anterior (a aba "Comissões" usa `finance:write`, o que o
próprio código documenta); `properties:capture` passou a existir no catálogo do
frontend com o A6 (fonte única gerada), portanto é configurável por tenant.

## Verificação no CI (a parte que impede a reincidência)

`scripts/check-route-guards` ganhou a regra **A7**: toda permissão citada numa
guarda de rota precisa existir em `pkg/auth/permission_catalog.go`. É o check que
teria pego M3 (e o padrão de M15) no dia em que a rota foi escrita.

Prova por mutação (`A7-m3-mutation-checklist.txt`): devolvendo
`"finance:delete"` para a rota de DELETE de transação, o check falha:

```
toca-financial/internal/handlers/router.go:448: [A7] a rota exige a permissão
"finance:delete", que não existe em pkg/auth/permission_catalog.go — a rota fica
inalcançável para todo papel funcional (só perfil root passa)

check-route-guards: 1 violação(ões)
```

A mesma invariante existe como teste local do módulo
(`toca-financial/internal/handlers/router_guards_a7_test.go`), para o caso de a
suíte rodar sem o script.

**Regra irmã no lado do cliente (A6+A7):** o mesmo verificador agora lê
`toka/src/**` e falha quando o frontend **declara** uma permissão (guarda de rota
em `adminRouteRegistry.tsx`, entrada de nav, `<Can>`/`can()`) que não existe no
catálogo do backend — é o padrão exato do M15 (`properties:create`,
`settings:manage_commission`). Prova por mutação
(`A6-mutation-fe-permissao-fantasma.txt`): devolvendo `properties:create` para a
rota de captações, o check falha com `[A6-fe] o frontend declara a permissão
"properties:create", que não existe em pkg/auth/permission_catalog.go`.

## Testes

| Teste | O que trava |
| --- | --- |
| `pkg/auth` `TestPermissionCatalog_NoFrontendOnlyPhantoms` (estendido) | `leads:delete`, `rentals:write`, `properties:publish` e `finance:delete` não voltam ao catálogo |
| `pkg/auth` `TestPermissionCatalog_ChargesWriteMatchesMatrix` | `charges:write` = admin, operacoes, financeiro (e ninguém de cliente/parceiro/auditor) |
| `pkg/auth` `TestPermissionCatalog_ExportPermissionsAreUIOnly` | `finance:export`/`reports:export` continuam no catálogo (única guarda do botão) |
| `toca-financial` `TestRouterGuardsReferenceExistingCatalogPermissions` | **nenhuma** rota do serviço exige permissão fora do catálogo (varredura do router × catálogo) |
| `toca-financial` `TestRouterGuards_A7Decisions` | `finance:delete` não volta; `DELETE /transactions/:id` usa `finance:write`; `/reports` aceita `reports:read` **e** `finance:read` |
| CI `check-route-guards` (regra A7) | idem, para todos os serviços listados |

## Suítes

| Módulo | Resultado |
| --- | --- |
| `pkg` | 20 pacotes `ok`, 0 falhas |
| `toca-financial` | 17 pacotes `ok`, 0 falhas |
| `toca-crm` / `toca-core` | `ok`, 0 falhas (tocados só pela remoção/realinhamento de catálogo) |
| frontend (áreas afetadas) | 8 arquivos / 56 testes ok |
| `make check` | `check-route-guards: ok` (com a regra nova) e drift do catálogo ok |

## Documentação alinhada

- `docs/features/ROLES-MATRIX.md` ganhou a seção "Reconciliações com o catálogo"
  com as cinco divergências e como cada uma foi resolvida.
- `docs/features/locacao/README.md` e `docs/features/imoveis/README.md` deixaram
  de listar `rentals:write`/`properties:publish`.
- O catálogo gerado do frontend foi regenerado: 61 permissões (era 64).

## O que continua no radar

`reports:read` agora vale para os relatórios financeiros; as demais telas de
relatório (por exemplo `/relatorios`, que agrega dados de vários módulos via
contextos) continuam usando as permissões de leitura de cada módulo — unificar
exigiria um endpoint de relatório agregado, que não existe hoje (a tela monta o
relatório no cliente). Fica registrado, não meio-feito.
