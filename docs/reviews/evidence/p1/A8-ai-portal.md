# P1/A8 (incremento 4) — toca-portal e toca-ai

**Revisão:** `docs/reviews/2026-09-19-permissoes-acesso-review.md`, achado A8.
**Data:** 2026-09-19.
**Módulos tocados:** `toca-portal` (router + teste), `toca-ai` (router + teste),
`pkg/auth` (catálogo) e frontend (painel do assistente, página `/inteligencia`,
catálogo gerado).

## toca-portal — 3 rotas de leitura

`GET /integrations/:id/leads`, `GET /portal-stats/dashboard` e
`GET /portal-stats/leads` ficaram de fora do gate do C4 com a justificativa de
que "bloqueariam telas de papéis não-admin". A superfície foi conferida antes de
decidir:

- o **único** consumidor de `/integrations/:id/leads` é a aba de integrações das
  configurações (`IntegrationsTab` → `portalIntegrationService`), que o cliente já
  gateia por `settings:manage_integrations` — a mesma permissão do resto do grupo;
- `/portal-stats/*` **não tem consumidor** no frontend.

As três passaram a exigir `settings:manage_integrations`. Manter a rota aberta só
servia a quem chamasse a API direto.

**Divergência registrada (não resolvida por inferência):** a matriz concede
"Configurações — Integrações" a admin, operacoes e marketing, enquanto o catálogo
só tem admin. Conceder é decisão de produto (habilita webhooks/tokens para mais
papéis), então ficou registrado em `docs/features/ROLES-MATRIX.md`
§Reconciliações em vez de ser aplicado de passagem.

## toca-ai — assistente sem permissão

`/ai/tools`, `/ai/chat`, `/ai/suggestions` e as quatro rotas de conversa não
tinham verificação alguma: qualquer autenticado não-`cliente` conversava com o
agente e listava/apagava conversas. A página `/inteligencia` também não tinha
guarda no cliente (achado M19) e o painel `AIChat` é renderizado no layout para
todo mundo.

Foi criada a capacidade **`ai:use`** (módulo Inteligência, default = todos os
papéis de operador, inclusive `corretor` — exatamente quem já tem o painel), e as
7 rotas passaram a exigi-la. `/ai/health` continua aberta (sonda do serviço). O
ganho é a superfície virar **nomeada e revogável por tenant**: antes não havia o
que revogar. No frontend, o painel do layout e a página `/inteligencia` passaram a
respeitar `ai:use` (senão uma revogação por tenant deixaria um painel abrindo 403).

**Continua pendente (registrado):** a autorização **por tool** do agente — cada
tool toca um domínio (leads, deals, financeiro) e mereceria a permissão daquele
domínio. Isso exige mapear o registro de tools para o catálogo; o que está fechado
aqui é o acesso ao assistente. A cadeia de tools passa pelo MCP (autenticado desde
o P0/C7) e pelos serviços de destino, que têm guardas próprias.

## Testes

| Teste | O que trava |
| --- | --- |
| `toca-portal` `TestPortalStatsAndIntegrationLeadsRequireManageIntegrations` | as 3 rotas → 403 para chamador sem a permissão (o teste reusa o harness do P0, com provider inalcançável = fail-closed) |
| `toca-ai` `TestAIRoutes_RequireAIUse` | 7 rotas → 403 sem `ai:use` |
| `toca-ai` `TestAIRoutes_AIUseLetsTheGuardThrough` | com `ai:use` o guarda deixa passar; `/ai/health` segue 200 |

## Prova por mutação

| Log | Mutação | Resultado |
| --- | --- | --- |
| `A8-mutation-portal.txt` | 3 guards removidos | FALHA — `GET /integrations/.../leads ... respondeu 200` |
| `A8-mutation-ai.txt` | 7 guards removidos | FALHA — `GET /api/v1/ai/tools sem ai:use respondeu 500` (chega ao handler) |

## Suítes

`toca-portal` 3 pacotes `ok`, `toca-ai` 2 pacotes `ok`, `pkg` 20 pacotes `ok`
(catálogo com 64 permissões), `check-route-guards` ok.

## A8/continuação — autorização POR TOOL (rodada 9)

O rank do MCP é grosso (lê/escreve) e os guards dos destinos cobrem o que o
usuário já pode fazer por HTTP; o que faltava era o agente tocar um domínio que o
**papel** do usuário não pode. Toda tool de **escrita** passou a exigir a
permissão de escrita do domínio na matriz do tenant
(`toca-ai/internal/services/tool_permissions.go`), com o mapa vindo da metadata
das próprias tools (`x-domain`):

| Domínio da tool | Permissão exigida |
| --- | --- |
| crm (leads) | `leads:write` |
| deals (esteira, incl. checklist) | `deals:write` |
| inventory (imóveis) | `properties:write` |
| contracts | `contracts:write` |
| calendar (agenda) | `deals:write` (a mesma das rotas de `/appointments`) |
| operations (vistorias) | `rentals:inspect` |

- A checagem roda **antes** de `CallTool` (os 4 pontos de chamada passaram por
  `callAuthorizedTool`); negado → erro de ferramenta, sem execução.
- Fail-closed: tool de escrita sem permissão no mapa, sem provider, sem tenant ou
  com erro do provider é negada. Tool de **leitura** não entra no mapa de
  propósito (os guards HTTP do destino decidem, inclusive isenções deliberadas
  como a lista de corretores), e uma tool desconhecida passa com log
  `ai.tool_unmapped` — o rank do MCP continua valendo.
- **Cobertura do mapa no teste**: `TestEveryWriteToolHasAPermission` lê
  `toca-mcp/main.go` e falha se uma tool marcada como escrita
  (`toolWithMeta(..., readOnly=false)`) não tiver permissão mapeada — uma tool
  nova exige decisão explícita, não entra em silêncio.
- Provider ligado no boot (`toca-ai/internal/app/run.go`).

Prova por mutação (`A8-mutation-tool-permission.txt`): (M1) desligando a checagem,
`corretor sem leads:write executaria create_lead`; (M2) adicionando uma tool de
escrita nova ao MCP sem mapa, o teste de cobertura reprova com o nome da tool.
