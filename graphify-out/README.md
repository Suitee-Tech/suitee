# Grafo de conhecimento do Suitee / Toca

Este diretório contém o índice estrutural do monorepo gerado com Graphify. A extração é local e determinística: código, manifests e SQL são analisados via AST, sem enviar o código a um modelo externo.

O benchmark atual estima **30,7× menos tokens por consulta** do que carregar o corpus completo.

## Artefatos principais

- [`GRAPH_REPORT.md`](./GRAPH_REPORT.md): visão ampla, hubs, comunidades e conexões relevantes (versionado).
- `graphify-out/graph.json`: fonte consultável por IA, com nós, relações, origem e confiança (gerado localmente; ignorado no Git).
- `graphify-out/GRAPH_TREE.html`: esquema navegável da hierarquia de arquivos e símbolos (gerado localmente; ignorado no Git).
- `graphify-out/manifest.json`: inventário usado para atualização incremental (gerado localmente; ignorado no Git).

O grafo foi gerado em **novembro/2026** e contém o mapa atualizado do monorepo após os sprints de auditoria. Consulte `manifest.json` para a data exata e contagem corrente de nós e relações.

## Esquema principal

```mermaid
flowchart LR
    UI["Toka · React/TypeScript"] -->|HTTP e WebSocket| GW["API Gateway"]
    GW --> AUTH["Auth"]
    GW --> CORE["Core · imóveis e tenants"]
    GW --> CRM["CRM · leads e corretores"]
    GW --> DEAL["Deal · propostas e contratos"]
    GW --> FIN["Financial · cobranças e comissões"]
    GW --> OPS["Ops · vistorias e manutenção"]
    GW --> CAL["Calendar"]
    GW --> COMM["Comm · notificações"]
    GW --> PORTAL["Portal · integrações"]
    GW --> AI["Toca AI"]
    GW --> MCP["Toca MCP"]

    AUTH & CORE & CRM & DEAL & FIN & OPS & CAL & COMM & PORTAL & AI --> DB[("Postgres / Supabase")]
    CRM & DEAL & FIN & OPS & CAL & COMM --> MQ[("RabbitMQ · contratos de eventos")]
    AI --> MCP
    MCP --> CORE & CRM & DEAL & FIN & OPS & CAL
```

## Consultas recomendadas para a IA

Consulte um subgrafo antes de abrir muitos arquivos. Isso reduz tokens e preserva as relações entre serviços:

```bash
.venv/bin/graphify query "fluxo de autenticação do frontend até o banco" --budget 2000
.venv/bin/graphify query "ciclo de vida de lead, deal, proposta e contrato" --budget 2000
.venv/bin/graphify query "eventos financeiros, cobranças, pagamentos e comissões" --budget 2000
.venv/bin/graphify query "ferramentas MCP usadas pelo serviço de IA" --budget 2000
.venv/bin/graphify affected "Lead" --depth 3
.venv/bin/graphify path "ChatService" "MCPClient"
.venv/bin/graphify explain "Conversation"
```

## Atualização

Após alterar código ou SQL:

```bash
.venv/bin/graphify update .
.venv/bin/graphify cluster-only . --no-label
.venv/bin/graphify tree --root . --label "Suitee / Toca"
```

O cache de AST em `graphify-out/cache/` é local e não deve ser versionado. Os arquivos `.graphify_analysis.json` e `.graphify_labels.json` são metadados necessários para atualizações incrementais e devem acompanhar o grafo.
