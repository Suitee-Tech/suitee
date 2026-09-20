# P1/A8 (incremento 3) — toca-ops e toca-comm

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A8
(`toca-ops`: 41 rotas / 6 com permissão; `toca-comm`: 40 rotas / 0).
**Data:** 2026-09-19.
**Módulos tocados:** `toca-ops` (router + testes), `toca-comm` (router + testes),
`pkg/auth` (catálogo) e o frontend (uma rota + catálogo gerado).

## toca-ops — manutenção, chaves e fornecedores (18 rotas)

Estado anterior: só o grupo de **vistorias** tinha guarda (`rentals:inspect`,
P0/C8). Manutenção, chaves e fornecedores ficavam atrás de "autenticado e
não-`cliente`": `marketing` e `financeiro`, por exemplo, criavam e apagavam
chamado de manutenção e cadastro de prestador.

Decisão de mapeamento (com a evidência que a sustenta, em vez de inventar
permissão):

- a tela `/manutencao` exige `module:rentals` + `rentals:inspect` no cliente e tem
  as abas **Manutenção** e **Vistoria** — as vistorias já eram `rentals:inspect` no
  servidor;
- o `SupplierPicker` só é renderizado nessa tela (verificado por grep);
- o `KeysContext` do frontend **não é consumido por nenhuma página** hoje (não há
  tela de chaves), então não existe fluxo a proteger com permissão própria.

Por isso os três grupos passaram a exigir **`rentals:inspect`**
(admin/gestor/operacoes/corretor): fecha o "qualquer autenticado" sem mudar quem
opera hoje. Se chaves/fornecedores ganharem tela própria, cada um pode merecer
permissão própria — registrado no código.

## toca-comm — superfícies de tenant do chat (6 rotas)

Estado anterior: 40 rotas, **zero** `RequirePermission`. As rotas de **canal** já
foram resolvidas no A9 (participação, fail-closed). Faltavam as de **tenant**:
`GET /autocomplete`, `GET /messages/search`, `GET /metrics` (métricas do chat) e
`GET|POST /templates` (templates de **mensagem**).

O catálogo não tinha permissão de mensagens e `templates:*` é de **modelo de
contrato** — reusá-la seria mentir no rótulo. Foram criadas:

| Permissão | Rótulo | Default |
| --- | --- | --- |
| `messages:read` | Ver Mensagens | admin, gestor, corretor, operacoes, marketing, auditor |
| `messages:write` | Editar Mensagens | admin, gestor, corretor, operacoes, marketing |

O default espelha a população da tela (`/mensagens` exige `module:crm`), então
ninguém que hoje usa o chat perde acesso; `auditor` lê e não escreve. A rota do
cliente passou a declarar `messages:read` (o verificador de CI exige que a
permissão declarada exista no catálogo — e agora existe nos dois lados).

## Testes

| Teste | O que trava |
| --- | --- |
| `toca-ops` `TestMaintenanceKeysSuppliersRoutes_RequireRentalsInspect` | 9 rotas (manutenção, chaves, fornecedores) → 403 sem `rentals:inspect`; com a permissão o guarda deixa passar |
| `toca-comm` `TestChatSurfaces_RequireMessagesPermission` | autocomplete/busca/métricas/templates → 403 sem permissão; leitura passa com `messages:read`; criar template continua 403 sem `messages:write` |

Os testes do A12 (`maintenance_billing_permission_p1_test.go`) foram atualizados
para conceder `rentals:inspect` nas matrizes de teste — é o novo pré-requisito das
rotas de manutenção.

## Prova por mutação

| Log | Mutação | Resultado |
| --- | --- | --- |
| `A8-mutation-ops.txt` | 18 guards removidos | FALHA — `GET /api/v1/maintenance sem rentals:inspect respondeu 500` (chega ao handler) |
| `A8-mutation-comm.txt` | 6 guards neutralizados | FALHA — `GET /api/v1/autocomplete?q=mar sem messages:* respondeu 200` |

## Suítes

| Módulo | Resultado |
| --- | --- |
| `toca-ops` | 4 pacotes `ok`, 0 falhas |
| `toca-comm` | 4 pacotes `ok`, 0 falhas |
| `pkg` | 20 pacotes `ok`, 0 falhas (catálogo com 63 permissões) |
| `check-route-guards` | ok (permissões existem nos dois lados e as declaradas no cliente existem no catálogo) |

## O que continua aberto no A8

- **`toca-portal`**: as 3 rotas de leitura restantes (`GET /integrations/:id/leads`,
  `GET /portal-stats/dashboard`, `GET /portal-stats/leads`) dependem de decidir se
  a superfície é "Parcerias" (matriz: **sem** `marketing`) ou "Inteligência"
  (matriz: **com** `marketing`) — o frontend hoje deixa `marketing` entrar em
  `/parceiros`. A decisão muda quem perde acesso, então não foi tomada por
  inferência.
- **`toca-ai`**: exige permissão por tool e uma decisão de granularidade (uma
  permissão por tool ou uma de uso do agente).
